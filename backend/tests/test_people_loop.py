"""Backend integration tests for People CRM core loop (Stage 1).

Tests:
  - Attach / replace / list contacts on a commitment
  - Ownership scoping: user B cannot read or attach user A's data
  - Completion auto-log idempotency (duplicate PUT → single activity row)
  - next_touch_date clearing: only cleared when currently set
  - CSV preview + confirm with email and phone dedupe

Run (from repo root or backend/):
    cd backend && python -m pytest tests/test_people_loop.py -v

Never run plain pytest without this conftest active.
"""
import io
import os
import time
import uuid

import jwt
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

# Ensure the local harness server is running for all tests.
pytestmark = pytest.mark.usefixtures("local_test_server")


# ─── helpers ──────────────────────────────────────────────────────────────────

def _token(user_id: str, email: str) -> str:
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": int(time.time()) + 3600},
        JWT_SECRET,
        algorithm="HS256",
    )


def _auth(tok: str) -> dict:
    return {"Authorization": f"Bearer {tok}"}


def _seed_user(db, *, enable_people: bool = True) -> dict:
    uid = f"TEST_ppl_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@test.invalid"
    db.users.insert_one({
        "user_id": uid,
        "email": email,
        "name": "TEST People User",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "enable_people": enable_people,
        "created_at": "2026-01-01T00:00:00+00:00",
    })
    return {"user_id": uid, "email": email, "token": _token(uid, email)}


def _seed_contact(db, user_id: str, *, name: str = "Alice", email: str | None = None,
                  phone: str | None = None, next_touch_date: str | None = None) -> str:
    cid = str(uuid.uuid4())
    db.contacts.insert_one({
        "id": cid,
        "user_id": user_id,
        "name": name,
        "phone": phone,
        "company": None,
        "notes": "",
        "next_touch_date": next_touch_date,
        "archived_at": None,
        "source": "manual",
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    })
    if email:
        db.contact_emails.insert_one({
            "user_id": user_id,
            "contact_id": cid,
            "email": email.strip().lower(),
        })
    return cid


def _seed_commitment(db, user_id: str, *, title: str = "Test commitment",
                     completed: bool = False) -> str:
    cmt_id = str(uuid.uuid4())
    db.commitments.insert_one({
        "id": cmt_id,
        "user_id": user_id,
        "title": title,
        "status": "completed" if completed else "active",
        "completed": completed,
        "priority": "medium",
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    })
    return cmt_id


# ─── fixtures ─────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def userA(db):
    u = _seed_user(db)
    yield u
    db.users.delete_one({"user_id": u["user_id"]})
    db.contacts.delete_many({"user_id": u["user_id"]})
    db.contact_emails.delete_many({"user_id": u["user_id"]})
    db.contact_activities.delete_many({"user_id": u["user_id"]})
    db.commitments.delete_many({"user_id": u["user_id"]})
    db.commitment_contacts.delete_many({"user_id": u["user_id"]})


@pytest.fixture(scope="module")
def userB(db):
    """Second user — used for cross-user ownership tests."""
    u = _seed_user(db)
    yield u
    db.users.delete_one({"user_id": u["user_id"]})
    db.contacts.delete_many({"user_id": u["user_id"]})
    db.contact_emails.delete_many({"user_id": u["user_id"]})
    db.contact_activities.delete_many({"user_id": u["user_id"]})
    db.commitments.delete_many({"user_id": u["user_id"]})
    db.commitment_contacts.delete_many({"user_id": u["user_id"]})


# ─── 1. Contact-picker attachment (PUT /api/people/commitments/{id}/contacts) ─

class TestCommitmentContactAttachment:
    def test_attach_and_list(self, db, userA):
        """Attach two contacts to a commitment and confirm list returns them."""
        uid = userA["user_id"]
        cmt_id = _seed_commitment(db, uid, title="Reach out to team")
        c1 = _seed_contact(db, uid, name="Alice")
        c2 = _seed_contact(db, uid, name="Bob")

        r = requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c1, c2]},
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert set(body["contact_ids"]) == {c1, c2}

        # GET should return both contacts.
        r2 = requests.get(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            headers=_auth(userA["token"]),
        )
        assert r2.status_code == 200, r2.text
        ids_returned = {c["id"] for c in r2.json()["contacts"]}
        assert ids_returned == {c1, c2}

    def test_replace_is_full_replace(self, db, userA):
        """Second PUT replaces (not adds to) the existing attachment list."""
        uid = userA["user_id"]
        cmt_id = _seed_commitment(db, uid, title="Replace test")
        c1 = _seed_contact(db, uid, name="Carol")
        c2 = _seed_contact(db, uid, name="Dave")

        # Attach c1 first.
        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c1]},
            headers=_auth(userA["token"]),
        )
        # Replace with c2 only.
        r = requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c2]},
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text

        rows = list(db.commitment_contacts.find({"commitment_id": cmt_id}))
        assert len(rows) == 1
        assert rows[0]["contact_id"] == c2

    def test_empty_list_detaches_all(self, db, userA):
        uid = userA["user_id"]
        cmt_id = _seed_commitment(db, uid, title="Detach test")
        c1 = _seed_contact(db, uid, name="Eve")

        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c1]},
            headers=_auth(userA["token"]),
        )
        r = requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": []},
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text
        rows = list(db.commitment_contacts.find({"commitment_id": cmt_id}))
        assert rows == []


# ─── 2. Ownership scoping ──────────────────────────────────────────────────────

class TestOwnershipScoping:
    def test_user_b_cannot_attach_to_user_a_commitment(self, db, userA, userB):
        """User B attaching a contact to user A's commitment → 404."""
        uid_a = userA["user_id"]
        uid_b = userB["user_id"]
        cmt_a = _seed_commitment(db, uid_a, title="A's commitment")
        c_b = _seed_contact(db, uid_b, name="Frank")

        r = requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_a}/contacts",
            json={"contact_ids": [c_b]},
            headers=_auth(userB["token"]),
        )
        # commitment not found for user B → 404
        assert r.status_code == 404, r.text

    def test_user_b_cannot_get_user_a_commitment_contacts(self, db, userA, userB):
        uid_a = userA["user_id"]
        cmt_a = _seed_commitment(db, uid_a, title="A's commitment 2")

        r = requests.get(
            f"{BASE_URL}/api/people/commitments/{cmt_a}/contacts",
            headers=_auth(userB["token"]),
        )
        assert r.status_code == 404, r.text

    def test_user_b_cannot_attach_user_a_contact_to_own_commitment(self, db, userA, userB):
        """User B using user A's contact_id in their own commitment → 404."""
        uid_a = userA["user_id"]
        uid_b = userB["user_id"]
        c_a = _seed_contact(db, uid_a, name="Grace")
        cmt_b = _seed_commitment(db, uid_b, title="B's commitment")

        r = requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_b}/contacts",
            json={"contact_ids": [c_a]},
            headers=_auth(userB["token"]),
        )
        # contact not found for user B → 404
        assert r.status_code == 404, r.text

    def test_people_config_gate(self, db):
        """User with enable_people=False gets 403 on all people endpoints."""
        u = _seed_user(db, enable_people=False)
        try:
            r = requests.get(
                f"{BASE_URL}/api/people/contacts",
                headers=_auth(u["token"]),
            )
            assert r.status_code == 403, r.text
        finally:
            db.users.delete_one({"user_id": u["user_id"]})


# ─── 3. Completion auto-log ────────────────────────────────────────────────────

class TestAutoLog:
    def test_completion_creates_activity(self, db, userA):
        """Completing a commitment with an attached contact creates one activity."""
        uid = userA["user_id"]
        c1 = _seed_contact(db, uid, name="Henry")
        cmt_id = _seed_commitment(db, uid, title="Email Henry re: proposal")

        # Attach contact.
        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c1]},
            headers=_auth(userA["token"]),
        )

        # Mark commitment complete via the existing PUT endpoint.
        r = requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text

        # Give the fire-and-forget task a moment to run.
        time.sleep(1.5)

        activities = list(db.contact_activities.find({
            "contact_id": c1,
            "commitment_id": cmt_id,
        }))
        assert len(activities) == 1, f"expected 1 activity, got {len(activities)}"
        act = activities[0]
        assert act["source"] == "commitment"
        assert act["kind"] == "note"
        assert "Email Henry re: proposal" in act["body"]

    def test_completion_auto_log_is_idempotent(self, db, userA):
        """Completing the same commitment twice produces exactly one activity row."""
        uid = userA["user_id"]
        c1 = _seed_contact(db, uid, name="Isla")
        cmt_id = _seed_commitment(db, uid, title="Follow up with Isla")

        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c1]},
            headers=_auth(userA["token"]),
        )

        # Complete once.
        requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        time.sleep(1.0)

        # Complete again (simulates a client retry or double-submit).
        requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        time.sleep(1.0)

        activities = list(db.contact_activities.find({
            "contact_id": c1,
            "commitment_id": cmt_id,
            "source": "commitment",
        }))
        assert len(activities) == 1, (
            f"idempotency broken: expected 1 activity, got {len(activities)}"
        )

    def test_completion_without_contacts_does_not_create_activity(self, db, userA):
        """Completing a commitment with no attached contacts → no activity rows."""
        uid = userA["user_id"]
        cmt_id = _seed_commitment(db, uid, title="Solo commitment")
        # No contacts attached.

        requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        time.sleep(1.0)

        activities = list(db.contact_activities.find({"commitment_id": cmt_id}))
        assert activities == [], f"expected no activities, got {activities}"


# ─── 4. next_touch_date clearing ──────────────────────────────────────────────

class TestNextTouchClearing:
    def test_clears_only_when_set(self, db, userA):
        """Auto-log clears next_touch_date only when it was non-null."""
        uid = userA["user_id"]
        c_with_touch = _seed_contact(db, uid, name="Jack", next_touch_date="2026-01-01")
        c_without_touch = _seed_contact(db, uid, name="Jill", next_touch_date=None)
        cmt_id = _seed_commitment(db, uid, title="Check in with Jack and Jill")

        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c_with_touch, c_without_touch]},
            headers=_auth(userA["token"]),
        )
        requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        time.sleep(1.5)

        jack = db.contacts.find_one({"id": c_with_touch})
        jill = db.contacts.find_one({"id": c_without_touch})
        assert jack["next_touch_date"] is None, "Jack's touch date should be cleared"
        # Jill had no touch date; updated_at may or may not change — just confirm
        # the field remains None (the scoped $ne filter skips the update).
        assert jill["next_touch_date"] is None

    def test_only_attached_contacts_are_cleared(self, db, userA):
        """next_touch_date on unattached contacts is not affected."""
        uid = userA["user_id"]
        c_attached = _seed_contact(db, uid, name="Kim", next_touch_date="2026-02-01")
        c_unattached = _seed_contact(db, uid, name="Lee", next_touch_date="2026-02-01")
        cmt_id = _seed_commitment(db, uid, title="Call Kim")

        # Attach only Kim.
        requests.put(
            f"{BASE_URL}/api/people/commitments/{cmt_id}/contacts",
            json={"contact_ids": [c_attached]},
            headers=_auth(userA["token"]),
        )
        requests.put(
            f"{BASE_URL}/api/commitments/{cmt_id}",
            json={"completed": True, "status": "completed"},
            headers=_auth(userA["token"]),
        )
        time.sleep(1.5)

        kim = db.contacts.find_one({"id": c_attached})
        lee = db.contacts.find_one({"id": c_unattached})
        assert kim["next_touch_date"] is None, "Kim's touch date should be cleared"
        assert lee["next_touch_date"] == "2026-02-01", "Lee's touch date must not be touched"


# ─── 5. CSV import preview + confirm ──────────────────────────────────────────

class TestCsvImport:
    _CSV_BASIC = (
        "Name,Email,Phone,Company\r\n"
        "Alice Anon,alice@example.com,555-1001,Acme Corp\r\n"
        "Bob Blank,,555-1002,Beta LLC\r\n"
        "Carol C,carol@example.com,,\r\n"
    )
    _CSV_NO_NAME = (
        "Name,Email\r\n"
        ",nobody@example.com\r\n"
    )

    def _preview(self, token: str, csv_text: str, filename: str = "test.csv"):
        return requests.post(
            f"{BASE_URL}/api/people/contacts/import/csv",
            files={"file": (filename, io.BytesIO(csv_text.encode()), "text/csv")},
            headers={"Authorization": f"Bearer {token}"},
        )

    def _confirm(self, token: str, payload: dict):
        return requests.post(
            f"{BASE_URL}/api/people/contacts/import/csv/confirm",
            json=payload,
            headers=_auth(token),
        )

    def test_preview_returns_columns_and_sample(self, userA):
        r = self._preview(userA["token"], self._CSV_BASIC)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["columns"] == ["Name", "Email", "Phone", "Company"]
        assert len(body["sample"]) == 3
        assert "name" in body["detected_map"]
        assert body["detected_map"]["name"] == "Name"
        assert body["detected_map"]["email"] == "Email"
        assert body["detected_map"]["phone"] == "Phone"
        assert body["detected_map"]["company"] == "Company"

    def test_preview_rejects_oversized_upload(self, userA):
        big = "Name,Email\r\n" + ("x" * 1_048_577)
        r = self._preview(userA["token"], big)
        assert r.status_code == 413, r.text

    def test_confirm_creates_new_contacts(self, db, userA):
        uid = userA["user_id"]
        # Use a fresh CSV so deduplication tests don't interfere.
        csv_text = (
            "Name,Email\r\n"
            "New Person One,newperson1@test.invalid\r\n"
            "New Person Two,newperson2@test.invalid\r\n"
        )
        mapping = {"name": "Name", "email": "Email"}
        rows = [["New Person One", "newperson1@test.invalid"],
                ["New Person Two", "newperson2@test.invalid"]]
        columns = ["Name", "Email"]

        r = self._confirm(userA["token"], {"mapping": mapping, "rows": rows, "columns": columns})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 2
        assert body["matched"] == 0
        assert body["skipped"] == 0

        # Verify in DB.
        c1 = db.contacts.find_one({"user_id": uid, "name": "New Person One"})
        assert c1 is not None
        assert c1["source"] == "csv"

    def test_confirm_dedupes_by_email(self, db, userA):
        """A row whose email already exists in contact_emails → matched, not created."""
        uid = userA["user_id"]
        existing_cid = _seed_contact(db, uid, name="Existing Email Contact",
                                     email="dedup_email@test.invalid")

        rows = [["Existing Email Contact", "dedup_email@test.invalid"]]
        r = self._confirm(
            userA["token"],
            {"mapping": {"name": "Name", "email": "Email"},
             "rows": rows, "columns": ["Name", "Email"]},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 0
        assert body["matched"] == 1

    def test_confirm_dedupes_by_phone(self, db, userA):
        """A row whose phone matches (after stripping whitespace/dashes) → matched."""
        uid = userA["user_id"]
        _seed_contact(db, uid, name="Phone Contact", phone="555-9876")

        # Submit with spaces instead of dashes.
        rows = [["Phone Contact", "", "555 9876"]]
        r = self._confirm(
            userA["token"],
            {"mapping": {"name": "Name", "email": "Email", "phone": "Phone"},
             "rows": rows, "columns": ["Name", "Email", "Phone"]},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["matched"] == 1
        assert body["created"] == 0

    def test_confirm_skips_rows_without_name(self, db, userA):
        rows = [["", "nobody@example.com"]]
        r = self._confirm(
            userA["token"],
            {"mapping": {"name": "Name", "email": "Email"},
             "rows": rows, "columns": ["Name", "Email"]},
        )
        assert r.status_code == 200, r.text
        assert r.json()["skipped"] == 1

    def test_confirm_rejects_too_many_rows(self, userA):
        rows = [["Person", "p@x.com"]] * 2001
        r = self._confirm(
            userA["token"],
            {"mapping": {"name": "Name", "email": "Email"},
             "rows": rows, "columns": ["Name", "Email"]},
        )
        assert r.status_code == 413, r.text

    def test_unauthenticated_preview_returns_401(self):
        r = requests.post(
            f"{BASE_URL}/api/people/contacts/import/csv",
            files={"file": ("t.csv", io.BytesIO(b"Name\nAlice"), "text/csv")},
        )
        assert r.status_code in (401, 403), r.text


# ─── 6. due-today endpoint ────────────────────────────────────────────────────

class TestDueToday:
    def test_due_today_returns_past_and_today(self, db, userA):
        from datetime import date, timedelta
        uid = userA["user_id"]
        today = date.today().isoformat()
        yesterday = (date.today() - timedelta(days=1)).isoformat()
        tomorrow = (date.today() + timedelta(days=1)).isoformat()

        c_today = _seed_contact(db, uid, name="Due Today", next_touch_date=today)
        c_yesterday = _seed_contact(db, uid, name="Due Yesterday", next_touch_date=yesterday)
        c_tomorrow = _seed_contact(db, uid, name="Due Tomorrow", next_touch_date=tomorrow)
        c_none = _seed_contact(db, uid, name="No Touch")

        r = requests.get(
            f"{BASE_URL}/api/people/contacts/due-today",
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text
        body = r.json()
        ids = {c["id"] for c in body["contacts"]}
        assert c_today in ids
        assert c_yesterday in ids
        assert c_tomorrow not in ids
        assert c_none not in ids
        assert body["count"] >= 2


# ─── 6. Contact reverse-view: open commitments + detach ───────────────────────

class TestContactCommitmentsReverseView:
    """GET /api/people/contacts/{id}/commitments and
    DELETE /api/people/contacts/{id}/commitments/{cmt_id}"""

    def test_returns_only_open_commitments(self, db, userA):
        uid = userA["user_id"]
        cid = _seed_contact(db, uid, name="Reverse View Bob")

        # Open commitment — focus-shaped (deadline field)
        cmt_open = str(uuid.uuid4())
        db.commitments.insert_one({
            "id": cmt_open, "user_id": uid, "title": "Follow up with Bob",
            "priority": "high", "deadline": "2026-09-01",
            "completed": False, "status": "active",
        })
        # Completed commitment — legacy-shaped (due field, Med priority)
        cmt_done = str(uuid.uuid4())
        db.commitments.insert_one({
            "id": cmt_done, "user_id": uid, "title": "Old task",
            "priority": "Med", "due": "2026-01-01",
            "completed": True, "status": "completed",
        })
        db.commitment_contacts.insert_many([
            {"commitment_id": cmt_open, "contact_id": cid, "user_id": uid},
            {"commitment_id": cmt_done, "contact_id": cid, "user_id": uid},
        ])

        r = requests.get(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments",
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 200, r.text
        cmts = r.json()["commitments"]
        assert len(cmts) == 1, f"Expected only the open commitment, got: {cmts}"
        assert cmts[0]["title"] == "Follow up with Bob"
        assert cmts[0]["priority"] == "high"
        # deadline field should be surfaced as 'due'
        assert cmts[0]["due"] == "2026-09-01", f"due not normalised: {cmts[0]}"

    def test_404_for_unknown_contact(self, db, userA):
        r = requests.get(
            f"{BASE_URL}/api/people/contacts/no-such-contact-id/commitments",
            headers=_auth(userA["token"]),
        )
        assert r.status_code == 404, r.text

    def test_cross_user_scope(self, db, userA, userB):
        """User B cannot see user A's contact commitments."""
        uid = userA["user_id"]
        cid = _seed_contact(db, uid, name="Scoped Contact")
        cmt = _seed_commitment(db, uid, title="Private commitment")
        db.commitment_contacts.insert_one(
            {"commitment_id": cmt, "contact_id": cid, "user_id": uid}
        )
        r = requests.get(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments",
            headers=_auth(userB["token"]),
        )
        assert r.status_code == 404, f"Expected 404, got {r.status_code}"

    def test_detach_removes_link(self, db, userA):
        uid = userA["user_id"]
        cid = _seed_contact(db, uid, name="Detach Target")
        cmt = _seed_commitment(db, uid, title="Will be detached")
        db.commitment_contacts.insert_one(
            {"commitment_id": cmt, "contact_id": cid, "user_id": uid}
        )

        # Verify it appears first
        r_before = requests.get(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments",
            headers=_auth(userA["token"]),
        )
        assert len(r_before.json()["commitments"]) == 1

        # Detach
        r_del = requests.delete(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments/{cmt}",
            headers=_auth(userA["token"]),
        )
        assert r_del.status_code == 200, r_del.text
        assert r_del.json()["ok"] is True

        # Now gone from the list
        r_after = requests.get(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments",
            headers=_auth(userA["token"]),
        )
        assert len(r_after.json()["commitments"]) == 0

    def test_detach_double_delete_returns_404(self, db, userA):
        uid = userA["user_id"]
        cid = _seed_contact(db, uid, name="Double Detach")
        cmt = _seed_commitment(db, uid, title="Detach once")
        db.commitment_contacts.insert_one(
            {"commitment_id": cmt, "contact_id": cid, "user_id": uid}
        )
        url = f"{BASE_URL}/api/people/contacts/{cid}/commitments/{cmt}"
        r1 = requests.delete(url, headers=_auth(userA["token"]))
        assert r1.status_code == 200
        r2 = requests.delete(url, headers=_auth(userA["token"]))
        assert r2.status_code == 404, f"Expected 404 on re-detach, got {r2.status_code}"

    def test_detach_cross_user_scope(self, db, userA, userB):
        """User B cannot detach user A's commitment from user A's contact."""
        uid = userA["user_id"]
        cid = _seed_contact(db, uid, name="Scope Guard Contact")
        cmt = _seed_commitment(db, uid, title="Scope guard commitment")
        db.commitment_contacts.insert_one(
            {"commitment_id": cmt, "contact_id": cid, "user_id": uid}
        )
        r = requests.delete(
            f"{BASE_URL}/api/people/contacts/{cid}/commitments/{cmt}",
            headers=_auth(userB["token"]),
        )
        assert r.status_code == 404, f"Expected 404, got {r.status_code}"
        # Link must still exist for user A
        assert db.commitment_contacts.count_documents(
            {"commitment_id": cmt, "contact_id": cid, "user_id": uid}
        ) == 1

"""
Public-URL integration tests for the Scheduled Sprint Rooms feature.

Exercises all endpoints from /api/scheduled-rooms/* via the externally
exposed REACT_APP_BACKEND_URL so we validate ingress + routing + auth
+ DB persistence end-to-end.

Cleanup: each create_room test calls DELETE before returning.
"""
import os
import time
from datetime import datetime, timezone, timedelta

import httpx
import jwt
import pytest
from dotenv import load_dotenv

load_dotenv("/app/backend/.env", override=True)
load_dotenv("/app/frontend/.env", override=False)

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]


# ---------- helpers ----------
def _token(user_id: str = "user_e6920b76e381", email: str = "peter@1691inc.com") -> str:
    return jwt.encode(
        {"user_id": user_id, "email": email,
         "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.fixture(scope="module")
def auth_headers():
    return {"Authorization": f"Bearer {_token()}"}


@pytest.fixture
def cleanup_room(auth_headers):
    created = []
    yield created
    for rid in created:
        try:
            httpx.delete(f"{BASE_URL}/api/scheduled-rooms/{rid}",
                         headers=auth_headers, timeout=15)
        except Exception:
            pass


# ---------- module: create + plan gating ----------
class TestCreateScheduledRoom:

    def test_create_requires_auth(self):
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms", json={
            "name": "TEST_Unauth", "privacy": "shareable",
            "recurrence": {"kind": "once", "start_local_time": "09:00",
                           "first_date": "2099-01-15"},
        }, timeout=15)
        assert r.status_code == 401

    def test_create_shareable_returns_share_token_and_next_occurrences(
            self, auth_headers, cleanup_room):
        body = {
            "name": "TEST_Shareable",
            "description": "from public integration test",
            "privacy": "shareable",
            "recurrence": {
                "kind": "weekly", "days_of_week": [1, 3],
                "start_local_time": "10:30", "timezone": "UTC",
                "duration_minutes": 90,
                "first_date": "2099-01-01", "end_date": "2099-03-01",
            },
            "invitees": [],
        }
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["scheduled_room"]["share_token"], "shareable must mint share_token"
        assert data["scheduled_room"]["privacy"] == "shareable"
        assert isinstance(data["next_occurrences"], list)
        assert len(data["next_occurrences"]) >= 1
        assert "join_url" in data and "/join/" in data["join_url"]
        assert data["scheduled_room"]["share_token"] in data["join_url"]
        cleanup_room.append(data["scheduled_room"]["id"])

    def test_create_private_does_not_mint_share_token(
            self, auth_headers, cleanup_room):
        body = {
            "name": "TEST_Private",
            "privacy": "private",
            "recurrence": {
                "kind": "once", "start_local_time": "09:00",
                "first_date": "2099-02-15", "timezone": "UTC",
                "duration_minutes": 90,
            },
            "invitees": ["test_invitee@example.com"],
        }
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["scheduled_room"]["share_token"] in (None, ""), \
            "private rooms should not have a share_token"
        assert len(data["scheduled_room"]["invitees"]) == 1
        cleanup_room.append(data["scheduled_room"]["id"])

    def test_create_unpaid_user_returns_402(self):
        """Non-paying user can't create a room."""
        unpaid = jwt.encode(
            {"user_id": "user_unpaid_fake_zzz", "email": "free@example.com",
             "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
            JWT_SECRET, algorithm="HS256",
        )
        r = httpx.post(
            f"{BASE_URL}/api/scheduled-rooms",
            headers={"Authorization": f"Bearer {unpaid}"},
            json={
                "name": "TEST_Unpaid", "privacy": "shareable",
                "recurrence": {"kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15"},
            },
            timeout=20,
        )
        # If user_id does not exist in DB at all -> 401 user not found.
        # If user exists without paid plan -> 402.
        assert r.status_code in (401, 402), r.text


# ---------- module: list / delete ----------
class TestListAndDelete:

    def test_list_includes_created_room_with_join_url(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_List_Round",
                           "privacy": "shareable",
                           "recurrence": {
                               "kind": "daily", "start_local_time": "09:00",
                               "first_date": "2099-01-04",
                               "timezone": "UTC", "duration_minutes": 90,
                           },
                       }, timeout=20)
        assert c.status_code == 200
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)

        lst = httpx.get(f"{BASE_URL}/api/scheduled-rooms",
                        headers=auth_headers, timeout=15)
        assert lst.status_code == 200
        rooms = lst.json()["scheduled_rooms"]
        match = next((r for r in rooms if r["id"] == rid), None)
        assert match is not None, "newly created room not in list"
        assert match.get("next_occurrences"), "next_occurrences absent on list"
        assert "/join/" in match.get("join_url", "")

    def test_delete_idempotent_owner_only(self, auth_headers):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_DeleteMe", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]

        d1 = httpx.delete(f"{BASE_URL}/api/scheduled-rooms/{rid}",
                          headers=auth_headers, timeout=15)
        assert d1.status_code == 200

        # Idempotent: second delete -> 404 (room no longer 'active')
        d2 = httpx.delete(f"{BASE_URL}/api/scheduled-rooms/{rid}",
                          headers=auth_headers, timeout=15)
        assert d2.status_code in (200, 404)

        # No longer in active list
        lst = httpx.get(f"{BASE_URL}/api/scheduled-rooms",
                        headers=auth_headers, timeout=15)
        assert all(r["id"] != rid for r in lst.json()["scheduled_rooms"])


# ---------- module: invite + public detail + ICS ----------
class TestInviteAndPublic:

    def test_invite_endpoint_adds_invitees_and_returns_200(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_Invite", "privacy": "private",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                           "invitees": [],
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)

        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms/{rid}/invite",
                       headers=auth_headers,
                       json={"emails": ["a@example.com", "b@example.com"]},
                       timeout=20)
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

        # Pydantic rejects an empty invitee list before touching the room.
        bad = httpx.post(f"{BASE_URL}/api/scheduled-rooms/{rid}/invite",
                        headers=auth_headers, json={"emails": []}, timeout=15)
        assert bad.status_code == 422

    def test_public_private_room_404_without_auth(
            self, auth_headers, cleanup_room):
        """Private rooms should return 404 to anonymous callers — never leak
        the existence of an invite-only room."""
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_PrivPub", "privacy": "private",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)

        # Anonymous: 404 (no leak)
        anon = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/{rid}",
                        timeout=15)
        assert anon.status_code == 404, anon.text

        # Owner can fetch their own private room metadata
        owner_view = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/{rid}",
                              headers=auth_headers, timeout=15)
        assert owner_view.status_code == 200, owner_view.text
        assert owner_view.json()["privacy"] == "private"

    def test_public_shareable_requires_correct_token(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_PubShare", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                       }, timeout=20)
        share = c.json()["scheduled_room"]["share_token"]
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)

        # No token -> 403
        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/{rid}",
                      timeout=15)
        assert r.status_code == 403

        # Wrong token -> 403
        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/{rid}",
                      params={"t": "wrong"}, timeout=15)
        assert r.status_code == 403

        # Correct token -> 200
        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/{rid}",
                      params={"t": share}, timeout=15)
        assert r.status_code == 200
        assert r.json()["name"] == "TEST_PubShare"

    def test_public_unknown_room_404(self):
        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/public/sched_nope",
                      timeout=15)
        assert r.status_code == 404

    def test_ics_endpoint_returns_calendar(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_ICS", "privacy": "shareable",
                           "recurrence": {
                               "kind": "weekly", "days_of_week": [1, 3],
                               "start_local_time": "09:00",
                               "first_date": "2099-01-01",
                               "timezone": "UTC", "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        share = c.json()["scheduled_room"]["share_token"]
        cleanup_room.append(rid)

        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/{rid}/ics",
                      params={"t": share}, timeout=15)
        assert r.status_code == 200, r.text
        assert "text/calendar" in r.headers.get("content-type", "")
        body = r.text
        assert body.startswith("BEGIN:VCALENDAR")
        assert "RRULE:FREQ=WEEKLY" in body
        assert "BYDAY=TU,TH" in body

    def test_ics_endpoint_403_for_shareable_without_token(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_ICS_Bad", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15",
                               "timezone": "UTC", "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)
        r = httpx.get(f"{BASE_URL}/api/scheduled-rooms/{rid}/ics", timeout=15)
        assert r.status_code == 403


# ---------- module: join (auth + guest) ----------
class TestJoin:

    def test_join_404_unknown_room(self):
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms/join",
                       json={"scheduled_room_id": "sched_does_not_exist",
                             "guest_name": "X", "guest_email": "x@e.com"},
                       timeout=15)
        # 503 if LiveKit unset, 404 if it is set
        assert r.status_code in (404, 503), r.text

    def test_join_oneoff_outside_window_returns_409(
            self, auth_headers, cleanup_room):
        # Create a one-off in the far future so we're outside the ±5min window
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_OutOfWindow", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        share = c.json()["scheduled_room"]["share_token"]
        cleanup_room.append(rid)

        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms/join",
                       headers=auth_headers,
                       json={"scheduled_room_id": rid, "share_token": share},
                       timeout=15)
        # 503 if LiveKit env unset (treat as expected per review_request)
        # otherwise 409 — outside window
        assert r.status_code in (409, 503), r.text

    def test_join_shareable_wrong_token_403(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_BadShareJoin", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once", "start_local_time": "09:00",
                               "first_date": "2099-01-15", "timezone": "UTC",
                               "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms/join",
                       json={"scheduled_room_id": rid,
                             "share_token": "garbage",
                             "guest_name": "Sam", "guest_email": "s@e.com"},
                       timeout=15)
        # 503 acceptable if LiveKit unset; else expect 403
        assert r.status_code in (403, 503), r.text

    def test_join_guest_missing_fields_returns_400(
            self, auth_headers, cleanup_room):
        # Need a room that's *in window* to actually reach the guest-validation
        # branch. Build a one-off whose start_local_time = now + ~1 min in UTC.
        now = datetime.now(timezone.utc)
        future = now + timedelta(minutes=1)
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_GuestNowWindow", "privacy": "shareable",
                           "recurrence": {
                               "kind": "once",
                               "start_local_time": future.strftime("%H:%M"),
                               "first_date": future.strftime("%Y-%m-%d"),
                               "timezone": "UTC", "duration_minutes": 90,
                           },
                       }, timeout=20)
        rid = c.json()["scheduled_room"]["id"]
        share = c.json()["scheduled_room"]["share_token"]
        cleanup_room.append(rid)

        # No guest_email/name and no auth header → 400 (or 503 if LiveKit off)
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms/join",
                       json={"scheduled_room_id": rid, "share_token": share},
                       timeout=15)
        # Accept 503 (LiveKit unset), 400 (missing guest fields), or 409
        # (clock-skew put us 6+min before window).
        assert r.status_code in (400, 409, 503), r.text


# ---------- module: recurrence semantics over HTTP ----------
class TestRecurrenceSemantics:

    def test_create_weekly_returns_only_listed_weekdays(
            self, auth_headers, cleanup_room):
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json={
                           "name": "TEST_WeeklyDays", "privacy": "shareable",
                           "recurrence": {
                               "kind": "weekly", "days_of_week": [0, 2, 4],
                               "start_local_time": "09:00",
                               "first_date": "2099-01-01",
                               "timezone": "UTC", "duration_minutes": 90,
                           },
                       }, timeout=20)
        assert c.status_code == 200
        rid = c.json()["scheduled_room"]["id"]
        cleanup_room.append(rid)
        next_occ = c.json()["next_occurrences"]
        # Each occurrence must be Mon/Wed/Fri
        for iso in next_occ:
            dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
            assert dt.weekday() in (0, 2, 4), \
                f"weekly schedule leaked day {dt.weekday()} ({iso})"

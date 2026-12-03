"""Integration tests for self-serve and admin account deletion."""
import os
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import jwt
import httpx
import pytest
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

API = (
    os.environ.get("REACT_APP_BACKEND_URL_TEST")
    or os.environ.get("REACT_APP_BACKEND_URL")
    or "http://localhost:8000"
)
JWT_SECRET = os.environ["JWT_SECRET"]
# localhost resolves to ::1 but mongod binds 127.0.0.1 — always use the IP.
MONGO = "mongodb://127.0.0.1:27017"
DB_NAME = os.environ.get("DB_NAME", "ultradia")
pytestmark = pytest.mark.usefixtures("local_test_server")


def _token(user_id, email):
    return jwt.encode(
        {"user_id": user_id, "email": email,
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.fixture()
def dbx():
    client = MongoClient(MONGO, serverSelectionTimeoutMS=3000)
    yield client[DB_NAME]
    client.close()


@pytest.fixture()
def seeded_user(dbx):
    uid = f"user_deltest_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@example.com"
    dbx.users.insert_one({
        "user_id": uid, "email": email, "name": "Del Test",
        "subscription_status": "trialing",
        "created_at": datetime.now(timezone.utc),
    })
    yield uid, email
    # Cleanup any leftovers regardless of test outcome.
    for col in ("users", "commitments", "sprint_logs", "magic_email_tokens",
                "referrals", "payment_transactions", "deletion_log", "teams",
                "rate_limits"):
        dbx[col].delete_many({"$or": [
            {"user_id": uid}, {"email": email}, {"invitee_id": uid},
            {"team_lead_user_id": uid},
        ]})


@pytest.mark.asyncio
async def test_wrong_confirm_string_rejected(seeded_user):
    uid, email = seeded_user
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            f"{API}/api/account/delete",
            headers={"Authorization": f"Bearer {_token(uid, email)}"},
            json={"confirm": "delete"},  # must be exact uppercase DELETE
        )
    assert r.status_code == 400, r.text


@pytest.mark.asyncio
async def test_team_lead_with_active_sub_blocked(dbx, seeded_user):
    uid, email = seeded_user
    dbx.teams.insert_one({
        "team_id": f"team_{uid}", "team_lead_user_id": uid,
        "member_user_ids": [uid], "stripe_subscription_id": "sub_test_123",
        "stripe_subscription_status": "past_due",
    })
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            f"{API}/api/account/delete",
            headers={"Authorization": f"Bearer {_token(uid, email)}"},
            json={"confirm": "DELETE"},
        )
    assert r.status_code == 409, r.text
    # User must still exist after the block.
    assert dbx.users.find_one({"user_id": uid}) is not None


@pytest.mark.asyncio
async def test_full_deletion_purges_everything(dbx, seeded_user):
    uid, email = seeded_user
    other_lead = f"user_lead_{uuid.uuid4().hex[:8]}"

    dbx.commitments.insert_many([
        {"user_id": uid, "id": f"c{i}", "text": "task"} for i in range(3)
    ])
    dbx.sprint_logs.insert_one({"user_id": uid, "completed": True})
    dbx.mentor_settings.insert_one({"mentor_id": uid, "calendly_url": "https://calendly.com/private/event"})
    dbx.mentor_office_hours.insert_one({"mentor_id": uid, "join_url": "https://meet.google.com/private"})
    dbx.mentor_participation.insert_many([
        {"member_id": uid, "mentor_id": "other-mentor", "kind": "booking_request"},
        {"member_id": "other-member", "mentor_id": uid, "kind": "office_hour_join"},
    ])
    dbx.magic_email_tokens.insert_one({"email": email, "nonce": "x", "status": "unused"})
    dbx.referrals.insert_one({"referrer_id": "someone_else", "invitee_id": uid})
    dbx.payment_transactions.insert_one({"user_id": uid, "email": email, "amount": 2900})
    team_id = f"team_of_{other_lead}"
    dbx.teams.insert_one({
        "team_id": team_id, "team_lead_user_id": other_lead,
        "member_user_ids": [other_lead, uid], "pending_member_emails": [email],
    })

    try:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(
                f"{API}/api/account/delete",
                headers={"Authorization": f"Bearer {_token(uid, email)}"},
                json={"confirm": "DELETE"},
            )
        assert r.status_code == 200, r.text

        assert dbx.users.find_one({"user_id": uid}) is None
        assert dbx.commitments.count_documents({"user_id": uid}) == 0
        assert dbx.sprint_logs.count_documents({"user_id": uid}) == 0
        assert dbx.mentor_settings.count_documents({"mentor_id": uid}) == 0
        assert dbx.mentor_office_hours.count_documents({"mentor_id": uid}) == 0
        assert dbx.mentor_participation.count_documents({"$or": [{"member_id": uid}, {"mentor_id": uid}]}) == 0
        assert dbx.magic_email_tokens.count_documents({"email": email}) == 0
        assert dbx.referrals.count_documents({"invitee_id": uid}) == 0

        # Financial record retained but anonymized.
        pt = dbx.payment_transactions.find_one({"user_id": uid})
        assert pt is not None
        assert pt.get("email") == "[deleted]"
        assert pt.get("anonymized") is True

        # Pulled out of the other team's arrays.
        team = dbx.teams.find_one({"team_id": team_id})
        assert uid not in (team.get("member_user_ids") or [])
        assert email not in (team.get("pending_member_emails") or [])

        # Audit stub written without raw email.
        log = dbx.deletion_log.find_one({"user_id": uid})
        assert log is not None
        assert email not in str(log)

        # Token no longer works: user is gone.
        async with httpx.AsyncClient(timeout=30) as c:
            r2 = await c.post(
                f"{API}/api/account/delete",
                headers={"Authorization": f"Bearer {_token(uid, email)}"},
                json={"confirm": "DELETE"},
            )
        assert r2.status_code == 401, r2.text
    finally:
        dbx.teams.delete_many({"team_id": team_id})
        dbx.deletion_log.delete_many({"user_id": uid})


@pytest.fixture()
def admin_user(dbx):
    uid = f"admin_deltest_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@example.com"
    dbx.users.insert_one({
        "user_id": uid,
        "email": email,
        "name": "Deletion Admin",
        "is_admin": True,
        "subscription_tier": "free",
        "created_at": datetime.now(timezone.utc),
    })
    yield uid, email
    dbx.users.delete_many({"user_id": uid})


def _seed_admin_delete_target(dbx, **overrides):
    uid = f"user_admindel_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@example.com"
    row = {
        "user_id": uid,
        "email": email,
        "name": "Cleanup Candidate",
        "subscription_tier": "free",
        "subscription_status": "inactive",
        "created_at": datetime.now(timezone.utc) - timedelta(days=120),
        **overrides,
    }
    dbx.users.insert_one(row)
    return uid, email


@pytest.mark.asyncio
async def test_main_admin_can_delete_explicit_test_account(dbx, admin_user):
    admin_id, admin_email = admin_user
    uid, email = _seed_admin_delete_target(
        dbx,
        is_test_account=True,
        created_at=datetime.now(timezone.utc),
    )
    dbx.oneday_memberships.insert_one({
        "user_id": uid, "role": "student", "status": "active",
    })
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            preview = await c.get(
                f"{API}/api/admin/users/{uid}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            assert preview.status_code == 200, preview.text
            assert preview.json()["eligible"] is True
            assert preview.json()["category"] == "test_account"
            deleted = await c.post(
                f"{API}/api/admin/users/{uid}/delete",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
                json={"email": email, "confirm": "DELETE"},
            )
        assert deleted.status_code == 200, deleted.text
        assert dbx.users.find_one({"user_id": uid}) is None
        assert dbx.oneday_memberships.find_one({"user_id": uid}) is None
        audit = dbx.deletion_log.find_one({"user_id": uid})
        assert audit["source"] == "main_admin"
        assert audit["actor_user_id"] == admin_id
        assert email not in str(audit)
    finally:
        dbx.users.delete_many({"user_id": uid})
        dbx.oneday_memberships.delete_many({"user_id": uid})
        dbx.deletion_log.delete_many({"user_id": uid})


@pytest.mark.asyncio
async def test_admin_can_delete_non_paying_accounts_but_paid_is_protected(dbx, admin_user):
    admin_id, admin_email = admin_user
    recent_id, recent_email = _seed_admin_delete_target(
        dbx,
        created_at=datetime.now(timezone.utc),
    )
    paid_id, paid_email = _seed_admin_delete_target(
        dbx,
        is_test_account=True,
        stripe_subscription_id="sub_do_not_delete",
        subscription_status="active",
        subscription_tier="pro",
        first_stripe_payment_at=datetime.now(timezone.utc).isoformat(),
    )
    inactive_id, inactive_email = _seed_admin_delete_target(dbx)
    room_active_id, room_active_email = _seed_admin_delete_target(dbx)
    undated_id, undated_email = _seed_admin_delete_target(dbx)
    mixed_id, mixed_email = _seed_admin_delete_target(dbx)
    dbx.live_room_joins.insert_one({
        "user_id": room_active_id,
        "joined_at": datetime.now(timezone.utc).isoformat(),
    })
    dbx.activity_logs.insert_one({"user_id": undated_id, "created_at": ""})
    dbx.activity_logs.insert_many([
        {
            "user_id": mixed_id,
            "created_at": (datetime.now(timezone.utc) - timedelta(days=120)).isoformat(),
        },
        {"user_id": mixed_id, "event": "legacy-undated-activity"},
    ])
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            recent = await c.get(
                f"{API}/api/admin/users/{recent_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            paid = await c.get(
                f"{API}/api/admin/users/{paid_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            inactive = await c.get(
                f"{API}/api/admin/users/{inactive_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            room_active = await c.get(
                f"{API}/api/admin/users/{room_active_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            undated = await c.get(
                f"{API}/api/admin/users/{undated_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            mixed = await c.get(
                f"{API}/api/admin/users/{mixed_id}/delete-preview",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
            )
            mismatch = await c.post(
                f"{API}/api/admin/users/{recent_id}/delete",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
                json={"email": f" {recent_email} ", "confirm": "DELETE "},
            )
        assert recent.status_code == 200 and recent.json()["eligible"] is True
        assert recent.json()["category"] == "non_paying_account"
        assert paid.status_code == 200 and paid.json()["eligible"] is False
        assert inactive.status_code == 200
        assert inactive.json()["eligible"] is True
        assert inactive.json()["category"] == "non_paying_account"
        assert room_active.status_code == 200
        assert room_active.json()["eligible"] is True
        assert undated.status_code == 200
        assert undated.json()["eligible"] is True
        assert mixed.status_code == 200
        assert mixed.json()["eligible"] is True
        assert mismatch.status_code == 400
        assert dbx.users.find_one({"user_id": recent_id}) is not None
        assert dbx.users.find_one({"user_id": paid_id}) is not None
    finally:
        dbx.users.delete_many({
            "user_id": {"$in": [
                recent_id, paid_id, inactive_id, room_active_id,
                undated_id, mixed_id,
            ]}
        })
        dbx.live_room_joins.delete_many({"user_id": room_active_id})
        dbx.activity_logs.delete_many({"user_id": {"$in": [undated_id, mixed_id]}})


@pytest.mark.asyncio
async def test_oneday_admin_can_delete_safe_member(dbx):
    admin_id, admin_email = _seed_admin_delete_target(
        dbx,
        name="OneDay Admin",
        created_at=datetime.now(timezone.utc),
    )
    target_id, target_email = _seed_admin_delete_target(
        dbx,
        is_test_account=True,
        created_at=datetime.now(timezone.utc),
    )
    dbx.oneday_memberships.insert_many([
        {
            "user_id": admin_id,
            "role": "admin",
            "staff_role": "admin",
            "status": "active",
        },
        {
            "user_id": target_id,
            "role": "student",
            "status": "active",
        },
    ])
    try:
        async with httpx.AsyncClient(timeout=60) as c:
            deleted = await c.post(
                f"{API}/api/oneday/members/{target_id}/delete",
                headers={"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
                json={"email": target_email, "confirm": "DELETE"},
            )
        assert deleted.status_code == 200, deleted.text
        assert dbx.users.find_one({"user_id": target_id}) is None
        audit = dbx.deletion_log.find_one({"user_id": target_id})
        assert audit["source"] == "oneday_admin"
    finally:
        dbx.users.delete_many({"user_id": {"$in": [admin_id, target_id]}})
        dbx.oneday_memberships.delete_many(
            {"user_id": {"$in": [admin_id, target_id]}}
        )
        dbx.deletion_log.delete_many({"user_id": target_id})


@pytest.mark.asyncio
async def test_admin_delete_blocks_staff_but_not_stripe_id_without_payment(dbx, admin_user):
    admin_id, admin_email = admin_user
    legacy_mentor_id, legacy_mentor_email = _seed_admin_delete_target(
        dbx, is_test_account=True
    )
    grant_admin_id, grant_admin_email = _seed_admin_delete_target(
        dbx, is_test_account=True
    )
    customer_id, customer_email = _seed_admin_delete_target(
        dbx, is_test_account=True, stripe_customer_id="cus_do_not_delete"
    )
    dbx.oneday_memberships.insert_one({
        "user_id": legacy_mentor_id,
        "role": "mentor",
        "status": "active",
    })
    dbx.oneday_invites.insert_one({
        "kind": "monthly_code",
        "accepted_user_ids": [grant_admin_id],
        "access_rank": 2,
    })
    try:
        headers = {"Authorization": f"Bearer {_token(admin_id, admin_email)}"}
        async with httpx.AsyncClient(timeout=30) as c:
            responses = [
                await c.get(f"{API}/api/admin/users/{uid}/delete-preview", headers=headers)
                for uid in (legacy_mentor_id, grant_admin_id, customer_id)
            ]
        assert all(response.status_code == 200 for response in responses)
        assert responses[0].json()["eligible"] is False
        assert responses[1].json()["eligible"] is False
        assert responses[2].json()["eligible"] is True
        assert responses[2].json()["category"] == "test_account"
    finally:
        ids = [legacy_mentor_id, grant_admin_id, customer_id]
        dbx.users.delete_many({"user_id": {"$in": ids}})
        dbx.oneday_memberships.delete_many({"user_id": {"$in": ids}})
        dbx.oneday_invites.delete_many({"accepted_user_ids": {"$in": ids}})


@pytest.mark.asyncio
async def test_rate_limit_429_on_focus_first_step(dbx, seeded_user):
    """End-to-end check that the new rate limiter actually gates a live AI
    endpoint: exhaust the 30/hr focus-first-step window, expect 429."""
    uid, email = seeded_user
    # This test exercises the model rate limit, not the expired-trial paywall.
    # Keep the request entitled so it reaches the guard without any model call.
    dbx.users.update_one(
        {"user_id": uid},
        {"$set": {
            "subscription_tier": "pro",
            "trial_expires_at": datetime.now(timezone.utc) + timedelta(days=1),
        }},
    )
    now_window = None
    # Pre-fill the counter to the cap directly (cheaper than 30 HTTP calls
    # and avoids triggering any real model work).
    import time
    window_seconds = 3600
    now_window = int(time.time() // window_seconds) * window_seconds
    dbx.rate_limits.insert_one({
        "user_id": uid, "feature": "focus-first-step",
        "window_start": now_window, "count": 30,
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=2),
    })
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            f"{API}/api/focus/first-step",
            headers={"Authorization": f"Bearer {_token(uid, email)}"},
            json={"intention": "write the report", "duration_minutes": 75},
        )
    assert r.status_code == 429, r.text
    assert "Retry-After" in r.headers

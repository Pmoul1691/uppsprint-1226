"""Authorization and lifecycle checks for reusable OneDay mentor invitations."""
import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def _token(user_id: str, email: str) -> str:
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET,
        algorithm="HS256",
    )


@pytest.fixture
def invite_users(db):
    nonce = uuid.uuid4().hex[:8]
    admin_id = f"TEST_oneday_link_admin_{nonce}"
    mentor_id = f"TEST_oneday_link_mentor_{nonce}"
    inactive_id = f"TEST_oneday_link_inactive_{nonce}"
    admin_email = f"{admin_id}@example.com"
    mentor_email = f"{mentor_id}@example.com"
    inactive_email = f"{inactive_id}@example.com"
    users = [
        {"user_id": admin_id, "email": admin_email, "name": "Invite Admin", "is_admin": True},
        {
            "user_id": mentor_id,
            "email": mentor_email,
            "name": "New Mentor",
            "stripe_subscription_id": "sub_keep_me",
            "subscription_status": "canceled",
            "subscription_tier": "pro",
        },
        {
            "user_id": inactive_id,
            "email": inactive_email,
            "name": "Inactive Mentor",
            "oneday_cohort_member": True,
            "oneday_role": "admin",
        },
    ]
    db.users.insert_many(users)
    db.oneday_memberships.insert_one({
        "user_id": inactive_id,
        "role": "admin",
        "staff_role": "mentor",
        "status": "inactive",
        "joined_at": datetime.now(timezone.utc).isoformat(),
    })
    yield {
        "admin": {"Authorization": f"Bearer {_token(admin_id, admin_email)}"},
        "mentor": {"Authorization": f"Bearer {_token(mentor_id, mentor_email)}"},
        "inactive": {"Authorization": f"Bearer {_token(inactive_id, inactive_email)}"},
        "mentor_id": mentor_id,
        "inactive_id": inactive_id,
    }
    ids = [admin_id, mentor_id, inactive_id]
    db.users.delete_many({"user_id": {"$in": ids}})
    db.oneday_memberships.delete_many({"user_id": {"$in": ids}})
    db.oneday_invites.delete_many({"created_by": admin_id})


def test_reusable_mentor_invite_requires_sign_in_and_preserves_billing(db, invite_users):
    created = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites",
        headers=invite_users["admin"],
        json={"expires_days": 30, "max_uses": 2},
        timeout=20,
    )
    assert created.status_code == 200, created.text
    payload = created.json()
    assert payload["url"].startswith("https://oneday.upsprint.io/mentor/")
    raw_token = payload["url"].rsplit("/", 1)[-1]

    stored = db.oneday_invites.find_one({"invite_id": payload["invite_id"]}, {"_id": 0})
    assert stored["token_hash"] == hashlib.sha256(raw_token.encode()).hexdigest()
    assert raw_token not in str(stored)

    public = requests.get(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}", timeout=20
    )
    assert public.status_code == 200
    assert public.json()["valid"] is True
    assert "accepted_user_ids" not in public.text

    anonymous = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}/accept", timeout=20
    )
    assert anonymous.status_code == 401

    accepted = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}/accept",
        headers=invite_users["mentor"],
        timeout=20,
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["staff_role"] == "mentor"
    membership = db.oneday_memberships.find_one(
        {"user_id": invite_users["mentor_id"]}, {"_id": 0}
    )
    assert membership["role"] == "admin"
    assert membership["staff_role"] == "mentor"
    paid_user = db.users.find_one({"user_id": invite_users["mentor_id"]}, {"_id": 0})
    assert paid_user["stripe_subscription_id"] == "sub_keep_me"
    assert paid_user["subscription_status"] == "canceled"
    auth_me = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=invite_users["mentor"],
        timeout=20,
    )
    assert auth_me.status_code == 200, auth_me.text
    assert auth_me.json()["oneday_cohort_member"] is True
    assert auth_me.json()["oneday_staff_role"] == "mentor"
    assert auth_me.json()["oneday_is_mentor"] is True
    assert auth_me.json()["oneday_is_admin"] is False
    assert auth_me.json()["requires_checkout"] is False

    replay = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}/accept",
        headers=invite_users["mentor"],
        timeout=20,
    )
    assert replay.status_code == 200
    assert replay.json()["already_accepted"] is True
    fresh_invite = db.oneday_invites.find_one({"invite_id": payload["invite_id"]})
    assert fresh_invite["remaining_uses"] == 1


def test_inactive_member_cannot_reactivate_and_revocation_closes_link(db, invite_users):
    created = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites",
        headers=invite_users["admin"],
        json={"expires_days": 30, "max_uses": 5},
        timeout=20,
    )
    assert created.status_code == 200
    payload = created.json()
    raw_token = payload["url"].rsplit("/", 1)[-1]

    inactive = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}/accept",
        headers=invite_users["inactive"],
        timeout=20,
    )
    assert inactive.status_code == 403
    membership = db.oneday_memberships.find_one({"user_id": invite_users["inactive_id"]})
    assert membership["status"] == "inactive"

    revoked = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{payload['invite_id']}/revoke",
        headers=invite_users["admin"],
        timeout=20,
    )
    assert revoked.status_code == 200
    status = requests.get(
        f"{BASE_URL}/api/oneday/mentor-invites/{raw_token}", timeout=20
    )
    assert status.status_code == 200
    assert status.json()["valid"] is False


def test_expired_or_exhausted_invite_is_unavailable(db, invite_users):
    token = "expired-" + uuid.uuid4().hex
    db.oneday_invites.insert_one({
        "invite_id": "TEST_" + uuid.uuid4().hex,
        "token_hash": hashlib.sha256(token.encode()).hexdigest(),
        "status": "active",
        "kind": "mentor",
        "remaining_uses": 1,
        "max_uses": 1,
        "accepted_user_ids": [],
        "created_by": next(iter(db.users.find({"is_admin": True})))["user_id"],
        "created_at": (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
        "expires_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),
    })
    response = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{token}/accept",
        headers=invite_users["mentor"],
        timeout=20,
    )
    assert response.status_code == 410
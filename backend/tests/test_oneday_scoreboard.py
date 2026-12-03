"""Privacy and authorization checks for the OneDay community scoreboard."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def _token(user_id, email):
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET,
        algorithm="HS256",
    )


@pytest.fixture
def oneday_members(db):
    nonce = uuid.uuid4().hex[:8]
    now = datetime.now(timezone.utc).isoformat()
    student_id = f"TEST_oneday_student_{nonce}"
    admin_id = f"TEST_oneday_admin_{nonce}"
    outsider_id = f"TEST_oneday_outsider_{nonce}"
    inactive_id = f"TEST_oneday_inactive_{nonce}"
    users = [
        {"user_id": student_id, "email": f"{student_id}@example.com", "name": "Test Student",
         "oneday_cohort_member": True, "oneday_role": "student"},
        {"user_id": admin_id, "email": f"{admin_id}@example.com", "name": "Test Faculty",
         "oneday_cohort_member": True, "oneday_role": "admin"},
        {"user_id": outsider_id, "email": f"{outsider_id}@example.com", "name": "Not OneDay"},
        {"user_id": inactive_id, "email": f"{inactive_id}@example.com", "name": "Inactive Admin",
         "oneday_cohort_member": True, "oneday_role": "admin",
         "promo_code_redeemed": "ONEDAY"},
    ]
    db.users.insert_many(users)
    db.oneday_memberships.insert_many([
        {"user_id": student_id, "role": "student", "status": "active", "joined_at": now},
        {"user_id": admin_id, "role": "admin", "staff_role": "faculty", "status": "active", "joined_at": now},
        {"user_id": inactive_id, "role": "admin", "staff_role": "staff", "status": "inactive", "joined_at": now},
    ])
    db.sprint_logs.insert_many([
        {"user_id": student_id, "completed": True, "completed_at": now, "duration_minutes": 50},
        {"user_id": outsider_id, "completed": True, "completed_at": now, "duration_minutes": 500},
        {"user_id": student_id, "completed": True, "completed_at": "2025-01-01T00:00:00+00:00",
         "date": datetime.now(timezone.utc).date().isoformat(), "duration_minutes": 700},
    ])
    db.commitments.insert_one({
        "user_id": student_id, "completed": True, "completed_at": now,
        "title": "TEST commitment",
    })
    db.live_room_joins.insert_one({
        "user_id": student_id, "room_key": "oneday-lounge", "joined_at": now,
    })
    yield {
        "student": {"Authorization": f"Bearer {_token(student_id, users[0]['email'])}"},
        "admin": {"Authorization": f"Bearer {_token(admin_id, users[1]['email'])}"},
        "outsider": {"Authorization": f"Bearer {_token(outsider_id, users[2]['email'])}"},
        "inactive": {"Authorization": f"Bearer {_token(inactive_id, users[3]['email'])}"},
    }
    ids = [student_id, admin_id, outsider_id, inactive_id]
    db.users.delete_many({"user_id": {"$in": ids}})
    db.oneday_memberships.delete_many({"user_id": {"$in": ids}})
    db.sprint_logs.delete_many({"user_id": {"$in": ids}})
    db.commitments.delete_many({"user_id": {"$in": ids}})
    db.live_room_joins.delete_many({"user_id": {"$in": ids}})


def test_student_receives_aggregate_without_names(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/scoreboard?days=7",
        headers=oneday_members["student"],
        timeout=20,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["viewer"]["role"] == "student"
    assert data["viewer"]["is_admin"] is False
    assert data["community"]["sprints"] == 1
    assert data["community"]["focus_minutes"] == 50
    assert data["community"]["commitments_completed"] == 1
    assert "students" not in data or isinstance(data["students"], int)
    assert "Test Student" not in response.text
    assert "@example.com" not in response.text


def test_student_cannot_access_named_ranking(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/admin/scoreboard?days=7",
        headers=oneday_members["student"],
        timeout=20,
    )
    assert response.status_code == 403


def test_oneday_admin_receives_named_student_ranking(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/admin/scoreboard?days=7",
        headers=oneday_members["admin"],
        timeout=20,
    )
    assert response.status_code == 200, response.text
    students = response.json()["students"]
    test_student = next(row for row in students if row["name"] == "Test Student")
    assert test_student["rank"] >= 1
    assert test_student["sprints"] == 1
    assert test_student["focus_minutes"] == 50
    assert "email" not in test_student
    auth_me = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=oneday_members["admin"],
        timeout=20,
    )
    assert auth_me.status_code == 200, auth_me.text
    assert auth_me.json()["oneday_is_admin"] is True
    assert auth_me.json()["oneday_is_mentor"] is False


def test_nonmember_cannot_access_aggregate(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/scoreboard",
        headers=oneday_members["outsider"],
        timeout=20,
    )
    assert response.status_code == 403


def test_inactive_canonical_membership_cannot_fall_back_to_legacy_admin(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/admin/scoreboard",
        headers=oneday_members["inactive"],
        timeout=20,
    )
    assert response.status_code == 403

    auth_me = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=oneday_members["inactive"],
        timeout=20,
    )
    assert auth_me.status_code == 200, auth_me.text
    assert auth_me.json()["oneday_cohort_member"] is False
    assert auth_me.json()["oneday_role"] is None
    assert auth_me.json()["oneday_staff_role"] is None
    assert auth_me.json()["oneday_is_mentor"] is False
    assert auth_me.json()["oneday_is_admin"] is False

    profile = requests.get(
        f"{BASE_URL}/api/profile/me",
        headers=oneday_members["inactive"],
        timeout=20,
    )
    assert profile.status_code == 200, profile.text
    assert profile.json()["oneday_cohort_member"] is False
    assert profile.json()["oneday_role"] is None

    redeem = requests.post(
        f"{BASE_URL}/api/promo/redeem",
        headers=oneday_members["inactive"],
        json={"code": "ONEDAY"},
        timeout=20,
    )
    # Signup-code redemption is retired for everyone, including inactive staff.
    assert redeem.status_code == 410
    after = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=oneday_members["inactive"],
        timeout=20,
    )
    assert after.status_code == 200, after.text
    assert after.json()["oneday_cohort_member"] is False


def test_period_is_restricted(oneday_members):
    response = requests.get(
        f"{BASE_URL}/api/oneday/scoreboard?days=365",
        headers=oneday_members["student"],
        timeout=20,
    )
    assert response.status_code == 422
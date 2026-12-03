"""Least-privilege checks for OneDay staff workflows."""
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
        {"user_id": user_id, "email": email,
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET,
        algorithm="HS256",
    )


@pytest.fixture
def staff_users(db):
    nonce = uuid.uuid4().hex[:8]
    ids = {
        "student": f"TEST_staff_student_{nonce}",
        "other_student": f"TEST_staff_other_student_{nonce}",
        "mentor": f"TEST_staff_mentor_{nonce}",
        "legacy_mentor": f"TEST_staff_legacy_mentor_{nonce}",
        "admin": f"TEST_staff_admin_{nonce}",
        "outsider": f"TEST_staff_outsider_{nonce}",
    }
    users = [
        {"user_id": user_id, "email": f"{user_id}@example.com", "name": key.title()}
        for key, user_id in ids.items()
    ]
    db.users.insert_many(users)
    now = datetime.now(timezone.utc).isoformat()
    db.oneday_memberships.insert_many([
        {"user_id": ids["student"], "role": "student", "status": "active"},
        {"user_id": ids["other_student"], "role": "student", "status": "active"},
        {"user_id": ids["mentor"], "role": "admin", "staff_role": "mentor", "status": "active"},
        {"user_id": ids["legacy_mentor"], "role": "mentor", "status": "active"},
        {"user_id": ids["admin"], "role": "admin", "staff_role": "faculty", "status": "active"},
    ])
    cohort_id = f"TEST_staff_cohort_{nonce}"
    db.oneday_cohorts.insert_one({
        "cohort_id": cohort_id, "name": "Test cohort", "status": "active",
        "created_at": now, "updated_at": now,
    })
    db.oneday_cohort_memberships.insert_many([
        {"cohort_id": cohort_id, "user_id": ids["student"], "role": "student", "status": "active"},
        {"cohort_id": cohort_id, "user_id": ids["mentor"], "role": "mentor", "status": "active"},
    ])
    auth = {
        key: {"Authorization": f"Bearer {_token(user_id, f'{user_id}@example.com')}"}
        for key, user_id in ids.items()
    }
    yield {**auth, "ids": ids, "cohort_id": cohort_id}
    all_ids = list(ids.values())
    db.users.delete_many({"user_id": {"$in": all_ids}})
    db.oneday_memberships.delete_many({"user_id": {"$in": all_ids}})
    db.oneday_cohort_memberships.delete_many({"cohort_id": cohort_id})
    db.oneday_cohorts.delete_one({"cohort_id": cohort_id})
    db.oneday_mentor_assignments.delete_many({"cohort_id": cohort_id})
    db.oneday_help_requests.delete_many({"student_id": {"$in": all_ids}})


def _url(path: str) -> str:
    return f"{BASE_URL}/api/oneday{path}"


def test_student_owns_and_can_only_close_help_request(db, staff_users):
    created = requests.post(_url("/help-requests"), headers=staff_users["student"],
                            json={"message": "Need help"}, timeout=20)
    assert created.status_code == 200, created.text
    request_id = created.json()["request_id"]
    assert "email" not in created.text and "token_hash" not in created.text

    forbidden = requests.patch(_url(f"/help-requests/{request_id}"),
                               headers=staff_users["student"],
                               json={"status": "in_progress"}, timeout=20)
    assert forbidden.status_code == 403
    closed = requests.patch(_url(f"/help-requests/{request_id}"),
                            headers=staff_users["student"],
                            json={"status": "closed"}, timeout=20)
    assert closed.status_code == 200
    assert closed.json()["status"] == "closed"
    foreign = requests.patch(_url(f"/help-requests/{request_id}"),
                             headers=staff_users["other_student"],
                             json={"status": "closed"}, timeout=20)
    assert foreign.status_code == 403


def test_mentor_only_sees_assigned_students_and_requests(db, staff_users):
    ids = staff_users["ids"]
    assignment = {
        "cohort_id": staff_users["cohort_id"], "mentor_id": ids["mentor"],
        "student_id": ids["student"],
    }
    assert requests.post(_url("/assignments"), headers=staff_users["admin"],
                         json=assignment, timeout=20).status_code == 200
    for student_id in (ids["student"], ids["other_student"]):
        db.oneday_help_requests.insert_one({
            "request_id": f"TEST_help_{student_id}", "student_id": student_id,
            "message": "private", "status": "open", "updated_at": "2025-01-01",
            "token_hash": "must-not-leak",
        })
    response = requests.get(_url("/help-requests?status=all"),
                            headers=staff_users["mentor"], timeout=20)
    assert response.status_code == 200
    body = response.json()
    assert {row["student_id"] for row in body["requests"]} == {ids["student"]}
    assert "email" not in response.text and "token_hash" not in response.text
    home = requests.get(_url("/mentor/home"), headers=staff_users["mentor"], timeout=20)
    assert {row["user_id"] for row in home.json()["students"]} == {ids["student"]}


def test_unassigned_student_progress_is_forbidden(db, staff_users):
    response = requests.get(_url(f"/students/{staff_users['ids']['other_student']}/progress"),
                            headers=staff_users["mentor"], timeout=20)
    assert response.status_code == 403


def test_true_admin_manages_cohorts_rosters_and_assignments(db, staff_users):
    cohort = requests.post(_url("/cohorts"), headers=staff_users["admin"],
                           json={"name": "Managed", "description": "test"}, timeout=20)
    assert cohort.status_code == 200
    cohort_id = cohort.json()["cohort_id"]
    roster = requests.post(_url(f"/cohorts/{cohort_id}/roster"),
                           headers=staff_users["admin"],
                           json={"user_id": staff_users["ids"]["student"], "role": "student"},
                           timeout=20)
    assert roster.status_code == 200
    members = requests.get(_url("/members"), headers=staff_users["admin"], timeout=20)
    assert members.status_code == 200
    assert "email" not in members.text and "token_hash" not in members.text
    roster_view = requests.get(_url(f"/cohorts/{cohort_id}/roster"),
                               headers=staff_users["admin"], timeout=20)
    assert roster_view.status_code == 200
    assert "email" not in roster_view.text and "token_hash" not in roster_view.text
    listing = requests.get(_url("/cohorts"), headers=staff_users["admin"], timeout=20)
    assert listing.status_code == 200
    managed = next(row for row in listing.json()["cohorts"] if row["cohort_id"] == cohort_id)
    assert managed["member_count"] == 1
    assert requests.delete(_url(f"/cohorts/{cohort_id}"),
                           headers=staff_users["admin"], timeout=20).status_code == 200
    after_archive = requests.get(_url("/cohorts"), headers=staff_users["admin"], timeout=20)
    assert cohort_id not in {row["cohort_id"] for row in after_archive.json()["cohorts"]}
    db.oneday_cohort_memberships.delete_many({"cohort_id": cohort_id})


def test_legacy_direct_mentor_role_keeps_mentor_access(staff_users):
    ids = staff_users["ids"]
    cohort_id = staff_users["cohort_id"]
    roster = requests.post(
        _url(f"/cohorts/{cohort_id}/roster"),
        headers=staff_users["admin"],
        json={"user_id": ids["legacy_mentor"], "role": "mentor"},
        timeout=20,
    )
    assert roster.status_code == 200, roster.text
    assignment = requests.post(
        _url("/assignments"),
        headers=staff_users["admin"],
        json={
            "cohort_id": cohort_id,
            "mentor_id": ids["legacy_mentor"],
            "student_id": ids["student"],
        },
        timeout=20,
    )
    assert assignment.status_code == 200, assignment.text
    home = requests.get(
        _url("/mentor/home"),
        headers=staff_users["legacy_mentor"],
        timeout=20,
    )
    assert home.status_code == 200, home.text
    assert {row["user_id"] for row in home.json()["students"]} == {ids["student"]}


def test_mentor_cannot_use_admin_cohort_or_invite_endpoints(staff_users):
    for method, path, kwargs in (
        ("get", "/cohorts", {}),
        ("post", "/cohorts", {"json": {"name": "nope"}}),
        ("get", "/members", {}),
    ):
        response = getattr(requests, method)(_url(path), headers=staff_users["mentor"],
                                              timeout=20, **kwargs)
        assert response.status_code == 403
    response = requests.get(f"{BASE_URL}/api/oneday/mentor-invites",
                            headers=staff_users["mentor"], timeout=20)
    assert response.status_code == 403


def test_assignment_requires_same_active_cohort_and_roles(db, staff_users):
    ids = staff_users["ids"]
    base = {"cohort_id": staff_users["cohort_id"], "mentor_id": ids["mentor"],
            "student_id": ids["other_student"]}
    response = requests.post(_url("/assignments"), headers=staff_users["admin"],
                             json=base, timeout=20)
    assert response.status_code == 422
    db.oneday_cohort_memberships.insert_one({
        "cohort_id": staff_users["cohort_id"], "user_id": ids["other_student"],
        "role": "student", "status": "active",
    })
    assert requests.post(_url("/assignments"), headers=staff_users["admin"],
                         json=base, timeout=20).status_code == 200
    db.oneday_cohort_memberships.update_one(
        {"cohort_id": staff_users["cohort_id"], "user_id": ids["other_student"]},
        {"$set": {"status": "inactive"}},
    )
    assert requests.post(_url("/assignments"), headers=staff_users["admin"],
                         json=base, timeout=20).status_code == 422
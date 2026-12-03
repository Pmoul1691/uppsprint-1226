"""Open member enrollment must never grant staff privileges or rewrite billing."""
from concurrent.futures import ThreadPoolExecutor
import os

import pytest
import requests

from test_oneday_monthly_codes import monthly_code_users  # shared isolated users

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
pytestmark = pytest.mark.usefixtures("local_test_server")


def join(headers=None, **kwargs):
    return requests.post(f"{BASE_URL}/api/oneday/join", headers=headers, timeout=20, **kwargs)


def test_open_join_requires_authentication():
    assert join().status_code == 401


# Complimentary OneDay access must not overwrite a personal paid subscription.
@pytest.mark.parametrize("billing,expected_pro", [
    ({"subscription_tier": "free", "subscription_status": "trial_expired"}, True),
    ({"subscription_tier": "pro", "subscription_status": "active", "stripe_customer_id": "cus_existing"}, True),
])
def test_open_join_grants_membership_without_rewriting_billing(db, monthly_code_users, billing, expected_pro):
    member = monthly_code_users["outsider"]
    db.users.update_one({"user_id": member["user_id"]}, {"$set": billing})
    before = db.users.find_one({"user_id": member["user_id"]})
    response = join(member["headers"])
    assert response.status_code == 200, response.text
    assert db.users.find_one({"user_id": member["user_id"]}) == before
    record = db.oneday_memberships.find_one({"user_id": member["user_id"]})
    assert record["role"] == "student"
    assert record["staff_role"] is None
    assert record["status"] == "active"
    assert record["source"] == "oneday-open-access"
    effective = requests.get(f"{BASE_URL}/api/auth/me", headers=member["headers"], timeout=20)
    assert effective.status_code == 200, effective.text
    assert effective.json()["oneday_cohort_member"] is True
    assert effective.json()["requires_checkout"] is (not expected_pro)
    assert effective.json()["entitlements"]["pro"] is expected_pro


def test_concurrent_open_join_creates_one_membership(db, monthly_code_users):
    member = monthly_code_users["outsider"]
    with ThreadPoolExecutor(max_workers=6) as pool:
        responses = list(pool.map(lambda _: join(member["headers"]), range(6)))
    assert all(response.status_code == 200 for response in responses)
    assert db.oneday_memberships.count_documents({"user_id": member["user_id"]}) == 1


def test_join_cannot_choose_another_user_or_staff_role(db, monthly_code_users):
    member = monthly_code_users["outsider"]
    other = monthly_code_users["member"]
    response = join(member["headers"], json={"user_id": other["user_id"], "role": "admin", "staff_role": "mentor"})
    assert response.status_code == 200
    assert db.oneday_memberships.count_documents({"user_id": other["user_id"]}) == 0
    assert db.oneday_memberships.find_one({"user_id": member["user_id"]})["role"] == "student"
    for path in ("/api/oneday/cohorts", "/api/oneday/mentor/home"):
        assert requests.get(f"{BASE_URL}{path}", headers=member["headers"], timeout=20).status_code == 403


@pytest.mark.parametrize("role,staff", [("admin", "mentor"), ("admin", "staff")])
def test_join_preserves_existing_staff_permissions(db, monthly_code_users, role, staff):
    member = monthly_code_users["outsider"]
    db.oneday_memberships.insert_one({"user_id": member["user_id"], "status": "active", "role": role, "staff_role": staff})
    before = db.oneday_memberships.find_one({"user_id": member["user_id"]})
    assert join(member["headers"]).status_code == 200
    assert db.oneday_memberships.find_one({"user_id": member["user_id"]}) == before


def test_open_join_does_not_reactivate_revoked_members(db, monthly_code_users):
    member = monthly_code_users["outsider"]
    db.oneday_memberships.insert_one({"user_id": member["user_id"], "status": "inactive", "role": "student"})
    assert join(member["headers"]).status_code == 403
    assert db.oneday_memberships.find_one({"user_id": member["user_id"]})["status"] == "inactive"

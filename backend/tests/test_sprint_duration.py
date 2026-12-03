"""Current authentication, Commitment and fixed-cycle HTTP contracts."""
import os
from uuid import uuid4

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def test_password_signup_stays_retired(db):
    email = f"retired-signup-{uuid4().hex}@example.com"
    response = requests.post(
        f"{BASE_URL}/api/auth/register",
        json={"email": email, "password": "LocalTestPass123!", "name": "Local member"},
        timeout=10,
    )
    assert response.status_code == 410
    assert "token" not in response.json()
    assert db.users.count_documents({"email": email}) == 0


def test_existing_password_member_can_sign_in_normally(local_member_factory):
    from server import hash_password
    password = "LocalTestPass123!"
    member = local_member_factory(
        auth_type="email", password_hash=hash_password(password),
    )
    response = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": member["email"], "password": password}, timeout=10,
    )
    assert response.status_code == 200, response.text
    assert response.json()["user_id"] == member["user_id"]
    assert response.json()["token"]


def test_wrong_credentials_are_rejected():
    response = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": f"unknown-{uuid4().hex}@example.com", "password": "WrongPass123!"},
        timeout=10,
    )
    assert response.status_code == 401


def test_auth_me_returns_the_authenticated_member(local_member_factory):
    member = local_member_factory()
    response = requests.get(
        f"{BASE_URL}/api/auth/me", headers=member["headers"], timeout=10,
    )
    assert response.status_code == 200
    assert response.json()["user_id"] == member["user_id"]
    assert response.json()["email"] == member["email"]


def test_commitment_can_be_created_and_found(local_member_factory):
    member = local_member_factory()
    response = requests.post(
        f"{BASE_URL}/api/commitments", headers=member["headers"],
        json={"title": "Call three clients", "priority": "High"}, timeout=10,
    )
    assert response.status_code == 200, response.text
    commitment_id = response.json()["id"]
    listed = requests.get(
        f"{BASE_URL}/api/commitments", headers=member["headers"], timeout=10,
    )
    assert listed.status_code == 200
    assert any(row["id"] == commitment_id for row in listed.json())


def test_named_sprint_log_is_persisted_for_its_member(local_member_factory, db):
    member = local_member_factory()
    response = requests.post(
        f"{BASE_URL}/api/sprints/log", headers=member["headers"],
        json={"sprint_number": 1, "goal": "Call three clients"}, timeout=10,
    )
    assert response.status_code == 200, response.text
    assert db.sprint_logs.count_documents({
        "user_id": member["user_id"], "goal": "Call three clients",
    }) == 1


def test_empty_sprint_stats_are_zero(local_member_factory):
    response = requests.get(
        f"{BASE_URL}/api/sprints/stats?days=30",
        headers=local_member_factory()["headers"], timeout=10,
    )
    assert response.status_code == 200
    assert response.json()["total_sprints"] == 0


def test_subscription_tiers_use_the_current_route(local_member_factory):
    response = requests.get(
        f"{BASE_URL}/api/subscription/tiers",
        headers=local_member_factory()["headers"], timeout=10,
    )
    assert response.status_code == 200
    assert response.json()


def test_saved_cycle_uses_text_keys_and_stays_seventy_five_fifteen(local_member_factory, db):
    member = local_member_factory()
    response = requests.put(
        f"{BASE_URL}/api/user/preferences", headers=member["headers"],
        json={"sprint_durations": {"1": 90, "4": 45}, "break_duration": 30},
        timeout=10,
    )
    assert response.status_code == 200, response.text
    expected = {str(number): 75 for number in range(1, 7)}
    saved = db.user_preferences.find_one({"user_id": member["user_id"]})
    assert saved["sprint_durations"] == expected
    assert saved["break_duration"] == 15
    read = requests.get(
        f"{BASE_URL}/api/user/preferences", headers=member["headers"], timeout=10,
    )
    assert read.status_code == 200
    assert read.json()["sprint_durations"] == expected
    assert read.json()["break_duration"] == 15

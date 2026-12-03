"""
Iteration 71: Test status codes for POST /api/circles/{circle_id}/request
Verifies: 200 success, 409 already-member or already-pending,
402 ended-trial access, 404 circle not found.
"""
import os
import requests
import pytest
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

PETER_JWT = None
USER_ID = None
TAMPA_CIRCLE = None


@pytest.fixture(scope="module")
def db(local_test_server):
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module", autouse=True)
def local_join_members(db, local_member_factory):
    from uuid import uuid4
    global PETER_JWT, USER_ID, TAMPA_CIRCLE
    member = local_member_factory()
    owner = local_member_factory()
    PETER_JWT = member["token"]
    USER_ID = member["user_id"]
    TAMPA_CIRCLE = f"join_request_{uuid4().hex}"
    db.circles.insert_one({
        "circle_id": TAMPA_CIRCLE, "owner_id": owner["user_id"],
        "name": "Local join test Circle", "max_members": 8, "is_public": True,
    })
    yield
    db.circles.delete_one({"circle_id": TAMPA_CIRCLE})
    db.circle_join_requests.delete_many({"circle_id": TAMPA_CIRCLE})
    db.circle_memberships.delete_many({"circle_id": TAMPA_CIRCLE})


@pytest.fixture(autouse=True)
def cleanup_pending(db):
    # Clean before & after to ensure independent test state
    db.circle_join_requests.delete_many({
        "user_id": USER_ID,
        "circle_id": TAMPA_CIRCLE,
    })
    yield
    db.circle_join_requests.delete_many({
        "user_id": USER_ID,
        "circle_id": TAMPA_CIRCLE,
    })


def auth_headers():
    return {
        "Authorization": f"Bearer {PETER_JWT}",
        "Content-Type": "application/json",
    }


def post_join(circle_id):
    return requests.post(
        f"{BASE_URL}/api/circles/{circle_id}/request",
        headers=auth_headers(),
        json={"message": "Auto-test join request"},
        timeout=15,
    )


def test_200_first_request_success(db):
    res = post_join(TAMPA_CIRCLE)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text[:300]}"
    # Verify persisted
    doc = db.circle_join_requests.find_one({
        "user_id": USER_ID, "circle_id": TAMPA_CIRCLE, "status": "pending"
    })
    assert doc is not None, "Pending request not persisted"


def test_409_already_pending(db):
    # First request (200)
    r1 = post_join(TAMPA_CIRCLE)
    assert r1.status_code == 200, f"Setup POST failed: {r1.status_code} {r1.text[:200]}"
    # Second request -> 409
    r2 = post_join(TAMPA_CIRCLE)
    assert r2.status_code == 409, f"Expected 409 already-pending, got {r2.status_code}: {r2.text[:300]}"
    body = r2.json()
    assert "pending" in body.get("detail", "").lower() or "already" in body.get("detail", "").lower()


def test_404_circle_not_found():
    res = requests.post(
        f"{BASE_URL}/api/circles/nonexistent_circle_xyz/request",
        headers=auth_headers(),
        json={"message": "test"},
        timeout=15,
    )
    assert res.status_code == 404, f"Expected 404, got {res.status_code}: {res.text[:300]}"


def test_409_already_member(db):
    # Insert an active membership for this disposable member, then request.
    db.circle_memberships.delete_many({"user_id": USER_ID, "circle_id": TAMPA_CIRCLE})
    db.circle_memberships.insert_one({
        "circle_id": TAMPA_CIRCLE,
        "user_id": USER_ID,
        "status": "active",
        "_test_seed": True,
    })
    try:
        res = post_join(TAMPA_CIRCLE)
        assert res.status_code == 409, f"Expected 409 already-member, got {res.status_code}: {res.text[:300]}"
        body = res.json()
        assert "member" in body.get("detail", "").lower()
    finally:
        db.circle_memberships.delete_many({
            "user_id": USER_ID, "circle_id": TAMPA_CIRCLE, "_test_seed": True
        })


def test_402_ended_trial(db):
    """An authenticated account without access must reach the trial paywall."""
    user_doc = db.users.find_one({"user_id": USER_ID})
    assert user_doc is not None
    original_tier = user_doc.get("subscription_tier", "pro")
    original_status = user_doc["subscription_status"]
    db.users.update_one({"user_id": USER_ID}, {"$set": {
        "subscription_tier": "free", "subscription_status": "canceled",
    }})
    try:
        res = post_join(TAMPA_CIRCLE)
        assert res.status_code == 402, res.text
        assert res.json()["detail"]["code"] == "subscription_required"
    finally:
        db.users.update_one({"user_id": USER_ID}, {"$set": {
            "subscription_tier": original_tier, "subscription_status": original_status,
        }})

"""Tests for the new /api/feed/* community interactivity endpoints (community.py)."""
import os
import jwt
import time
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
USER_ID = "user_e6920b76e381"  # peter@1691inc.com

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")


def _token(user_id: str = USER_ID) -> str:
    return jwt.encode({"user_id": user_id}, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def headers():
    return {"Authorization": f"Bearer {_token()}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGO_URL)
    return client[DB_NAME]


@pytest.fixture(scope="module")
def created_feed_ids(headers):
    """Post a commitment to create test feed items, return feed_ids."""
    r = requests.post(f"{BASE_URL}/api/feed/post", headers=headers,
                      json={"text": "TEST_commitment from automated test suite"}, timeout=15)
    assert r.status_code == 200, f"setup post failed: {r.status_code} {r.text}"
    data = r.json()
    return data.get("feed_ids", [])


# ---------- POST /api/feed/post ----------
class TestCommitmentPost:
    def test_unauthenticated_returns_401(self):
        r = requests.post(f"{BASE_URL}/api/feed/post", json={"text": "no-auth"}, timeout=10)
        assert r.status_code == 401

    def test_empty_text_rejected(self, headers):
        r = requests.post(f"{BASE_URL}/api/feed/post", headers=headers, json={"text": ""}, timeout=10)
        # Pydantic min_length=1 -> 422; manual strip check -> 400. Accept either.
        assert r.status_code in (400, 422), f"got {r.status_code} {r.text}"

    def test_post_fans_out_to_circles(self, headers, mongo_db):
        r = requests.post(f"{BASE_URL}/api/feed/post", headers=headers,
                          json={"text": "TEST_fanout commitment"}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["posted"] is True
        assert isinstance(data["feed_ids"], list)
        assert data["fanned_out_to"] == len(data["feed_ids"])
        assert data["fanned_out_to"] >= 1
        # Verify in DB
        sample = mongo_db.feed_items.find_one({"feed_id": data["feed_ids"][0]})
        assert sample is not None
        assert sample["action_type"] == "commitment_post"
        assert sample["user_id"] == USER_ID
        assert sample["action"] == "TEST_fanout commitment"


# ---------- POST /api/feed/{feed_id}/react ----------
class TestReactions:
    def test_invalid_emoji_rejected(self, headers, created_feed_ids):
        fid = created_feed_ids[0]
        r = requests.post(f"{BASE_URL}/api/feed/{fid}/react", headers=headers,
                          json={"emoji": "invalid_one"}, timeout=10)
        assert r.status_code == 400

    def test_404_for_nonexistent_feed(self, headers):
        r = requests.post(f"{BASE_URL}/api/feed/feed_does_not_exist/react",
                          headers=headers, json={"emoji": "fire"}, timeout=10)
        assert r.status_code == 404

    def test_react_toggle_add_then_remove(self, headers, created_feed_ids):
        fid = created_feed_ids[0]
        # Clean any leftover from prior runs
        r1 = requests.post(f"{BASE_URL}/api/feed/{fid}/react", headers=headers,
                           json={"emoji": "fire"}, timeout=10)
        assert r1.status_code == 200, r1.text
        d1 = r1.json()
        # If already present from previous run, this becomes 'removed'. Force add state.
        if d1["action"] == "removed":
            r1 = requests.post(f"{BASE_URL}/api/feed/{fid}/react", headers=headers,
                               json={"emoji": "fire"}, timeout=10)
            d1 = r1.json()
        assert d1["action"] == "added"
        assert "fire" in d1["my_reactions"]
        assert d1["reactions"].get("fire", 0) >= 1

        # Toggle off
        r2 = requests.post(f"{BASE_URL}/api/feed/{fid}/react", headers=headers,
                           json={"emoji": "fire"}, timeout=10)
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["action"] == "removed"
        assert "fire" not in d2["my_reactions"]

    def test_403_for_non_member(self, headers, created_feed_ids, mongo_db):
        # Create a fake feed item in a circle where peter is NOT a member
        bogus_circle = "circle_TEST_bogus_for_403"
        feed_id = "feed_TEST_403check"
        mongo_db.feed_items.insert_one({
            "feed_id": feed_id,
            "circle_id": bogus_circle,
            "user_id": "someone_else",
            "user_name": "Other",
            "action": "x",
            "action_type": "sprint",
            "created_at": "2026-01-01T00:00:00+00:00",
        })
        try:
            r = requests.post(f"{BASE_URL}/api/feed/{feed_id}/react",
                              headers=headers, json={"emoji": "fire"}, timeout=10)
            assert r.status_code == 403
        finally:
            mongo_db.feed_items.delete_one({"feed_id": feed_id})


# ---------- Comments ----------
class TestComments:
    def test_post_and_list_comment(self, headers, created_feed_ids):
        fid = created_feed_ids[0]
        r = requests.post(f"{BASE_URL}/api/feed/{fid}/comments", headers=headers,
                          json={"text": "TEST_comment hello"}, timeout=10)
        assert r.status_code == 200, r.text
        c = r.json()
        assert "_id" not in c
        assert c["text"] == "TEST_comment hello"
        assert c["user_id"] == USER_ID
        assert "comment_id" in c

        # GET list
        rl = requests.get(f"{BASE_URL}/api/feed/{fid}/comments", headers=headers, timeout=10)
        assert rl.status_code == 200
        comments = rl.json()["comments"]
        assert any(x["comment_id"] == c["comment_id"] for x in comments)
        # Sorted ASC by created_at
        if len(comments) >= 2:
            ts = [x["created_at"] for x in comments]
            assert ts == sorted(ts)

    def test_delete_comment_owner(self, headers, created_feed_ids):
        fid = created_feed_ids[0]
        r = requests.post(f"{BASE_URL}/api/feed/{fid}/comments", headers=headers,
                          json={"text": "TEST_delete_me"}, timeout=10)
        cid = r.json()["comment_id"]
        rd = requests.delete(f"{BASE_URL}/api/feed/{fid}/comments/{cid}",
                             headers=headers, timeout=10)
        assert rd.status_code == 200
        assert rd.json()["deleted"] is True

    def test_delete_comment_non_owner_403(self, headers, created_feed_ids, mongo_db):
        fid = created_feed_ids[0]
        # Insert a comment owned by someone else
        from datetime import datetime, timezone
        cid = "cmt_TEST_other_owner"
        mongo_db.feed_comments.insert_one({
            "comment_id": cid,
            "feed_id": fid,
            "user_id": "user_other_xyz",
            "user_name": "Other",
            "text": "not yours",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        try:
            r = requests.delete(f"{BASE_URL}/api/feed/{fid}/comments/{cid}",
                                headers=headers, timeout=10)
            assert r.status_code == 403
        finally:
            mongo_db.feed_comments.delete_one({"comment_id": cid})


# ---------- Hydrated feed ----------
class TestHydratedFeed:
    def test_user_hydrated(self, headers):
        r = requests.get(f"{BASE_URL}/api/feed/hydrated", headers=headers, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "items" in data
        items = data["items"]
        assert isinstance(items, list)
        assert len(items) <= 30
        if items:
            it = items[0]
            assert "reactions" in it
            assert "my_reactions" in it
            assert "comment_count" in it
            assert "_id" not in it

    def test_circle_hydrated_403_for_non_member(self, headers):
        r = requests.get(f"{BASE_URL}/api/feed/hydrated/circle_definitely_not_a_member_xyz",
                         headers=headers, timeout=10)
        assert r.status_code == 403

    def test_circle_hydrated_member(self, headers, mongo_db):
        m = mongo_db.circle_memberships.find_one({"user_id": USER_ID, "status": "active"})
        if not m:
            pytest.skip("user has no active circle membership")
        cid = m["circle_id"]
        r = requests.get(f"{BASE_URL}/api/feed/hydrated/{cid}", headers=headers, timeout=10)
        assert r.status_code == 200
        data = r.json()
        assert "items" in data


# ---------- Milestones ----------
class TestMilestones:
    def test_milestone_check_idempotent(self, headers, mongo_db):
        # First call may or may not post (depends on prior state)
        r1 = requests.post(f"{BASE_URL}/api/feed/milestones/check",
                           headers=headers, timeout=15)
        assert r1.status_code == 200
        first_posted = r1.json().get("posted_milestones", [])
        assert isinstance(first_posted, list)

        # Second call should be empty (idempotent)
        r2 = requests.post(f"{BASE_URL}/api/feed/milestones/check",
                           headers=headers, timeout=15)
        assert r2.status_code == 200
        second_posted = r2.json().get("posted_milestones", [])
        assert second_posted == [], f"expected idempotent empty, got {second_posted}"

    def test_milestone_hook_present_in_legacy(self):
        """Verify check_and_post_milestones is invoked from sprint completion handlers."""
        from pathlib import Path
        with (Path(__file__).parents[1] / "server_legacy_routes.py").open() as f:
            src = f.read()
        assert "from routes.community import check_and_post_milestones" in src
        # Ensure called at least twice (quick-complete + log/.../complete)
        assert src.count("await check_and_post_milestones(") >= 2


# ---------- Regression smoke ----------
class TestRegression:
    def test_existing_feed_endpoints(self, headers):
        r = requests.get(f"{BASE_URL}/api/feed", headers=headers, timeout=10)
        assert r.status_code == 200, r.text

    def test_auth_me_requires_checkout(self, headers):
        r = requests.get(f"{BASE_URL}/api/auth/me", headers=headers, timeout=10)
        assert r.status_code == 200
        d = r.json()
        # peter is active so requires_checkout should be False
        assert "requires_checkout" in d

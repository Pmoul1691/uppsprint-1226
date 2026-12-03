"""
Iteration 72 — Public circles directory user_status enrichment tests.

Covers:
- GET /api/circles/public WITHOUT auth -> user_status='anonymous' on every circle
- GET /api/circles/public WITH valid JWT -> 'member' for owned circles, 'none' otherwise
- After POST /api/circles/{id}/request -> that circle returns user_status='pending'
- Invalid/expired JWT -> graceful fallback to user_status='anonymous' (no 401)
- Sensitive fields (invite_code, owner email, member emails, _id) are not leaked
"""
import os
import jwt
import pytest
import requests
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    # Fallback: read from frontend .env (testing-side convenience only)
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip()
                break
BASE_URL = BASE_URL.rstrip("/")

JWT_SECRET = os.environ["JWT_SECRET"]
from uuid import uuid4
USER_ID = f"directory_viewer_{uuid4().hex}"
USER_EMAIL = f"{USER_ID}@example.com"

# Owner of "Sales Professionals" — Peter
PETER_OWNED_CIRCLE_NAME = "Sales Professionals"
# Circle Peter is NOT a member of
NON_MEMBER_CIRCLE_ID = f"directory_nonmember_{uuid4().hex}"


@pytest.fixture(scope="module", autouse=True)
def directory_members(local_test_server, mongo, local_member_factory):
    viewer = local_member_factory(user_id=USER_ID, email=USER_EMAIL)
    owner = local_member_factory()
    owned_id = f"directory_owned_{uuid4().hex}"
    mongo.circles.insert_many([
        {"circle_id": owned_id, "name": PETER_OWNED_CIRCLE_NAME,
         "owner_id": viewer["user_id"], "is_public": True, "max_members": 8},
        {"circle_id": NON_MEMBER_CIRCLE_ID, "name": "Another test Circle",
         "owner_id": owner["user_id"], "is_public": True, "max_members": 8},
    ])
    mongo.circle_memberships.insert_one({
        "circle_id": owned_id, "user_id": USER_ID, "status": "active", "role": "owner",
    })
    yield
    ids = [owned_id, NON_MEMBER_CIRCLE_ID]
    mongo.circles.delete_many({"circle_id": {"$in": ids}})
    mongo.circle_memberships.delete_many({"circle_id": {"$in": ids}})
    mongo.circle_join_requests.delete_many({"circle_id": {"$in": ids}})


def _make_token(exp_delta=timedelta(days=7)):
    return jwt.encode(
        {
            "user_id": USER_ID,
            "email": USER_EMAIL,
            "exp": datetime.now(timezone.utc) + exp_delta,
        },
        JWT_SECRET,
        algorithm="HS256",
    )


@pytest.fixture(scope="module")
def valid_token():
    return _make_token()


@pytest.fixture(scope="module")
def expired_token():
    return _make_token(exp_delta=timedelta(seconds=-3600))


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(os.environ["MONGO_URL"])
    db = client[os.environ["DB_NAME"]]
    yield db
    client.close()


def _cleanup_pending(mongo, circle_id):
    mongo.circle_join_requests.delete_many(
        {"user_id": USER_ID, "circle_id": circle_id}
    )


# ---------------- Anonymous tests ----------------
class TestAnonymous:
    def test_anonymous_returns_anonymous_status(self):
        r = requests.get(f"{BASE_URL}/api/circles/public", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        assert len(data) > 0
        for c in data:
            assert c.get("user_status") == "anonymous", c

    def test_no_sensitive_field_leak_anonymous(self):
        r = requests.get(f"{BASE_URL}/api/circles/public", timeout=15)
        data = r.json()
        for c in data:
            assert "invite_code" not in c
            assert "_id" not in c
            assert "members" not in c
            assert "member_emails" not in c
            # owner_first_name only — no email
            for k, v in c.items():
                if isinstance(v, str):
                    assert "@" not in v, f"Email leak in field {k}: {v}"


# ---------------- Authenticated tests ----------------
class TestAuthenticated:
    def test_member_status_for_owned_circle(self, valid_token, mongo):
        # Pre-cleanup any stale pending request for the non-member circle
        _cleanup_pending(mongo, NON_MEMBER_CIRCLE_ID)

        r = requests.get(
            f"{BASE_URL}/api/circles/public",
            headers={"Authorization": f"Bearer {valid_token}"},
            timeout=15,
        )
        assert r.status_code == 200
        data = r.json()
        assert len(data) > 0

        owned = [c for c in data if c["name"] == PETER_OWNED_CIRCLE_NAME]
        assert len(owned) == 1, f"Expected 1 '{PETER_OWNED_CIRCLE_NAME}', got {len(owned)}"
        assert owned[0]["user_status"] == "member", owned[0]

        # Tampa CB Coast should be 'none' for Peter
        non_member = [c for c in data if c["circle_id"] == NON_MEMBER_CIRCLE_ID]
        assert len(non_member) == 1
        assert non_member[0]["user_status"] == "none", non_member[0]

    def test_pending_status_after_join_request(self, valid_token, mongo):
        _cleanup_pending(mongo, NON_MEMBER_CIRCLE_ID)

        # Submit join request
        post = requests.post(
            f"{BASE_URL}/api/circles/{NON_MEMBER_CIRCLE_ID}/request",
            headers={
                "Authorization": f"Bearer {valid_token}",
                "Content-Type": "application/json",
            },
            json={"message": "TEST_iter72 pending status check"},
            timeout=15,
        )
        assert post.status_code in (200, 201, 409), post.text

        # Re-fetch directory
        r = requests.get(
            f"{BASE_URL}/api/circles/public",
            headers={"Authorization": f"Bearer {valid_token}"},
            timeout=15,
        )
        assert r.status_code == 200
        data = r.json()
        target = [c for c in data if c["circle_id"] == NON_MEMBER_CIRCLE_ID]
        assert len(target) == 1
        assert target[0]["user_status"] == "pending", target[0]

        # Owned circle should still be 'member'
        owned = [c for c in data if c["name"] == PETER_OWNED_CIRCLE_NAME]
        assert owned[0]["user_status"] == "member"

        # Cleanup
        _cleanup_pending(mongo, NON_MEMBER_CIRCLE_ID)

    def test_expired_jwt_falls_back_to_anonymous(self, expired_token):
        r = requests.get(
            f"{BASE_URL}/api/circles/public",
            headers={"Authorization": f"Bearer {expired_token}"},
            timeout=15,
        )
        # No 401 — graceful fallback
        assert r.status_code == 200, r.text
        data = r.json()
        for c in data:
            assert c["user_status"] == "anonymous"

    def test_garbage_jwt_falls_back_to_anonymous(self):
        r = requests.get(
            f"{BASE_URL}/api/circles/public",
            headers={"Authorization": "Bearer not.a.valid.jwt"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        for c in data:
            assert c["user_status"] == "anonymous"

    def test_no_sensitive_field_leak_authed(self, valid_token):
        r = requests.get(
            f"{BASE_URL}/api/circles/public",
            headers={"Authorization": f"Bearer {valid_token}"},
            timeout=15,
        )
        data = r.json()
        for c in data:
            assert "invite_code" not in c
            assert "_id" not in c
            assert "members" not in c
            assert "member_emails" not in c
            for k, v in c.items():
                if isinstance(v, str):
                    assert "@" not in v, f"Email leak in field {k}: {v}"

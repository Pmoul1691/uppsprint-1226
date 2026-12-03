"""
Tests for public (un-authenticated) circles directory.
Endpoint: GET /api/circles/public
- Returns sanitized circle list for top-of-funnel social proof
- Must NOT leak invite_code, member emails, full owner names, or _id
"""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")

EXPECTED_SEED_CIRCLES = {
    "Phoenix Startup Founders",
    "Charlotte Freelance Collective",
    "Nashville Creative Agency Circle",
    "Austin Remote Builders",
    "Denver Grad Students & Researchers",
    "Tampa Writers Room",
}

REQUIRED_FIELDS = {
    "circle_id", "name", "description", "member_count", "max_members",
    "is_full", "owner_first_name", "sample_initials", "circle_type", "created_at",
}

FORBIDDEN_FIELDS = {"invite_code", "owner_email", "member_emails", "_id", "owner_id"}


@pytest.fixture(scope="module", autouse=True)
def seed_directory(db, local_member_factory):
    """Seed known test records, never depend on marketing/demo production rows."""
    from uuid import uuid4
    from datetime import datetime, timezone
    members = [local_member_factory(name=f"Member {index}") for index in range(12)]
    circle_ids = []
    for name in sorted(EXPECTED_SEED_CIRCLES):
        circle_id = f"public_directory_{uuid4().hex}"
        circle_ids.append(circle_id)
        db.circles.insert_one({
            "circle_id": circle_id, "name": name, "description": "Test directory",
            "owner_id": members[0]["user_id"], "max_members": 15,
            "is_public": True, "created_at": datetime.now(timezone.utc).isoformat(),
        })
        db.circle_memberships.insert_many([{
            "circle_id": circle_id, "user_id": member["user_id"], "status": "active",
        } for member in members])
    yield
    db.circles.delete_many({"circle_id": {"$in": circle_ids}})
    db.circle_memberships.delete_many({"circle_id": {"$in": circle_ids}})


@pytest.fixture(scope="module")
def public_circles():
    # No Authorization header — must work fully unauthenticated
    r = requests.get(f"{BASE_URL}/api/circles/public", timeout=30)
    assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text[:300]}"
    data = r.json()
    assert isinstance(data, list), "Response must be a list"
    return data


def test_public_endpoint_no_auth_returns_200():
    # Explicitly verify there is NO Authorization header in the request
    s = requests.Session()
    s.headers.pop("Authorization", None)
    r = s.get(f"{BASE_URL}/api/circles/public", timeout=30)
    assert r.status_code == 200
    assert isinstance(r.json(), list)


def test_public_endpoint_rejects_no_pii_with_auth_header_present():
    # Even with a bogus/empty auth header, endpoint should still return 200 (truly public)
    r = requests.get(
        f"{BASE_URL}/api/circles/public",
        headers={"Authorization": "Bearer invalid-token-123"},
        timeout=30,
    )
    assert r.status_code == 200


def test_each_circle_has_required_fields(public_circles):
    assert len(public_circles) > 0, "Should return at least the 6 seed circles"
    for c in public_circles:
        missing = REQUIRED_FIELDS - set(c.keys())
        assert not missing, f"Circle '{c.get('name')}' missing fields: {missing}"


def test_no_pii_or_forbidden_fields_leaked(public_circles):
    for c in public_circles:
        leaked = FORBIDDEN_FIELDS & set(c.keys())
        assert not leaked, f"Circle '{c.get('name')}' leaks forbidden fields: {leaked}"
        # owner_first_name must be a single token (no spaces — so no full name)
        ofn = c.get("owner_first_name", "")
        assert " " not in ofn.strip(), f"owner_first_name contains space (full name leak): '{ofn}'"
        # No '@' in any string field => no email leak
        for k, v in c.items():
            if isinstance(v, str):
                assert "@" not in v, f"Email-like value in '{k}': {v}"


def test_sample_initials_are_single_chars(public_circles):
    for c in public_circles:
        si = c.get("sample_initials")
        assert isinstance(si, list), f"sample_initials not list for {c.get('name')}"
        for ch in si:
            assert isinstance(ch, str) and len(ch) == 1, (
                f"sample_initials must be single-char strings; got '{ch}' in {c.get('name')}"
            )


def test_six_seed_circles_present(public_circles):
    names = {c["name"] for c in public_circles}
    missing = EXPECTED_SEED_CIRCLES - names
    assert not missing, f"Missing seed circles: {missing}"


def test_seed_circles_member_counts_and_capacity(public_circles):
    for c in public_circles:
        if c["name"] in EXPECTED_SEED_CIRCLES:
            assert c["max_members"] == 15, (
                f"{c['name']} max_members={c['max_members']} (expected 15)"
            )
            assert 11 <= c["member_count"] <= 13, (
                f"{c['name']} member_count={c['member_count']} (expected 11-13)"
            )
            # is_full should be False since 11-13 < 15
            assert c["is_full"] is False


def test_circle_id_format(public_circles):
    for c in public_circles:
        assert isinstance(c["circle_id"], str) and len(c["circle_id"]) > 0


def test_no_mongo_id_in_response(public_circles):
    # Recursively check no '_id' anywhere
    def has_mongo_id(obj):
        if isinstance(obj, dict):
            if "_id" in obj:
                return True
            return any(has_mongo_id(v) for v in obj.values())
        if isinstance(obj, list):
            return any(has_mongo_id(v) for v in obj)
        return False

    assert not has_mongo_id(public_circles), "MongoDB _id leaked in response"

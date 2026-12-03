"""Tests for PUT /api/operating-plans/{plan_id}/name.

Covers:
  - successful rename (sets name on the doc)
  - clearing the name via empty string (stores None)
  - clearing the name via None JSON value (stores None)
  - 80-char cap enforced by the endpoint
  - name is user-scoped: another user's plan_id returns 404
  - non-existent plan_id returns 404
  - unauthenticated request returns 401

Run with:
    cd backend && env -u MONGO_URL python -m pytest tests/test_operating_plan_rename.py -q
"""
import uuid
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from pymongo import MongoClient

from db import MONGO_URL, DB_NAME
from server import app  # FastAPI app (server.py)

pytestmark = pytest.mark.asyncio(loop_scope="module")

# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
UID_A = "__rename_test_user_a__"
UID_B = "__rename_test_user_b__"

PLAN_A_ID = f"plan_{uuid.uuid4().hex[:12]}"
PLAN_B_ID = f"plan_{uuid.uuid4().hex[:12]}"

import os
import jwt

JWT_SECRET = os.environ["JWT_SECRET"]


def _make_token(user_id: str) -> str:
    return jwt.encode({"user_id": user_id}, JWT_SECRET, algorithm="HS256")


def _plan_doc(plan_id: str, user_id: str) -> dict:
    now = datetime.now(timezone.utc).isoformat()
    return {
        "plan_id": plan_id,
        "user_id": user_id,
        "schema_version": 1,
        "plan_kind": "generic",
        "status": "active",
        "source": {
            "industry": "Test Industry",
            "role": "Test Role",
            "income_goal": 100_000.0,
            "currency": "USD",
            "working_days_per_week": 5,
            "weeks_per_year": 50,
            "hours_per_day": 8,
            "plan_kind": "generic",
        },
        "generation": {"model": "test", "generated_at": now},
        # Minimal model so _with_fresh_targets doesn't crash.
        "model": {
            "currency": "USD",
            "outcome": {"label": "Deal", "value": 10_000.0},
            "funnel": [{"stage": "Leads", "converts_to_next_rate": 0.1}],
            "daily_activity": {"label": "Call leads", "minutes_per_unit": 30},
            "cadence": [],
        },
        "targets": {},
        "settings": {"calendar_sync": False, "seed_commitments": True, "timezone": "UTC"},
        "created_at": now,
        "updated_at": now,
    }


def _user_doc(user_id: str) -> dict:
    return {
        "user_id": user_id,
        "email": f"{user_id}@test.invalid",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "trial_expires_at": None,
    }


# --------------------------------------------------------------------------- #
# Fixtures
# --------------------------------------------------------------------------- #
@pytest.fixture(autouse=True, scope="module")
def _seed_db():
    """Insert test users and plans; tear down after the module."""
    mc = MongoClient(MONGO_URL)
    db = mc[DB_NAME]
    db.users.delete_many({"user_id": {"$in": [UID_A, UID_B]}})
    db.operating_plans.delete_many({"plan_id": {"$in": [PLAN_A_ID, PLAN_B_ID]}})
    db.users.insert_many([_user_doc(UID_A), _user_doc(UID_B)])
    db.operating_plans.insert_many([_plan_doc(PLAN_A_ID, UID_A), _plan_doc(PLAN_B_ID, UID_B)])
    yield
    db.users.delete_many({"user_id": {"$in": [UID_A, UID_B]}})
    db.operating_plans.delete_many({"user_id": {"$in": [UID_A, UID_B]}})
    mc.close()


@pytest_asyncio.fixture(scope="module")
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


def _auth(user_id: str) -> dict:
    return {"Authorization": f"Bearer {_make_token(user_id)}"}


# --------------------------------------------------------------------------- #
# Tests
# --------------------------------------------------------------------------- #
async def test_rename_sets_name(client):
    """A valid name is stored and returned in the plan doc."""
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Q2 Growth Plan"},
        headers=_auth(UID_A),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["plan"]["name"] == "Q2 Growth Plan"


async def test_rename_updates_are_persisted(client):
    """The stored name survives a round-trip through the list endpoint."""
    # First set a name.
    await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Persisted Name"},
        headers=_auth(UID_A),
    )
    # Now read it back via /list.
    r = await client.get("/api/operating-plans/list", headers=_auth(UID_A))
    assert r.status_code == 200, r.text
    plans = r.json()["plans"]
    assert any(p["plan_id"] == PLAN_A_ID and p["name"] == "Persisted Name" for p in plans)


async def test_rename_empty_string_clears_name(client):
    """Sending an empty string clears the name (stored as None / absent)."""
    # First set a name.
    await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Temporary Name"},
        headers=_auth(UID_A),
    )
    # Clear it.
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": ""},
        headers=_auth(UID_A),
    )
    assert r.status_code == 200, r.text
    data = r.json()
    # Cleared name should be None or absent.
    assert data["plan"].get("name") is None


async def test_rename_none_value_clears_name(client):
    """Sending null in JSON also clears the name."""
    await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Temp"},
        headers=_auth(UID_A),
    )
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": None},
        headers=_auth(UID_A),
    )
    assert r.status_code == 200, r.text
    assert r.json()["plan"].get("name") is None


async def test_rename_cap_80_chars(client):
    """Names longer than 80 chars are silently capped to 80."""
    long_name = "A" * 100
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": long_name},
        headers=_auth(UID_A),
    )
    assert r.status_code == 200, r.text
    stored = r.json()["plan"]["name"]
    assert len(stored) == 80
    assert stored == "A" * 80


async def test_rename_trims_whitespace(client):
    """Leading/trailing whitespace is stripped."""
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "  Trimmed  "},
        headers=_auth(UID_A),
    )
    assert r.status_code == 200, r.text
    assert r.json()["plan"]["name"] == "Trimmed"


async def test_rename_user_scoped_other_user_404(client):
    """User B cannot rename User A's plan — must get 404."""
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Stolen Name"},
        headers=_auth(UID_B),
    )
    assert r.status_code == 404


async def test_rename_nonexistent_plan_404(client):
    """A plan_id that doesn't exist returns 404."""
    r = await client.put(
        "/api/operating-plans/nonexistent-plan-id/name",
        json={"name": "Ghost"},
        headers=_auth(UID_A),
    )
    assert r.status_code == 404


async def test_rename_unauthenticated_401(client):
    """No Authorization header → 401."""
    r = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "No auth"},
    )
    assert r.status_code == 401


async def test_regenerate_inherits_custom_name(client, monkeypatch):
    """Regenerating a named plan carries the name onto the replacement doc."""
    monkeypatch.setenv("OPERATING_PLANS_ENABLED", "true")

    renamed = await client.put(
        f"/api/operating-plans/{PLAN_A_ID}/name",
        json={"name": "Brokerage"},
        headers=_auth(UID_A),
    )
    assert renamed.status_code == 200, renamed.text

    regenerated = await client.post(
        "/api/operating-plans/generate",
        json={
            "income_goal": 100_000,
            "industry": "Real estate",
            "role": "Agent",
            "template": "real_estate",
            "replace_plan_id": PLAN_A_ID,
        },
        headers=_auth(UID_A),
    )
    assert regenerated.status_code == 200, regenerated.text
    replacement = regenerated.json()["plan"]
    assert replacement["name"] == "Brokerage"

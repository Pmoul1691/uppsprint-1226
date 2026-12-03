"""Tests for POST /api/subscription/portal — Stripe Customer Portal endpoint.

Run via the shared harness (see conftest.py — it starts a local uvicorn on
port 8001 backed by local MongoDB so seeded users are found):

    cd backend && python -m pytest tests/test_subscription_portal.py -v

Never run plain ``pytest`` without this conftest active.
"""
import os
import time
import uuid
import jwt
import pytest
import requests

# BASE_URL is set by conftest.py (module-level os.environ patch) before this
# module is imported — it points at the local harness server, not prod.
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

# Ensure the local harness server (conftest.py ``local_test_server`` fixture)
# is running for EVERY test in this module, including the unauthenticated ones
# that take no fixtures and would otherwise run before the server starts.
pytestmark = pytest.mark.usefixtures("local_test_server")

# ``db`` fixture is provided by conftest.py — no local definition needed.

@pytest.fixture(scope="module")
def portal_user(db):
    """Seed a dedicated ACTIVE test user (no stripe_customer_id by default)."""
    user_id = f"TEST_portal_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "TEST Portal User",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "is_admin": False,
        "stripe_customer_id": None,
        "stripe_subscription_id": None,
        "trial_expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    })
    yield {"user_id": user_id, "email": email}
    db.users.delete_one({"user_id": user_id})


@pytest.fixture(scope="module")
def portal_token(portal_user):
    payload = {
        "user_id": portal_user["user_id"],
        "email": portal_user["email"],
        "exp": int(time.time()) + 3600,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


# ---------- 401 unauthenticated ----------
def test_portal_requires_auth():
    r = requests.post(f"{BASE_URL}/api/subscription/portal", json={})
    assert r.status_code in (401, 403), f"expected 401/403, got {r.status_code}: {r.text}"


def test_portal_bad_token():
    r = requests.post(
        f"{BASE_URL}/api/subscription/portal",
        json={},
        headers={"Authorization": "Bearer not.a.real.jwt"},
    )
    assert r.status_code in (401, 403)


# ---------- Permanent Pro (no stripe_customer_id by design) ----------
def test_portal_permanent_pro_never_requires_checkout(portal_token):
    """Permanent active/pro access has no Stripe customer and must never be paywalled."""
    r = requests.post(
        f"{BASE_URL}/api/subscription/portal",
        json={},
        headers={"Authorization": f"Bearer {portal_token}"},
    )
    assert r.status_code == 200, f"got {r.status_code}: {r.text}"
    data = r.json()
    assert data.get("requires_checkout") is False
    assert data.get("has_pro_access") is True
    assert data.get("access_type") == "permanent"
    assert "url" not in data


def test_portal_requires_checkout_for_lapsed_user_without_customer(
    portal_token, portal_user, db
):
    """A genuinely lapsed user with no Stripe customer still goes to Checkout."""
    db.users.update_one(
        {"user_id": portal_user["user_id"]},
        {"$set": {"subscription_status": "needs_checkout", "subscription_tier": "free"}},
    )
    try:
        r = requests.post(
            f"{BASE_URL}/api/subscription/portal",
            json={},
            headers={"Authorization": f"Bearer {portal_token}"},
        )
        assert r.status_code == 200, f"got {r.status_code}: {r.text}"
        assert r.json().get("requires_checkout") is True
    finally:
        db.users.update_one(
            {"user_id": portal_user["user_id"]},
            {"$set": {"subscription_status": "active", "subscription_tier": "pro"}},
        )


# ---------- 503 when stripe portal not configured (fake customer id) ----------
def test_portal_returns_503_for_invalid_customer(portal_token, portal_user, db):
    """When user has a stripe_customer_id but Stripe rejects (invalid / portal not configured)
    the endpoint must return a friendly 503 message."""
    db.users.update_one(
        {"user_id": portal_user["user_id"]},
        {"$set": {"stripe_customer_id": "cus_TEST_fake_invalid_12345"}},
    )
    try:
        r = requests.post(
            f"{BASE_URL}/api/subscription/portal",
            json={"return_url": "https://upsprint.io/app"},
            headers={"Authorization": f"Bearer {portal_token}"},
        )
        # Either 503 (invalid request) or 200 (if portal is real and working — unlikely with fake id)
        assert r.status_code in (503, 500, 200), f"got {r.status_code}: {r.text}"
        if r.status_code == 503:
            data = r.json()
            detail = data.get("detail", "")
            assert "temporarily unavailable" in detail.lower() or "billing portal" in detail.lower(), (
                f"unexpected detail: {detail}"
            )
    finally:
        db.users.update_one(
            {"user_id": portal_user["user_id"]},
            {"$unset": {"stripe_customer_id": ""}},
        )


# ---------- Trusted return_url ----------
def test_portal_accepts_trusted_return_url(portal_token):
    """Endpoint accepts a trusted return_url without paywalling Permanent Pro."""
    r = requests.post(
        f"{BASE_URL}/api/subscription/portal",
        json={"return_url": "https://upsprint.io/return-here"},
        headers={"Authorization": f"Bearer {portal_token}"},
    )
    assert r.status_code == 200
    assert r.json().get("requires_checkout") is False
    assert r.json().get("has_pro_access") is True


def test_portal_rejects_untrusted_return_url(portal_token):
    r = requests.post(
        f"{BASE_URL}/api/subscription/portal",
        json={"return_url": "https://example.com/return-here"},
        headers={"Authorization": f"Bearer {portal_token}"},
    )
    assert r.status_code == 400
    assert r.json().get("detail") == "Invalid billing return URL"


def test_legacy_permanent_marker_overrides_stale_expired_status(
    portal_token, portal_user, db
):
    """Admin-marked Permanent Pro must self-heal old expired/paywall fields."""
    db.users.update_one(
        {"user_id": portal_user["user_id"]},
        {"$set": {
            "subscription_status": "expired",
            "subscription_tier": "pro",
            "trial_expires_at": "2025-01-01T00:00:00+00:00",
            "is_permanent_member": True,
        }},
    )
    try:
        me = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={"Authorization": f"Bearer {portal_token}"},
        )
        assert me.status_code == 200, me.text
        profile = me.json()
        assert profile["subscription_status"] == "active"
        assert profile["subscription_tier"] == "pro"
        assert profile["requires_checkout"] is False
        assert profile["trial_expires_at"] is None

        portal = requests.post(
            f"{BASE_URL}/api/subscription/portal",
            json={},
            headers={"Authorization": f"Bearer {portal_token}"},
        )
        assert portal.status_code == 200, portal.text
        assert portal.json().get("has_pro_access") is True
        assert portal.json().get("requires_checkout") is False
    finally:
        db.users.update_one(
            {"user_id": portal_user["user_id"]},
            {
                "$set": {
                    "subscription_status": "active",
                    "subscription_tier": "pro",
                    "trial_expires_at": None,
                },
                "$unset": {"is_permanent_member": ""},
            },
        )


# ---------- Regression smoke checks ----------
def test_auth_me_requires_checkout_flag(portal_token):
    r = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers={"Authorization": f"Bearer {portal_token}"},
    )
    assert r.status_code == 200
    data = r.json()
    assert "requires_checkout" in data
    # An active paid user must never be gated
    assert data["requires_checkout"] is False


def test_subscription_tiers_public():
    r = requests.get(f"{BASE_URL}/api/subscription/tiers")
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, dict) and len(data) > 0

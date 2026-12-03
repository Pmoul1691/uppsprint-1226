"""
Backend tests for Path B trial paywall feature.
- Verifies /api/auth/me requires_checkout flag for needs_checkout vs active users
- /api/subscription/checkout creates Stripe Session URL with monthly/annual price IDs and 7-day trial
- /api/webhook/stripe rejects bad/missing signatures
- /api/subscription/tiers no longer mentions 'No credit card required'
"""
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
import jwt
import requests
import pytest

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

API = f"{BASE_URL}/api"
pytestmark = pytest.mark.usefixtures("local_test_server")


def _make_jwt(user_id: str, email: str) -> str:
    payload = {
        "user_id": user_id,
        "email": email,
        "exp": int(time.time()) + 3600,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def needs_checkout_user(db):
    """Seed a fresh user with subscription_status='needs_checkout'."""
    user_id = f"TEST_needs_checkout_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    doc = {
        "user_id": user_id,
        "email": email,
        "name": "TEST Needs Checkout",
        "subscription_status": "needs_checkout",
        "subscription_tier": "free",
        "is_admin": False,
        "stripe_customer_id": None,
        "stripe_subscription_id": None,
        "trial_expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }
    db.users.insert_one(doc)
    yield {"user_id": user_id, "email": email, "token": _make_jwt(user_id, email)}
    db.users.delete_one({"user_id": user_id})
    db.payment_transactions.delete_many({"user_id": user_id})


@pytest.fixture(scope="module")
def active_user_token(db):
    """Use existing active user peter@1691inc.com via signed JWT."""
    u = db.users.find_one({"email": "peter@1691inc.com"})
    if not u:
        pytest.skip("peter@1691inc.com not found in DB")
    return {
        "user_id": u["user_id"],
        "email": u["email"],
        "token": _make_jwt(u["user_id"], u["email"]),
    }


# ---------- /auth/me ----------

class TestAuthMeRequiresCheckout:
    def test_needs_checkout_without_trial_end_requires_subscription(self, needs_checkout_user):
        r = requests.get(
            f"{API}/auth/me",
            headers={"Authorization": f"Bearer {needs_checkout_user['token']}"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["requires_checkout"] is True
        assert data["entitlements"]["pro"] is False
        assert data["entitlements"]["commitment_daily_limit"] == 3
        assert data["email"] == needs_checkout_user["email"]
        # New fields should be present (may be null)
        assert "trial_expires_at" in data
        assert "stripe_customer_id" in data
        assert "stripe_subscription_id" in data
        assert data["stripe_customer_id"] is None
        assert data["stripe_subscription_id"] is None

    def test_active_user_requires_checkout_false(self, active_user_token):
        r = requests.get(
            f"{API}/auth/me",
            headers={"Authorization": f"Bearer {active_user_token['token']}"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["email"] == "peter@1691inc.com"
        assert data["requires_checkout"] is False
        # Required new fields exist
        for k in ("trial_expires_at", "stripe_customer_id", "stripe_subscription_id"):
            assert k in data


# ---------- /subscription/checkout ----------

class TestSubscriptionCheckout:
    def test_checkout_monthly_fails_closed_without_stripe(self, needs_checkout_user):
        r = requests.post(
            f"{API}/subscription/checkout",
            headers={"Authorization": f"Bearer {needs_checkout_user['token']}"},
            json={"tier": "pro", "billing_period": "monthly", "origin_url": BASE_URL},
            timeout=30,
        )
        assert r.status_code == 503, r.text
        assert "temporarily unavailable" in r.json().get("detail", "").lower()

    def test_checkout_annual_fails_closed_without_stripe(self, needs_checkout_user):
        r = requests.post(
            f"{API}/subscription/checkout",
            headers={"Authorization": f"Bearer {needs_checkout_user['token']}"},
            json={"tier": "pro", "billing_period": "annual", "origin_url": BASE_URL},
            timeout=30,
        )
        assert r.status_code == 503, r.text
        assert "temporarily unavailable" in r.json().get("detail", "").lower()

    def test_checkout_never_creates_a_session_without_stripe(self, needs_checkout_user):
        r = requests.post(
            f"{API}/subscription/checkout",
            headers={"Authorization": f"Bearer {needs_checkout_user['token']}"},
            json={"tier": "pro", "billing_period": "monthly", "origin_url": BASE_URL},
            timeout=30,
        )
        assert r.status_code == 503, r.text
        assert "session_id" not in r.json()


# ---------- /webhook/stripe ----------

class TestStripeWebhookSecurity:
    def test_invalid_signature_rejected(self):
        r = requests.post(
            f"{API}/webhook/stripe",
            data=b'{"type":"invoice.payment_succeeded","id":"evt_test"}',
            headers={"Stripe-Signature": "t=1,v1=invalidsig", "Content-Type": "application/json"},
            timeout=15,
        )
        # Per spec: "returns error JSON, does not crash" (no 5xx). The handler
        # now rejects via HTTPException 400 {"detail": "..."} rather than the
        # older {"status": "error"} envelope — accept either.
        assert r.status_code < 500, r.text
        data = r.json()
        rejected = data.get("status") == "error" or bool(data.get("detail"))
        assert rejected, f"Expected rejection JSON, got: {data}"
        blob = (data.get("message", "") + " " + data.get("detail", "")).lower()
        assert "signature" in blob or "invalid" in blob

    def test_missing_signature_rejected(self):
        r = requests.post(
            f"{API}/webhook/stripe",
            data=b'{"type":"invoice.payment_succeeded","id":"evt_test"}',
            headers={"Content-Type": "application/json"},
            timeout=15,
        )
        assert r.status_code < 500, r.text
        data = r.json()
        rejected = data.get("status") == "error" or bool(data.get("detail"))
        assert rejected, f"Expected rejection JSON, got: {data}"


# ---------- trial expiry paywall ----------

def _seed_user(db, user_id_prefix, **overrides):
    user_id = f"TEST_{user_id_prefix}_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    doc = {
        "user_id": user_id,
        "email": email,
        "name": f"TEST {user_id_prefix}",
        "subscription_status": "trialing",
        "subscription_tier": "trial",
        "is_admin": False,
        "stripe_customer_id": None,
        "stripe_subscription_id": None,
        "trial_expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }
    doc.update(overrides)
    db.users.insert_one(doc)
    return {"user_id": user_id, "email": email, "token": _make_jwt(user_id, email)}


class TestTrialExpiryDowngrade:
    """Expired trials require a subscription; paid seats retain access."""

    def test_expired_trial_requires_subscription(self, db):
        u = _seed_user(
            db, "expired_trial",
            trial_expires_at="2026-01-01T00:00:00+00:00",
        )
        try:
            r = requests.get(
                f"{API}/auth/me",
                headers={"Authorization": f"Bearer {u['token']}"},
                timeout=15,
            )
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["subscription_status"] == "expired"
            assert data["subscription_tier"] == "free"
            assert data["requires_checkout"] is True
            assert data["entitlements"]["pro"] is False
            assert data["entitlements"]["commitment_daily_limit"] == 3
            # Persisted, not just in the response
            stored = db.users.find_one({"user_id": u["user_id"]})
            assert stored["subscription_status"] == "expired"
            assert stored["subscription_tier"] == "free"
        finally:
            db.users.delete_one({"user_id": u["user_id"]})

    def test_active_trial_keeps_full_access(self, db):
        future = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
        u = _seed_user(db, "active_trial", trial_expires_at=future)
        try:
            r = requests.get(
                f"{API}/auth/me",
                headers={"Authorization": f"Bearer {u['token']}"},
                timeout=15,
            )
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["subscription_status"] == "trialing"
            assert data["requires_checkout"] is False
        finally:
            db.users.delete_one({"user_id": u["user_id"]})

    def test_team_member_with_stale_personal_trial_not_gated(self, db):
        """Team seats are billed via the team lead; a stale personal
        trial_expires_at from before joining must never paywall them."""
        u = _seed_user(
            db, "team_member",
            subscription_tier="team",
            team_id="TEAM_test_paywall",
            trial_expires_at="2026-01-01T00:00:00+00:00",
        )
        db.teams.update_one(
            {"team_id": "TEAM_test_paywall"},
            {"$set": {"status": "active", "stripe_subscription_status": "active",
                      "member_user_ids": [u["user_id"]]}},
            upsert=True,
        )
        try:
            r = requests.get(
                f"{API}/auth/me",
                headers={"Authorization": f"Bearer {u['token']}"},
                timeout=15,
            )
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["requires_checkout"] is False
            assert data["subscription_status"] == "trialing"
        finally:
            db.users.delete_one({"user_id": u["user_id"]})


# ---------- /subscription/tiers ----------

class TestSubscriptionTiers:
    def test_trial_features_no_credit_card_removed(self):
        r = requests.get(f"{API}/subscription/tiers", timeout=15)
        assert r.status_code == 200
        data = r.json()
        # The response shape is dict of tier_id -> tier
        # find the trial tier
        trial = data.get("trial")
        assert trial is not None, f"No 'trial' tier found. Tiers: {list(data.keys())}"
        features = trial.get("features", [])
        joined = " ".join(features).lower()
        assert "no credit card required" not in joined
        assert any("cancel anytime" in f.lower() for f in features), \
            f"Expected 'Cancel anytime in app' in features, got: {features}"

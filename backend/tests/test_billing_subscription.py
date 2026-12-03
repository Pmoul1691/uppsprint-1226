"""Tests for GET /api/billing/subscription — in-app Billing view data source.

Mirrors tests/test_subscription_portal.py: HTTP against the local harness server
(port 8001, local MongoDB), seeding a dedicated TEST_ user in Mongo.  We only
exercise the honest-failure paths that need no live Stripe subscription:

  - auth required (401/403)
  - explicit permanent Pro access for active/pro users with no Stripe customer
  - 503 (or graceful) when the user has a bogus customer id and Stripe rejects

The Stripe-success path (real plan/card/invoices) is NOT asserted here because
Stripe is LIVE and we never write test data through real Stripe.

Run via the shared harness (see conftest.py):

    cd backend && python -m pytest tests/test_billing_subscription.py -v

Never run plain ``pytest`` without this conftest active — it provides the safety
guarantee that the test server points at local MongoDB, not prod Atlas.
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
def billing_user(db):
    """Seed a dedicated ACTIVE test user with NO stripe_customer_id by default."""
    user_id = f"TEST_billing_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "TEST Billing User",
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
def billing_token(billing_user):
    payload = {
        "user_id": billing_user["user_id"],
        "email": billing_user["email"],
        "exp": int(time.time()) + 3600,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


# ---------- auth required ----------
def test_billing_requires_auth():
    r = requests.get(f"{BASE_URL}/api/billing/subscription")
    assert r.status_code in (401, 403), f"expected 401/403, got {r.status_code}: {r.text}"


def test_billing_bad_token():
    r = requests.get(
        f"{BASE_URL}/api/billing/subscription",
        headers={"Authorization": "Bearer not.a.real.jwt"},
    )
    assert r.status_code in (401, 403)


# ---------- permanent Pro (no stripe_customer_id by design) ----------
def test_billing_permanent_pro_when_no_customer(billing_token):
    r = requests.get(
        f"{BASE_URL}/api/billing/subscription",
        headers={"Authorization": f"Bearer {billing_token}"},
    )
    assert r.status_code == 200, f"got {r.status_code}: {r.text}"
    data = r.json()
    assert data.get("has_subscription") is False
    assert data.get("has_pro_access") is True
    assert data.get("access_type") == "permanent"
    # Never fabricate plan/card/history for a user with no Stripe customer.
    assert "plan" not in data
    assert "payment_method" not in data


def test_billing_lapsed_user_has_no_subscription(billing_token, billing_user, db):
    """A lapsed user remains a true empty-billing state, not included Pro."""
    db.users.update_one(
        {"user_id": billing_user["user_id"]},
        {"$set": {"subscription_status": "needs_checkout", "subscription_tier": "free"}},
    )
    try:
        r = requests.get(
            f"{BASE_URL}/api/billing/subscription",
            headers={"Authorization": f"Bearer {billing_token}"},
        )
        assert r.status_code == 200, f"got {r.status_code}: {r.text}"
        data = r.json()
        assert data.get("has_subscription") is False
        assert data.get("has_pro_access") is not True
        # Billing stays reachable so the member can resolve access, but this
        # exception must never reopen the ended-trial workspace.
        workspace = requests.get(
            f"{BASE_URL}/api/commitments",
            headers={"Authorization": f"Bearer {billing_token}"},
        )
        assert workspace.status_code == 402, workspace.text
        assert workspace.json()["detail"]["code"] == "subscription_required"
    finally:
        db.users.update_one(
            {"user_id": billing_user["user_id"]},
            {"$set": {"subscription_status": "active", "subscription_tier": "pro"}},
        )


@pytest.fixture
def oneday_billing_user(db):
    """Use an ended personal trial to isolate durable OneDay entitlements.

    A fresh active/free account receives a seven-day workspace trial during
    authentication, which is independent of whether OneDay access is active.
    """
    user_id = f"TEST_oneday_billing_{uuid.uuid4().hex[:8]}"
    email = f"{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "TEST OneDay Billing User",
        "subscription_status": "expired",
        "subscription_tier": "free",
        "workspace_trial_started_at": "2026-01-01T00:00:00+00:00",
        "trial_expires_at": "2026-01-08T00:00:00+00:00",
        "stripe_customer_id": None,
        "stripe_subscription_id": None,
    })
    token = jwt.encode(
        {
            "user_id": user_id,
            "email": email,
            "exp": int(time.time()) + 3600,
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    yield {"user_id": user_id, "email": email, "token": token}
    db.users.delete_one({"user_id": user_id})
    db.oneday_memberships.delete_many({"user_id": user_id})
    db.oneday_invites.delete_many({"accepted_user_ids": user_id})


def _get_billing(token):
    return requests.get(
        f"{BASE_URL}/api/billing/subscription",
        headers={"Authorization": f"Bearer {token}"},
    )


def _assert_oneday_billing_access(response):
    assert response.status_code == 200, f"got {response.status_code}: {response.text}"
    data = response.json()
    assert {
        "has_subscription": data.get("has_subscription"),
        "has_pro_access": data.get("has_pro_access"),
        "access_type": data.get("access_type"),
        "tier": data.get("tier"),
        "status": data.get("status"),
    } == {
        "has_subscription": False,
        "has_pro_access": True,
        "access_type": "oneday",
        "tier": "pro",
        "status": "active",
    }
    # Included access has no personal Stripe data to report.
    for field in ("plan", "payment_method", "next_charge", "billing_history"):
        assert field not in data


def test_billing_active_oneday_canonical_membership_without_customer(oneday_billing_user, db):
    db.oneday_memberships.insert_one({
        "user_id": oneday_billing_user["user_id"],
        "status": "active",
    })

    _assert_oneday_billing_access(_get_billing(oneday_billing_user["token"]))


def test_billing_monthly_code_claim_without_customer(oneday_billing_user, db):
    db.oneday_invites.insert_one({
        "kind": "monthly_code",
        "accepted_user_ids": [oneday_billing_user["user_id"]],
        "access_rank": 0,
        "role": "student",
    })

    _assert_oneday_billing_access(_get_billing(oneday_billing_user["token"]))


@pytest.mark.parametrize("eligible_personal_trial", [False, True])
def test_billing_inactive_oneday_membership_does_not_grant_access(
    oneday_billing_user, db, eligible_personal_trial,
):
    user_id = oneday_billing_user["user_id"]
    db.oneday_memberships.insert_one({"user_id": user_id, "status": "inactive"})
    db.oneday_invites.insert_one({
        "kind": "monthly_code",
        "accepted_user_ids": [user_id],
        "access_rank": 0,
        "role": "student",
    })
    db.users.update_one(
        {"user_id": user_id},
        {"$set": {"oneday_cohort_member": True}},
    )
    if eligible_personal_trial:
        db.users.update_one(
            {"user_id": user_id},
            {"$set": {"subscription_status": "active", "trial_expires_at": None,
                      "workspace_trial_started_at": None}},
        )

    response = _get_billing(oneday_billing_user["token"])
    assert response.status_code == 200, f"got {response.status_code}: {response.text}"
    data = response.json()
    assert data.get("has_subscription") is False
    assert data.get("access_type") != "oneday"
    if eligible_personal_trial:
        # Personal trial access is independent of an inactive OneDay membership.
        assert data.get("access_type") == "trial"
        assert data.get("has_pro_access") is True
        assert data.get("trial_expires_at")
        assert not db.users.find_one({"user_id": user_id}).get("stripe_subscription_id")
        db.users.update_one({"user_id": user_id}, {"$set": {
            "trial_expires_at": "2020-01-01T00:00:00+00:00",
        }})
        me = requests.get(f"{BASE_URL}/api/auth/me",
                          headers={"Authorization": f"Bearer {oneday_billing_user['token']}"},
                          timeout=15)
        assert me.status_code == 200, me.text
        assert me.json()["requires_checkout"] is True
        assert me.json()["entitlements"]["pro"] is False
    else:
        assert data.get("has_pro_access") is not True


def test_billing_flag_alone_is_not_classified_as_oneday_access(oneday_billing_user, db):
    db.users.update_one(
        {"user_id": oneday_billing_user["user_id"]},
        {"$set": {"oneday_cohort_member": True}},
    )

    response = _get_billing(oneday_billing_user["token"])
    assert response.status_code == 200, f"got {response.status_code}: {response.text}"
    data = response.json()
    assert data.get("has_pro_access") is not True
    assert data.get("access_type") != "oneday"


def test_billing_unexpired_trial_without_customer_is_not_labeled_permanent(oneday_billing_user, db):
    trial_expires_at = time.strftime(
        "%Y-%m-%dT%H:%M:%S+00:00",
        time.gmtime(time.time() + 3600),
    )
    db.users.update_one(
        {"user_id": oneday_billing_user["user_id"]},
        {"$set": {
            "subscription_tier": "pro",
            "subscription_status": "trialing",
            "trial_expires_at": trial_expires_at,
        }},
    )

    response = _get_billing(oneday_billing_user["token"])
    assert response.status_code == 200, f"got {response.status_code}: {response.text}"
    data = response.json()
    assert data.get("has_subscription") is False
    assert data.get("has_pro_access") is True
    assert data.get("access_type") == "trial"
    assert data.get("tier") == "pro"
    assert data.get("status") == "trialing"


# ---------- Stripe error path (bogus customer id) ----------
def test_billing_bogus_customer_fails_honestly(billing_token, billing_user, db):
    """A stored customer id that Stripe rejects must NOT fabricate data:
    either 503 (Stripe error) or {has_subscription: false} — never a fake plan."""
    db.users.update_one(
        {"user_id": billing_user["user_id"]},
        {"$set": {"stripe_customer_id": "cus_TEST_fake_invalid_12345"}},
    )
    try:
        r = requests.get(
            f"{BASE_URL}/api/billing/subscription",
            headers={"Authorization": f"Bearer {billing_token}"},
        )
        assert r.status_code in (200, 503, 500), f"got {r.status_code}: {r.text}"
        if r.status_code == 200:
            data = r.json()
            assert data.get("has_subscription") is False
        elif r.status_code == 503:
            detail = (r.json().get("detail") or "").lower()
            assert "temporarily unavailable" in detail or "billing" in detail
    finally:
        db.users.update_one(
            {"user_id": billing_user["user_id"]},
            {"$unset": {"stripe_customer_id": ""}},
        )

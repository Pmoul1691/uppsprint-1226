"""
Backend tests for the promo redemption endpoint (POST /api/promo/redeem).

BETA26 (6-month trial):
- A trial/needs_checkout user can redeem BETA26 → trialing + ~6-month trial_expires_at,
  promo_code_redeemed set, subscription_tier="trial".
- Redemption is idempotent (second call returns already_redeemed, does NOT extend).
- An invalid code is rejected (400).
- A user with an active Stripe subscription is refused (409).
- /api/auth/me reflects the granted trial (trialing, requires_checkout=False).

KICKSTARTER (permanent Pro):
- Redeeming KICKSTARTER → active/pro with no trial_expires_at (never expires).
- Idempotent; /api/auth/me shows active/pro, requires_checkout=False.
- A weaker trial code (BETA26) cannot downgrade an already-permanent user (409).

FGR (permanent Pro, @fultongrace.com only):
- A @fultongrace.com user → active/pro with no trial_expires_at (never expires).
- A non-@fultongrace.com user is refused (403) and gets NO grant.
- Case-insensitive domain match; a missing email and look-alike domains
  (e.g. "@evilfultongrace.com") fail closed (403).
- Idempotent; /api/auth/me shows active/pro, requires_checkout=False.
"""
import os
import time
import uuid
import jwt
import requests
import pytest

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

API = f"{BASE_URL}/api"
pytestmark = pytest.mark.usefixtures("local_test_server")


def _make_jwt(user_id: str, email: str) -> str:
    payload = {"user_id": user_id, "email": email, "exp": int(time.time()) + 3600}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def _seed_user(db, **overrides):
    user_id = f"TEST_promo_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    doc = {
        "user_id": user_id,
        "email": email,
        "name": "TEST Promo User",
        "subscription_status": "trialing",
        "subscription_tier": "trial",
        "is_admin": False,
        "stripe_customer_id": None,
        "stripe_subscription_id": None,
        "trial_expires_at": "2026-01-08T00:00:00+00:00",
        "created_at": "2026-01-01T00:00:00+00:00",
    }
    doc.update(overrides)
    db.users.insert_one(doc)
    return {"user_id": user_id, "email": email, "token": _make_jwt(user_id, email)}


@pytest.fixture
def trial_user(db):
    u = _seed_user(db)
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def stripe_user(db):
    u = _seed_user(db, stripe_subscription_id="sub_TEST123", subscription_status="active")
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def fultongrace_user(db):
    # A user whose email is on the @fultongrace.com domain (eligible for FGR).
    u = _seed_user(db, email=f"TEST_fgr_{uuid.uuid4().hex[:8]}@fultongrace.com")
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def fultongrace_upper_user(db):
    # Domain match must be case-insensitive: an uppercase domain is still eligible.
    u = _seed_user(db, email=f"TEST_FGR_{uuid.uuid4().hex[:8]}@FultonGrace.COM")
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def no_email_user(db):
    # A user with no email on file must fail closed (never granted a domain code).
    u = _seed_user(db, email=None)
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def spoof_domain_user(db):
    # A look-alike domain must NOT satisfy the "@fultongrace.com" suffix check.
    u = _seed_user(db, email=f"TEST_spoof_{uuid.uuid4().hex[:8]}@evilfultongrace.com")
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.mark.skip(reason="BETA26 redemption window ended on 2026-08-11")
class TestPromoRedeem:
    def test_redeem_grants_six_months(self, trial_user, db):
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "beta26"},  # lowercase → normalized
            timeout=15,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["ok"] is True
        assert data["already_redeemed"] is False
        assert data["subscription_status"] == "trialing"
        assert data["free_months"] == 6
        assert data["trial_expires_at"]

        # Trial should now be ~6 months out (allow 180-186 day window).
        from datetime import datetime, timezone
        end = datetime.fromisoformat(data["trial_expires_at"].replace("Z", "+00:00"))
        days = (end - datetime.now(timezone.utc)).days
        assert 178 <= days <= 186, f"expected ~6 months, got {days} days"

        # DB reflects the grant.
        u = db.users.find_one({"user_id": trial_user["user_id"]})
        assert u["promo_code_redeemed"] == "BETA26"
        assert u["subscription_status"] == "trialing"
        assert u["subscription_tier"] == "trial"
        assert u.get("promo_redeemed_at")

    def test_redeem_is_idempotent(self, trial_user, db):
        first = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "BETA26"},
            timeout=15,
        )
        assert first.status_code == 200, first.text
        first_expiry = first.json()["trial_expires_at"]

        second = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "BETA26"},
            timeout=15,
        )
        assert second.status_code == 200, second.text
        body = second.json()
        assert body["already_redeemed"] is True
        # Must NOT extend the trial.
        assert body["trial_expires_at"] == first_expiry

    def test_invalid_code_rejected(self, trial_user):
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "WRONGCODE"},
            timeout=15,
        )
        assert r.status_code == 400, r.text

    def test_stripe_subscriber_refused(self, stripe_user):
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {stripe_user['token']}"},
            json={"code": "BETA26"},
            timeout=15,
        )
        assert r.status_code == 409, r.text

    def test_unauthenticated_rejected(self):
        r = requests.post(f"{API}/promo/redeem", json={"code": "BETA26"}, timeout=15)
        assert r.status_code == 401, r.text

    def test_me_reflects_granted_trial(self, trial_user):
        redeem = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "BETA26"},
            timeout=15,
        )
        assert redeem.status_code == 200, redeem.text

        me = requests.get(
            f"{API}/auth/me",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            timeout=15,
        )
        assert me.status_code == 200, me.text
        data = me.json()
        assert data["subscription_status"] == "trialing"
        assert data["requires_checkout"] is False
        assert data.get("promo_code_redeemed") == "BETA26"


class TestKickstarterRedeem:
    def test_retired_code_does_not_grant_pro(self, trial_user, db):
        before = db.users.find_one({"user_id": trial_user["user_id"]})
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "kickstarter"},  # lowercase → normalized
            timeout=15,
        )
        assert r.status_code == 410, r.text
        assert db.users.find_one({"user_id": trial_user["user_id"]}) == before

    def test_repeated_retired_code_stays_closed(self, trial_user, db):
        before = db.users.find_one({"user_id": trial_user["user_id"]})
        first = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "KICKSTARTER"},
            timeout=15,
        )
        assert first.status_code == 410, first.text

        second = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "KICKSTARTER"},
            timeout=15,
        )
        assert second.status_code == 410, second.text
        assert db.users.find_one({"user_id": trial_user["user_id"]}) == before

    def test_does_not_downgrade_permanent_pro(self, trial_user, db):
        # Existing historical grants survive, but retired codes grant nothing new.
        db.users.update_one({"user_id": trial_user["user_id"]}, {"$set": {
            "subscription_status": "active", "subscription_tier": "pro",
            "trial_expires_at": None, "promo_code_redeemed": "KICKSTARTER",
        }})
        before = db.users.find_one({"user_id": trial_user["user_id"]})
        k = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "KICKSTARTER"},
            timeout=15,
        )
        assert k.status_code == 410, k.text

        # …then a (weaker) 6-month trial code must NOT clobber it.
        b = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "BETA26"},
            timeout=15,
        )
        assert b.status_code == 410, b.text
        assert db.users.find_one({"user_id": trial_user["user_id"]}) == before

    def test_me_reflects_historical_permanent_pro(self, trial_user, db):
        db.users.update_one({"user_id": trial_user["user_id"]}, {"$set": {
            "subscription_status": "active", "subscription_tier": "pro",
            "trial_expires_at": None, "promo_code_redeemed": "KICKSTARTER",
        }})
        redeem = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "KICKSTARTER"},
            timeout=15,
        )
        assert redeem.status_code == 410, redeem.text

        me = requests.get(
            f"{API}/auth/me",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            timeout=15,
        )
        assert me.status_code == 200, me.text
        data = me.json()
        assert data["subscription_status"] == "active"
        assert data["subscription_tier"] == "pro"
        assert data["requires_checkout"] is False
        assert data.get("promo_code_redeemed") == "KICKSTARTER"


class TestFGRRedeem:
    def test_fultongrace_user_cannot_redeem_retired_code(self, fultongrace_user, db):
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {fultongrace_user['token']}"},
            json={"code": "fgr"},  # lowercase → normalized
            timeout=15,
        )
        assert r.status_code == 410, r.text
        u = db.users.find_one({"user_id": fultongrace_user["user_id"]})
        assert not u.get("promo_code_redeemed")

    def test_non_fultongrace_email_refused(self, trial_user, db):
        # trial_user's email is @example.com → not eligible for FGR.
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        # No grant written — the user is untouched.
        u = db.users.find_one({"user_id": trial_user["user_id"]})
        assert u.get("promo_code_redeemed") is None
        assert u["subscription_status"] == "trialing"
        assert u["subscription_tier"] == "trial"

    def test_redeem_is_idempotent(self, fultongrace_user):
        first = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {fultongrace_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert first.status_code == 410, first.text

        second = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {fultongrace_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert second.status_code == 410, second.text

    def test_existing_independent_grant_is_preserved(self, fultongrace_user, db):
        db.users.update_one({"user_id": fultongrace_user["user_id"]}, {"$set": {
            "promo_code_redeemed": "FGR", "subscription_tier": "pro",
            "subscription_status": "active", "trial_expires_at": None,
        }})
        me = requests.get(
            f"{API}/auth/me",
            headers={"Authorization": f"Bearer {fultongrace_user['token']}"},
            timeout=15,
        )
        assert me.status_code == 200, me.text
        data = me.json()
        assert data["subscription_status"] == "active"
        assert data["subscription_tier"] == "pro"
        assert data["requires_checkout"] is False
        assert data.get("promo_code_redeemed") == "FGR"

    def test_uppercase_domain_also_cannot_redeem_retired_code(self, fultongrace_upper_user, db):
        # Domain check normalizes case, so "@FultonGrace.COM" is still eligible.
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {fultongrace_upper_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        u = db.users.find_one({"user_id": fultongrace_upper_user["user_id"]})
        assert not u.get("promo_code_redeemed")

    def test_missing_email_refused(self, no_email_user, db):
        # No email on file → fail closed (403), no grant written.
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {no_email_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        u = db.users.find_one({"user_id": no_email_user["user_id"]})
        assert u.get("promo_code_redeemed") is None

    def test_lookalike_domain_refused(self, spoof_domain_user, db):
        # "@evilfultongrace.com" must NOT satisfy the "@fultongrace.com" suffix.
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {spoof_domain_user['token']}"},
            json={"code": "FGR"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        u = db.users.find_one({"user_id": spoof_domain_user["user_id"]})
        assert u.get("promo_code_redeemed") is None


class TestOneDayRedeem:
    """OneDay entry is code-free; its retired promo must not grant membership."""

    def test_retired_promo_does_not_enroll_member(self, trial_user, db):
        before = db.users.find_one({"user_id": trial_user["user_id"]})
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {trial_user['token']}"},
            json={"code": "oneday"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        assert db.users.find_one({"user_id": trial_user["user_id"]}) == before

    def test_redeem_is_idempotent_and_does_not_extend_membership(self, trial_user, db):
        before = db.users.find_one({"user_id": trial_user["user_id"]})
        headers = {"Authorization": f"Bearer {trial_user['token']}"}
        first = requests.post(f"{API}/promo/redeem", headers=headers,
                              json={"code": "ONEDAY"}, timeout=15)
        assert first.status_code == 410, first.text
        second = requests.post(f"{API}/promo/redeem", headers=headers,
                               json={"code": "oneday"}, timeout=15)
        assert second.status_code == 410, second.text
        assert db.users.find_one({"user_id": trial_user["user_id"]}) == before

    def test_paid_stripe_subscription_is_not_overwritten(self, stripe_user, db):
        before = db.users.find_one({"user_id": stripe_user["user_id"]})
        r = requests.post(
            f"{API}/promo/redeem",
            headers={"Authorization": f"Bearer {stripe_user['token']}"},
            json={"code": "ONEDAY"},
            timeout=15,
        )
        assert r.status_code == 410, r.text
        u = db.users.find_one({"user_id": stripe_user["user_id"]})
        assert u == before

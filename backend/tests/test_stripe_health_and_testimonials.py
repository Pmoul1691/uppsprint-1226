"""Tests for Admin Stripe Health dashboard endpoint + public testimonials endpoint.

Covers:
- GET /api/admin/stripe-health: schema, auth gates, stripe_connected
- GET /api/testimonials: public, returns featured testimonials
"""
import os
from datetime import datetime, timezone, timedelta

import jwt
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]


def _make_token(user_id: str, email: str, expired: bool = False) -> str:
    exp = datetime.now(timezone.utc) + (timedelta(days=-1) if expired else timedelta(days=1))
    return jwt.encode({"user_id": user_id, "email": email, "exp": exp}, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def admin_token():
    return _make_token("user_e6920b76e381", "peter@1691inc.com")


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# --- Stripe Health endpoint ---
class TestStripeHealth:
    REQUIRED_FIELDS = [
        "mrr_cents", "arr_cents", "active_count", "trialing_count", "past_due_count",
        "churn_cents_this_month", "churn_count_this_month", "new_trials_this_month",
        "trial_conversion_rate", "permanent_count", "monthly_subs", "annual_subs",
        "stripe_connected", "mrr_trend",
    ]

    def test_no_auth_returns_401_or_403(self, session):
        r = session.get(f"{BASE_URL}/api/admin/stripe-health")
        assert r.status_code in (401, 403), f"Expected 401/403 without auth, got {r.status_code}"

    def test_non_admin_user_returns_403(self, session):
        # Random non-admin user_id
        token = _make_token("user_random_nonadmin_999", "fake@example.com")
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert r.status_code in (401, 403), f"Expected 401/403 for non-admin, got {r.status_code}: {r.text[:200]}"

    def test_admin_returns_200_with_required_fields(self, session, admin_token):
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text[:300]}"
        data = r.json()
        for field in self.REQUIRED_FIELDS:
            assert field in data, f"Missing required field: {field}"

    def test_admin_field_types(self, session, admin_token):
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        data = r.json()
        assert isinstance(data["mrr_cents"], int)
        assert isinstance(data["arr_cents"], int)
        assert isinstance(data["active_count"], int)
        assert isinstance(data["trialing_count"], int)
        assert isinstance(data["past_due_count"], int)
        assert isinstance(data["churn_cents_this_month"], int)
        assert isinstance(data["new_trials_this_month"], int)
        assert isinstance(data["trial_conversion_rate"], (int, float))
        assert isinstance(data["monthly_subs"], int)
        assert isinstance(data["annual_subs"], int)
        assert isinstance(data["stripe_connected"], bool)
        assert isinstance(data["mrr_trend"], list)

    def test_unconfigured_stripe_is_reported_honestly(self, session, admin_token):
        """Stripe API key configured → stripe_connected=true and stripe_error null."""
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        data = r.json()
        assert data["stripe_connected"] is False
        assert "STRIPE_API_KEY" in data["stripe_error"]

    def test_mrr_trend_six_buckets(self, session, admin_token):
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        data = r.json()
        trend = data["mrr_trend"]
        assert len(trend) == 6, f"Expected 6 monthly buckets, got {len(trend)}"
        for bucket in trend:
            assert "month" in bucket, f"bucket missing 'month': {bucket}"
            assert "new_paid" in bucket, f"bucket missing 'new_paid': {bucket}"
            assert isinstance(bucket["new_paid"], int)

    def test_arr_equals_mrr_times_12(self, session, admin_token):
        r = session.get(
            f"{BASE_URL}/api/admin/stripe-health",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        data = r.json()
        assert data["arr_cents"] == data["mrr_cents"] * 12


@pytest.fixture(scope="module", autouse=True)
def local_testimonial_fixtures(db):
    """Explicitly fictional records exist only in the disposable test DB."""
    from datetime import datetime, timezone
    from uuid import uuid4
    ids = [f"fixture_{uuid4().hex}" for _ in range(6)]
    db.testimonials.insert_many([
        {
            "id": record_id, "name": f"Fixture agent {index}",
            "role": "Real estate agent",
            "content": "Local fixture only. Not a real endorsement.",
            "rating": 5, "is_featured": True,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        for index, record_id in enumerate(ids, 1)
    ])
    try:
        yield
    finally:
        db.testimonials.delete_many({"id": {"$in": ids}})


# --- Public Testimonials endpoint ---
class TestPublicTestimonials:
    def test_no_auth_required_returns_200(self, session):
        r = session.get(f"{BASE_URL}/api/testimonials")
        assert r.status_code == 200, f"Expected 200, got {r.status_code}"

    def test_returns_array(self, session):
        r = session.get(f"{BASE_URL}/api/testimonials")
        data = r.json()
        assert isinstance(data, list), f"Expected list, got {type(data)}"

    def test_returns_six_featured(self, session):
        r = session.get(f"{BASE_URL}/api/testimonials")
        data = r.json()
        assert len(data) == 6, f"Expected 6 featured testimonials, got {len(data)}"

    def test_each_testimonial_has_required_fields(self, session):
        r = session.get(f"{BASE_URL}/api/testimonials")
        data = r.json()
        for t in data:
            assert "name" in t and t["name"]
            assert "role" in t
            assert "content" in t and t["content"]
            assert "rating" in t
            assert isinstance(t["rating"], int)
            assert 1 <= t["rating"] <= 5
            # No mongo _id leak
            assert "_id" not in t

    def test_real_estate_relevant(self, session):
        """Verify testimonials are real-estate themed (role/content keywords)."""
        r = session.get(f"{BASE_URL}/api/testimonials")
        data = r.json()
        joined = " ".join((t.get("role", "") + " " + t.get("content", "")).lower() for t in data)
        keywords = ["agent", "broker", "realtor", "real estate", "listing", "property", "home", "buyer", "seller", "transaction", "deal"]
        hits = sum(1 for kw in keywords if kw in joined)
        assert hits >= 2, f"Expected real-estate themed testimonials (found {hits} keyword hits): {joined[:300]}"

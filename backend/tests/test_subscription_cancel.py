"""Tests for in-app subscription cancellation flow.

Covers:
- POST /api/subscription/cancel (auth gate, validation, no-active-sub, coaching abort)
- POST /api/subscription/resume (auth gate, no-sub error)
- GET  /api/subscription/admin/cancellation-feedback (auth + admin gate, returns shape)
- POST /api/subscription/admin/portal-config (auth + admin gate ONLY — DO NOT submit as admin)
- Webhook fallback code path inspection in server_legacy_routes.py
"""
import os
import jwt
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
ADMIN_USER_ID = "user_e6920b76e381"
ADMIN_EMAIL = "peter@1691inc.com"
TEST_MARKER = "TEST_CANCEL_FLOW_MARKER"

# Need a frontend env reference too — falls back to default test user
def _make_token(user_id: str) -> str:
    return jwt.encode({"user_id": user_id}, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="session")
def admin_token():
    return _make_token(ADMIN_USER_ID)


@pytest.fixture(scope="session")
def mongo_db():
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    client = MongoClient(mongo_url)
    yield client[db_name]
    # Cleanup any docs we created with our marker
    client[db_name].cancellation_feedback.delete_many({"comment": TEST_MARKER})
    client[db_name].cancellation_feedback.delete_many({"user_id": ADMIN_USER_ID, "comment": {"$regex": "TEST_"}})
    client.close()


# ============================================
# POST /api/subscription/cancel — auth + validation
# ============================================
class TestCancelAuth:
    def test_cancel_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/subscription/cancel", json={"reason": "not_using"})
        assert r.status_code == 401, f"expected 401, got {r.status_code}: {r.text}"

    def test_cancel_invalid_reason(self, admin_token):
        r = requests.post(
            f"{BASE_URL}/api/subscription/cancel",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"reason": "bogus_reason"},
        )
        assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text}"
        body = r.json()
        assert "reason" in (body.get("detail") or "").lower() or "must be one of" in (body.get("detail") or "")

    def test_cancel_no_active_subscription_for_admin(self, admin_token, mongo_db):
        """Peter has no stripe_subscription_id; verifies the no-sub branch + persistence."""
        r = requests.post(
            f"{BASE_URL}/api/subscription/cancel",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"reason": "not_using", "comment": TEST_MARKER, "allow_followup": False},
        )
        assert r.status_code == 200, f"got {r.status_code}: {r.text}"
        data = r.json()
        assert data.get("canceled_at_period_end") is False
        assert data.get("no_active_subscription") is True

        # Verify persistence
        doc = mongo_db.cancellation_feedback.find_one({"comment": TEST_MARKER, "reason_key": "not_using"})
        assert doc is not None, "feedback doc not persisted"
        assert doc["user_id"] == ADMIN_USER_ID
        assert doc["user_email"] == ADMIN_EMAIL
        assert doc["reason_label"] == "I'm not using it consistently."
        assert doc["allow_followup"] is False
        assert doc["source"] == "in_app"
        assert doc["outcome"] == "no_active_subscription"
        assert "created_at" in doc

    def test_cancel_coaching_aborts_and_emails(self, admin_token, mongo_db):
        marker = TEST_MARKER + "_COACHING"
        r = requests.post(
            f"{BASE_URL}/api/subscription/cancel",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"reason": "coaching", "comment": marker, "allow_followup": True},
        )
        assert r.status_code == 200, f"got {r.status_code}: {r.text}"
        data = r.json()
        assert data.get("aborted") is True
        assert data.get("reason") == "coaching_upsell"

        doc = mongo_db.cancellation_feedback.find_one({"comment": marker})
        assert doc is not None
        assert doc["outcome"] == "aborted_for_coaching_upsell"
        assert doc["allow_followup"] is True
        # cleanup
        mongo_db.cancellation_feedback.delete_many({"comment": marker})

    def test_cancel_comment_too_long(self, admin_token):
        big = "x" * 2500
        r = requests.post(
            f"{BASE_URL}/api/subscription/cancel",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"reason": "not_using", "comment": big},
        )
        # Pydantic should reject > 2000 chars
        assert r.status_code in (400, 422), f"expected 400/422 for long comment, got {r.status_code}"


# ============================================
# POST /api/subscription/resume
# ============================================
class TestResume:
    def test_resume_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/subscription/resume")
        assert r.status_code == 401

    def test_resume_no_active_subscription(self, admin_token):
        r = requests.post(
            f"{BASE_URL}/api/subscription/resume",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert r.status_code == 400, f"expected 400, got {r.status_code}: {r.text}"


# ============================================
# Admin endpoints
# ============================================
class TestAdminFeedback:
    def test_admin_feedback_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/subscription/admin/cancellation-feedback")
        assert r.status_code == 401

    def test_admin_feedback_forbids_non_admin(self):
        # Use a fake user_id that won't be in DB → 401, OR a real non-admin → 403
        # We use a random non-existent user_id which yields 401 ("User not found")
        non_admin_token = _make_token("user_nonexistent_xyz")
        r = requests.get(
            f"{BASE_URL}/api/subscription/admin/cancellation-feedback",
            headers={"Authorization": f"Bearer {non_admin_token}"},
        )
        assert r.status_code in (401, 403)

    def test_admin_feedback_returns_shape(self, admin_token):
        r = requests.get(
            f"{BASE_URL}/api/subscription/admin/cancellation-feedback",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert r.status_code == 200, f"{r.status_code}: {r.text}"
        data = r.json()
        assert "items" in data and isinstance(data["items"], list)
        assert "counts" in data and isinstance(data["counts"], dict)
        assert "reasons" in data and isinstance(data["reasons"], dict)
        # Verify all 6 reason keys
        expected_keys = {"not_using", "business_slow", "stepping_back", "coaching", "missing_feature", "other"}
        assert expected_keys.issubset(set(data["reasons"].keys()))


class TestAdminPortalConfigGate:
    """ONLY test the auth gate. Do NOT actually call as admin (would create real Stripe config)."""

    def test_portal_config_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/subscription/admin/portal-config")
        assert r.status_code == 401

    def test_portal_config_forbids_non_admin(self):
        non_admin_token = _make_token("user_nonexistent_xyz")
        r = requests.post(
            f"{BASE_URL}/api/subscription/admin/portal-config",
            headers={"Authorization": f"Bearer {non_admin_token}"},
        )
        assert r.status_code in (401, 403)


# ============================================
# Webhook fallback code path verification (static check)
# ============================================
class TestWebhookFallback:
    def test_webhook_inserts_stripe_portal_feedback(self):
        """Check that the new code block exists in server_legacy_routes.py around the deleted webhook handler."""
        from pathlib import Path
        path = Path(__file__).parents[1] / "server_legacy_routes.py"
        with open(path) as f:
            content = f.read()
        assert "cancellation_feedback" in content
        assert '"source": "stripe_portal"' in content
        assert "ultradia_cancel_reason" in content

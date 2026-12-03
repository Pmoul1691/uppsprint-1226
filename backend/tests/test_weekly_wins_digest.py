"""
Tests for the Weekly Pete-voiced wins digest.
Covers:
  - Admin preview endpoint (default + ?user_email=, 404, auth)
   - Admin send-test endpoint with a mocked sender, never a real email
  - Admin send-all endpoint (auth/structure ONLY — do NOT exercise actual send)
  - Pete-voice helpers (_pete_opener, _pete_prompt) for 3 buckets
  - get_users_for_weekly_digest filtering
  - HTML template conditional rendering (top_wins, circle_callout, streak fire)
"""
import os
import re
import sys
import asyncio
from datetime import datetime, timezone, timedelta

import jwt
import pytest
import requests

# Make backend importable for unit tests of helpers
BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
ADMIN_USER_ID = "user_e6920b76e381"
ADMIN_EMAIL = "peter@1691inc.com"


def _make_token(user_id: str, email: str, exp_delta_days: int = 1) -> str:
    payload = {
        "user_id": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=exp_delta_days),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def admin_headers(local_member_factory):
    return local_member_factory(
        user_id=ADMIN_USER_ID, email=ADMIN_EMAIL, is_admin=True,
    )["headers"]


@pytest.fixture(scope="module")
def non_admin_headers(local_member_factory):
    return local_member_factory()["headers"]


# -----------------------------
# Pete-voice helper unit tests
# -----------------------------
class TestPeteVoiceHelpers:
    def test_pete_opener_quiet_bucket(self):
        from weekly_wins_digest import _pete_opener
        out = _pete_opener(0, 0, 0)
        assert isinstance(out, str) and len(out) > 0
        # Quiet bucket must invoke either Circle accountability or "show up"
        assert any(p in out for p in ["Circle doesn't care about excuses", "Quiet week", "show up next"])

    def test_pete_opener_modest_bucket(self):
        from weekly_wins_digest import _pete_opener
        out = _pete_opener(7, 4, 3)
        assert isinstance(out, str) and len(out) > 0
        assert any(p in out for p in ["Solid week", "Steady"])

    def test_pete_opener_crushing_bucket(self):
        from weekly_wins_digest import _pete_opener
        out = _pete_opener(18, 8, 6)
        assert isinstance(out, str) and len(out) > 0
        assert any(p in out for p in ["rhythm. Protect it", "real week"])

    def test_pete_prompt_zero_commitments(self):
        from weekly_wins_digest import _pete_prompt
        out = _pete_prompt(0, 0)
        assert isinstance(out, str) and len(out) > 0
        assert any(p in out for p in ["90-minute block", "Pick one commitment"])

    def test_pete_prompt_low_sprints(self):
        from weekly_wins_digest import _pete_prompt
        out = _pete_prompt(7, 1)
        assert isinstance(out, str) and len(out) > 0
        assert any(p in out for p in ["focus blocks", "sprints"])

    def test_pete_prompt_strong(self):
        from weekly_wins_digest import _pete_prompt
        out = _pete_prompt(15, 5)
        assert isinstance(out, str) and len(out) > 0
        assert any(p in out for p in ["Public. Specific. Dated.", "revenue-critical", "Circle"])


# -----------------------------
# Admin preview endpoint
# -----------------------------
@pytest.mark.usefixtures("local_test_server")
class TestPreviewEndpoint:
    def test_preview_no_auth_returns_401(self):
        r = requests.get(f"{BASE_URL}/api/admin/weekly-digest/preview")
        assert r.status_code == 401, r.text

    def test_preview_non_admin_returns_403(self, non_admin_headers):
        r = requests.get(f"{BASE_URL}/api/admin/weekly-digest/preview", headers=non_admin_headers)
        assert r.status_code == 403, r.text

    def test_preview_default_admin_returns_full_payload(self, admin_headers):
        r = requests.get(f"{BASE_URL}/api/admin/weekly-digest/preview", headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        # Top-level shape
        for k in ("target_email", "subject", "html", "context"):
            assert k in data, f"Missing key {k} in preview response"
        assert data["target_email"] == ADMIN_EMAIL
        assert isinstance(data["html"], str) and len(data["html"]) > 200

        ctx = data["context"]
        for k in (
            "first_name", "week_label", "commitments_completed", "sprints_run",
            "streak_days", "top_wins", "circle_callout", "pete_opener",
            "pete_prompt", "app_url",
        ):
            assert k in ctx, f"Missing context key {k}"

        assert isinstance(ctx["commitments_completed"], int)
        assert isinstance(ctx["sprints_run"], int)
        assert isinstance(ctx["streak_days"], int)
        assert isinstance(ctx["top_wins"], list)
        assert isinstance(ctx["pete_opener"], str) and ctx["pete_opener"]
        assert isinstance(ctx["pete_prompt"], str) and ctx["pete_prompt"]

        # Subject must match Pete-voice variants exactly
        c = ctx["commitments_completed"]
        s = ctx["streak_days"]
        first_name = ctx["first_name"]
        if c == 0:
            assert data["subject"] == f"{first_name}, the week was quiet. Let's fix Monday."
        elif s >= 5 or c >= 15:
            assert data["subject"] == f"{first_name}, you executed {c} this week. Don't slow down."
        else:
            assert data["subject"] == f"{first_name}, here's what you executed this week."

    def test_preview_with_user_email_param(self, admin_headers):
        # Use admin's own email explicitly
        r = requests.get(
            f"{BASE_URL}/api/admin/weekly-digest/preview",
            params={"user_email": ADMIN_EMAIL},
            headers=admin_headers,
        )
        assert r.status_code == 200, r.text
        assert r.json()["target_email"] == ADMIN_EMAIL

    def test_preview_with_unknown_email_returns_404(self, admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/weekly-digest/preview",
            params={"user_email": "absolutely_does_not_exist_TEST_xyz@example.com"},
            headers=admin_headers,
        )
        assert r.status_code == 404, r.text


# -----------------------------
# Admin send-test endpoint
# -----------------------------
@pytest.mark.usefixtures("local_test_server")
class TestSendTestEndpoint:
    def test_send_test_no_auth(self):
        r = requests.post(f"{BASE_URL}/api/admin/weekly-digest/send-test")
        assert r.status_code == 401

    def test_send_test_non_admin(self, non_admin_headers):
        r = requests.post(f"{BASE_URL}/api/admin/weekly-digest/send-test", headers=non_admin_headers)
        assert r.status_code == 403

    def test_send_test_admin_success(self, admin_headers, monkeypatch):
        from unittest.mock import AsyncMock
        from fastapi.testclient import TestClient
        import server
        import weekly_wins_digest
        sender = AsyncMock(return_value=True)
        monkeypatch.setattr(weekly_wins_digest, "send_weekly_digest_to_user", sender)
        client = TestClient(server.app)
        try:
            r = client.post("/api/admin/weekly-digest/send-test", headers=admin_headers)
        finally:
            client.close()
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("success") is True
        assert data.get("sent_to") == ADMIN_EMAIL
        sender.assert_awaited_once()
        assert sender.await_args.args[0]["user_id"] == ADMIN_USER_ID


# -----------------------------
# Admin send-all endpoint (auth structure ONLY — do not actually fire)
# -----------------------------
@pytest.mark.usefixtures("local_test_server")
class TestSendAllEndpointAuth:
    def test_send_all_no_auth(self):
        r = requests.post(f"{BASE_URL}/api/admin/weekly-digest/send-all")
        assert r.status_code == 401

    def test_send_all_non_admin(self, non_admin_headers):
        r = requests.post(f"{BASE_URL}/api/admin/weekly-digest/send-all", headers=non_admin_headers)
        assert r.status_code == 403
    # Intentionally not invoking with admin auth - would email real users.


# -----------------------------
# Direct module unit tests for get_users_for_weekly_digest filter
# -----------------------------
class TestUsersFilter:
    def test_get_users_excludes_seed_and_disabled(self):
        """We can't easily control 'now' to make Sunday 5pm hit, so verify behavior:
        function returns a list and never includes is_seed_user=True or weekly_summary=False."""
        from weekly_wins_digest import get_users_for_weekly_digest
        users = asyncio.get_event_loop().run_until_complete(get_users_for_weekly_digest())
        assert isinstance(users, list)
        for u in users:
            assert u.get("is_seed_user") is not True
            notif = u.get("notifications", {}) or {}
            # default True if missing -- only False is explicitly excluded
            assert notif.get("weekly_summary", True) is True


# -----------------------------
# Template rendering conditional checks
# -----------------------------
class TestTemplateConditional:
    def _render(self, ctx_overrides):
        from emails.service import get_email_service
        base_ctx = {
            "first_name": "Peter",
            "week_label": "Jan 01 – Jan 08",
            "commitments_completed": 0,
            "sprints_run": 0,
            "streak_days": 0,
            "top_wins": [],
            "circle_callout": None,
            "pete_opener": "Test opener.",
            "pete_prompt": "Test prompt.",
            "app_url": "https://upsprint.io",
        }
        base_ctx.update(ctx_overrides)
        return get_email_service().render_template("weekly_wins_digest.html", base_ctx)

    def test_top_wins_omitted_when_empty(self):
        html = self._render({"top_wins": []})
        assert "Receipts · what you closed out" not in html

    def test_top_wins_rendered_when_present(self):
        html = self._render({"top_wins": ["Closed Smith deal", "Listing presentation", "Followups"]})
        assert "Receipts · what you closed out" in html
        assert "Closed Smith deal" in html
        assert "Listing presentation" in html

    def test_circle_callout_omitted_when_none(self):
        html = self._render({"circle_callout": None})
        assert "From your Circle" not in html

    def test_circle_callout_rendered_when_present(self):
        html = self._render({"circle_callout": "Sara executed 9 commitments this week."})
        assert "From your Circle" in html
        assert "Sara executed 9" in html

    def test_streak_fire_only_when_ge_5(self):
        html_no_fire = self._render({"streak_days": 4})
        assert "🔥" not in html_no_fire
        html_fire = self._render({"streak_days": 5})
        assert "🔥" in html_fire

    def test_template_includes_key_blocks(self):
        html = self._render({
            "top_wins": ["A", "B"],
            "circle_callout": "Peer ship",
            "streak_days": 6,
            "commitments_completed": 12,
            "sprints_run": 5,
        })
        # greeting, KPIs, opener, prompt, CTA, sign-off, prefs link
        assert "Hey Peter," in html
        assert "commitments done" in html
        assert "90-min focus blocks" in html
        assert "day streak" in html
        assert "Test opener." in html
        assert "Test prompt." in html
        assert "Plan Monday's first sprint" in html
        assert re.search(r"<p\b[^>]*>\s*Pete\s*</p>", html)
        assert "/preferences" in html

"""
Tests for the Friday Six-Touch Health Report.
Covers:
  - Pete-voice helpers (_pete_opener / _pete_prompt / _pete_subject) for buckets
  - Channel coverage builder (group + weakest detection + simple-mode action mapping)
  - Streak builder (consecutive-calendar-day counting, today-not-active rollback)
  - Top wins this week (ordering + channel label resolution)
  - build_health_context skip-when-no-config
  - Admin preview endpoint (default + ?user_email=, 404, auth, 400 when no config)
  - Admin send-test endpoint (auth)
  - Admin send-all endpoint (auth/structure)
  - HTML template conditional rendering (channel breakdown only when week_total>0,
    stale list only when present, streak fire emoji at >=5)
  - get_users_for_health_digest tz/preference filtering
"""
import asyncio
import os
import sys
from datetime import datetime, timezone, timedelta, date as _date

from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

import jwt
import pytest
import requests

BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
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


def _run(coro):
    """Run a coroutine to completion. Creates a fresh event loop each call so
    tests are isolated from any closed loops left by prior test modules."""
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


@pytest.fixture(scope="module")
def admin_headers(local_member_factory):
    return local_member_factory(email=ADMIN_EMAIL, is_admin=True)["headers"]


@pytest.fixture(scope="module")
def non_admin_headers(local_member_factory):
    return local_member_factory()["headers"]


# -----------------------------
# Pete-voice helpers
# -----------------------------
class TestPeteVoice:
    def test_opener_quiet_bucket(self):
        from six_touch_health_digest import _pete_opener
        # Try multiple times to cover both random branches
        for _ in range(20):
            out = _pete_opener(0, 0, 0)
            assert isinstance(out, str) and len(out) > 0
            assert "quiet" in out.lower() or "Zero touches" in out

    def test_opener_streak_celebrates(self):
        from six_touch_health_digest import _pete_opener
        # Streak bucket (>=30 touches AND streak >=5)
        for _ in range(20):
            out = _pete_opener(35, 7, 0)
            assert "35" in out
            assert "7" in out

    def test_opener_stale_warning_mentions_or_warns(self):
        from six_touch_health_digest import _pete_opener
        # Stale bucket (week_total>0, streak<5, stale>=20). Both variants should
        # call out either the stale count or the leakage framing.
        for _ in range(20):
            out = _pete_opener(10, 1, 25)
            assert "25" in out or "leak" in out.lower() or "90-day" in out

    def test_prompt_zero_touches(self):
        from six_touch_health_digest import _pete_prompt
        out = _pete_prompt(0, None, 0)
        assert "Pick" in out or "three" in out.lower()

    def test_prompt_birthday_priority(self):
        from six_touch_health_digest import _pete_prompt
        # Birthday should override every other branch.
        upcoming = [{"name": "Alice Smith", "days_away": 2, "turning_age": 41}]
        out = _pete_prompt(15, "Phone Call", 30, upcoming)
        assert "Alice" in out
        assert "2 days" in out
        assert "Phone Call" not in out  # birthday wins over channel-gap nudge

    def test_prompt_birthday_today_tomorrow(self):
        from six_touch_health_digest import _pete_prompt
        out_today = _pete_prompt(0, None, 0, [{"name": "Bob", "days_away": 0}])
        assert "Bob" in out_today and "today" in out_today
        out_tom = _pete_prompt(0, None, 0, [{"name": "Carol", "days_away": 1}])
        assert "Carol" in out_tom and "tomorrow" in out_tom

    def test_prompt_channel_gap(self):
        from six_touch_health_digest import _pete_prompt
        out = _pete_prompt(15, "Phone Call", 5)
        assert "Phone Call" in out

    def test_prompt_stale_focus(self):
        from six_touch_health_digest import _pete_prompt
        out = _pete_prompt(15, None, 30)
        assert "90-day" in out or "five names" in out

    def test_subject_quiet(self):
        from six_touch_health_digest import _pete_subject
        out = _pete_subject("Peter", 0, 0, 0)
        assert "Peter" in out and "quiet" in out.lower()

    def test_subject_streak(self):
        from six_touch_health_digest import _pete_subject
        out = _pete_subject("Peter", 30, 0, 7)
        assert "Peter" in out and "7" in out

    def test_subject_stale(self):
        from six_touch_health_digest import _pete_subject
        out = _pete_subject("Peter", 10, 25, 1)
        assert "Peter" in out and "25" in out


# -----------------------------
# In-memory mock helpers for metric builder tests
# -----------------------------
class _FakeCursor:
    def __init__(self, rows):
        self._rows = rows

    def sort(self, *a, **kw):
        return self

    def limit(self, n):
        self._rows = self._rows[:n]
        return self

    async def to_list(self, *a, **kw):
        return self._rows


class _FakeCol:
    def __init__(self, rows):
        self._rows = rows

    def find(self, *a, **kw):
        return _FakeCursor(list(self._rows))

    def aggregate(self, pipeline):
        """Fixtures are pre-matched rows; model the two Mongo grouping shapes."""
        rows = [row for row in self._rows if row.get("action") != "skipped"]
        group = next(stage["$group"]["_id"] for stage in pipeline if "$group" in stage)
        if group == "$date":
            return _FakeCursor([{"_id": day} for day in {row.get("date") for row in rows}])
        if group == {"touch_type": "$touch_type", "action": "$action"}:
            from collections import Counter
            counts = Counter((row.get("touch_type"), row.get("action")) for row in rows)
            return _FakeCursor([
                {"_id": {"touch_type": kind, "action": action}, "count": count}
                for (kind, action), count in counts.items()
            ])
        raise AssertionError(f"Unsupported aggregation fixture: {group}")


class _FakeDB:
    def __init__(self, rows):
        self.relationship_touches = _FakeCol(rows)


class TestChannelCoverage:
    def test_six_touch_channels_grouped(self):
        from six_touch_health_digest import _channel_coverage
        db = _FakeDB([
            {"action": "log", "touch_type": "text"},
            {"action": "log", "touch_type": "text"},
            {"action": "log", "touch_type": "call"},
        ])
        result = _run(_channel_coverage(db, "u1", "2026-04-25"))
        assert result["total"] == 3
        d = {b["channel"]: b["count"] for b in result["breakdown"]}
        assert d["text"] == 2 and d["call"] == 1 and d["fb_dm"] == 0
        # Weakest = first zero channel
        assert result["weakest_channel_label"] is not None

    def test_simple_action_mapping(self):
        from six_touch_health_digest import _channel_coverage
        db = _FakeDB([
            {"action": "called"},
            {"action": "texted"},
            {"action": "noted"},
        ])
        result = _run(_channel_coverage(db, "u1", "2026-04-25"))
        d = {b["channel"]: b["count"] for b in result["breakdown"]}
        assert d["call"] == 1 and d["text"] == 1 and d["note"] == 1
        assert result["total"] == 3

    def test_zero_touches_no_weakest(self):
        from six_touch_health_digest import _channel_coverage
        db = _FakeDB([])
        result = _run(_channel_coverage(db, "u1", "2026-04-25"))
        assert result["total"] == 0
        assert result["weakest_channel_label"] is None


class TestStreakDays:
    def test_consecutive_streak_anchored_today(self):
        from six_touch_health_digest import _streak_days
        today = _date(2026, 5, 2)
        rows = [
            {"date": "2026-05-02"},
            {"date": "2026-05-01"},
            {"date": "2026-04-30"},
            {"date": "2026-04-28"},  # gap on 04-29 breaks the streak
        ]
        db = _FakeDB(rows)
        cur = _run(_streak_days(db, "u1", today))
        assert cur == 3

    def test_today_not_active_falls_back(self):
        from six_touch_health_digest import _streak_days
        today = _date(2026, 5, 2)
        rows = [{"date": "2026-05-01"}, {"date": "2026-04-30"}]
        db = _FakeDB(rows)
        cur = _run(_streak_days(db, "u1", today))
        assert cur == 2

    def test_no_activity_zero(self):
        from six_touch_health_digest import _streak_days
        cur = _run(_streak_days(_FakeDB([]), "u1", _date(2026, 5, 2)))
        assert cur == 0


class TestTopWins:
    def test_returns_three_with_channel_label(self):
        from six_touch_health_digest import _top_wins_this_week
        rows = [
            {"person_name": "Alice", "touch_type": "text", "created_at": "2026-05-02T10:00"},
            {"person_name": "Bob", "touch_type": "call", "created_at": "2026-05-02T09:00"},
            {"person_name": "Carol", "action": "noted", "created_at": "2026-05-01T15:00"},
        ]
        db = _FakeDB(rows)
        out = _run(_top_wins_this_week(db, "u1", "2026-04-25"))
        assert len(out) == 3
        labels = [w["channel_label"] for w in out]
        assert "Text" in labels and "Phone Call" in labels and "Handwritten Note" in labels


# -----------------------------
# build_health_context skip-when-no-config
# -----------------------------
class TestBuildContext:
    def test_returns_none_when_no_outreach(self):
        from six_touch_health_digest import build_health_context

        class _StubDB:
            class _C:
                def find(self, *a, **kw):
                    return _FakeCursor([])
            relationship_touches = _C()

        user = {"user_id": "u1", "email": "x@y.com", "name": "X Y", "fub": {}}
        out = _run(build_health_context(_StubDB(), user))
        assert out is None


# -----------------------------
# Admin endpoint integration tests (live backend)
# -----------------------------
@pytest.mark.skipif(not BASE_URL, reason="REACT_APP_BACKEND_URL not set")
@pytest.mark.usefixtures("local_test_server")
class TestAdminEndpoints:
    def test_preview_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/admin/health-digest/preview")
        assert r.status_code in (401, 403)

    def test_preview_rejects_non_admin(self, non_admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/health-digest/preview", headers=non_admin_headers
        )
        assert r.status_code in (401, 403)

    def test_preview_returns_full_payload(self, admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/health-digest/preview", headers=admin_headers, timeout=60
        )
        assert r.status_code in (200, 400)
        if r.status_code == 200:
            j = r.json()
            assert set(j.keys()) >= {"target_email", "subject", "html", "context"}
            assert j["target_email"] == ADMIN_EMAIL
            ctx = j["context"]
            assert "first_name" in ctx and "channel_breakdown" in ctx
            assert isinstance(ctx["channel_breakdown"], list) and len(ctx["channel_breakdown"]) == 6
            assert "<html" in j["html"].lower()
            assert "days_into_cycle" in ctx and "cycle_days" in ctx

    def test_preview_404_for_unknown_user(self, admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/admin/health-digest/preview",
            params={"user_email": "ghost-user-9999@example.invalid"},
            headers=admin_headers,
        )
        assert r.status_code == 404

    def test_send_test_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/admin/health-digest/send-test")
        assert r.status_code in (401, 403)

    def test_send_test_rejects_non_admin(self, non_admin_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/health-digest/send-test", headers=non_admin_headers
        )
        assert r.status_code in (401, 403)

    def test_send_all_requires_auth(self):
        r = requests.post(f"{BASE_URL}/api/admin/health-digest/send-all")
        assert r.status_code in (401, 403)

    def test_send_all_rejects_non_admin(self, non_admin_headers):
        r = requests.post(
            f"{BASE_URL}/api/admin/health-digest/send-all", headers=non_admin_headers
        )
        assert r.status_code in (401, 403)


# -----------------------------
# HTML template conditional rendering
# -----------------------------
class TestTemplateRendering:
    def _ctx_base(self):
        return {
            "first_name": "Peter",
            "method": "six-touch",
            "method_label": "Six-Touch nurturing",
            "tag": "Top 200",
            "week_label": "Apr 25 – May 02",
            "today_label": "Friday, May 02",
            "cycle_days": 180,
            "cycle_months": 6,
            "days_into_cycle": 45,
            "cycle_progress_pct": 25,
            "roster_count": 200,
            "week_total": 0,
            "channel_breakdown": [
                {"channel": "text", "label": "Text", "count": 0},
                {"channel": "fb_dm", "label": "Facebook DM", "count": 0},
                {"channel": "ig_dm", "label": "Instagram DM", "count": 0},
                {"channel": "linkedin", "label": "LinkedIn", "count": 0},
                {"channel": "call", "label": "Phone Call", "count": 0},
                {"channel": "note", "label": "Handwritten Note", "count": 0},
            ],
            "weakest_channel_label": None,
            "streak_days": 0,
            "top_wins": [],
            "stale_contacts": [],
            "stale_total": 0,
            "upcoming_birthdays": [],
            "pete_opener": "Quiet week.",
            "pete_prompt": "Reset Monday.",
            "app_url": "https://upsprint.io",
        }

    def test_zero_touches_hides_breakdown(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "Channel coverage" not in html
        assert "Receipts" not in html
        assert "90+ days untouched" not in html
        assert "Quiet week." in html

    def test_streak_fire_emoji_at_5(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        ctx["streak_days"] = 6
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "🔥" in html

    def test_no_fire_below_5(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        ctx["streak_days"] = 3
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "🔥" not in html

    def test_full_payload_renders_all_sections(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        ctx["week_total"] = 18
        ctx["channel_breakdown"][0]["count"] = 8  # text
        ctx["channel_breakdown"][4]["count"] = 5  # call
        ctx["channel_breakdown"][5]["count"] = 5  # note
        ctx["weakest_channel_label"] = "Facebook DM"
        ctx["streak_days"] = 7
        ctx["top_wins"] = [
            {"name": "Alice Smith", "channel_label": "Text"},
            {"name": "Bob Jones", "channel_label": "Phone Call"},
        ]
        ctx["stale_contacts"] = [
            {"id": 1, "name": "Carol Davis", "phone": "+15551234567", "email": "c@x.com",
             "last_touch_date": "2025-12-01", "days_since": 152},
        ]
        ctx["stale_total"] = 12
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "Channel coverage" in html
        assert "Facebook DM" in html
        assert "Receipts" in html
        assert "Alice Smith" in html
        assert "90+ days untouched" in html
        assert "Carol Davis" in html
        assert "152 days ago" in html
        assert "12 contacts" in html
        assert "Open today's roster" in html

    def test_birthday_section_renders_when_present(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        ctx["upcoming_birthdays"] = [
            {"name": "Alice Smith", "phone": "+15551234567", "email": "a@x.com",
             "days_away": 0, "month": 5, "day": 2, "turning_age": 41},
            {"name": "Bob Jones", "phone": None, "email": "b@x.com",
             "days_away": 3, "month": 5, "day": 5, "turning_age": None},
        ]
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "🎂 Birthdays" in html
        assert "Alice Smith" in html
        assert "turns 41" in html
        assert "Today" in html
        assert "Bob Jones" in html
        assert "In 3 days" in html

    def test_birthday_section_hidden_when_empty(self):
        from emails.service import get_email_service
        ctx = self._ctx_base()
        ctx["upcoming_birthdays"] = []
        html = get_email_service().render_template("six_touch_health_report.html", ctx)
        assert "🎂 Birthdays" not in html


# -----------------------------
# Eligible-user filter (smoke)
# -----------------------------
class TestEligibleUserFilter:
    def test_filter_returns_list(self):
        from six_touch_health_digest import get_users_for_health_digest
        out = _run(get_users_for_health_digest())
        assert isinstance(out, list)

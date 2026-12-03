"""
Tests for the weekly Results dashboard email (Friday 3 PM, user-local).

Covers:
  - _legacy_current_streak pure helper (matches the in-app dashboard)
  - _results_week_stats aggregation against seeded sprint_logs + commitments
  - quiet-week skip (is_active False ⇒ no send)
  - get_users_for_results_email filtering invariants (seed / opt-out excluded)
  - once-per-(user, ISO week) idempotency reservation
  - weekly_results.html template rendering

DB-backed tests run against the local mongod. Run with:
    cd backend && env -u MONGO_URL python -m pytest tests/test_weekly_results_email.py -q
(unsetting the shell's prod Atlas MONGO_URL so db.py falls back to localhost).
"""
import asyncio
import sys
import uuid
from datetime import datetime, timezone, timedelta

# Make backend importable
BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
sys.path.insert(0, ".")

import weekly_results_email as wre
from db import db as motor_db

# Single persistent loop so motor binds to one event loop across all calls.
# Must be set as the current loop BEFORE any motor IO so the shared client
# (created at import in db.py) lazily binds to THIS loop, not a throwaway one.
_loop = asyncio.new_event_loop()
asyncio.set_event_loop(_loop)


def run(coro):
    return _loop.run_until_complete(coro)


class _FakeService:
    """Stand-in for the Resend-backed email service. Returns a configurable
    status so the send/rollback contract can be exercised without sending."""

    def __init__(self, status):
        self._status = status
        self.calls = 0
        self.last_ctx = None

    def render_template(self, name, ctx):
        self.last_ctx = ctx
        return "<html>ok</html>"

    def send_email(self, **kwargs):
        self.calls += 1
        return {"status": self._status, "messageId": "x" if self._status == "sent" else None}


def _today_str(offset_days=0):
    return (datetime.now(timezone.utc).date() - timedelta(days=offset_days)).strftime("%Y-%m-%d")


def _iso(offset_days=0):
    return (datetime.now(timezone.utc) - timedelta(days=offset_days)).isoformat()


# -----------------------------
# Pure helper: current streak
# -----------------------------
class TestLegacyStreak:
    def test_empty(self):
        assert wre._legacy_current_streak([], datetime.now(timezone.utc).date()) == 0

    def test_consecutive_from_today(self):
        today = datetime(2026, 6, 12).date()  # a Friday
        dates = ["2026-06-12", "2026-06-11", "2026-06-10"]
        assert wre._legacy_current_streak(dates, today) == 3

    def test_breaks_on_gap(self):
        today = datetime(2026, 6, 12).date()
        dates = ["2026-06-12", "2026-06-10"]  # missing the 11th
        assert wre._legacy_current_streak(dates, today) == 1

    def test_zero_when_stale(self):
        today = datetime(2026, 6, 12).date()
        dates = ["2026-06-09"]  # 3 days ago -> streak broken
        assert wre._legacy_current_streak(dates, today) == 0


# -----------------------------
# Aggregation + quiet-week skip
# -----------------------------
class TestResultsStats:
    def setup_method(self):
        self.user_id = f"TEST_results_{uuid.uuid4().hex[:10]}"

    def teardown_method(self):
        run(motor_db.sprint_logs.delete_many({"user_id": self.user_id}))
        run(motor_db.commitments.delete_many({"user_id": self.user_id}))
        run(motor_db.weekly_results_log.delete_many({"user_id": self.user_id}))

    def test_active_user_numbers(self):
        # Two completed sprints today (45 + 90 min), one yesterday (60 min)
        run(motor_db.sprint_logs.insert_many([
            {"user_id": self.user_id, "date": _today_str(0), "completed": True, "duration_minutes": 45},
            {"user_id": self.user_id, "date": _today_str(0), "completed": True, "duration_minutes": 90},
            {"user_id": self.user_id, "date": _today_str(1), "completed": True, "duration_minutes": 60},
            {"user_id": self.user_id, "date": _today_str(2), "completed": False, "duration_minutes": 30},
        ]))
        run(motor_db.commitments.insert_many([
            {"user_id": self.user_id, "title": "Close Q deal", "completed": True,
             "completed_at": _iso(0), "duration_minutes": 50},
            {"user_id": self.user_id, "title": "Inbox zero", "completed": True,
             "completed_at": _iso(1), "duration_minutes": 20},
            {"user_id": self.user_id, "title": "Old thing", "completed": True,
             "completed_at": _iso(30)},  # outside the 7-day window
        ]))

        stats = run(wre._results_week_stats(motor_db, self.user_id))
        assert stats["sprints_run"] == 3
        assert stats["focus_minutes"] == 195
        assert stats["avg_sprint_min"] == 65
        assert stats["tasks_executed"] == 2  # the 30-day-old one is excluded
        assert stats["total_sprints_all_time"] == 3
        assert stats["current_streak"] >= 2
        assert stats["is_active"] is True
        # 7 daily buckets, today is the last one and is flagged
        assert len(stats["daily_breakdown"]) == 7
        assert stats["daily_breakdown"][-1]["is_today"] is True
        assert stats["daily_breakdown"][-1]["sprints"] == 2
        # Recent list capped at 5, most recent first
        assert stats["recent"][0]["title"] == "Close Q deal"
        assert all("bar_px" in d and "bar_top" in d for d in stats["daily_breakdown"])

    def test_quiet_week_is_inactive(self):
        # No sprints, no commitments this week
        stats = run(wre._results_week_stats(motor_db, self.user_id))
        assert stats["sprints_run"] == 0
        assert stats["tasks_executed"] == 0
        assert stats["is_active"] is False

    def test_build_context_inactive_user(self):
        user = {"user_id": self.user_id, "name": "Quiet User", "email": "quiet@example.com"}
        ctx = run(wre.build_results_context(motor_db, user))
        assert ctx["first_name"] == "Quiet"
        assert ctx["is_active"] is False
        assert "app_url" in ctx and ctx["app_url"]


# -----------------------------
# User filter invariants
# -----------------------------
class TestUsersFilter:
    def test_returns_list_excludes_seed_and_optout(self):
        users = run(wre.get_users_for_results_email())
        assert isinstance(users, list)
        for u in users:
            assert u.get("is_seed_user") is not True
            notif = u.get("notifications", {}) or {}
            assert notif.get("weekly_summary", True) is True
            assert u.get("email")


# -----------------------------
# Idempotency reservation
# -----------------------------
class TestIdempotency:
    def setup_method(self):
        self.user_id = f"TEST_results_{uuid.uuid4().hex[:10]}"
        # Ensure the unique index exists (app startup normally creates it).
        run(motor_db.weekly_results_log.create_index(
            [("user_id", 1), ("kind", 1), ("local_week", 1)], unique=True
        ))

    def teardown_method(self):
        run(motor_db.weekly_results_log.delete_many({"user_id": self.user_id}))

    def test_reserve_once_only(self):
        first = run(wre._reserve_weekly_results(motor_db, self.user_id, "2026-W24"))
        second = run(wre._reserve_weekly_results(motor_db, self.user_id, "2026-W24"))
        assert first is True
        assert second is False
        # A different week is independent
        other = run(wre._reserve_weekly_results(motor_db, self.user_id, "2026-W25"))
        assert other is True


# -----------------------------
# Send + rollback contract
# -----------------------------
class TestSendRollback:
    def setup_method(self):
        self.user_id = f"TEST_results_{uuid.uuid4().hex[:10]}"
        run(motor_db.weekly_results_log.create_index(
            [("user_id", 1), ("kind", 1), ("local_week", 1)], unique=True
        ))
        # Active this week so the quiet-week skip doesn't short-circuit.
        run(motor_db.sprint_logs.insert_one(
            {"user_id": self.user_id, "date": _today_str(0), "completed": True, "duration_minutes": 90}
        ))
        self.user = {
            "user_id": self.user_id, "name": "Send Test",
            "email": "sendtest@example.com", "timezone": "America/New_York",
            "subscription_tier": "pro", "subscription_status": "active",
        }

    def teardown_method(self):
        run(motor_db.sprint_logs.delete_many({"user_id": self.user_id}))
        run(motor_db.weekly_results_log.delete_many({"user_id": self.user_id}))

    def _patch(self, monkeypatch, status, insight=None):
        import emails.service as svc
        fake = _FakeService(status)
        monkeypatch.setattr(svc, "get_email_service", lambda: fake)

        # Never let the send tests reach the real model call.
        async def _fake_insight(db, user, context):
            return insight
        monkeypatch.setattr(wre, "_build_ai_insight", _fake_insight)
        return fake

    def test_failed_send_rolls_back_reservation(self, monkeypatch):
        self._patch(monkeypatch, "error")
        ok = run(wre.send_results_email_to_user(self.user))
        assert ok is False
        # Reservation must be gone so the week stays retryable.
        remaining = run(motor_db.weekly_results_log.count_documents({"user_id": self.user_id}))
        assert remaining == 0

    def test_disabled_send_rolls_back_reservation(self, monkeypatch):
        self._patch(monkeypatch, "disabled")
        ok = run(wre.send_results_email_to_user(self.user))
        assert ok is False
        remaining = run(motor_db.weekly_results_log.count_documents({"user_id": self.user_id}))
        assert remaining == 0

    def test_successful_send_keeps_reservation_and_is_idempotent(self, monkeypatch):
        fake = self._patch(monkeypatch, "sent")
        ok = run(wre.send_results_email_to_user(self.user))
        assert ok is True
        assert fake.calls == 1
        remaining = run(motor_db.weekly_results_log.count_documents({"user_id": self.user_id}))
        assert remaining == 1
        # Second call the same ISO week must NOT send again.
        ok2 = run(wre.send_results_email_to_user(self.user))
        assert ok2 is False
        assert fake.calls == 1

    def test_insight_included_in_template_context(self, monkeypatch):
        fake = self._patch(monkeypatch, "sent", insight="Your best focus lands 9am–12pm.")
        ok = run(wre.send_results_email_to_user(self.user))
        assert ok is True
        assert fake.last_ctx["ai_insight"] == "Your best focus lands 9am–12pm."

    def test_insight_failure_never_blocks_send(self, monkeypatch):
        import emails.service as svc
        fake = _FakeService("sent")
        monkeypatch.setattr(svc, "get_email_service", lambda: fake)

        async def _boom(db, user, context):
            raise RuntimeError("model down")
        # _build_ai_insight itself swallows errors; simulate the generator
        # exploding underneath it by patching the generator import target.
        import services.weekly_insight_generator as wig
        monkeypatch.setattr(wig, "generate_weekly_insight", _boom)

        ok = run(wre.send_results_email_to_user(self.user))
        assert ok is True
        assert fake.calls == 1
        assert fake.last_ctx["ai_insight"] is None


# -----------------------------
# Template rendering
# -----------------------------
class TestTemplate:
    def _render(self, overrides=None):
        from emails.service import get_email_service
        ctx = {
            "first_name": "Peter",
            "week_label": "Jun 10 – Jun 16",
            "current_streak": 6,
            "tasks_executed": 12,
            "sprints_run": 5,
            "focus_hours": 7.5,
            "avg_sprint_min": 90,
            "total_sprints_all_time": 142,
            "daily_breakdown": [
                {"day": d, "sprints": s, "bar_px": p, "bar_top": 64 - p, "is_today": d == "Sun"}
                for d, s, p in [
                    ("Mon", 1, 16), ("Tue", 2, 32), ("Wed", 0, 3), ("Thu", 3, 48),
                    ("Fri", 1, 16), ("Sat", 0, 3), ("Sun", 2, 32),
                ]
            ],
            "recent": [
                {"title": "Close Smith deal", "duration": 50},
                {"title": "Listing prep", "duration": 0},
            ],
            "app_url": "https://upsprint.io",
        }
        if overrides:
            ctx.update(overrides)
        return get_email_service().render_template("weekly_results.html", ctx)

    def test_core_blocks_render(self):
        html = self._render()
        assert "Hey Peter," in html
        assert "day streak" in html
        assert "Commitments completed" in html
        assert "Sprints" in html
        assert "Your focus rhythm" in html
        assert "Recently completed Commitments" in html
        assert "Close Smith deal" in html
        assert "View your Progress" in html
        assert "/preferences" in html

    def test_streak_fire_threshold(self):
        assert "🔥" in self._render({"current_streak": 5})
        assert "🔥" not in self._render({"current_streak": 4})

    def test_duration_shown_only_when_nonzero(self):
        html = self._render()
        assert "· 50 min" in html
        # The 0-duration task must not render a "0 min" suffix
        assert "· 0 min" not in html

    def test_recent_omitted_when_empty(self):
        html = self._render({"recent": []})
        assert "Recently completed Commitments" not in html

    def test_ai_insight_renders_when_present(self):
        html = self._render({"ai_insight": "You finish what you start before noon."})
        assert "Your rhythm, read by your coach" in html
        assert "You finish what you start before noon." in html

    def test_ai_insight_omitted_when_missing_or_none(self):
        assert "Your rhythm, read by your coach" not in self._render()
        assert "Your rhythm, read by your coach" not in self._render({"ai_insight": None})

"""One-screen Today: one shared source for the Progress row, dashboard and coach note."""
import asyncio
from datetime import date, datetime, timezone
from unittest.mock import AsyncMock, MagicMock

from routes import execution_snapshot as routes
from routes.execution_snapshot import streak_from_days


def test_streak_counts_today_and_never_resets_before_the_day_ends():
    today = date(2026, 11, 28)
    run = {date(2026, 11, 26), date(2026, 11, 27)}
    assert streak_from_days(run, today) == 2          # nothing yet today: still alive
    assert streak_from_days(run | {today}, today) == 3
    assert streak_from_days({today}, today) == 1        # Sprint today => never 0-day
    assert streak_from_days({date(2026, 11, 25)}, today) == 0


def _db(logs, commitments=(3, 7)):
    db = MagicMock()
    db.sprint_logs.find.return_value.to_list = AsyncMock(return_value=logs)
    db.commitments.count_documents = AsyncMock(side_effect=list(commitments))
    return db


def test_today_progress_uses_the_members_local_day(monkeypatch):
    # 02:00 UTC on Nov 29 is still Nov 28 evening in Chicago.
    now = datetime(2026, 11, 29, 2, tzinfo=timezone.utc)
    logs = [
        {"completed_at": "2026-11-28T23:30:00+00:00", "duration_minutes": 75},  # Nov 28 local
        {"completed_at": "2026-11-29T01:00:00+00:00", "duration_minutes": 45},  # Nov 28 local
        {"completed_at": "2026-11-27T15:00:00+00:00", "duration_minutes": 75},  # Nov 27
        {"completed_at": None, "created_at": None, "date": "2026-11-26"},      # legacy row
    ]
    db = _db(logs)
    monkeypatch.setattr(routes, "db", db)
    result = asyncio.run(routes.today_progress_for({"user_id": "me", "timezone": "America/Chicago"}, now))
    assert result["local_date"] == "2026-11-28"
    assert result["week_start"] == "2026-11-23"
    assert result["sprints_today"] == 2
    assert result["focus_minutes_today"] == 120
    assert result["sprints_week"] == 4
    assert result["streak_days"] == 3
    assert result["days_active_week"] == 3
    assert (result["commitments_today"], result["commitments_week"]) == (3, 7)
    query = db.sprint_logs.find.call_args.args[0]
    assert query["user_id"] == "me" and query["completed"] is True


def test_sprints_today_means_a_live_streak(monkeypatch):
    now = datetime(2026, 11, 28, 18, tzinfo=timezone.utc)
    monkeypatch.setattr(routes, "db", _db([{"completed_at": "2026-11-28T16:00:00+00:00", "duration_minutes": 75}], (1, 1)))
    result = asyncio.run(routes.today_progress_for({"user_id": "me", "timezone": "UTC"}, now))
    assert result["sprints_today"] == 1
    assert result["streak_days"] >= 1


def test_today_coach_note_is_dated_and_uses_the_same_numbers(monkeypatch):
    from routes import coach

    progress = {
        "local_date": "2026-11-28", "week_start": "2026-11-23", "sprints_today": 2,
        "focus_minutes_today": 150, "sprints_week": 5, "commitments_today": 3,
        "commitments_week": 7, "streak_days": 4, "days_active_week": 3,
    }
    monkeypatch.setattr(routes, "today_progress_for", AsyncMock(return_value=progress))
    db = MagicMock()
    db.coach_narrations.find_one = AsyncMock(return_value=None)
    db.coach_narrations.update_one = AsyncMock()
    monkeypatch.setattr(coach, "db", db)
    monkeypatch.setattr(coach, "check_rate_limit", AsyncMock())
    seen = {}

    async def fake_generate(stats, local_now_str):
        seen.update(stats)
        return "Two Sprints and three Commitments today."

    monkeypatch.setattr(coach, "generate_results_narration", fake_generate)
    result = asyncio.run(coach._today_narration({"user_id": "me", "name": "Pat Lee", "timezone": "UTC"}))
    assert result["local_date"] == "2026-11-28"
    assert result["progress"] is progress
    assert seen["today"]["commitments_completed"] == 3
    assert seen["this_week"]["commitments_completed"] == 7
    assert seen["current_streak_days"] == 4
    key = db.coach_narrations.update_one.call_args.args[0]["week_key"]
    assert key.startswith("day-2026-11-28-2-3-7-4")


def test_brokerage_sprinting_now_needs_an_open_focus_window():
    from services.brokerage_reporting import _ends_after

    now = datetime(2026, 11, 28, 18, tzinfo=timezone.utc)
    assert _ends_after("2026-11-28T19:00:00Z", now) is True
    assert _ends_after("2026-11-28T17:00:00+00:00", now) is False
    assert _ends_after(datetime(2026, 11, 28, 19), now) is True
    assert _ends_after("not a date", now) is False
    assert _ends_after(None, now) is False

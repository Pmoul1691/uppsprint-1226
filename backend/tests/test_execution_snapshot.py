from datetime import datetime, timezone
from routes.execution_snapshot import bounds, weekly_score, timestamp_range
from unittest.mock import AsyncMock, MagicMock
import asyncio
from routes import execution_snapshot as routes


def test_weekly_score_uses_only_explicit_current_week_inputs():
    assert weekly_score(0, 10, 100, 100) is None
    assert weekly_score(2, 4, 1, 2) == 50
    assert weekly_score(40, 4, 10, 10) == 100
    assert weekly_score(2, 0, 0, 0) == 0


def test_local_day_and_calendar_week_cross_utc_boundary():
    today, week, _ = bounds({"timezone": "America/Chicago"},
        datetime(2026, 10, 27, 2, tzinfo=timezone.utc))
    assert str(today.date()) == "2026-10-26"
    assert str(week.date()) == "2026-10-26"
    assert today.astimezone(timezone.utc).hour == 5


def test_timestamp_query_converts_legacy_strings_and_dates():
    result = timestamp_range(datetime(2026, 10, 26), datetime(2026, 10, 27))
    assert result["$and"][0]["$gte"][0]["$convert"]["to"] == "date"


def test_working_members_are_distinct_completed_sprint_members_not_circle_sizes(monkeypatch):
    db = MagicMock()
    db.sprint_logs.count_documents = AsyncMock(return_value=3)
    db.commitments.count_documents = AsyncMock(side_effect=[2, 4])
    db.daily_sprint_choices.find.return_value.to_list = AsyncMock(return_value=[{"count": 2}, {"count": 2}])
    db.circle_memberships.distinct = AsyncMock(side_effect=[["c1", "c2"], ["a", "b"]])
    db.sprint_logs.distinct = AsyncMock(return_value=["a"])
    monkeypatch.setattr(routes, "db", db)
    monkeypatch.setattr(routes, "_get_user", AsyncMock(return_value={"user_id": "me", "timezone": "America/Chicago"}))
    snapshot = asyncio.run(routes.execution_snapshot(None))
    assert snapshot["members_working_today"] == 1
    assert snapshot["sprints_chosen"] == 4
    match = db.sprint_logs.distinct.call_args.args[1]
    assert match["completed"] is True
    assert match["user_id"] == {"$in": ["a", "b"]}

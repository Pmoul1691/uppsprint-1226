import asyncio
from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from services.personal_results import summarize, personal_results_for

NOW = datetime(2026, 12, 3, 18, tzinfo=timezone.utc)
USER = {"user_id": "private-owner", "timezone": "America/Chicago"}


def log(identity, finished="2026-12-03T16:00:00Z", duration=45, **extra):
    return {"completed": True, "completion_event_id": identity,
            "completed_at": finished, "duration_minutes": duration, **extra}


def test_empty_and_explicit_goal_only():
    data = summarize(USER, "week", [], [], NOW)
    assert (data["sprints_completed"], data["commitments_completed"], data["focus_minutes"]) == (0, 0, 0)
    assert data["weekly_goal"] is None
    assert summarize({**USER, "weekly_sprint_goal": 5}, "week", [], [], NOW)["weekly_goal"] == 5


def test_retried_completions_and_distinct_commitments_use_completion_time():
    rows = [log("a"), log("a"), log("b")]
    commitments = [
        {"id": "old", "status": "done", "created_at": "2020-01-01", "completed_at": "2026-12-03T16:00:00Z"},
        {"id": "old", "completed": True, "completed_at": "2026-12-03T16:00:00Z"},
        {"id": "not-finished", "completed": True, "created_at": "2026-12-03"},
    ]
    data = summarize(USER, "today", rows, commitments, NOW)
    assert data["sprints_completed"] == 2
    assert data["focus_minutes"] == 90
    assert data["commitments_completed"] == 1


def test_local_midnight_and_monday_week_boundary():
    now = datetime(2026, 12, 7, 6, 5, tzinfo=timezone.utc)
    rows = [log("sun", "2026-12-07T05:59:59Z"), log("mon", "2026-12-07T06:00:00Z")]
    for period in ("today", "week"):
        data = summarize(USER, period, rows, [], now)
        assert data["sprints_completed"] == 1
        assert data["start_date"] == "2026-12-07"


def test_focus_interval_union_excludes_breaks_and_clips_midnight():
    rows = [
        log("a", "2026-12-03T16:00:00Z", 60, started_at="2026-12-03T15:00:00Z"),
        log("b", "2026-12-03T16:30:00Z", 60, started_at="2026-12-03T15:30:00Z"),
        log("paused", "2026-12-03T18:00:00Z", 30, focus_intervals=[
            {"started_at": "2026-12-03T17:00:00Z", "ended_at": "2026-12-03T17:15:00Z"},
            {"started_at": "2026-12-03T17:45:00Z", "ended_at": "2026-12-03T18:00:00Z"}]),
    ]
    data = summarize(USER, "today", rows, [], NOW)
    assert data["focus_minutes"] == 120
    assert sum(day["focus_minutes"] for day in data["daily"]) == data["focus_minutes"]


@pytest.mark.parametrize("now, expected", [
    (datetime(2026, 3, 8, 18, tzinfo=timezone.utc), 23),
    (datetime(2026, 11, 1, 18, tzinfo=timezone.utc), 25),
])
def test_dst_day_has_civil_midnight_bounds(now, expected):
    from services.personal_results import period_bounds
    start, end, _ = period_bounds(USER, "today", now)
    assert (end.astimezone(timezone.utc) - start.astimezone(timezone.utc)).total_seconds() == expected * 3600


def test_quick_complete_zero_wall_duration_keeps_recorded_minutes():
    data = summarize(USER, "today", [log("quick", started_at="2026-12-03T16:00:00Z")], [], NOW)
    assert data["focus_minutes"] == 45


def test_recorded_focus_crossing_midnight_is_clipped_not_scheduled_time():
    data = summarize(USER, "today", [
        log("midnight", "2026-12-03T06:30:00Z", 60, started_at="2026-12-03T05:30:00Z"),
        {**log("planned"), "completed": False},
    ], [], NOW)
    assert data["sprints_completed"] == 1
    assert data["focus_minutes"] == 30


def test_invalid_and_future_records_do_not_inflate_totals():
    data = summarize(USER, "today", [
        log("future", "2026-12-03T23:00:00Z"),
        log("bad", "not-a-date"),
        log("nonfinite", duration=float("inf")),
    ], [], NOW)
    assert data["sprints_completed"] == 1
    assert data["focus_minutes"] == 0


def test_period_agreement_and_chronological_history():
    rows = [log("first", "2026-12-01T16:00:00Z"), log("last")]
    week = summarize(USER, "week", rows, [], NOW)
    today = summarize(USER, "today", rows, [], NOW)
    assert week["history"][0]["id"] == "last"
    assert next(day for day in week["daily"] if day["date"] == today["start_date"])["sprints_completed"] == today["sprints_completed"]


def test_queries_are_owner_scoped_and_never_capped():
    class Cursor:
        def __aiter__(self):
            async def rows():
                for row in []:
                    yield row
            return rows()
    class Collection:
        def find(self, query, projection):
            assert query["user_id"] == USER["user_id"]
            return Cursor()
    class DB:
        sprint_logs = Collection()
        commitments = Collection()
    assert asyncio.run(personal_results_for(DB(), USER, "today", NOW))["sprints_completed"] == 0


def test_endpoint_uses_authenticated_identity(monkeypatch):
    from routes import execution_snapshot as routes
    monkeypatch.setattr(routes, "_get_user", AsyncMock(return_value=USER))
    fake = AsyncMock(return_value={"sprints_completed": 1})
    monkeypatch.setattr("services.personal_results.personal_results_for", fake)
    assert asyncio.run(routes.personal_results(object(), "week")) == {"sprints_completed": 1}
    assert fake.call_args.args[1] == USER


def test_real_endpoint_reads_only_the_signed_in_members_recorded_results(db, local_test_server):
    import os
    import time
    import uuid
    import jwt
    import requests
    uid = "TEST_personal_results_" + uuid.uuid4().hex
    other = uid + "_other"
    now = datetime.now(timezone.utc).isoformat()
    db.users.insert_one({"user_id": uid, "email": f"{uid}@example.com", "name": "Local member",
                         "timezone": "UTC", "subscription_status": "active", "subscription_tier": "pro"})
    db.sprint_logs.insert_many([
        {"user_id": uid, **log("own", now, 45)},
        {"user_id": other, **log("someone-else", now, 75)},
    ])
    db.commitments.insert_one({"user_id": uid, "id": uid + "_c", "status": "done",
                               "created_at": "2020-01-01T00:00:00Z", "completed_at": now})
    token = jwt.encode({"user_id": uid, "email": f"{uid}@example.com", "exp": int(time.time()) + 600},
                       os.environ["JWT_SECRET"], algorithm="HS256")
    try:
        response = requests.get(local_test_server + "/api/stats/personal-results?period=today",
                                headers={"Authorization": f"Bearer {token}"}, timeout=10)
        assert response.status_code == 200
        data = response.json()
        assert (data["sprints_completed"], data["commitments_completed"], data["focus_minutes"]) == (1, 1, 45)
        assert len(data["history"]) == 1
        assert requests.get(local_test_server + "/api/stats/personal-results", timeout=10).status_code == 401
        assert requests.get(local_test_server + "/api/stats/personal-results?period=invalid",
                            headers={"Authorization": f"Bearer {token}"}, timeout=10).status_code == 422
    finally:
        db.users.delete_many({"user_id": {"$in": [uid, other]}})
        db.sprint_logs.delete_many({"user_id": {"$in": [uid, other]}})
        db.commitments.delete_many({"user_id": uid})

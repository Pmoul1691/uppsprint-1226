"""Tests for services/rhythm_stats.py (pure deterministic rhythm detection)."""

from datetime import datetime, timezone, timedelta

import pytest

from services.rhythm_stats import compute_rhythm_stats, MIN_SAMPLE

NOW = datetime(2026, 7, 2, 18, 0, 0, tzinfo=timezone.utc)


def _log(utc_hour: int, completed: bool = True, days_ago: int = 1, phase: str = "execution", as_str: bool = True):
    dt = (NOW - timedelta(days=days_ago)).replace(hour=utc_hour, minute=30)
    return {
        "started_at": dt.isoformat() if as_str else dt,
        "completed": completed,
        "phase": phase,
    }


def test_empty_logs_insufficient():
    stats = compute_rhythm_stats([], "America/New_York", now=NOW)
    assert stats["total_started"] == 0
    assert stats["total_completed"] == 0
    assert stats["sufficient_data"] is False
    assert stats["best_window"] is None
    assert stats["worst_window"] is None


def test_insufficient_below_min_sample():
    logs = [_log(13, days_ago=i + 1) for i in range(MIN_SAMPLE - 1)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["total_completed"] == MIN_SAMPLE - 1
    assert stats["sufficient_data"] is False
    assert stats["best_window"] is None


def test_morning_peak_detected_in_local_tz():
    # 13:00-14:00 UTC == 9:00-10:00 AM New York (EDT, July): strong mornings.
    logs = [_log(13, days_ago=(i % 20) + 1) for i in range(12)]
    # Afternoon (20:00 UTC == 4 PM ET): mostly abandoned.
    logs += [_log(20, completed=False, days_ago=(i % 20) + 1) for i in range(5)]
    logs += [_log(20, completed=True, days_ago=21 % 20 + 1)]

    stats = compute_rhythm_stats(logs, "America/New_York", now=NOW)
    assert stats["sufficient_data"] is True
    assert stats["timezone"] == "America/New_York"

    best = stats["best_window"]
    assert best is not None
    # 9 AM local must fall inside the best 3-hour window.
    hours_in_window = {(best["start_hour"] + i) % 24 for i in range(3)}
    assert 9 in hours_in_window
    assert best["completed"] >= 12

    worst = stats["worst_window"]
    assert worst is not None
    worst_hours = {(worst["start_hour"] + i) % 24 for i in range(3)}
    assert 16 in worst_hours
    assert worst["completion_rate"] < 0.5

    assert stats["day_parts"]["morning"]["completed"] >= 12
    assert stats["day_parts"]["afternoon"]["started"] >= 6


def test_no_worst_window_when_everything_completes():
    logs = [_log(13, days_ago=(i % 20) + 1) for i in range(15)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["best_window"] is not None
    assert stats["worst_window"] is None  # 100% completion is not a weak spot


def test_recovery_phase_excluded():
    logs = [_log(13, days_ago=(i % 20) + 1) for i in range(12)]
    logs += [_log(13, phase="recovery", days_ago=(i % 20) + 1) for i in range(50)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["total_started"] == 12
    assert stats["total_completed"] == 12


def test_old_logs_outside_window_excluded():
    logs = [_log(13, days_ago=100 + i) for i in range(20)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW, weeks=8)
    assert stats["total_started"] == 0
    assert stats["sufficient_data"] is False


def test_datetime_and_string_started_at_both_accepted():
    logs = [_log(13, as_str=True, days_ago=1), _log(13, as_str=False, days_ago=2)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["total_started"] == 2


def test_missing_or_bad_started_at_skipped():
    logs = [
        {"started_at": None, "completed": True},
        {"started_at": "not-a-date", "completed": True},
        {"completed": True},
        _log(13, days_ago=1),
    ]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["total_started"] == 1


def test_invalid_timezone_falls_back():
    logs = [_log(13, days_ago=1)]
    stats = compute_rhythm_stats(logs, "Not/AZone", now=NOW)
    assert stats["timezone"] == "America/New_York"


def test_naive_datetime_treated_as_utc():
    naive = (NOW - timedelta(days=1)).replace(hour=13, tzinfo=None)
    stats = compute_rhythm_stats(
        [{"started_at": naive, "completed": True}], "UTC", now=NOW
    )
    assert stats["total_started"] == 1
    assert 13 in stats["by_hour"]


def test_by_hour_counts():
    logs = [_log(13, days_ago=1), _log(13, completed=False, days_ago=2), _log(15, days_ago=3)]
    stats = compute_rhythm_stats(logs, "UTC", now=NOW)
    assert stats["by_hour"][13] == {"started": 2, "completed": 1}
    assert stats["by_hour"][15] == {"started": 1, "completed": 1}

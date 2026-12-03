"""Message-content tests for the enriched morning reminder text."""
import asyncio
from datetime import datetime
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

import sms_reminders
from sms_reminders import (
    _fmt_hour_float,
    _fmt_hours,
    _peak_window_line,
    _pick,
    build_reminder_message,
)

TZ = ZoneInfo("America/Chicago")
MONDAY_9AM = datetime(2026, 7, 20, 7, 0, tzinfo=TZ)  # a Monday


def _build(user, rooms=None, tasks=None, week=(0, 0, "")):
    with patch.object(sms_reminders, "_get_rooms_today", AsyncMock(return_value=rooms or [])), \
         patch.object(sms_reminders, "_week_stats", AsyncMock(return_value=week)), \
         patch("digest_scheduler.get_user_commitments_for_today", AsyncMock(return_value=tasks or [])):
        return asyncio.run(build_reminder_message(user, MONDAY_9AM, TZ))


def test_full_message_has_all_sections():
    user = {"user_id": "u1", "name": "Jordan Lee", "email": "j@x.com", "chronotype": "early"}
    rooms = [(datetime(2026, 7, 20, 9, 0, tzinfo=TZ), "Deep Work")]
    tasks = [{"title": "Ship report"}, {"title": "Call client"}]
    msg = _build(user, rooms=rooms, tasks=tasks, week=(7, 570, "this week"))
    assert "Jordan" in msg.splitlines()[0]
    assert "Monday" in msg.splitlines()[0]
    assert "Momentum: 7 Sprints banked this week (9.5h of deep focus)." in msg
    assert "Peak energy window: 7am-12pm." in msg
    assert "Today's rooms:" in msg
    assert "- 9:00 AM Deep Work" in msg
    assert "Top focus:" in msg
    assert "- Ship report" in msg
    assert msg.rstrip().endswith("Reply STOP to opt out.")


def test_empty_day_and_no_stats_stays_friendly():
    user = {"user_id": "u2", "email": "solo@x.com"}
    msg = _build(user)
    assert msg.splitlines()[0].startswith(("Good morning", "Morning", "Rise and focus"))
    assert "Momentum:" not in msg
    assert "Peak energy window" not in msg
    assert "Today's rooms:" not in msg
    assert "Reply STOP to opt out." in msg
    # empty-day line present (one of the pool)
    assert any(l in msg for l in sms_reminders._EMPTY_DAY_LINES)


def test_no_chronotype_means_no_peak_claim():
    # Honesty guardrail: a missing/unknown chronotype must not produce a
    # confident "peak window" claim from the guessed middle curve.
    assert _peak_window_line({"user_id": "u3"}) is None
    assert _peak_window_line({"user_id": "u3", "chronotype": "weird"}) is None
    # The capacity model intentionally starts the evening peak at 15:00.
    # Verify that contract independently rather than changing SMS copy to 16:00.
    from services.capacity_model import _BAND_WINDOWS, BAND_PEAK
    windows = _BAND_WINDOWS["evening"]
    peak_index = next(i for i, (_, band) in enumerate(windows) if band == BAND_PEAK)
    assert windows[peak_index][0] == 15.0
    assert windows[peak_index + 1][0] == 20.0
    line = _peak_window_line({"user_id": "u3", "chronotype": "evening"})
    assert line is not None and "3pm-8pm" in line


def test_rotation_is_deterministic_per_user_and_date():
    pool = ["a", "b", "c"]
    one = _pick(pool, "u1", "2026-07-20", "opener")
    assert one == _pick(pool, "u1", "2026-07-20", "opener")  # stable same day
    picks = {_pick(pool, "u1", f"2026-07-{d:02d}", "opener") for d in range(1, 15)}
    assert len(picks) > 1  # varies across days


def test_copy_pools_are_gsm7_safe():
    # No emoji / no em dashes (deliberate): a single non-GSM-7 character flips
    # the whole message to UCS-2 (70 chars/segment instead of 160), roughly
    # doubling the per-text cost. Plain ASCII keeps every send on the cheap path.
    for pool in (sms_reminders._OPENERS, sms_reminders._CLOSERS, sms_reminders._EMPTY_DAY_LINES):
        for line in pool:
            assert all(ord(ch) < 128 for ch in line), line


def test_sms_safe_folds_user_fragments():
    from sms_reminders import _sms_safe

    assert _sms_safe("Ship the report") == "Ship the report"
    assert _sms_safe("Cafe visit \U0001F600 today") == "Cafe visit today"  # emoji dropped
    assert _sms_safe("R\u00e9sum\u00e9 r\u00e9view") == "Resume review"  # accents folded
    assert _sms_safe("\U0001F600\U0001F680") == ""  # all-emoji collapses to empty
    assert _sms_safe(None) == ""


def test_formatters():
    assert _fmt_hours(570) == "9.5h"
    assert _fmt_hours(120) == "2h"
    assert _fmt_hours(45) == "45m"
    assert _fmt_hour_float(7.0) == "7am"
    assert _fmt_hour_float(12.5) == "12:30pm"
    assert _fmt_hour_float(16.0) == "4pm"
    assert _fmt_hour_float(0.0) == "12am"

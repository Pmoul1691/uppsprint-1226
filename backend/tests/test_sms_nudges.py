"""Unit tests for the opt-in "a room is live right now" SMS nudge.

Pure-function coverage (no DB / no network): quiet-hours window, message
composition, and the live-room selection filter (occupancy for all rooms;
rhythm rooms additionally require the focus phase; sorted by occupancy) via
monkeypatched live_rooms helpers.
"""
import asyncio

from sms_nudges import _within_active_hours, build_nudge_message, get_live_focus_rooms


def test_within_active_hours_window():
    for h in range(8, 21):  # 8 AM .. 8 PM inclusive
        assert _within_active_hours(h), h
    for h in [21, 22, 23, 0, 1, 5, 7]:  # 9 PM .. 7:59 AM quiet
        assert not _within_active_hours(h), h


def test_build_nudge_message_plural():
    msg = build_nudge_message({"name": "Sam Park"}, "Deep Work", 4)
    assert msg.startswith("Sam,")
    assert "4 people are" in msg
    assert "Deep Work" in msg
    assert "upsprint.io/rooms" in msg
    assert "Reply STOP to opt out." in msg


def test_build_nudge_message_singular_and_email_name():
    msg = build_nudge_message({"email": "solo@x.com"}, "Creative & Writing", 1)
    assert msg.startswith("solo,")
    assert "1 person is" in msg
    assert "Creative & Writing" in msg


def test_get_live_focus_rooms_filters_and_sorts(monkeypatch):
    import routes.live_rooms as lr

    rooms = [
        {"key": "open-focus", "name": "Open Focus", "mode": "freeform"},
        {"key": "deep-work", "name": "Deep Work", "mode": "rhythm"},
        {"key": "creative", "name": "Creative", "mode": "rhythm"},
        {"key": "admin", "name": "Admin", "mode": "rhythm"},
    ]
    counts = {"open-focus": 9, "deep-work": 5, "creative": 1, "admin": 3}

    async def fake_counts():
        return counts

    def fake_phase(mode):
        # freeform is always "open"; rhythm rooms are pretend-mid-focus here.
        return ("open", None, None) if mode == "freeform" else ("focus", None, None)

    monkeypatch.setattr(lr, "LIVE_ROOMS", rooms)
    monkeypatch.setattr(lr, "_all_live_counts", fake_counts)
    monkeypatch.setattr(lr, "_phase_for_room", fake_phase)

    live = asyncio.run(get_live_focus_rooms())
    keys = [r["key"] for r, _ in live]
    # freeform qualifies on occupancy alone (the whole current catalogue is
    # freeform — a rhythm-only filter would match zero rooms and the nudge
    # could never fire); creative excluded (occupancy 1 < 2); sorted by
    # occupancy desc.
    assert keys == ["open-focus", "deep-work", "admin"]
    assert live[0][1] == 9


def test_get_live_focus_rooms_excludes_break_phase(monkeypatch):
    import routes.live_rooms as lr

    rooms = [{"key": "deep-work", "name": "Deep Work", "mode": "rhythm"}]

    async def fake_counts():
        return {"deep-work": 8}

    def fake_phase(mode):
        return "break", None, None

    monkeypatch.setattr(lr, "LIVE_ROOMS", rooms)
    monkeypatch.setattr(lr, "_all_live_counts", fake_counts)
    monkeypatch.setattr(lr, "_phase_for_room", fake_phase)

    assert asyncio.run(get_live_focus_rooms()) == []

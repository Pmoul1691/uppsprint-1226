"""Unit tests for the opt-in email room nudges (email_nudges.py).

Pure-function coverage (no DB / no network): quiet-hours window, occupancy
trigger via monkeypatched live_rooms helpers, HTML-escaping of user-controlled
names in both email builders, and the 90-minute co-presence bucket math.
"""
import asyncio
from datetime import datetime, timezone

from email_nudges import (
    CYCLE_S,
    _bucket_of_iso,
    _within_active_hours,
    build_familiar_face_email,
    build_room_live_email,
    get_occupied_rooms,
)


def test_within_active_hours_window():
    for h in range(8, 21):  # 8 AM .. 8 PM inclusive
        assert _within_active_hours(h), h
    for h in [21, 22, 23, 0, 1, 5, 7]:  # 9 PM .. 7:59 AM quiet
        assert not _within_active_hours(h), h


def test_get_occupied_rooms_occupancy_only(monkeypatch):
    import routes.live_rooms as lr

    rooms = [
        {"key": "open-focus", "name": "Open Focus", "mode": "freeform"},
        {"key": "deep-work", "name": "Deep Work", "mode": "freeform"},
        {"key": "creative", "name": "Creative", "mode": "freeform"},
    ]

    async def fake_counts():
        return {"open-focus": 3, "deep-work": 7, "creative": 1}

    monkeypatch.setattr(lr, "LIVE_ROOMS", rooms)
    monkeypatch.setattr(lr, "_all_live_counts", fake_counts)

    live = asyncio.run(get_occupied_rooms())
    keys = [r["key"] for r, _ in live]
    # No phase/mode filter — freeform rooms qualify on occupancy alone;
    # creative excluded (1 < 2); sorted highest-occupancy first.
    assert keys == ["deep-work", "open-focus"]
    assert live[0][1] == 7


def test_room_live_email_escapes_and_content():
    user = {"name": "Sam <b>Park</b>", "email": "sam@x.com"}
    subject, html = build_room_live_email(user, 'Deep <script>"Work"</script>', 4)
    assert "<script>" not in html  # user-controlled strings must be escaped
    assert "&lt;script&gt;" in html
    assert "Sam" in html and "<b>" not in html.split("Hey ")[1][:40]
    assert "4 people are" in html
    assert "/rooms" in html
    assert "notification settings" in html  # opt-out reminder in footer


def test_familiar_face_email_escapes_and_content():
    user = {"name": "Ana", "email": "ana@x.com"}
    subject, html = build_familiar_face_email(user, "Bob & <i>Co</i>", "Deep Work")
    assert "<i>" not in html
    assert "Bob &amp; &lt;i&gt;Co&lt;/i&gt;" in html
    assert "Deep Work" in html
    assert "Bob" in subject


def test_bucket_of_iso_matches_epoch_math():
    dt = datetime(2026, 7, 20, 15, 0, tzinfo=timezone.utc)
    assert _bucket_of_iso(dt.isoformat()) == int(dt.timestamp() // CYCLE_S)
    # naive ISO strings are treated as UTC (how live_room_joins stores them)
    assert _bucket_of_iso("2026-07-20T15:00:00") == int(dt.timestamp() // CYCLE_S)
    assert _bucket_of_iso("not-a-date") is None
    assert _bucket_of_iso(None) is None

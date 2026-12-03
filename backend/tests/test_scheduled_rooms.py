"""Unit tests for scheduled rooms helpers and shape of public endpoints."""
import os
import sys
from datetime import datetime, timezone

import httpx
import jwt
import pytest
from dotenv import load_dotenv

sys.path.insert(0, "/app/backend")
load_dotenv("/app/backend/.env", override=True)

from routes.scheduled_rooms import next_occurrences, build_ics, _recurrence_human  # noqa: E402

LOCAL_API = os.environ["REACT_APP_BACKEND_URL"]


def _token():
    return jwt.encode(
        {"user_id": "user_e6920b76e381", "email": "peter@1691inc.com", "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        os.environ["JWT_SECRET"],
        algorithm="HS256",
    )


def test_next_occurrences_once_returns_single_future_date():
    rec = {
        "kind": "once", "days_of_week": [], "start_local_time": "09:00",
        "timezone": "UTC", "duration_minutes": 90, "first_date": "2099-01-15",
    }
    out = next_occurrences(rec, n=5)
    assert len(out) == 1
    assert out[0].year == 2099
    assert out[0].month == 1


def test_next_occurrences_weekly_with_specific_days():
    rec = {
        "kind": "weekly", "days_of_week": [0, 4], "start_local_time": "09:00",
        "timezone": "UTC", "duration_minutes": 90, "first_date": "2099-01-01", "end_date": "2099-02-01",
    }
    out = next_occurrences(rec, n=10)
    assert len(out) > 0
    # Each occurrence should fall on Monday(0) or Friday(4)
    for dt in out:
        assert dt.weekday() in (0, 4)


def test_next_occurrences_daily_skips_weekends():
    rec = {
        "kind": "daily", "days_of_week": [], "start_local_time": "09:00",
        "timezone": "UTC", "duration_minutes": 90, "first_date": "2099-01-04",  # a Sunday
    }
    out = next_occurrences(rec, n=5)
    assert len(out) == 5
    for dt in out:
        assert dt.weekday() <= 4  # weekdays only


def test_recurrence_human_labels():
    assert _recurrence_human({"kind": "once", "first_date": "2099-01-15"}) == "on 2099-01-15"
    assert _recurrence_human({"kind": "daily"}) == "every weekday"
    assert _recurrence_human({"kind": "weekly", "days_of_week": [0, 4]}) == "every Mon/Fri"


def test_build_ics_includes_rrule_for_weekly():
    room = {
        "id": "test_room_id",
        "name": "Smoke Test",
        "description": "desc",
        "recurrence": {
            "kind": "weekly", "days_of_week": [1, 3], "start_local_time": "09:00",
            "timezone": "UTC", "duration_minutes": 90, "first_date": "2099-01-04",
        },
    }
    ics = build_ics(room, join_url="https://example.com/join")
    assert "BEGIN:VCALENDAR" in ics
    assert "BEGIN:VEVENT" in ics
    assert "RRULE:FREQ=WEEKLY;BYDAY=TU,TH" in ics
    assert "SUMMARY:Sprint Room\\, Smoke Test" in ics
    assert "URL:https://example.com/join" in ics
    assert "BEGIN:VALARM" in ics


def test_create_requires_auth():
    r = httpx.post(f"{LOCAL_API}/api/scheduled-rooms", json={
        "name": "Unauth",
        "privacy": "shareable",
        "recurrence": {"kind": "once", "start_local_time": "09:00", "first_date": "2099-01-15"},
    }, timeout=10)
    assert r.status_code == 401


def test_create_list_delete_round_trip():
    headers = {"Authorization": f"Bearer {_token()}"}
    create = httpx.post(f"{LOCAL_API}/api/scheduled-rooms", headers=headers, json={
        "name": "Pytest Room",
        "description": "from pytest",
        "privacy": "shareable",
        "recurrence": {
            "kind": "weekly", "days_of_week": [1, 3], "start_local_time": "10:30",
            "timezone": "UTC", "duration_minutes": 90,
            "first_date": "2099-01-01", "end_date": "2099-03-01",
        },
        "invitees": [],
    }, timeout=10)
    assert create.status_code == 200, create.text
    rid = create.json()["scheduled_room"]["id"]
    assert create.json()["scheduled_room"]["share_token"]

    lst = httpx.get(f"{LOCAL_API}/api/scheduled-rooms", headers=headers, timeout=10)
    assert lst.status_code == 200
    assert any(r["id"] == rid for r in lst.json()["scheduled_rooms"])

    detail = httpx.get(
        f"{LOCAL_API}/api/scheduled-rooms/public/{rid}",
        params={"t": create.json()["scheduled_room"]["share_token"]},
        timeout=10,
    )
    assert detail.status_code == 200
    assert detail.json()["name"] == "Pytest Room"

    # Bad token should fail
    bad = httpx.get(f"{LOCAL_API}/api/scheduled-rooms/public/{rid}", params={"t": "wrong"}, timeout=10)
    assert bad.status_code == 403

    delete = httpx.delete(f"{LOCAL_API}/api/scheduled-rooms/{rid}", headers=headers, timeout=10)
    assert delete.status_code == 200


def test_join_requires_active_room():
    r = httpx.post(f"{LOCAL_API}/api/scheduled-rooms/join", json={
        "scheduled_room_id": "sched_does_not_exist",
        "guest_name": "Test",
        "guest_email": "noone@example.com",
    }, timeout=10)
    # 503 if LiveKit not configured, or 404 if it is
    assert r.status_code in (404, 503)


def test_public_detail_404_for_unknown_room():
    r = httpx.get(f"{LOCAL_API}/api/scheduled-rooms/public/does_not_exist", timeout=10)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_fanout_invitee_google_calendar_matches_users_by_email(monkeypatch):
    """If an invitee email matches an existing Upsprint user with Google
    tokens, we should silently push the event onto their calendar."""
    from routes import scheduled_rooms as mod
    calls = []

    async def fake_add(user, room):
        calls.append(user["email"])
        return f"gevent_{user['email']}"

    monkeypatch.setattr(mod, "_add_to_google_calendar", fake_add)

    async def fake_find(filter_, projection):
        emails = filter_["email"]["$in"]
        return _FakeAsyncCursor([
            {"user_id": "u1", "email": "match@team.com"} for _ in emails if _ == "match@team.com"
        ])

    class _FakeAsyncCursor:
        def __init__(self, items): self._items = items
        def to_list(self, length=None):
            async def _coro(): return self._items
            return _coro()

    # Monkey-patch the users.find call
    class _FakeUsersCollection:
        def find(self, filter_, projection):
            wanted = set(filter_["email"]["$in"])
            present = [{"user_id": "u1", "email": "match@team.com"}] if "match@team.com" in wanted else []
            return _FakeAsyncCursor(present)

    class _FakeScheduledRoomsCollection:
        async def update_one(self, *a, **kw): return None

    class _FakeDB:
        users = _FakeUsersCollection()
        scheduled_rooms = _FakeScheduledRoomsCollection()

    monkeypatch.setattr(mod, "db", _FakeDB())

    room = {"id": "r1", "name": "x", "privacy": "private", "recurrence": {
        "kind": "once", "start_local_time": "09:00", "first_date": "2099-01-15",
        "timezone": "UTC", "duration_minutes": 90,
    }}
    out = await mod._fan_out_invitee_google_calendar(["match@team.com", "nobody@out.com"], room)
    assert out["matched"] == 1
    assert out["added"] == 1
    assert "match@team.com" in out["event_ids"]
    assert calls == ["match@team.com"]

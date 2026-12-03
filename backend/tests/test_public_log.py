"""Opt-in public work log: handle rules, opt-in boundary and PII-free payload."""
import os
import uuid
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import jwt
import pytest
import requests

from routes.public_log import (
    HandleError,
    compute_streak,
    summarize,
    validate_handle,
)

BASE = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
TZ = "America/Chicago"
PUBLIC_KEYS = {
    "handle", "first_name", "avatar_url", "streak_days", "sprints_this_week",
    "sprints_last_30_days", "focus_hours_last_30_days", "days",
    "finished_last_30_days", "finish_lines_visible", "finish_lines",
}


# ---------------------------------------------------------------------------
# Pure helpers (no server needed)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("raw,expected", [
    ("maya-k3f9", "maya-k3f9"),
    ("  Maya-K3F9 ", "maya-k3f9"),
    ("abc", "abc"),
    ("a" * 30, "a" * 30),
    ("a1-b2-c3", "a1-b2-c3"),
])
def test_valid_handles(raw, expected):
    assert validate_handle(raw) == expected


@pytest.mark.parametrize("raw", [
    "", "ab", "a" * 31, "maya_k", "maya k", "maya.k", "-maya", "maya-", "ma--ya",
    "mäya", "admin", "API", "app", "auth", "settings", None,
])
def test_invalid_or_reserved_handles(raw):
    with pytest.raises(HandleError):
        validate_handle(raw)


def test_streak_counts_today_or_yesterday():
    today = date(2026, 11, 12)
    days = ["2026-11-12", "2026-11-11", "2026-11-10", "2026-11-08"]
    assert compute_streak(days, today) == 3
    # Nothing today yet: a streak through yesterday still counts.
    assert compute_streak(["2026-11-11", "2026-11-10"], today) == 2
    # Last Sprint two days ago: streak is broken.
    assert compute_streak(["2026-11-10", "2026-11-09"], today) == 0
    assert compute_streak([], today) == 0
    assert compute_streak(["garbage", None], today) == 0


def test_summary_week_month_hours_and_grid():
    today = date(2026, 11, 12)  # Thursday; week starts Monday 2026-11-09
    logs = [
        {"date": "2026-11-12", "duration_minutes": 75},
        {"date": "2026-11-12", "duration_minutes": 75},
        {"date": "2026-11-09", "duration_minutes": 30},
        {"date": "2026-11-08", "duration_minutes": 60},   # last week
        {"date": "2026-10-14", "duration_minutes": 60},   # first day of window
        {"date": "2026-10-13", "duration_minutes": 600},  # outside window
        {"date": "2026-11-13", "duration_minutes": 60},   # future, ignored
        {"date": "2026-11-10", "duration_minutes": None},
    ]
    out = summarize(logs, today)
    assert out["sprints_this_week"] == 4
    assert out["sprints_last_30_days"] == 6
    assert out["focus_hours_last_30_days"] == round(300 / 60, 1)
    assert len(out["days"]) == 30
    assert out["days"][0] == {"date": "2026-10-14", "sprints": 1}
    assert out["days"][-1] == {"date": "2026-11-12", "sprints": 2}


# ---------------------------------------------------------------------------
# HTTP (local harness server + local Mongo, see conftest.py)
# ---------------------------------------------------------------------------

def call(path, uid=None, method="get", **kwargs):
    headers = {}
    if uid:
        token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                           os.environ["JWT_SECRET"], algorithm="HS256")
        headers["Authorization"] = f"Bearer {token}"
    return getattr(requests, method)(BASE + path, headers=headers, timeout=25, **kwargs)


@pytest.fixture
def members(db, local_test_server):
    prefix = "TEST_public_log_" + uuid.uuid4().hex[:10]
    users = {name: prefix + name for name in ("maya", "other", "free")}
    db.users.insert_many([{
        "user_id": uid,
        "email": uid + "@example.com",
        "name": f"{name.title()} Secretlastname",
        "picture": "https://example.com/avatar.png",
        "timezone": TZ,
        "subscription_status": "active" if name != "free" else None,
        "subscription_tier": "pro" if name != "free" else "free",
        "requires_checkout": name == "free",
        "preferences": {"announce_presence": True},
    } for name, uid in users.items()])
    yield users
    ids = list(users.values())
    db.public_log_handles.delete_many({"user_id": {"$in": ids}})
    db.sprint_logs.delete_many({"user_id": {"$in": ids}})
    db.sprint_day_sessions.delete_many({"user_id": {"$in": ids}})
    db.users.delete_many({"user_id": {"$in": ids}})


def _handle(tag):
    return f"t-{tag}-{uuid.uuid4().hex[:8]}"


def _seed_activity(db, uid):
    today = datetime.now(ZoneInfo(TZ)).date()
    for offset in (0, 1, 2):
        db.sprint_logs.insert_one({
            "log_id": str(uuid.uuid4()), "user_id": uid, "date": (today - timedelta(days=offset)).isoformat(),
            "completed": True, "duration_minutes": 75, "room_id": "secret-room",
        })
    db.sprint_logs.insert_one({
        "log_id": str(uuid.uuid4()), "user_id": uid, "date": today.isoformat(),
        "completed": False, "duration_minutes": 75,
    })
    for ordinal, (intention, result) in enumerate([
        ("Ship the pricing page", "done"),
        ("Private thing I did not finish", "not_done"),
        ("Draft the investor update", "done"),
    ], start=1):
        sid = str(uuid.uuid4())
        db.sprint_day_sessions.insert_one({
            "_id": sid, "id": sid, "user_id": uid, "date": today.isoformat(), "ordinal": ordinal,
            "intention": intention, "result": result, "mode": "community",
            "room_id": "secret-room", "room": {"id": "secret-room"},
            "started_at": datetime.now(timezone.utc).isoformat(),
        })


def test_settings_default_off_with_suggestion(members):
    uid = members["maya"]
    assert call("/api/profile/public-log").status_code == 401
    res = call("/api/profile/public-log", uid)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["enabled"] is False and body["show_finish_lines"] is False
    assert body["handle"] is None and body["public_url"] is None
    assert body["suggested_handle"].startswith("maya-")
    validate_handle(body["suggested_handle"])


def test_free_plan_member_can_manage_setting(members):
    uid = members["free"]
    assert call("/api/profile/public-log", uid).status_code == 200
    res = call("/api/profile/public-log", uid, "put", json={"enabled": True, "handle": _handle("free")})
    assert res.status_code == 200, res.text


def test_handle_validation_reserved_and_uniqueness(members, db):
    maya, other = members["maya"], members["other"]
    for bad in ("ab", "Bad_Handle", "admin", "api", "-maya", "x" * 31):
        res = call("/api/profile/public-log", maya, "put", json={"enabled": True, "handle": bad})
        assert res.status_code == 422, (bad, res.text)

    handle = _handle("maya")
    res = call("/api/profile/public-log", maya, "put", json={"enabled": True, "handle": handle.upper()})
    assert res.status_code == 200, res.text
    assert res.json()["handle"] == handle
    assert res.json()["path"] == f"/log/{handle}"
    assert res.json()["public_url"].endswith(f"/log/{handle}")
    assert db.public_log_handles.find_one({"_id": handle})["user_id"] == maya
    # Re-saving your own handle is fine.
    assert call("/api/profile/public-log", maya, "put", json={"enabled": True, "handle": handle}).status_code == 200

    taken = call("/api/profile/public-log", other, "put", json={"enabled": True, "handle": handle})
    assert taken.status_code == 409
    assert db.public_log_handles.find_one({"_id": handle})["user_id"] == maya

    # Changing handle releases the old one for others.
    renamed = _handle("maya2")
    assert call("/api/profile/public-log", maya, "put", json={"enabled": True, "handle": renamed}).status_code == 200
    assert db.public_log_handles.find_one({"_id": handle}) is None
    assert call("/api/profile/public-log", other, "put", json={"enabled": True, "handle": handle}).status_code == 200
    # Existing preferences are preserved.
    assert db.users.find_one({"user_id": maya})["preferences"]["announce_presence"] is True


def test_disabled_or_unknown_is_404(members, db):
    uid = members["maya"]
    handle = _handle("off")
    assert call(f"/api/public/log/{handle}").status_code == 404
    assert call("/api/profile/public-log", uid, "put", json={"enabled": False, "handle": handle}).status_code == 200
    res = call(f"/api/public/log/{handle}")
    assert res.status_code == 404
    assert "no-store" in res.headers.get("Cache-Control", "")
    assert call("/api/public/log/admin").status_code == 404
    assert call("/api/public/log/a").status_code == 404

    assert call("/api/profile/public-log", uid, "put", json={"enabled": True, "handle": handle}).status_code == 200
    assert call(f"/api/public/log/{handle}").status_code == 200
    # Turning it off again hides it immediately at the origin.
    assert call("/api/profile/public-log", uid, "put", json={"enabled": False, "handle": handle}).status_code == 200
    assert call(f"/api/public/log/{handle}").status_code == 404


def test_finish_lines_hidden_unless_opted_in(members, db):
    uid = members["maya"]
    _seed_activity(db, uid)
    handle = _handle("lines")
    assert call("/api/profile/public-log", uid, "put",
                json={"enabled": True, "handle": handle}).status_code == 200
    body = call(f"/api/public/log/{handle}").json()
    assert body["finish_lines_visible"] is False
    assert body["finish_lines"] == []
    assert body["finished_last_30_days"] == 2
    assert "Ship the pricing page" not in str(body)

    assert call("/api/profile/public-log", uid, "put",
                json={"enabled": True, "handle": handle, "show_finish_lines": True}).status_code == 200
    body = call(f"/api/public/log/{handle}").json()
    assert body["finish_lines_visible"] is True
    texts = [line["text"] for line in body["finish_lines"]]
    assert texts == ["Draft the investor update", "Ship the pricing page"]
    assert "Private thing I did not finish" not in str(body)


def test_public_payload_has_stats_and_no_pii(members, db):
    uid = members["maya"]
    _seed_activity(db, uid)
    handle = _handle("pii")
    assert call("/api/profile/public-log", uid, "put",
                json={"enabled": True, "handle": handle, "show_finish_lines": True}).status_code == 200
    res = call(f"/api/public/log/{handle}")
    assert res.status_code == 200, res.text
    assert "public" in res.headers.get("Cache-Control", "")
    body = res.json()
    assert set(body) == PUBLIC_KEYS
    assert body["first_name"] == "Maya"
    assert body["avatar_url"] == "https://example.com/avatar.png"
    assert body["streak_days"] == 3
    assert body["sprints_last_30_days"] == 3
    assert body["focus_hours_last_30_days"] == 3.8
    assert len(body["days"]) == 30
    raw = res.text
    for secret in (uid, "@example.com", "Secretlastname", "secret-room", "room_id", "email", "user_id"):
        assert secret not in raw, secret
    for line in body["finish_lines"]:
        assert set(line) == {"text", "date"}


def test_public_endpoint_is_viewer_independent(members, db):
    uid = members["maya"]
    handle = _handle("anon")
    assert call("/api/profile/public-log", uid, "put", json={"enabled": True, "handle": handle}).status_code == 200
    assert call(f"/api/public/log/{handle}").status_code == 200
    # Same payload for a signed-in member; nothing viewer-specific leaks in.
    assert call(f"/api/public/log/{handle}", members["other"]).json() == call(f"/api/public/log/{handle}").json()

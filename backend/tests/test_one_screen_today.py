"""One-screen Today (flag one_screen_today): flag scoping and Sprint length."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

from services import feature_flags

BASE = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


@pytest.fixture(autouse=True)
def _default_mode(monkeypatch):
    monkeypatch.delenv("ONE_SCREEN_TODAY_MODE", raising=False)
    monkeypatch.delenv("ONE_SCREEN_TODAY_EMAILS", raising=False)


def test_flag_defaults_on_for_every_account():
    for email in ("someone@example.com", "agent@fultongrace.com", "peter@fultongrace.com", "Peter@1691inc.com"):
        assert feature_flags.enabled({"email": email}, "one_screen_today") is True
    assert feature_flags.enabled({}, "one_screen_today") is True
    assert feature_flags.mode("one_screen_today") == "on"


def test_one_account_can_be_switched_off():
    assert feature_flags.enabled({"email": "a@example.com", "feature_flags": {"one_screen_today": False}}, "one_screen_today") is False
    assert feature_flags.enabled({"email": "a@example.com", "feature_flags": {"one_screen_today": "nope"}}, "one_screen_today") is True


def test_global_kill_switch_beats_per_account_true(monkeypatch):
    monkeypatch.setenv("ONE_SCREEN_TODAY_MODE", "OFF")
    assert feature_flags.enabled({"email": "a@example.com"}, "one_screen_today") is False
    assert feature_flags.enabled({"feature_flags": {"one_screen_today": True}}, "one_screen_today") is False
    assert feature_flags.flags_for({}) == {"one_screen_today": False, "meet_room_layout": False, "outreach_notes": False}


def test_allowlist_mode_keeps_the_staged_rollout(monkeypatch):
    monkeypatch.setenv("ONE_SCREEN_TODAY_MODE", "allowlist")
    monkeypatch.setenv("ONE_SCREEN_TODAY_EMAILS", "A@example.com, b@example.com")
    assert feature_flags.enabled({"email": "a@example.com"}, "one_screen_today") is True
    assert feature_flags.enabled({"email": "c@example.com"}, "one_screen_today") is False
    assert feature_flags.enabled({"email": "c@example.com", "feature_flags": {"one_screen_today": True}}, "one_screen_today") is True


def test_unknown_mode_falls_back_to_the_default(monkeypatch):
    monkeypatch.setenv("ONE_SCREEN_TODAY_MODE", "maybe")
    assert feature_flags.enabled({"email": "a@example.com"}, "one_screen_today") is True


def call(path, uid=None, method="get", **kwargs):
    headers = {}
    if uid:
        token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                           os.environ["JWT_SECRET"], algorithm="HS256")
        headers["Authorization"] = f"Bearer {token}"
    return getattr(requests, method)(BASE + path, headers=headers, timeout=25, **kwargs)


@pytest.fixture
def member(db):
    uid = "TEST_one_screen_" + uuid.uuid4().hex[:10]
    db.users.insert_one({"user_id": uid, "email": uid + "@example.com", "name": "Tester",
                         "timezone": "America/Chicago", "subscription_status": "active",
                         "subscription_tier": "pro"})
    yield uid
    from services.sprint_days import key
    import zoneinfo
    today = datetime.now(zoneinfo.ZoneInfo("America/Chicago")).date().isoformat()
    db.sprint_day_sessions.delete_many({"user_id": uid})
    db.sprint_day_slots.delete_many({"_id": {"$in": [key(uid, today, n) for n in range(1, 7)]}})
    db.daily_sprint_choices.delete_many({"user_id": uid})
    db.commitments.delete_many({"user_id": uid})
    db.users.delete_many({"user_id": uid})


def start(uid, **overrides):
    body = {"count": 4, "intention": "Call three past clients", "mode": "solo",
            "operation_id": str(uuid.uuid4())}
    body.update(overrides)
    return call("/api/sprint-days/start", uid, "post", json=body)


def focus_seconds(session):
    return (datetime.fromisoformat(session["focus_ends_at"]) -
            datetime.fromisoformat(session["started_at"])).total_seconds()


@pytest.mark.usefixtures("local_test_server")
def test_features_endpoint_is_on_and_one_account_can_opt_out(member, db):
    assert call("/api/me/features").status_code == 401
    assert call("/api/me/features", member).json() == {
        "features": {"one_screen_today": True, "meet_room_layout": False, "outreach_notes": False}}
    db.users.update_one({"user_id": member}, {"$set": {"feature_flags.one_screen_today": False}})
    assert call("/api/me/features", member).json()["features"]["one_screen_today"] is False


@pytest.mark.usefixtures("local_test_server")
def test_solo_sprint_records_its_own_length(member, db):
    response = start(member, focus_minutes=30)
    assert response.status_code == 200, response.text
    session = response.json()["session"]
    assert session["focus_duration_min"] == 30
    assert focus_seconds(session) == 1800
    assert (datetime.fromisoformat(session["ends_at"]) -
            datetime.fromisoformat(session["focus_ends_at"])).total_seconds() == 900
    stored = db.sprint_day_sessions.find_one({"id": session["id"]})
    assert stored["focus_duration_min"] == 30


@pytest.mark.usefixtures("local_test_server")
def test_length_is_optional_and_limited(member):
    assert start(member, focus_minutes=50).status_code == 422
    default = start(member)
    assert default.status_code == 200, default.text
    assert focus_seconds(default.json()["session"]) == 4500

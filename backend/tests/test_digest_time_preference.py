"""
Digest scheduling honors each user's notifications.digest_time preference.

Regression guard for the old behavior where get_users_for_digest_at_5pm()
hardcoded 17:00 local and ignored digest_time entirely, contradicting the
Preferences UI (which presents the digest as a morning email, default 07:00).

Pure unit tests: digest_scheduler.db is monkeypatched with a fake, so no
mongod / HTTP server is required. Run: python -m pytest tests/test_digest_time_preference.py -q
"""
import asyncio
from datetime import datetime, timezone

import pytest

import digest_scheduler
from digest_scheduler import _user_digest_hour, get_users_for_digest_at_5pm


# ---------- helpers ----------

class _FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, _n):
        return self._docs


class _FakeUsers:
    def __init__(self, docs):
        self._docs = docs
        self.last_query = None

    def find(self, query, projection=None):
        self.last_query = query
        return _FakeCursor(self._docs)


class _FakeDB:
    def __init__(self, docs):
        self.users = _FakeUsers(docs)


def _tz_where_local_hour_is(hour: int) -> str:
    """Return an Etc/GMT* zone whose CURRENT local hour equals `hour`.

    Etc/GMT+N means UTC-N (POSIX sign inversion); Etc/GMT-N means UTC+N.
    Zones exist for UTC-12..UTC+14, so every target hour is reachable.
    """
    utc_hour = datetime.now(timezone.utc).hour
    for offset in range(-12, 15):  # UTC-12 .. UTC+14
        if (utc_hour + offset) % 24 == hour:
            if offset == 0:
                return "Etc/GMT"
            # invert sign for the Etc/GMT naming convention
            return f"Etc/GMT{'-' if offset > 0 else '+'}{abs(offset)}"
    raise AssertionError("unreachable")


def _run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


# ---------- _user_digest_hour ----------

def test_digest_hour_parses_preference():
    assert _user_digest_hour({"notifications": {"digest_time": "07:00"}}) == 7
    assert _user_digest_hour({"notifications": {"digest_time": "17:00"}}) == 17
    assert _user_digest_hour({"notifications": {"digest_time": "0:30"}}) == 0
    assert _user_digest_hour({"notifications": {"digest_time": "23:59"}}) == 23


def test_digest_hour_defaults_to_7am():
    # Missing / empty / malformed values must fall back to the 07:00 default,
    # never to the retired 5 PM hardcode.
    assert _user_digest_hour({}) == 7
    assert _user_digest_hour({"notifications": {}}) == 7
    assert _user_digest_hour({"notifications": {"digest_time": None}}) == 7
    assert _user_digest_hour({"notifications": {"digest_time": ""}}) == 7
    assert _user_digest_hour({"notifications": {"digest_time": "bogus"}}) == 7
    assert _user_digest_hour({"notifications": {"digest_time": "99:00"}}) == 7


# ---------- selection ----------

@pytest.fixture
def restore_db():
    original = digest_scheduler.db
    yield
    digest_scheduler.db = original


def test_user_at_their_configured_hour_is_selected(restore_db):
    tz_7am = _tz_where_local_hour_is(7)
    user = {
        "user_id": "u-morning",
        "email": "morning@example.com",
        "timezone": tz_7am,
        "notifications": {"daily_digest": True, "digest_time": "07:00"},
    }
    digest_scheduler.db = _FakeDB([user])
    selected = _run(get_users_for_digest_at_5pm())
    assert [u["user_id"] for u in selected] == ["u-morning"]


def test_user_is_excluded_outside_their_configured_hour(restore_db):
    # It's 17:00 local for this user, but they asked for 07:00 → must NOT send.
    tz_5pm = _tz_where_local_hour_is(17)
    user = {
        "user_id": "u-morning",
        "email": "morning@example.com",
        "timezone": tz_5pm,
        "notifications": {"daily_digest": True, "digest_time": "07:00"},
    }
    digest_scheduler.db = _FakeDB([user])
    assert _run(get_users_for_digest_at_5pm()) == []


def test_default_user_no_longer_gets_5pm_send(restore_db):
    # Legacy user without digest_time: schema default is 07:00, so the retired
    # 17:00 hardcode must not select them at 5 PM local...
    tz_5pm = _tz_where_local_hour_is(17)
    legacy = {
        "user_id": "u-legacy",
        "email": "legacy@example.com",
        "timezone": tz_5pm,
        "notifications": {"daily_digest": True},
    }
    digest_scheduler.db = _FakeDB([legacy])
    assert _run(get_users_for_digest_at_5pm()) == []

    # ...but they ARE selected at 7 AM local.
    legacy["timezone"] = _tz_where_local_hour_is(7)
    digest_scheduler.db = _FakeDB([legacy])
    selected = _run(get_users_for_digest_at_5pm())
    assert [u["user_id"] for u in selected] == ["u-legacy"]


def test_evening_preference_still_honored(restore_db):
    # A user who explicitly picks 17:00 keeps getting an evening digest.
    tz_5pm = _tz_where_local_hour_is(17)
    user = {
        "user_id": "u-evening",
        "email": "evening@example.com",
        "timezone": tz_5pm,
        "notifications": {"daily_digest": True, "digest_time": "17:00"},
    }
    digest_scheduler.db = _FakeDB([user])
    selected = _run(get_users_for_digest_at_5pm())
    assert [u["user_id"] for u in selected] == ["u-evening"]

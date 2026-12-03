"""Unit tests for services/rate_limit.py (fixed-window per-user AI limits).

Pure in-memory FakeDB (mirrors the pattern in test_sms_checkin.py) so the suite
runs deterministically with `env -u MONGO_URL` and no mongod.
"""
import asyncio

import pytest
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

import services.rate_limit as rl


class _FakeRateLimits:
    """In-memory stand-in for db.rate_limits supporting the upsert-$inc call."""

    def __init__(self):
        self.docs = {}  # (user_id, feature, window_start) -> doc
        self.calls = 0
        self.fail_first_with_dup = False
        self.always_raise = None

    async def find_one_and_update(self, filt, update, upsert=False, return_document=None):
        self.calls += 1
        if self.always_raise is not None:
            raise self.always_raise
        key = (filt["user_id"], filt["feature"], filt["window_start"])
        if self.fail_first_with_dup and self.calls == 1:
            # Simulate losing the concurrent-upsert race: doc now exists.
            self.docs[key] = {"count": 1, **{k: v for k, v in filt.items()},
                              "expires_at": update["$setOnInsert"]["expires_at"]}
            raise DuplicateKeyError("dup")
        doc = self.docs.get(key)
        if doc is None:
            doc = {**filt, "count": 0, "expires_at": update["$setOnInsert"]["expires_at"]}
            self.docs[key] = doc
        doc["count"] += update["$inc"]["count"]
        return dict(doc)


class _FakeDB:
    def __init__(self):
        self.rate_limits = _FakeRateLimits()


@pytest.fixture()
def fake_db(monkeypatch):
    fdb = _FakeDB()
    monkeypatch.setattr(rl, "db", fdb)
    return fdb


def test_under_limit_passes(fake_db):
    async def run():
        for _ in range(5):
            await rl.check_rate_limit("u1", "feat", 5, 3600)
    asyncio.run(run())
    assert len(fake_db.rate_limits.docs) == 1
    assert list(fake_db.rate_limits.docs.values())[0]["count"] == 5


def test_over_limit_raises_429_with_retry_after(fake_db):
    async def run():
        for _ in range(3):
            await rl.check_rate_limit("u1", "feat", 3, 3600)
        with pytest.raises(HTTPException) as exc:
            await rl.check_rate_limit("u1", "feat", 3, 3600)
        return exc.value
    err = asyncio.run(run())
    assert err.status_code == 429
    assert "Retry-After" in err.headers
    assert int(err.headers["Retry-After"]) >= 1
    assert "try again" in err.detail.lower()


def test_users_and_features_are_isolated(fake_db):
    async def run():
        # u1 exhausts its window; u2 and a different feature stay unaffected.
        for _ in range(2):
            await rl.check_rate_limit("u1", "feat", 2, 3600)
        with pytest.raises(HTTPException):
            await rl.check_rate_limit("u1", "feat", 2, 3600)
        await rl.check_rate_limit("u2", "feat", 2, 3600)
        await rl.check_rate_limit("u1", "other", 2, 3600)
    asyncio.run(run())


def test_duplicate_key_race_retries_once(fake_db):
    fake_db.rate_limits.fail_first_with_dup = True

    async def run():
        await rl.check_rate_limit("u1", "feat", 5, 3600)
    asyncio.run(run())
    # First call raised DuplicateKeyError, retry succeeded ($inc on existing doc).
    assert fake_db.rate_limits.calls == 2
    assert list(fake_db.rate_limits.docs.values())[0]["count"] == 2


def test_db_outage_fails_open(fake_db):
    fake_db.rate_limits.always_raise = RuntimeError("mongo down")

    async def run():
        # Must NOT raise: rate limiting is a cost guard, not a security boundary.
        await rl.check_rate_limit("u1", "feat", 1, 3600)
        await rl.check_rate_limit("u1", "feat", 1, 3600)
    asyncio.run(run())

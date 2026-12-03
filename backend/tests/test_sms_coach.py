"""Tests for services/sms_coach.py — sanitize_reply (pure) + the guarded
maybe_coach_reply path (gates, consent, daily cap, sid dedupe, rollback).
No network: the model call (_generate) is monkeypatched."""

import asyncio

import pytest

from services.sms_coach import sanitize_reply, MAX_REPLY_CHARS


# --------------------------------------------------------------------------- #
# sanitize_reply (pure)
# --------------------------------------------------------------------------- #
class TestSanitizeReply:
    def test_plain_reply_passes(self):
        assert sanitize_reply("Start with the Smith call. 25 minutes, phone away.") == (
            "Start with the Smith call. 25 minutes, phone away."
        )

    def test_whitespace_collapsed_and_quotes_stripped(self):
        assert sanitize_reply('  "Do   the\nthing."  ') == "Do the thing."

    def test_empty_none(self):
        assert sanitize_reply("") is None
        assert sanitize_reply("   ") is None

    def test_json_or_fenced_rejected(self):
        assert sanitize_reply('{"reply": "hi"}') is None
        assert sanitize_reply("```text\nhi\n```") is None

    def test_hard_cap(self):
        out = sanitize_reply("word " * 200)
        assert len(out) <= MAX_REPLY_CHARS + 1  # trailing period after trim
        assert out.endswith(".")


# --------------------------------------------------------------------------- #
# maybe_coach_reply (fake db, mocked model)
# --------------------------------------------------------------------------- #
class _DupKey(Exception):
    pass


class _Users:
    def __init__(self, users):
        self._users = users

    async def find_one(self, query, proj=None):
        for u in self._users:
            if u.get("phone") != query.get("phone"):
                continue
            if query.get("sms_consent") is True and u.get("sms_consent") is not True:
                continue
            ne = query.get("sms_opted_out", {})
            if isinstance(ne, dict) and "$ne" in ne and u.get("sms_opted_out") == ne["$ne"]:
                continue
            return dict(u)
        return None


class _CoachLog:
    def __init__(self):
        self.docs = []

    async def count_documents(self, query):
        return len(
            [
                d
                for d in self.docs
                if d.get("user_id") == query.get("user_id")
                and d.get("date") == query.get("date")
                and d.get("status") == query.get("status")
            ]
        )

    async def insert_one(self, doc):
        sid = doc.get("message_sid")
        if sid and any(d.get("message_sid") == sid for d in self.docs):
            raise _DupKey("dup")
        self.docs.append(dict(doc))

    async def delete_one(self, query):
        for d in list(self.docs):
            if d.get("message_sid") == query.get("message_sid") and d.get("status") == query.get("status"):
                self.docs.remove(d)
                return

    async def update_one(self, query, update):
        for d in self.docs:
            if d.get("message_sid") == query.get("message_sid"):
                d.update(update.get("$set", {}))
                return


class _FakeDB:
    def __init__(self, users):
        self.users = _Users(users)
        self.sms_coach_log = _CoachLog()


def _setup(monkeypatch, *, gates=True, configured=True, reply="You got this. One sprint on the report, now."):
    import services.sms_coach as mod

    users = [
        {"user_id": "u1", "phone": "+15551234567", "name": "Pat Q", "email": "p@x.com",
         "sms_consent": True, "sms_opted_out": False},
        {"user_id": "u2", "phone": "+15559999999", "name": "No Consent",
         "sms_consent": False},
    ]
    fake = _FakeDB(users)
    monkeypatch.setattr(mod, "db", fake)
    monkeypatch.setattr(mod, "_gates_open", lambda: gates)
    monkeypatch.setattr(mod, "_configured", lambda: configured)

    calls = {"n": 0}

    async def _fake_generate(user, text):
        calls["n"] += 1
        return reply

    monkeypatch.setattr(mod, "_generate", _fake_generate)
    return mod, fake, calls


def test_gates_closed_silence(monkeypatch):
    mod, fake, calls = _setup(monkeypatch, gates=False)
    out = asyncio.run(mod.maybe_coach_reply("+15551234567", "help me focus", "SM1"))
    assert out is None
    assert calls["n"] == 0
    assert fake.sms_coach_log.docs == []


def test_unknown_or_unconsented_number_silence(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)
    assert asyncio.run(mod.maybe_coach_reply("+15550000000", "hi", "SM1")) is None
    assert asyncio.run(mod.maybe_coach_reply("+15559999999", "hi", "SM2")) is None
    assert calls["n"] == 0


def test_happy_path_reserves_then_marks_sent(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)
    out = asyncio.run(mod.maybe_coach_reply("+15551234567", "I keep procrastinating", "SM1"))
    assert out == "You got this. One sprint on the report, now."
    assert calls["n"] == 1
    assert len(fake.sms_coach_log.docs) == 1
    doc = fake.sms_coach_log.docs[0]
    assert doc["status"] == "sent" and doc["message_sid"] == "SM1"


def test_duplicate_sid_no_second_llm_call(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)
    asyncio.run(mod.maybe_coach_reply("+15551234567", "text", "SM1"))
    out = asyncio.run(mod.maybe_coach_reply("+15551234567", "text", "SM1"))
    assert out is None
    assert calls["n"] == 1
    assert len(fake.sms_coach_log.docs) == 1


def test_daily_cap_blocks_before_llm(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)
    for i in range(mod._daily_cap()):
        asyncio.run(mod.maybe_coach_reply("+15551234567", "text", f"SM{i}"))
    assert calls["n"] == mod._daily_cap()
    out = asyncio.run(mod.maybe_coach_reply("+15551234567", "one more", "SM-over"))
    assert out is None
    assert calls["n"] == mod._daily_cap()  # no extra model call


def test_generation_failure_rolls_back_reserve(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)

    async def _boom(user, text):
        calls["n"] += 1
        raise RuntimeError("model down")

    monkeypatch.setattr(mod, "_generate", _boom)
    out = asyncio.run(mod.maybe_coach_reply("+15551234567", "text", "SM1"))
    assert out is None
    assert fake.sms_coach_log.docs == []  # reserve rolled back → retry can try again


def test_empty_body_silence(monkeypatch):
    mod, fake, calls = _setup(monkeypatch)
    assert asyncio.run(mod.maybe_coach_reply("+15551234567", "   ", "SM1")) is None
    assert calls["n"] == 0

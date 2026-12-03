"""Unit tests for cowork session reminders (email + SMS sides).

No external DB / network — the send-path tests use a Motor-shaped fake
collection so reserve/rollback/dedupe behavior is exercised safely.
Run: cd backend && python -m pytest tests/test_cowork_reminders.py -q
"""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pymongo.errors import DuplicateKeyError

import cowork_notifications as cn


UTC_SLOT = datetime(2026, 8, 3, 15, 0, tzinfo=timezone.utc)


def _user(**over):
    base = {
        "user_id": "u1",
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "timezone": "America/Chicago",
        "phone": "+13125550100",
        "sms_consent": True,
    }
    base.update(over)
    return base


class _FakeReminderLog:
    """Small async collection fake with the reminder log's unique-key behavior."""

    def __init__(self):
        self.documents = {}
        self.delete_calls = []
        self.update_calls = []

    @staticmethod
    def _key(document):
        return (
            document["user_id"],
            document["slot_start"],
            document["kind"],
        )

    async def insert_one(self, document):
        key = self._key(document)
        if key in self.documents:
            raise DuplicateKeyError("duplicate reminder reservation")
        self.documents[key] = dict(document)

    async def delete_one(self, query):
        self.delete_calls.append(dict(query))
        self.documents.pop(self._key(query), None)

    async def update_one(self, query, update):
        self.update_calls.append((dict(query), update))
        document = self.documents[self._key(query)]
        document.update(update.get("$set", {}))
        for field in update.get("$unset", {}):
            document.pop(field, None)


def _patch_reminder_log(monkeypatch):
    reminder_log = _FakeReminderLog()
    monkeypatch.setattr(
        cn,
        "db",
        SimpleNamespace(cowork_reminder_log=reminder_log),
    )
    return reminder_log


# ---------------- email consent (default ON, explicit off) ----------------

def test_email_consent_default_on():
    assert cn._consented(_user(), "cowork_session_reminders")


def test_email_consent_explicit_off():
    u = _user(notifications={"cowork_session_reminders": False})
    assert not cn._consented(u, "cowork_session_reminders")


def test_email_consent_dnd_blocks():
    assert not cn._consented(_user(do_not_disturb=True), "cowork_session_reminders")


# ---------------- SMS consent gate ----------------

def test_sms_consent_default_on_under_master():
    assert cn._sms_consented(_user())


def test_sms_requires_master_consent():
    assert not cn._sms_consented(_user(sms_consent=False))
    assert not cn._sms_consented(_user(sms_consent=None))


def test_sms_opt_out_blocks():
    assert not cn._sms_consented(_user(sms_opted_out=True))


def test_sms_category_explicit_off_blocks():
    assert not cn._sms_consented(_user(sms_session_reminders_enabled=False))


def test_sms_needs_phone():
    assert not cn._sms_consented(_user(phone=None))


def test_sms_dnd_blocks():
    assert not cn._sms_consented(_user(do_not_disturb=True))


# ---------------- builders ----------------

def test_reminder_email_links_schedule():
    email = cn.build_reminder_email(_user(), {"room_key": "deep-work"}, UTC_SLOT)
    assert "/schedule" in email["html"]
    assert "soon" in email["subject"].lower()


def test_reminder_sms_ascii_only_and_links_schedule():
    body = cn.build_reminder_sms(
        _user(name="Zoë"), {"room_key": "deep-work"}, UTC_SLOT
    )
    # GSM-7 cost rule: outbound SMS copy must be pure ASCII.
    body.encode("ascii")
    assert "upsprint.io/schedule" in body
    assert "STOP" in body
    # 3 PM UTC == 10 AM Chicago (CDT) — local time rendered.
    assert "10:00 AM" in body


def test_reminder_sms_room_name_folded():
    # A room key that doesn't resolve falls back gracefully.
    body = cn.build_reminder_sms(_user(), {"room_key": "no-such-room"}, UTC_SLOT)
    body.encode("ascii")
    assert "shared room" in body.lower()


# ---------------- reserve / rollback / dedupe ----------------

@pytest.mark.asyncio
async def test_email_success_marks_reservation_and_blocks_second_send(monkeypatch):
    reminder_log = _patch_reminder_log(monkeypatch)
    sender = AsyncMock(return_value={"status": "sent"})
    monkeypatch.setattr(cn, "_send_async", sender)

    assert await cn.send_session_reminder(_user(), {
        "room_key": "deep-work",
        "slot_start": UTC_SLOT.replace(tzinfo=None),
    })

    key = ("u1", UTC_SLOT.replace(tzinfo=None), cn.REMINDER_KIND)
    assert reminder_log.documents[key]["status"] == "sent"
    assert await cn.send_session_reminder(_user(), {
        "room_key": "deep-work",
        "slot_start": UTC_SLOT.replace(tzinfo=None),
    }) is False
    sender.assert_awaited_once()
    assert len(reminder_log.update_calls) == 1


@pytest.mark.parametrize("status", ["error", "disabled"])
@pytest.mark.asyncio
async def test_email_failed_status_rolls_back_for_retry(monkeypatch, status):
    reminder_log = _patch_reminder_log(monkeypatch)
    sender = AsyncMock(return_value={"status": status})
    monkeypatch.setattr(cn, "_send_async", sender)
    booking = {"room_key": "deep-work", "slot_start": UTC_SLOT.replace(tzinfo=None)}

    assert await cn.send_session_reminder(_user(), booking) is False
    assert not reminder_log.documents
    assert reminder_log.delete_calls == [{
        "user_id": "u1",
        "slot_start": UTC_SLOT.replace(tzinfo=None),
        "kind": cn.REMINDER_KIND,
    }]

    sender.return_value = {"status": "sent"}
    assert await cn.send_session_reminder(_user(), booking)
    assert sender.await_count == 2


@pytest.mark.asyncio
async def test_sms_success_marks_reservation_and_blocks_second_send(monkeypatch):
    reminder_log = _patch_reminder_log(monkeypatch)
    sender = AsyncMock(return_value={"status": "sent", "sid": "SM123"})
    monkeypatch.setattr(cn, "_is_production", lambda: True)
    monkeypatch.setattr("sms_reminders._automated_sending_enabled", lambda: True)
    monkeypatch.setattr("sms.send_sms_async", sender)
    booking = {"room_key": "deep-work", "slot_start": UTC_SLOT.replace(tzinfo=None)}

    assert await cn.send_session_reminder_sms(_user(), booking)

    key = ("u1", UTC_SLOT.replace(tzinfo=None), cn.SMS_REMINDER_KIND)
    assert reminder_log.documents[key]["status"] == "sent"
    assert reminder_log.documents[key]["sid"] == "SM123"
    assert await cn.send_session_reminder_sms(_user(), booking) is False
    sender.assert_awaited_once()
    assert len(reminder_log.update_calls) == 1


@pytest.mark.parametrize("status", ["error", "disabled"])
@pytest.mark.asyncio
async def test_sms_failed_status_rolls_back_for_retry(monkeypatch, status):
    reminder_log = _patch_reminder_log(monkeypatch)
    sender = AsyncMock(return_value={"status": status})
    monkeypatch.setattr(cn, "_is_production", lambda: True)
    monkeypatch.setattr("sms_reminders._automated_sending_enabled", lambda: True)
    monkeypatch.setattr("sms.send_sms_async", sender)
    booking = {"room_key": "deep-work", "slot_start": UTC_SLOT.replace(tzinfo=None)}

    assert await cn.send_session_reminder_sms(_user(), booking) is False
    assert not reminder_log.documents
    assert reminder_log.delete_calls == [{
        "user_id": "u1",
        "slot_start": UTC_SLOT.replace(tzinfo=None),
        "kind": cn.SMS_REMINDER_KIND,
    }]

    sender.return_value = {"status": "sent", "sid": "SM456"}
    assert await cn.send_session_reminder_sms(_user(), booking)
    assert sender.await_count == 2

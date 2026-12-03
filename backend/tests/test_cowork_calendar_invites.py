"""Public booking calendar email lifecycle. Local Mongo + stubbed email only."""
import asyncio
import base64
import os
from datetime import datetime, timedelta, timezone

import httpx
import jwt
import pytest
import pytest_asyncio

from server import app
from db import db
from routes.live_rooms import CYCLE_S, LIVE_ROOMS
import cowork_calendar_invites as invites

pytestmark = pytest.mark.asyncio(loop_scope="module")
UID = "__calendar_invite_member__"
OTHER = "__calendar_invite_other__"
ROOM = LIVE_ROOMS[0]["key"]
ROOM2 = LIVE_ROOMS[1]["key"]


def next_slot():
    ts = int((datetime.now(timezone.utc) + timedelta(days=2)).timestamp())
    return datetime.fromtimestamp((ts // CYCLE_S + 1) * CYCLE_S, timezone.utc)


@pytest_asyncio.fixture(autouse=True, loop_scope="module")
async def setup(monkeypatch):
    await db.cowork_bookings.delete_many({"user_id": {"$in": [UID, OTHER]}})
    await db.cowork_calendar_invites.delete_many({"user_id": {"$in": [UID, OTHER]}})
    await db.cowork_bookings.create_index([("user_id", 1), ("slot_start", 1)], unique=True)
    for uid in [UID, OTHER]:
        await db.users.update_one(
            {"user_id": uid}, {"$set": {"user_id": uid, "email": uid + "@example.test",
                                       "name": "Calendar Member", "subscription_status": "active",
                                       "subscription_tier": "pro"}}, upsert=True)

    async def no_partner_mail(*args):
        return 0

    monkeypatch.setattr("cowork_notifications.notify_partner_matches", no_partner_mail)
    monkeypatch.setattr("cowork_notifications.notify_partner_cancel", no_partner_mail)
    yield
    await db.cowork_bookings.delete_many({"user_id": {"$in": [UID, OTHER]}})
    await db.cowork_calendar_invites.delete_many({"user_id": {"$in": [UID, OTHER]}})
    await db.users.delete_many({"user_id": {"$in": [UID, OTHER]}})


@pytest_asyncio.fixture(loop_scope="module")
async def client():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                base_url="http://test",
                                headers={"Authorization": "Bearer " + jwt.encode(
                                    {"user_id": UID}, os.environ["JWT_SECRET"], algorithm="HS256")}) as c:
        yield c


@pytest.fixture
def mail(monkeypatch):
    calls = []

    class Sender:
        status = "sent"

        def send_email(self, **kwargs):
            calls.append(kwargs)
            return {"status": self.status}

    sender = Sender()
    monkeypatch.setattr(invites, "get_email_service", lambda: sender)
    return calls, sender


def calendar(call):
    return base64.b64decode(call["attachments"][0]["content"]).decode()


async def book(client, slot, room=ROOM, **kwargs):
    response = await client.post("/api/cowork/schedule/book", json={
        "slot_start": slot.isoformat(), "room_key": room, **kwargs})
    assert response.status_code == 200, response.text
    return response.json()


async def cancel(client, slot):
    response = await client.delete("/api/cowork/schedule/book",
                                   params={"slot_start": slot.isoformat()})
    assert response.status_code == 200, response.text
    return response.json()


async def test_book_email_exact_utc_time_private_join_link_and_status(client, mail):
    calls, _ = mail
    slot = next_slot()
    result = await book(client, slot)
    assert result["calendar_status"] == "pending"
    assert len(calls) == 1
    text = calendar(calls[0]).replace("\r\n ", "")
    assert "METHOD:REQUEST" in text and "STATUS:CONFIRMED" in text
    assert f"DTSTART:{slot.strftime('%Y%m%dT%H%M%SZ')}" in text
    assert f"DTEND:{(slot + timedelta(seconds=CYCLE_S)).strftime('%Y%m%dT%H%M%SZ')}" in text
    assert f"{invites.PUBLIC_URL}/coworking?room={ROOM}" in text
    assert [r.email for r in calls[0]["to"]] == [UID + "@example.test"]
    assert OTHER not in text
    assert all(len(line.encode()) <= 75 for line in calendar(calls[0]).split("\r\n"))
    response = await client.get("/api/cowork/schedule", params={"date": slot.date().isoformat()})
    mine = next(s["mine"] for s in response.json()["slots"] if s["start"] == slot.isoformat())
    assert mine["calendar_status"] == "sent"


async def test_repeat_weekdays_one_email_and_no_duplicate_on_retry(client, mail):
    calls, _ = mail
    slot = next_slot()
    result = await book(client, slot, repeat_weekdays=True)
    assert result["booked_count"] > 1
    assert len(calls) == 1
    assert calendar(calls[0]).count("BEGIN:VEVENT") == result["booked_count"]
    await book(client, slot, repeat_weekdays=True)
    assert len(calls) == 1


async def test_room_change_cancel_and_rebook_keep_uid_increase_sequence(client, mail):
    calls, _ = mail
    slot = next_slot()
    await book(client, slot)
    await book(client, slot, room=ROOM2)
    await cancel(client, slot)
    assert len(calls) == 3
    events = [calendar(call).replace("\r\n ", "") for call in calls]
    uids = [next(line for line in e.split("\r\n") if line.startswith("UID:")) for e in events]
    assert len(set(uids)) == 1
    assert "SEQUENCE:1" in events[1] and f"room={ROOM2}" in events[1]
    assert "SEQUENCE:2" in events[2] and "METHOD:CANCEL" in events[2]
    assert "STATUS:CANCELLED" in events[2]
    await cancel(client, slot)
    assert len(calls) == 3
    await book(client, slot)
    assert "SEQUENCE:3" in calendar(calls[-1])
    assert "METHOD:REQUEST" in calendar(calls[-1])


@pytest.mark.parametrize("failure", ["error", "disabled"])
async def test_failed_email_preserves_booking_and_retries_same_key(client, mail, failure):
    calls, sender = mail
    sender.status = failure
    slot = next_slot()
    await book(client, slot)
    assert await db.cowork_bookings.find_one({"user_id": UID})
    row = await db.cowork_calendar_invites.find_one({"user_id": UID})
    assert row["status"] == "pending"
    sender.status = "sent"
    await invites.retry_calendar_invites()
    assert len(calls) == 2
    assert calls[0]["idempotency_key"] == calls[1]["idempotency_key"]
    assert calls[0]["attachments"] == calls[1]["attachments"]
    assert (await db.cowork_calendar_invites.find_one({"user_id": UID}))["status"] == "sent"


async def test_cancellation_during_delivery_is_corrected_before_worker_finishes(client, mail, monkeypatch):
    calls, _ = mail
    slot = next_slot().replace(tzinfo=None)
    await db.cowork_bookings.insert_one({"user_id": UID, "slot_start": slot, "room_key": ROOM})
    await invites.queue_calendar_invite(UID, slot)
    entered, release = asyncio.Event(), asyncio.Event()
    original = asyncio.to_thread

    async def held_sender(fn, **kwargs):
        if not calls:
            entered.set()
            await release.wait()
        return await original(fn, **kwargs)

    monkeypatch.setattr(invites.asyncio, "to_thread", held_sender)
    worker = asyncio.create_task(invites.deliver_calendar_invites(UID))
    await entered.wait()
    await db.cowork_bookings.delete_one({"user_id": UID, "slot_start": slot})
    await invites.queue_calendar_invite(UID, slot)
    # A second worker must not overtake the provider handoff.
    await invites.deliver_calendar_invites(UID)
    assert not calls
    release.set()
    await worker
    assert len(calls) == 2
    assert "METHOD:REQUEST" in calendar(calls[0])
    assert "METHOD:CANCEL" in calendar(calls[1])


async def test_recovers_crash_after_booking_write_or_cancellation_delete(client, mail):
    calls, _ = mail
    slot = next_slot().replace(tzinfo=None)
    await db.cowork_bookings.insert_one({
        "user_id": UID, "slot_start": slot, "room_key": ROOM,
        "calendar_needs_sync": True})
    await invites.retry_calendar_invites()
    assert len(calls) == 1
    await db.cowork_bookings.delete_one({"user_id": UID, "slot_start": slot})
    await invites.retry_calendar_invites()
    assert len(calls) == 2
    assert "METHOD:CANCEL" in calendar(calls[-1])

async def test_failed_cancellation_email_retries_without_restoring_booking(client, mail):
    calls, sender = mail
    slot = next_slot()
    await book(client, slot)
    sender.status = "error"
    await cancel(client, slot)
    assert not await db.cowork_bookings.find_one({"user_id": UID})
    assert "METHOD:CANCEL" in calendar(calls[-1])
    sender.status = "sent"
    await invites.retry_calendar_invites()
    assert len(calls) == 3
    assert calls[1]["attachments"] == calls[2]["attachments"]
    assert calls[1]["idempotency_key"] == calls[2]["idempotency_key"]
    assert not await db.cowork_bookings.find_one({"user_id": UID})


async def test_retry_endpoint_rejects_other_members_booking_and_missing_auth(client, mail):
    slot = next_slot()
    await db.cowork_bookings.insert_one({
        "user_id": OTHER, "slot_start": slot.replace(tzinfo=None), "room_key": ROOM})
    response = await client.post("/api/cowork/schedule/book/calendar",
                                 json={"slot_start": slot.isoformat()})
    assert response.status_code == 404
    response = await client.post("/api/cowork/schedule/book",
                                 json={"slot_start": slot.isoformat(), "room_key": ROOM},
                                 headers={"Authorization": ""})
    assert response.status_code == 401
    assert not mail[0]


async def test_ics_escapes_injection_folds_unicode_and_keeps_dst_instants():
    slot = datetime(2026, 11, 1, 6, 0)  # First 1 AM in US Central, before fall-back.
    row = {"_id": "test", "slot_start": slot, "room_key": ROOM,
           "changed_at": slot, "sequence": 0}
    text = invites.build_booking_ics([row], "member@example.test")
    assert "DTSTART:20261101T060000Z" in text
    assert "DTEND:20261101T073000Z" in text
    assert invites._escape("Line\r\nBEGIN:VEVENT;bad,\\") == "Line\\nBEGIN:VEVENT\\;bad\\,\\\\"
    folded = invites._fold("SUMMARY:" + "é" * 100)
    assert all(len(line.encode("utf-8")) <= 75 for line in folded)
    assert "".join(line if i == 0 else line[1:] for i, line in enumerate(folded)) == "SUMMARY:" + "é" * 100


async def test_account_deletion_purges_calendar_invites_and_delivery_locks():
    from routes.account import _purge_manifest
    manifest = dict(_purge_manifest(UID, UID + "@example.test", ""))
    assert manifest["cowork_calendar_invites"] == {"user_id": UID}
    assert manifest["cowork_calendar_delivery_locks"] == {"user_id": UID}

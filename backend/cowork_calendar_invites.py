"""Calendar email outbox for public Room bookings.

Stable event UIDs and increasing sequences let calendars update/cancel an event.
Booking writes remain authoritative. Pending deliveries survive process restarts;
the existing cowork reminder loop retries them. Only the booking member receives
an invitation, never the other attendees.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import html
import logging
import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from db import db
from emails.service import EmailRecipient, get_email_service
from routes.live_rooms import CYCLE_S, LIVE_ROOMS

logger = logging.getLogger(__name__)
PUBLIC_URL = (os.environ.get("PUBLIC_FRONTEND_URL") or
              os.environ.get("PUBLIC_BACKEND_URL") or "https://upsprint.io").rstrip("/")
ROOM_NAMES = {r["key"]: r["name"] for r in LIVE_ROOMS}
ORGANIZER = "calendar@upsprint.io"


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _key(user_id, slot):
    return hashlib.sha256(f"{user_id}:{slot.isoformat()}".encode()).hexdigest()


async def queue_calendar_invite(user_id, slot):
    """Reconcile desired calendar state against the current booking, using CAS.

    Reading the booking here (not trusting a delayed caller's snapshot) prevents
    a queued cancellation from undoing an immediate rebooking.
    """
    slot = slot.replace(tzinfo=None)
    key = _key(user_id, slot)
    for _ in range(8):
        booking = await db.cowork_bookings.find_one(
            {"user_id": user_id, "slot_start": slot})
        previous = await db.cowork_calendar_invites.find_one({"_id": key})
        if not booking and not previous:
            return None  # Legacy booking never had a calendar invitation.
        active = bool(booking)
        room_key = booking["room_key"] if booking else previous["room_key"]
        if previous and previous["active"] == active and previous["room_key"] == room_key:
            return previous
        fields = {
            "user_id": user_id, "slot_start": slot, "room_key": room_key,
            "active": active, "status": "pending", "changed_at": _now(),
            "last_attempt_failed": False,
        }
        if not previous:
            try:
                await db.cowork_calendar_invites.insert_one(
                    {"_id": key, "sequence": 0, **fields})
                return await db.cowork_calendar_invites.find_one({"_id": key})
            except DuplicateKeyError:
                continue
        updated = await db.cowork_calendar_invites.find_one_and_update(
            {"_id": key, "sequence": previous["sequence"]},
            {"$set": fields, "$inc": {"sequence": 1}},
            return_document=ReturnDocument.AFTER,
        )
        if updated:
            return updated
    raise RuntimeError("Calendar booking changed too often; retry the invitation")


def _escape(value):
    return (str(value).replace("\\", "\\\\").replace("\r", "")
            .replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;"))


def _fold(line):
    """RFC 5545 lines are limited to 75 octets, not 75 Unicode characters."""
    result, current = [], ""
    for char in line:
        if len((current + char).encode("utf-8")) > 75:
            result.append(current)
            current = " "
        current += char
    return result + [current]


def build_booking_ics(rows, email, cancelled=False):
    method = "CANCEL" if cancelled else "REQUEST"
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//UpSprint.io//Public Sprints//EN",
             "CALSCALE:GREGORIAN", f"METHOD:{method}"]
    for row in rows:
        slot = row["slot_start"]
        join_url = f"{PUBLIC_URL}/coworking?room={quote(row['room_key'], safe='')}"
        description = ("75 minutes of focus, then 15 minutes of recovery. "
                       "Sign in to UpSprint and join your booked Room: " + join_url)
        lines += [
            "BEGIN:VEVENT", f"UID:public-sprint-{row['_id']}@upsprint.io",
            f"SEQUENCE:{row['sequence']}",
            f"DTSTAMP:{row['changed_at'].strftime('%Y%m%dT%H%M%SZ')}",
            f"DTSTART:{slot.strftime('%Y%m%dT%H%M%SZ')}",
            f"DTEND:{(slot + timedelta(seconds=CYCLE_S)).strftime('%Y%m%dT%H%M%SZ')}",
            f"SUMMARY:{_escape('UpSprint: ' + ROOM_NAMES.get(row['room_key'], 'Focus Room'))}",
            f"DESCRIPTION:{_escape(description)}", f"LOCATION:{_escape(join_url)}",
            f"URL:{join_url}", f"ORGANIZER;CN=UpSprint:mailto:{ORGANIZER}",
            f"ATTENDEE;RSVP=TRUE:mailto:{_escape(email)}",
            f"STATUS:{'CANCELLED' if cancelled else 'CONFIRMED'}", "TRANSP:OPAQUE",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(folded for line in lines for folded in _fold(line)) + "\r\n"


@asynccontextmanager
async def _delivery_lock(user_id):
    """Cross-worker lease; renewal covers the synchronous email provider call."""
    key = hashlib.sha256(user_id.encode()).hexdigest()
    owner = uuid.uuid4().hex
    try:
        lock = await db.cowork_calendar_delivery_locks.find_one_and_update(
            {"_id": key, "expires_at": {"$lte": _now()}},
            {"$set": {"owner": owner, "user_id": user_id,
                      "expires_at": _now() + timedelta(minutes=2)}},
            upsert=True, return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError:
        lock = None
    if not lock:
        yield False
        return

    async def renew():
        while True:
            await asyncio.sleep(30)
            await db.cowork_calendar_delivery_locks.update_one(
                {"_id": key, "owner": owner},
                {"$set": {"expires_at": _now() + timedelta(minutes=2)}})

    heartbeat = asyncio.create_task(renew())
    try:
        yield True
    finally:
        heartbeat.cancel()
        try:
            await heartbeat
        except asyncio.CancelledError:
            pass
        await db.cowork_calendar_delivery_locks.delete_one({"_id": key, "owner": owner})


async def deliver_calendar_invites(user_id):
    """Best-effort delivery. Failed/disabled sends stay pending, never 'sent'."""
    try:
        async with _delivery_lock(user_id) as acquired:
            if not acquired:
                return
            user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "email": 1})
            if not user or not user.get("email"):
                return
            # Drain corrections queued while an earlier provider call was in flight.
            for _ in range(3):
                pending = await db.cowork_calendar_invites.find(
                    {"user_id": user_id, "status": "pending"}
                ).sort("slot_start", 1).to_list(length=100)
                if not pending:
                    return
                rows = []
                for row in pending:
                    current = await queue_calendar_invite(user_id, row["slot_start"])
                    if current and current["status"] == "pending":
                        rows.append(current)
                for active in (True, False):
                    batch = [row for row in rows if row["active"] == active]
                    if not batch:
                        continue
                    # No new invitations for ended sessions. Cancellation updates
                    # still matter because a calendar may retain the old event.
                    if active:
                        expired = [r for r in batch if
                                   r["slot_start"] + timedelta(seconds=CYCLE_S) <= _now()]
                        for row in expired:
                            await db.cowork_calendar_invites.update_one(
                                {"_id": row["_id"], "sequence": row["sequence"]},
                                {"$set": {"status": "expired"}})
                        batch = [r for r in batch if r not in expired]
                        if not batch:
                            continue
                    identity = "|".join(f"{r['_id']}:{r['sequence']}" for r in batch)
                    delivery_key = hashlib.sha256(identity.encode()).hexdigest()
                    title = "Your UpSprint calendar invitation" if active else "UpSprint booking cancelled"
                    text = ("Open the attached calendar invitation to add your booked Sprints. "
                            "Each event includes the Room join link. Your calendar may ask you to accept or import it."
                            if active else "Your booking was cancelled. Open the attached calendar update "
                            "to remove it if your calendar does not update automatically.")
                    ics = build_booking_ics(batch, user["email"], cancelled=not active)
                    await db.cowork_calendar_invites.update_many(
                        {"_id": {"$in": [r["_id"] for r in batch]}},
                        {"$set": {"last_attempt_at": _now()}})
                    result = await asyncio.to_thread(
                        get_email_service().send_email,
                        to=[EmailRecipient(email=user["email"])],
                        subject=title, html_content=f"<h2>{title}</h2><p>{html.escape(text)}</p>",
                        text_content=text, tags=["cowork-calendar"],
                        attachments=[{"name": "upsprint-bookings.ics",
                                      "content": base64.b64encode(ics.encode()).decode("ascii")}],
                        idempotency_key=f"cowork-calendar-{delivery_key}",
                    )
                    if result.get("status") != "sent":
                        await db.cowork_calendar_invites.update_many(
                            {"_id": {"$in": [r["_id"] for r in batch]}, "status": "pending"},
                            {"$set": {"last_attempt_failed": True}})
                        return
                    for row in batch:
                        await db.cowork_calendar_invites.update_one(
                            {"_id": row["_id"], "sequence": row["sequence"]},
                            {"$set": {"status": "sent", "sent_at": _now(),
                                      "last_attempt_failed": False}})
    except Exception:
        # Never log provider exceptions or recipient data.
        logger.warning("Public booking calendar delivery remains pending")


async def retry_calendar_invites():
    """Called by the existing production-only, leader-owned reminder loop."""
    # Recover a crash between persisting a booking and queuing its invitation.
    bookings = await db.cowork_bookings.find({"calendar_needs_sync": True}).to_list(length=100)
    for booking in bookings:
        await queue_calendar_invite(booking["user_id"], booking["slot_start"])
        await db.cowork_bookings.update_one(
            {"_id": booking["_id"], "updated_at": booking.get("updated_at")},
            {"$unset": {"calendar_needs_sync": ""}})
    # Recover cancellation if the process died after delete but before enqueue.
    # Rotate checks so a large installation cannot starve later members.
    active_rows = await db.cowork_calendar_invites.find(
        {"active": True, "slot_start": {"$gt": _now() - timedelta(days=30)}}
    ).sort("reconciled_at", 1).to_list(length=100)
    for row in active_rows:
        await queue_calendar_invite(row["user_id"], row["slot_start"])
        await db.cowork_calendar_invites.update_one(
            {"_id": row["_id"]}, {"$set": {"reconciled_at": _now()}})
    pending = await db.cowork_calendar_invites.find({"status": "pending"}).sort(
        "last_attempt_at", 1).to_list(length=100)
    for user_id in dict.fromkeys(r["user_id"] for r in pending):
        await deliver_calendar_invites(user_id)

"""
Cowork Calendar, a Focusmate-style day view of the always-on coworking rooms.

The always-on Live Rooms run a GLOBAL 90-minute Ultradian cycle anchored to the
Unix epoch (75 min focus + 15 min break, see routes/live_rooms.py). That gives
every day a natural grid of 16 "sessions" per room. This module lets a signed-in
member:

  - see the day's session grid with who has committed to show up (avatars),
  - book ("I'll be there") a future session in a specific room,
  - flag that they're looking for a body-double partner for that session,
  - cancel a booking.

Bookings live in db.cowork_bookings, one doc per (user_id, slot_start):
  { user_id, room_key, slot_start (UTC datetime), looking_for_partner,
    booking_token, created_at, updated_at }

Privacy: this endpoint is authenticated-only. Attendee cards expose the same
fields members already see inside a live room (name, picture), never emails.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel, Field

from db import db
from routes.live_rooms import LIVE_ROOMS, CYCLE_S, FOCUS_S, _get_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/cowork", tags=["cowork-calendar"])

VALID_ROOM_KEYS = {r["key"] for r in LIVE_ROOMS}
MAX_DAYS_AHEAD = 14
MAX_ATTENDEES_SHOWN = 12


def _parse_slot(value: str) -> datetime:
    """Parse an ISO slot_start and validate it is aligned to the global cycle."""
    # A raw "+00:00" in a query string URL-decodes to a space, repair it.
    value = value.strip()
    if " " in value and "T" in value:
        value = value.replace(" ", "+")
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid slot_start timestamp")
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    if dt.microsecond != 0 or int(dt.timestamp()) % CYCLE_S != 0:
        raise HTTPException(status_code=422, detail="Start time must match a Sprint start time.")
    return dt


def _display_name(u: Dict[str, Any]) -> str:
    return u.get("name") or (u.get("email") or "").split("@")[0] or "Member"


class BookBody(BaseModel):
    slot_start: str
    room_key: str = Field(min_length=1, max_length=40)
    looking_for_partner: bool = False
    # Recurring booking: also book the same time-of-day slot on the following
    # weekdays, within the normal 14-day booking horizon.
    repeat_weekdays: bool = False


@router.get("/schedule")
async def day_schedule(request: Request, date: Optional[str] = None):
    """The session grid + bookings for one UTC-ish day window.

    `date` is the user's LOCAL calendar date (YYYY-MM-DD) and `tz_offset` the
    minutes east of UTC (JS: -new Date().getTimezoneOffset()), so the returned
    window covers the user's local day.

    `tz_offset_end` is the offset in effect at the END of the local day (one
    minute past midnight of the following civil day).  Defaults to `tz_offset`.
    When `tz_offset_end < tz_offset` the civil day is 25 hours long (DST
    fall-back) and the window is extended by the difference so that the
    "shadow hour" slot is included in the grid.
    """
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        return {"date": date or datetime.now(timezone.utc).date().isoformat(),
                "now": datetime.now(timezone.utc).isoformat(), "rooms": [], "slots": []}
    tz_offset = 0
    try:
        tz_offset = int(request.query_params.get("tz_offset", "0"))
    except ValueError:
        pass
    tz_offset = max(-14 * 60, min(14 * 60, tz_offset))

    # tz_offset_end defaults to tz_offset (non-DST-transition days).
    tz_offset_end = tz_offset
    try:
        tz_offset_end = int(request.query_params.get("tz_offset_end", str(tz_offset)))
    except ValueError:
        pass
    tz_offset_end = max(-14 * 60, min(14 * 60, tz_offset_end))

    now = datetime.now(timezone.utc)
    if date:
        try:
            local_day = datetime.strptime(date, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(status_code=422, detail="Invalid date")
    else:
        local_now = now + timedelta(minutes=tz_offset)
        local_day = datetime(local_now.year, local_now.month, local_now.day)

    day_start_utc = local_day.replace(tzinfo=timezone.utc) - timedelta(minutes=tz_offset)
    # Viewing is read-only, so allow browsing well past the 14-day BOOKING
    # horizon (needed e.g. to check a DST-transition week); cap at a year.
    if day_start_utc > now + timedelta(days=366):
        raise HTTPException(status_code=422, detail="Date too far ahead")
    day_end_utc = day_start_utc + timedelta(days=1)
    # DST fall-back: civil day is longer than 24 h.  Extend the window by the
    # difference between the two offsets so the "shadow hour" slot is included.
    if tz_offset_end < tz_offset:
        day_end_utc += timedelta(minutes=tz_offset - tz_offset_end)

    # Session boundaries of the global 90-min clock inside the local day.
    first_cycle = (int(day_start_utc.timestamp()) // CYCLE_S) * CYCLE_S
    if first_cycle < int(day_start_utc.timestamp()):
        first_cycle += CYCLE_S
    slot_starts: List[datetime] = []
    t = first_cycle
    while t < int(day_end_utc.timestamp()):
        slot_starts.append(datetime.fromtimestamp(t, tz=timezone.utc))
        t += CYCLE_S

    bookings = await db.cowork_bookings.find(
        {"slot_start": {"$gte": day_start_utc.replace(tzinfo=None) - timedelta(hours=2),
                        "$lt": day_end_utc.replace(tzinfo=None)}},
        {"_id": 0},
    ).to_list(length=2000)

    # Demand signal: how many people booked the same slot exactly one week
    # earlier ("N people ran this slot last week"). Honest historical data,
    # derived from real bookings, never fabricated.
    last_week = await db.cowork_bookings.find(
        {"slot_start": {"$gte": day_start_utc.replace(tzinfo=None) - timedelta(days=7),
                        "$lt": day_end_utc.replace(tzinfo=None) - timedelta(days=7)}},
        {"_id": 0, "slot_start": 1},
    ).to_list(length=2000)
    ran_last_week: Dict[int, int] = {}
    for b in last_week:
        ss = b["slot_start"]
        if ss.tzinfo is None:
            ss = ss.replace(tzinfo=timezone.utc)
        key = int(ss.timestamp()) + 7 * 86400
        ran_last_week[key] = ran_last_week.get(key, 0) + 1

    # Hydrate attendee display info (name + picture only).
    uids = list({b["user_id"] for b in bookings})
    users_map: Dict[str, Dict[str, Any]] = {}
    if uids:
        docs = await db.users.find(
            {"user_id": {"$in": uids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1},
        ).to_list(length=None)
        users_map = {u["user_id"]: u for u in docs}

    by_slot: Dict[int, List[Dict[str, Any]]] = {}
    calendar_rows = await db.cowork_calendar_invites.find(
        {"user_id": user["user_id"], "slot_start": {
            "$gte": day_start_utc.replace(tzinfo=None) - timedelta(hours=2),
            "$lt": day_end_utc.replace(tzinfo=None)}},
        {"slot_start": 1, "status": 1, "last_attempt_failed": 1},
    ).to_list(length=100)
    calendar_status = {
        int(r["slot_start"].replace(tzinfo=timezone.utc).timestamp()):
        ("retrying" if r.get("last_attempt_failed") else r["status"])
        for r in calendar_rows
    }
    for b in bookings:
        ss = b["slot_start"]
        if ss.tzinfo is None:
            ss = ss.replace(tzinfo=timezone.utc)
        key = int(ss.timestamp())
        u = users_map.get(b["user_id"], {})
        by_slot.setdefault(key, []).append({
            "user_id": b["user_id"],
            "name": _display_name(u),
            "picture": u.get("picture"),
            "room_key": b.get("room_key"),
            "looking_for_partner": bool(b.get("looking_for_partner")),
        })

    # In-app partner match: for my booked slots, prefer the partner we actually
    # EMAILED about (persisted on the dedupe row); fall back to the same
    # counterpart-selection rule the email path uses. Self-healing: a partner
    # who cancelled is no longer among the slot's attendees, so no stale match
    # is ever displayed.
    from cowork_notifications import _first_name, pick_counterpart
    notified_partner: Dict[int, str] = {}
    match_rows = await db.cowork_match_notified.find(
        {"user_id": user["user_id"], "status": "sent",
         "slot_start": {"$gte": day_start_utc.replace(tzinfo=None) - timedelta(hours=2),
                        "$lt": day_end_utc.replace(tzinfo=None)}},
        {"_id": 0, "slot_start": 1, "partner_user_id": 1},
    ).to_list(length=100)
    for r in match_rows:
        if r.get("partner_user_id"):
            ss = r["slot_start"]
            if ss.tzinfo is None:
                ss = ss.replace(tzinfo=timezone.utc)
            notified_partner[int(ss.timestamp())] = r["partner_user_id"]

    slots = []
    for ss in slot_starts:
        key = int(ss.timestamp())
        attendees = by_slot.get(key, [])
        mine = next((a for a in attendees if a["user_id"] == user["user_id"]), None)
        others = [a for a in attendees if a["user_id"] != user["user_id"]]
        partner = None
        if mine:
            pid = notified_partner.get(key)
            cand = next((a for a in others if a["user_id"] == pid), None) if pid else None
            if not cand:
                cand = pick_counterpart(mine, others)
            if cand:
                # A match is intentionally less identifying than the regular
                # attendee directory: the in-app pairing contract exposes the
                # partner's first name only.
                partner = {"name": _first_name(cand)}
        slots.append({
            "start": ss.isoformat(),
            "focus_end": (ss + timedelta(seconds=FOCUS_S)).isoformat(),
            "end": (ss + timedelta(seconds=CYCLE_S)).isoformat(),
            "attendee_count": len(attendees),
            "attendees": others[:MAX_ATTENDEES_SHOWN],
            "partner_seekers": sum(1 for a in attendees if a["looking_for_partner"]),
            "ran_last_week": ran_last_week.get(key, 0),
            "mine": ({"room_key": mine["room_key"],
                      "looking_for_partner": mine["looking_for_partner"],
                      "calendar_status": calendar_status.get(key, "not_sent"),
                      "partner": partner} if mine else None),
        })

    return {
        "date": (day_start_utc + timedelta(minutes=tz_offset)).strftime("%Y-%m-%d"),
        "now": now.isoformat(),
        "rooms": [{"key": r["key"], "name": r["name"], "theme": r.get("theme")} for r in LIVE_ROOMS],
        "slots": slots,
    }


@router.post("/schedule/book")
async def book_slot(body: BookBody, request: Request, background_tasks: BackgroundTasks):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        raise HTTPException(403, "Join Fulton Grace Focus from Rooms.")
    from services.freemium import ensure_pro_access
    await ensure_pro_access(user, db)
    if body.room_key not in VALID_ROOM_KEYS:
        raise HTTPException(status_code=422, detail="Unknown room")
    slot = _parse_slot(body.slot_start)
    now = datetime.now(timezone.utc)
    if slot + timedelta(seconds=CYCLE_S) <= now:
        raise HTTPException(status_code=422, detail="That Sprint has already ended")
    if slot > now + timedelta(days=MAX_DAYS_AHEAD):
        raise HTTPException(status_code=422, detail="Too far ahead, book within two weeks")

    # Recurring: also book the same time-of-day slot on the following weekdays
    # inside the booking horizon. The global cycle repeats every 90 min and a
    # day is not a multiple of 90, so "same time next day" is offset by the
    # cycle remainder, snap each target day to the nearest cycle boundary.
    slots_to_book = [slot]
    if body.repeat_weekdays:
        for d in range(1, MAX_DAYS_AHEAD + 1):
            target = slot + timedelta(days=d)
            if target.weekday() >= 5:  # Sat/Sun
                continue
            if target > now + timedelta(days=MAX_DAYS_AHEAD):
                break
            ts = int(target.timestamp())
            snapped = round(ts / CYCLE_S) * CYCLE_S
            slots_to_book.append(datetime.fromtimestamp(snapped, tz=timezone.utc))

    # Rebooking shares the partner-delivery lock with cancellation resolution.
    # A cancellation notice therefore cannot observe a member as absent, then
    # race their rebook and incorrectly send a stale "cancelled" update.
    from cowork_notifications import partner_match_delivery_lock
    async with partner_match_delivery_lock():
        for s in slots_to_book:
            await db.cowork_bookings.update_one(
                {"user_id": user["user_id"], "slot_start": s.replace(tzinfo=None)},
                {"$set": {
                    "room_key": body.room_key,
                    "looking_for_partner": bool(body.looking_for_partner),
                    "updated_at": now.replace(tzinfo=None),
                    "calendar_needs_sync": True,
                },
                 "$setOnInsert": {
                     "user_id": user["user_id"],
                     "slot_start": s.replace(tzinfo=None),
                     # A rebook of the same slot receives a new identity. Match
                     # senders carry this token so a delayed task cannot confuse
                     # the replacement booking with the one that was cancelled.
                     "booking_token": uuid.uuid4().hex,
                     "created_at": now.replace(tzinfo=None),
                 }},
                upsert=True,
            )
    # Fire-and-forget: pair partner-seekers on this slot (at most one email
    # per user per slot; never raises, see cowork_notifications.py).
    try:
        import asyncio
        from cowork_notifications import notify_partner_matches
        asyncio.create_task(notify_partner_matches(user["user_id"], slot.replace(tzinfo=None)))
    except Exception:
        logger.exception("failed to schedule partner-match notify")

    calendar_status = "pending"
    try:
        from cowork_calendar_invites import queue_calendar_invite, deliver_calendar_invites
        calendar_rows = []
        for s in slots_to_book:
            calendar_rows.append(await queue_calendar_invite(user["user_id"], s))
            await db.cowork_bookings.update_one(
                {"user_id": user["user_id"], "slot_start": s.replace(tzinfo=None),
                 "updated_at": now.replace(tzinfo=None)},
                {"$unset": {"calendar_needs_sync": ""}})
        if all(row and row["status"] == "sent" for row in calendar_rows):
            calendar_status = "sent"
        background_tasks.add_task(deliver_calendar_invites, user["user_id"])
    except Exception:
        logger.warning("Booking saved but calendar invitation needs retry")
        calendar_status = "error"
    return {"status": "booked", "slot_start": slot.isoformat(), "room_key": body.room_key,
            "calendar_status": calendar_status,
            "looking_for_partner": bool(body.looking_for_partner),
            "booked_count": len(slots_to_book)}


@router.delete("/schedule/book")
async def cancel_slot(request: Request, slot_start: str, background_tasks: BackgroundTasks):
    user = await _get_user(request)
    slot = _parse_slot(slot_start)
    # Share the sender's final-check/provider handoff lock. This guarantees
    # cancellation cannot interleave after a match email verifies its booking
    # but before it calls the provider.
    from cowork_notifications import (
        invalidate_pending_partner_claims,
        partner_match_delivery_lock,
    )
    async with partner_match_delivery_lock():
        res = await db.cowork_bookings.delete_one(
            {"user_id": user["user_id"], "slot_start": slot.replace(tzinfo=None)}
        )
        if res.deleted_count:
            # Clear the canceler's own match-dedupe row SYNCHRONOUSLY (before
            # this request returns) so an immediate rebook can be matched
            # again without racing the background task below.
            try:
                await db.cowork_match_notified.delete_one(
                    {"user_id": user["user_id"], "slot_start": slot.replace(tzinfo=None)})
            except Exception:
                logger.exception("failed to clear match dedupe row on cancel")
            # Clear pending claims that name the canceler before this endpoint
            # returns. A queued sender re-checks both this claim and the exact
            # booking token immediately before delivery.
            try:
                await invalidate_pending_partner_claims(
                    user["user_id"], slot.replace(tzinfo=None)
                )
            except Exception:
                logger.exception("failed to invalidate pending partner-match claims on cancel")
    if res.deleted_count:
        # Fire-and-forget: tell anyone we matched with this user that plans
        # changed (or re-match them). Never raises.
        try:
            import asyncio
            from cowork_notifications import notify_partner_cancel
            asyncio.create_task(notify_partner_cancel(user["user_id"], slot.replace(tzinfo=None)))
        except Exception:
            logger.exception("failed to schedule partner-cancel notify")
    calendar_status = "pending"
    try:
        from cowork_calendar_invites import queue_calendar_invite, deliver_calendar_invites
        row = await queue_calendar_invite(user["user_id"], slot)
        if not row:
            calendar_status = "not_needed"
        background_tasks.add_task(deliver_calendar_invites, user["user_id"])
    except Exception:
        logger.warning("Booking cancelled but calendar update needs retry")
        calendar_status = "error"
    return {"status": "cancelled" if res.deleted_count else "not_found",
            "calendar_status": calendar_status}


class CalendarInviteBody(BaseModel):
    slot_start: str


@router.post("/schedule/book/calendar")
async def retry_calendar_email(body: CalendarInviteBody, request: Request,
                               background_tasks: BackgroundTasks):
    user = await _get_user(request)
    slot = _parse_slot(body.slot_start)
    if slot + timedelta(seconds=CYCLE_S) <= datetime.now(timezone.utc):
        raise HTTPException(status_code=422, detail="That Sprint has already ended")
    if not await db.cowork_bookings.find_one(
        {"user_id": user["user_id"], "slot_start": slot.replace(tzinfo=None)}
    ):
        raise HTTPException(status_code=404, detail="Booking not found")
    from cowork_calendar_invites import queue_calendar_invite, deliver_calendar_invites
    row = await queue_calendar_invite(user["user_id"], slot)
    background_tasks.add_task(deliver_calendar_invites, user["user_id"])
    return {"calendar_status": row["status"]}

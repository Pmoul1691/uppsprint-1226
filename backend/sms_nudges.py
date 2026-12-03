"""
Opt-in "a room is live right now" social nudge (one-way SMS).

When an always-on Live Room has a few people already working, this sends an
occasional text inviting opted-in users to join the live cycle.
It is intentionally low-frequency and respectful:

  - Trigger: a Live Room with at least MIN_OCCUPANCY people in it (real LiveKit
    occupancy, via live_rooms helpers). Rhythm-mode rooms must also be in the
    ``focus`` phase; freeform rooms (the whole current catalogue) qualify on
    occupancy alone.
  - Quiet hours: never between 9 PM and 8 AM in the user's LOCAL timezone.
  - Caps: at most one nudge per user per local day AND at most MAX_PER_WEEK in
    any rolling 7-day window.
  - Per-tick batch limit + 0.3s spacing so a busy focus phase can't fan out a
    flood of texts at once.

Strictly opt-in and layered on the master SMS consent: a user must have a phone,
sms_consent=True, NOT be opted out (sms_opted_out), AND have explicitly enabled
this category (sms_live_nudges_enabled=True). Legacy morning-only opt-ins are
never texted here.

Gating, idempotency, and loop-leader wiring mirror sms_reminders.py: the
automated fan-out only runs in production with SMS_AUTOMATED_ENABLED on, and each
send atomically reserves a row in db.sms_reminder_log keyed by
(user_id, kind='live_room_nudge', local_date) before sending.
"""
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from db import db
from sms import SMS_LOGO_URL, send_sms_async
from sms_reminders import DEFAULT_TZ, _automated_sending_enabled, _is_production, _sms_safe

logger = logging.getLogger(__name__)

KIND = "live_room_nudge"

MIN_OCCUPANCY = 2          # a room must already have >=2 people to be "live"
QUIET_START_HOUR = 21      # no nudges at/after 9 PM local
QUIET_END_HOUR = 8         # no nudges before 8 AM local
MAX_PER_WEEK = 3           # rolling 7-day cap per user (daily cap is the unique index)
MAX_PER_TICK = 100         # most nudges to fan out in a single pass
NUDGE_INTERVAL_S = 15 * 60  # re-check every 15 minutes


def _within_active_hours(local_hour: int) -> bool:
    """True when local_hour is inside the allowed window (8 AM–8:59 PM)."""
    return QUIET_END_HOUR <= local_hour < QUIET_START_HOUR


async def get_live_focus_rooms(min_occupancy: int = MIN_OCCUPANCY) -> List[Tuple[Dict[str, Any], int]]:
    """Live Rooms with >= min_occupancy people right now, highest-occupancy first.

    Occupancy is the trigger. For "rhythm" rooms we additionally require the
    global clock to be in the focus phase; "freeform" rooms (the entire current
    catalogue) are always joinable, so they qualify on occupancy alone. (The old
    rhythm-only filter matched ZERO rooms once the catalogue went all-freeform —
    the nudge could never fire.) Reuses the live_rooms helpers so this stays in
    lockstep with the real room catalogue, the global Ultradian clock, and the
    single LiveKit occupancy pass."""
    try:
        from routes.live_rooms import LIVE_ROOMS, _all_live_counts, _phase_for_room
    except Exception as e:  # noqa: BLE001 — degrade to "no live rooms" if unavailable
        logger.warning(f"live_rooms helpers unavailable: {e}")
        return []

    totals = await _all_live_counts()
    live: List[Tuple[Dict[str, Any], int]] = []
    for room in LIVE_ROOMS:
        occ = int(totals.get(room["key"], 0))
        if occ < min_occupancy:
            continue
        if room.get("mode") == "rhythm":
            phase, _focus_ends, _break_ends = _phase_for_room(room["mode"])
            if phase != "focus":
                continue
        live.append((room, occ))
    live.sort(key=lambda x: x[1], reverse=True)
    return live


def build_nudge_message(
    user: Dict[str, Any],
    room_name: str,
    occupancy: int,
    minutes_left: Optional[int] = None,
) -> str:
    """Compose the friendly, no-emoji live-room nudge. minutes_left (optional)
    is how much of the current focus block remains — it adds urgency and tells
    the user exactly what they're joining."""
    first_name = _sms_safe(
        (user.get("name") or (user.get("email") or "there").split("@")[0]).split(" ")[0]
    ) or "there"
    people = "people are" if occupancy != 1 else "person is"
    room = _sms_safe((room_name or "").strip()) or "a focus room"
    if minutes_left and minutes_left >= 5:
        return (
            f"{first_name}, {occupancy} {people} mid-focus in {room} on UpSprint.io right "
            f"now, with {minutes_left} min left in this block - jump in and finish it "
            f"with them: upsprint.io/rooms. Reply STOP to opt out."
        )
    return (
        f"{first_name}, {occupancy} {people} mid-focus in {room} on UpSprint.io right "
        f"now - jump into the 90-minute cycle with them: upsprint.io/rooms. "
        f"Reply STOP to opt out."
    )


async def _weekly_count(user_id: str) -> int:
    """How many nudges this user has been sent in the last rolling 7 days."""
    since = datetime.now(timezone.utc) - timedelta(days=7)
    return await db.sms_reminder_log.count_documents(
        {"user_id": user_id, "kind": KIND, "reserved_at": {"$gte": since}}
    )


async def send_nudge_to_user(user: Dict[str, Any], room: Dict[str, Any], occupancy: int) -> bool:
    """Send one live-room nudge, enforcing quiet hours + daily/weekly caps.

    Idempotent per (user, local date) via the unique sms_reminder_log index; the
    weekly cap is a soft count check before reserving."""
    user_id = user["user_id"]
    to = user.get("phone")
    if not to:
        return False

    tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    local_now = datetime.now(timezone.utc).astimezone(tz)
    if not _within_active_hours(local_now.hour):
        return False
    if await _weekly_count(user_id) >= MAX_PER_WEEK:
        return False

    local_date = local_now.date().isoformat()
    dedupe_key = {"user_id": user_id, "kind": KIND, "local_date": local_date}
    # Reserve today's single slot BEFORE sending. The unique (user_id, kind,
    # local_date) index makes this the source of truth, so a restart or a second
    # worker racing the same tick can't double-send (1/day cap).
    try:
        await db.sms_reminder_log.insert_one(
            {
                **dedupe_key,
                "reserved_at": datetime.now(timezone.utc),
                "status": "pending",
                "room_key": room.get("key"),
                "occupancy": int(occupancy),
            }
        )
    except DuplicateKeyError:
        return False  # already nudged today

    # Minutes remaining in the current focus block (best-effort — the global
    # rolling phase clock, no LiveKit call). Adds "N min left" urgency to the text.
    minutes_left = None
    try:
        from routes.live_rooms import _phase_for_room

        phase, focus_ends_at, _break_ends = _phase_for_room(room.get("mode"))
        if phase == "focus" and focus_ends_at:
            ends = datetime.fromisoformat(focus_ends_at)
            secs = (ends - datetime.now(timezone.utc)).total_seconds()
            if secs > 0:
                minutes_left = int(secs // 60)
    except Exception as e:  # noqa: BLE001 — the countdown is a bonus, never a blocker
        logger.info(f"Focus countdown unavailable for nudge: {e}")

    body = build_nudge_message(user, room.get("name"), occupancy, minutes_left)
    result = await send_sms_async(
        to, body, media_url=SMS_LOGO_URL,
        automated_type=KIND, user_id=user_id, database=db,
    )

    await db.sms_reminder_log.update_one(
        dedupe_key,
        {
            "$set": {
                "sent_at": datetime.now(timezone.utc),
                "status": result.get("status"),
                "sid": result.get("sid"),
                "error": result.get("error"),
            }
        },
    )
    return bool(result.get("sid")) and result.get("status") in ("queued", "accepted", "sending", "sent", "delivered")


async def _eligible_users() -> List[Dict[str, Any]]:
    """Users opted in to live-room nudges (master consent + this category)."""
    return await db.users.find(
        {
            "sms_consent": True,
            "sms_opted_out": {"$ne": True},
            "sms_live_nudges_enabled": True,
            "phone": {"$nin": [None, ""]},
            "do_not_disturb": {"$ne": True},
        },
        {"_id": 0},
    ).to_list(5000)


async def run_sms_nudge_loop() -> None:
    """Periodic loop that nudges opted-in users when a rhythm room is live.

    Two gates must both pass: production environment AND the default-off
    SMS_AUTOMATED_ENABLED flag (shared with the morning/check-in loops). Manual
    sends are unaffected.
    """
    if not _is_production():
        logger.info("SMS live-room nudge loop disabled in non-production environment.")
        return
    if not _automated_sending_enabled():
        logger.info(
            "SMS live-room nudge loop idle: SMS_AUTOMATED_ENABLED is off. "
            "Set SMS_AUTOMATED_ENABLED=true to enable."
        )
        return

    logger.info(
        "Starting SMS live-room nudge loop "
        "(rhythm rooms in focus, quiet 9 PM-8 AM local, <=1/day & <=3/week)"
    )
    while True:
        try:
            live = await get_live_focus_rooms()
            if live:
                top_room, top_occ = live[0]
                users = await _eligible_users()
                sent = 0
                for user in users:
                    if sent >= MAX_PER_TICK:
                        break
                    try:
                        if await send_nudge_to_user(user, top_room, top_occ):
                            sent += 1
                            await asyncio.sleep(0.3)
                    except Exception as e:  # noqa: BLE001 — one user can't stop the loop
                        logger.error(f"SMS nudge failed for {user.get('email')}: {e}")
                if sent:
                    logger.info(
                        f"SMS live-room nudge: sent {sent} "
                        f"(room={top_room.get('key')}, occupancy={top_occ})"
                    )
        except Exception as e:  # noqa: BLE001
            logger.error(f"SMS live-room nudge loop error: {e}")

        await asyncio.sleep(NUDGE_INTERVAL_S)

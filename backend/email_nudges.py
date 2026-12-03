"""
Opt-in email nudges about live coworking rooms.

Two strictly opt-in triggers, sharing one loop and one LiveKit occupancy pass:

  - "Your room is live" (kind detail ``room_live``): a Live Room the user has
    actually joined in the last 30 days currently has >= MIN_OCCUPANCY people
    in it. Requires ``notifications.room_live_alerts`` = True.
  - "A familiar face is in a room" (kind detail ``familiar_faces``): someone
    the user has verifiably shared a session with (same room + same 90-minute
    window in ``live_room_joins``, using the same fail-closed co-presence math as
    cowork history) is in a room right now. Requires
    ``notifications.familiar_faces_alerts`` = True, AND the person being named
    must not have opted out of being announced
    (``notifications.announce_presence`` != False).

Respectful by construction:

  - Production-gated: the dev environment holds a real Resend key, so the
    automated fan-out never runs outside production.
  - Quiet hours 9 PM-8 AM local; ``do_not_disturb`` respected; users currently
    inside a room are never emailed.
  - Combined cap: at most ONE nudge email per user per local day (both kinds
    share the ``email_nudge`` dedupe kind) and at most MAX_PER_WEEK in any
    rolling 7 days.
  - Reserve-before-send in ``db.email_nudge_log`` (unique user_id+kind+
    local_date, created in server.py::create_db_indexes). If the send does not
    come back status=="sent" the reservation is DELETED so a later tick may
    retry. Otherwise a transient failure would permanently suppress the day
    (see emails/service.py: send_email never raises).
  - Privacy: emails carry display names and catalogue room names only (both
    HTML-escaped), never email addresses or LiveKit instance names.
"""

import asyncio
import html as html_mod
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from db import db
from sms_reminders import DEFAULT_TZ, _is_production

logger = logging.getLogger(__name__)

KIND = "email_nudge"        # ONE dedupe kind for both triggers = combined 1/day cap
MIN_OCCUPANCY = 2
QUIET_START_HOUR = 21       # no nudges at/after 9 PM local
QUIET_END_HOUR = 8          # no nudges before 8 AM local
MAX_PER_WEEK = 3            # rolling 7-day cap per user
MAX_PER_TICK = 100
HISTORY_DAYS = 30
CYCLE_S = 90 * 60           # same global 90-min cycle as routes/live_rooms.py
NUDGE_INTERVAL_S = 15 * 60

PUBLIC_FRONTEND_URL = (
    os.environ.get("PUBLIC_FRONTEND_URL")
    or os.environ.get("PUBLIC_BACKEND_URL")
    or "https://upsprint.io"
)


def _within_active_hours(local_hour: int) -> bool:
    return QUIET_END_HOUR <= local_hour < QUIET_START_HOUR


def _bucket_range_iso(bucket: int) -> Tuple[str, str]:
    start = datetime.fromtimestamp(bucket * CYCLE_S, tz=timezone.utc)
    end = datetime.fromtimestamp((bucket + 1) * CYCLE_S, tz=timezone.utc)
    return start.isoformat(), end.isoformat()


def _bucket_of_iso(iso: Any) -> Optional[int]:
    try:
        dt = datetime.fromisoformat(str(iso))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() // CYCLE_S)
    except Exception:  # noqa: BLE001; a malformed row must not kill the scan
        return None


async def get_occupied_rooms(min_occupancy: int = MIN_OCCUPANCY) -> List[Tuple[Dict[str, Any], int]]:
    """Live Rooms with >= min_occupancy people right now, highest first.

    Occupancy only, with no mode/phase filter. All catalogue rooms are currently
    freeform ("open" phase), so any phase gate would match zero rooms.
    """
    try:
        from routes.live_rooms import LIVE_ROOMS, _all_live_counts
    except Exception as e:  # noqa: BLE001; degrade to "nothing live"
        logger.warning(f"live_rooms helpers unavailable: {e}")
        return []
    totals = await _all_live_counts()
    live = [
        (room, int(totals.get(room["key"], 0)))
        for room in LIVE_ROOMS
        if int(totals.get(room["key"], 0)) >= min_occupancy
    ]
    live.sort(key=lambda x: x[1], reverse=True)
    return live


def _room_display_name(room_key: Optional[str]) -> str:
    try:
        from routes.cowork_history import _room_display_name as resolve
        return resolve(room_key, None)
    except Exception:  # noqa: BLE001
        return "a shared room"


async def _weekly_count(user_id: str) -> int:
    since = datetime.now(timezone.utc) - timedelta(days=7)
    return await db.email_nudge_log.count_documents(
        {"user_id": user_id, "kind": KIND, "reserved_at": {"$gte": since}}
    )


def _email_shell(inner_html: str) -> str:
    return f"""
    <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#2C2410">
      {inner_html}
      <p style="font-size:12px;color:#7a6a44;margin:32px 0 0;border-top:1px solid #E8DFC7;padding-top:16px">
        <span style="color:#C15E5F">UpSprint.io</span> &middot; You get these because room alerts are on in your
        notification settings. Turn them off any time in Settings &rarr; Notifications.
      </p>
    </div>
    """


def build_room_live_email(user: Dict[str, Any], room_name: str, occupancy: int) -> Tuple[str, str]:
    """Build the member's live Sprint nudge."""
    first_h = html_mod.escape(((user.get("name") or "there").split(" ")[0]) or "there")
    room_h = html_mod.escape(room_name or "a shared room")
    people = "people are" if occupancy != 1 else "person is"
    url = f"{PUBLIC_FRONTEND_URL}/rooms"
    subject = f"{room_name or 'Your Sprint'} is live right now"
    inner = f"""
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
         UpSprint.io &middot; SPRINT ALERT
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:26px;line-height:1.25;margin:0 0 16px">
         Your Sprint is live.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
         Hey {first_h}, {occupancy} {people} working in the shared room {room_h} right now.
         You&rsquo;ve joined this room before. Drop in.
      </p>
      <p style="margin:24px 0">
        <a href="{url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Join the room &rarr;
        </a>
      </p>
    """
    return subject, _email_shell(inner)


def build_familiar_face_email(user: Dict[str, Any], partner_name: str, room_name: str) -> Tuple[str, str]:
    """Build the familiar-Room-member nudge."""
    first_h = html_mod.escape(((user.get("name") or "there").split(" ")[0]) or "there")
    partner_h = html_mod.escape(partner_name or "Someone you've shared a Room with")
    room_h = html_mod.escape(room_name or "a shared room")
    url = f"{PUBLIC_FRONTEND_URL}/rooms"
    subject = f"{partner_name or 'A familiar face'} is focusing in a Room right now"
    inner = f"""
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
         UpSprint.io &middot; FAMILIAR FACE IN A ROOM
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:26px;line-height:1.25;margin:0 0 16px">
         {partner_h} is in the shared room {room_h}.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
         Hey {first_h}, {partner_h} is in the shared room {room_h} right now. You&rsquo;ve
         shared a Room before. Join them.
      </p>
      <p style="margin:24px 0">
        <a href="{url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Join the room &rarr;
        </a>
      </p>
    """
    return subject, _email_shell(inner)


async def send_nudge_email(
    user: Dict[str, Any],
    *,
    detail: str,
    subject: str,
    html_content: str,
    room_key: Optional[str] = None,
) -> bool:
    """Send one nudge email with quiet hours, caps and reserve-before-send."""
    user_id = user["user_id"]
    to_email = user.get("email")
    if not to_email:
        return False

    try:
        tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    except Exception:  # noqa: BLE001
        tz = ZoneInfo(DEFAULT_TZ)
    local_now = datetime.now(timezone.utc).astimezone(tz)
    if not _within_active_hours(local_now.hour):
        return False
    if await _weekly_count(user_id) >= MAX_PER_WEEK:
        return False

    dedupe_key = {"user_id": user_id, "kind": KIND, "local_date": local_now.date().isoformat()}
    try:
        await db.email_nudge_log.insert_one({
            **dedupe_key,
            "reserved_at": datetime.now(timezone.utc),
            "status": "pending",
            "detail": detail,
            "room_key": room_key,
        })
    except DuplicateKeyError:
        return False  # already nudged today (either kind)

    try:
        from emails.service import BrevoEmailService, EmailRecipient
        svc = BrevoEmailService()
        result = svc.send_email(
            to=[EmailRecipient(email=to_email, name=user.get("name") or "")],
            subject=subject,
            html_content=html_content,
            tags=["room-nudge", detail.replace("_", "-")],
        )
    except Exception as e:  # noqa: BLE001; treat like an error status below
        logger.error(f"email nudge send crashed for {user_id}: {e}")
        result = {"status": "error"}

    if result.get("status") != "sent":
        # Roll the reservation back so a transient failure doesn't permanently
        # suppress today's nudge (memory: transactional-email-send-status).
        await db.email_nudge_log.delete_one(dedupe_key)
        return False

    await db.email_nudge_log.update_one(
        dedupe_key,
        {"$set": {"sent_at": datetime.now(timezone.utc), "status": "sent"}},
    )
    return True


async def _opted_in_users() -> List[Dict[str, Any]]:
    """Users opted in to at least one email-nudge category."""
    return await db.users.find(
        {
            "$or": [
                {"notifications.room_live_alerts": True},
                {"notifications.familiar_faces_alerts": True},
            ],
            "email": {"$nin": [None, ""]},
            "do_not_disturb": {"$ne": True},
        },
        {"_id": 0},
    ).to_list(5000)


async def scan_and_send_once() -> Dict[str, int]:
    """One full pass: find occupied rooms, pick eligible recipients, send.

    Preference order per user: a familiar face beats a plain room-live alert
    (more personal); the shared daily cap means each user gets at most one.
    """
    stats = {"occupied_rooms": 0, "candidates": 0, "sent": 0}
    occupied = await get_occupied_rooms()
    stats["occupied_rooms"] = len(occupied)
    if not occupied:
        return stats

    users = await _opted_in_users()
    if not users:
        return stats
    stats["candidates"] = len(users)

    occupied_keys = [room["key"] for room, _ in occupied]
    occ_by_key = {room["key"]: (room, occ) for room, occ in occupied}

    # Current occupants per room from the join ledger (current 90-min bucket).
    # Avoids a per-room LiveKit identity call; slight staleness is fine for a
    # nudge. Occupancy numbers themselves stay LiveKit-real.
    bucket_now = int(time.time() // CYCLE_S)
    lo, hi = _bucket_range_iso(bucket_now)
    current_rows = await db.live_room_joins.find(
        {"room_key": {"$in": occupied_keys}, "joined_at": {"$gte": lo, "$lt": hi}},
        {"_id": 0, "user_id": 1, "room_key": 1},
    ).to_list(2000)
    occupants_by_room: Dict[str, set] = {}
    currently_inside: set = set()
    for row in current_rows:
        occupants_by_room.setdefault(row["room_key"], set()).add(row["user_id"])
        currently_inside.add(row["user_id"])

    # Recipient histories (desired rooms + co-presence buckets), last 30 days.
    since_iso = (datetime.now(timezone.utc) - timedelta(days=HISTORY_DAYS)).isoformat()
    user_ids = [u["user_id"] for u in users]
    history_rows = await db.live_room_joins.find(
        {"user_id": {"$in": user_ids}, "joined_at": {"$gte": since_iso}},
        {"_id": 0, "user_id": 1, "room_key": 1, "joined_at": 1},
    ).to_list(50000)
    rooms_by_user: Dict[str, set] = {}
    windows_by_user: Dict[str, set] = {}
    for row in history_rows:
        uid, key = row.get("user_id"), row.get("room_key")
        if not uid or not key:
            continue
        rooms_by_user.setdefault(uid, set()).add(key)
        b = _bucket_of_iso(row.get("joined_at"))
        if b is not None:
            windows_by_user.setdefault(uid, set()).add((key, b))

    # Occupant histories: needed to verify co-presence with recipients.
    occupant_ids = sorted({uid for s in occupants_by_room.values() for uid in s})
    occ_windows: Dict[str, set] = {}
    occupant_docs: Dict[str, Dict[str, Any]] = {}
    if occupant_ids:
        occ_rows = await db.live_room_joins.find(
            {"user_id": {"$in": occupant_ids}, "joined_at": {"$gte": since_iso}},
            {"_id": 0, "user_id": 1, "room_key": 1, "joined_at": 1},
        ).to_list(50000)
        for row in occ_rows:
            b = _bucket_of_iso(row.get("joined_at"))
            if row.get("user_id") and row.get("room_key") and b is not None:
                occ_windows.setdefault(row["user_id"], set()).add((row["room_key"], b))
        docs = await db.users.find(
            {"user_id": {"$in": occupant_ids}},
            {"_id": 0, "user_id": 1, "name": 1, "notifications.announce_presence": 1},
        ).to_list(len(occupant_ids))
        occupant_docs = {d["user_id"]: d for d in docs}

    sent = 0
    for user in users:
        if sent >= MAX_PER_TICK:
            break
        uid = user["user_id"]
        if uid in currently_inside:
            continue  # They are already in a room, so do not email them about it.
        prefs = user.get("notifications") or {}

        try:
            # 1) Familiar face (preferred): a verified past co-worker is in an
            #    occupied room now, and hasn't opted out of being announced.
            match = None
            if prefs.get("familiar_faces_alerts") is True:
                my_windows = windows_by_user.get(uid) or set()
                for room_key, occupant_set in occupants_by_room.items():
                    for other_id in occupant_set:
                        if other_id == uid:
                            continue
                        other_doc = occupant_docs.get(other_id) or {}
                        other_prefs = other_doc.get("notifications") or {}
                        if other_prefs.get("announce_presence") is False:
                            continue
                        if my_windows & (occ_windows.get(other_id) or set()):
                            # FIRST NAME ONLY. The announce_presence toggle
                            # promises others are told "by first name only".
                            full = (other_doc.get("name") or "").strip()
                            first = full.split(" ")[0] if full else ""
                            match = (first or "A familiar face", room_key)
                            break
                    if match:
                        break
            if match:
                partner_name, room_key = match
                subject, body = build_familiar_face_email(
                    user, partner_name, _room_display_name(room_key)
                )
                if await send_nudge_email(
                    user, detail="familiar_faces", subject=subject,
                    html_content=body, room_key=room_key,
                ):
                    sent += 1
                    await asyncio.sleep(0.3)
                continue

            # 2) Room-live: one of THEIR rooms (joined in the last 30 days) is
            #    occupied right now.
            if prefs.get("room_live_alerts") is True:
                mine = rooms_by_user.get(uid) or set()
                best = None
                for room_key in occupied_keys:  # already highest-occupancy first
                    if room_key in mine:
                        best = room_key
                        break
                if best:
                    _room, occ = occ_by_key[best]
                    display = _room_display_name(best)
                    subject, body = build_room_live_email(user, display, occ)
                    if await send_nudge_email(
                        user, detail="room_live", subject=subject,
                        html_content=body, room_key=best,
                    ):
                        sent += 1
                        await asyncio.sleep(0.3)
        except Exception as e:  # noqa: BLE001; one user cannot stop the pass
            logger.error(f"email nudge failed for {user.get('email')}: {e}")

    stats["sent"] = sent
    return stats


async def run_email_nudge_loop() -> None:
    """Periodic loop. Production-only: dev carries a real Resend key, so an
    ungated loop here would email real users from the workspace."""
    if not _is_production():
        logger.info("Email room-nudge loop disabled in non-production environment.")
        return

    logger.info(
        "Starting email room-nudge loop "
        "(opt-in, occupancy>=%d, quiet 9 PM-8 AM local, <=1/day & <=%d/week)",
        MIN_OCCUPANCY, MAX_PER_WEEK,
    )
    while True:
        try:
            stats = await scan_and_send_once()
            if stats.get("sent"):
                logger.info(f"Email room-nudge pass: {stats}")
        except Exception as e:  # noqa: BLE001
            logger.error(f"Email room-nudge loop error: {e}")
        await asyncio.sleep(NUDGE_INTERVAL_S)

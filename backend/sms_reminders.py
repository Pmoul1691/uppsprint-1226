"""
Opt-in morning SMS reminders.

Fires once per weekday at 7:00 AM in each user's LOCAL timezone with a friendly
text listing today's scheduled rooms + top tasks/commitments. Strictly opt-in:
a user must have a phone number AND sms_consent=True AND not be opted out
(sms_opted_out, set when they text STOP — see routes/sms.py).

Runs as an in-process loop under the single background-loop leader
(leader.py + server.py::_start_background_loops), mirroring the timezone-filter
pattern of digest_scheduler.get_users_for_briefing_at_6am().

The automated fan-out only runs in PRODUCTION (a built ``frontend/build`` exists
OR REPLIT_DEPLOYMENT is set) so the dev environment never sends real texts.
Manual single sends (for testing) go through routes/sms.py and are NOT gated.
"""
import asyncio
import logging
import os
import zlib
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from db import db
from sms import SMS_LOGO_URL, send_sms_async

logger = logging.getLogger(__name__)

REMINDER_HOUR = 7  # 7 AM, user's local time
MAX_ROOMS = 3
MAX_TASKS = 3
DEFAULT_TZ = "America/New_York"

_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
_BUILD_DIR = os.path.join(os.path.dirname(_BACKEND_DIR), "frontend", "build")


def _is_production() -> bool:
    """True in a single-port production deploy (frontend/build exists) or any
    published Replit deployment (REPLIT_DEPLOYMENT set). Mirrors
    emails/admin_alerts._is_production so behavior stays consistent."""
    return os.path.isdir(_BUILD_DIR) or bool(os.environ.get("REPLIT_DEPLOYMENT"))


def _automated_sending_enabled() -> bool:
    """Explicit, default-OFF master switch for the automated fan-out.

    Live US A2P SMS is blocked until Twilio 10DLC registration is approved
    (~3-5 days). This gate stays off even in production so a deploy can't start
    texting before approval. Flip SMS_AUTOMATED_ENABLED=true (or 1/yes/on) once
    10DLC is approved. Manual /api/sms/test sends are intentionally NOT gated by
    this so the Twilio config can be verified beforehand.
    """
    return os.environ.get("SMS_AUTOMATED_ENABLED", "").strip().lower() in (
        "1",
        "true",
        "yes",
        "on",
    )


def _fmt_time(dt: datetime) -> str:
    """Format a local datetime like '9:00 AM' (no leading zero)."""
    try:
        return dt.strftime("%-I:%M %p")
    except (ValueError, Exception):  # noqa: BLE001 — %-I unsupported on some platforms
        return dt.strftime("%I:%M %p").lstrip("0")


async def get_users_for_reminder_now() -> List[Dict[str, Any]]:
    """Consented users for whom it is currently 7 AM on a weekday (Mon–Fri)."""
    utc_now = datetime.now(timezone.utc)
    users = db.users.find(
        {
            "sms_consent": True,
            "sms_opted_out": {"$ne": True},
            # Per-category toggle (added alongside the check-in/nudge categories).
            # Legacy opt-ins predate this field, so absent OR True both qualify;
            # only an explicit False (user turned mornings off) is excluded.
            "sms_morning_enabled": {"$ne": False},
            "phone": {"$nin": [None, ""]},
            "do_not_disturb": {"$ne": True},
        },
        {"_id": 0},
    ).batch_size(500)

    due: List[Dict[str, Any]] = []
    async for user in users:
        tz_str = user.get("timezone") or DEFAULT_TZ
        try:
            local = utc_now.astimezone(ZoneInfo(tz_str))
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Invalid timezone {tz_str} for {user.get('email')}: {e}")
            continue
        # weekday(): Mon=0 .. Sun=6  -> weekdays are 0..4
        if local.hour == REMINDER_HOUR and local.weekday() < 5:
            due.append(user)
    return due


async def _get_rooms_today(
    user: Dict[str, Any], local_now: datetime, tz: ZoneInfo
) -> List[Tuple[datetime, str]]:
    """Active scheduled rooms owned by the user with an occurrence today (local)."""
    try:
        from routes.scheduled_rooms import next_occurrences
    except Exception:  # noqa: BLE001 — optional module; degrade gracefully
        return []

    rooms = await db.scheduled_rooms.find(
        {"owner_user_id": user["user_id"], "status": "active"}, {"_id": 0}
    ).to_list(100)

    today = local_now.date()
    start_of_day_utc = local_now.replace(
        hour=0, minute=0, second=0, microsecond=0
    ).astimezone(timezone.utc)

    items: List[Tuple[datetime, str]] = []
    for room in rooms:
        rec = room.get("recurrence") or {}
        try:
            occurrences = next_occurrences(rec, n=6, after=start_of_day_utc)
        except Exception:  # noqa: BLE001 — skip a malformed recurrence
            continue
        for occ_utc in occurrences:
            local_dt = occ_utc.astimezone(tz)
            if local_dt.date() == today:
                items.append((local_dt, (room.get("name") or "Focus room").strip()))
                break
    items.sort(key=lambda x: x[0])
    return items[:MAX_ROOMS]


# Rotating copy pools (no emoji — deliberate, see module docstring). The pick is
# deterministic per (user, local date) via crc32 so the same day never renders two
# different texts (idempotent retries) while day-to-day the copy stays fresh.
_OPENERS = [
    "Good morning, {name} - {weekday} is yours to shape.",
    "Morning, {name}! A fresh {weekday}, a fresh set of Sprints.",
    "Rise and focus, {name} - here's your {weekday} on UpSprint.io.",
    "Good morning, {name}! Let's make this {weekday} count.",
    "Morning, {name} - your {weekday} game plan is below.",
]
_CLOSERS = [
    "One Sprint before lunch beats a scattered morning.",
    "Protect the first Sprint - the rest of the day follows.",
    "Start with the hardest thing while you're fresh.",
    "Depth over busyness. One Sprint at a time.",
    "90 focused minutes will outwork 4 distracted hours.",
]
_EMPTY_DAY_LINES = [
    "Nothing on the books yet - pick ONE meaningful Commitment and give it a Sprint.",
    "Blank slate today. Choose the Commitment that matters most and start a Sprint.",
    "No Sprints or Commitments scheduled - a great chance to claim the morning: one Commitment, one Sprint.",
]


def _pick(pool: List[str], user_id: str, date_str: str, salt: str) -> str:
    """Deterministic daily rotation: stable for (user, date), varies day to day."""
    idx = zlib.crc32(f"{user_id}:{date_str}:{salt}".encode()) % len(pool)
    return pool[idx]


def _sms_safe(text: str) -> str:
    """ASCII-fold a user-supplied fragment (task title, room name) for SMS.

    One non-GSM-7 character (an emoji in a task title) flips the WHOLE message
    to UCS-2 encoding — 70 chars/segment instead of 160, roughly doubling the
    per-text cost. Fold accents to ASCII where possible, drop the rest."""
    import unicodedata

    folded = unicodedata.normalize("NFKD", text or "")
    cleaned = "".join(ch for ch in folded if ord(ch) < 128 and not unicodedata.combining(ch))
    return " ".join(cleaned.split())


def _fmt_hours(minutes: int) -> str:
    """Format focus minutes as a compact hour string ('4h', '3.5h')."""
    hours = minutes / 60.0
    if hours >= 1:
        rounded = round(hours * 2) / 2  # nearest half hour reads naturally
        return f"{rounded:g}h"
    return f"{minutes}m"


def _fmt_hour_float(h: float) -> str:
    """Format an hour-of-day float like 7.0 -> '7am', 12.5 -> '12:30pm'."""
    hh = int(h) % 24
    mm = int(round((h - int(h)) * 60))
    suffix = "am" if hh < 12 else "pm"
    display = hh % 12 or 12
    return f"{display}:{mm:02d}{suffix}" if mm else f"{display}{suffix}"


async def _week_stats(user_id: str, local_now: datetime) -> Tuple[int, int, str]:
    """(completed sprints, focus minutes, period label) — Monday-to-today this
    week, falling back to the rolling last 7 days early in the week so the
    momentum line stays meaningful on a Monday/Tuesday morning."""

    def _dates(back: int) -> List[str]:
        today = local_now.date()
        return [(today - timedelta(days=i)).isoformat() for i in range(back + 1)]

    async def _count(dates: List[str]) -> Tuple[int, int]:
        pipeline = [
            {"$match": {"user_id": user_id, "date": {"$in": dates}, "completed": True}},
            {"$group": {
                "_id": None,
                "n": {"$sum": 1},
                "minutes": {"$sum": {"$ifNull": ["$duration_minutes", 0]}},
            }},
        ]
        rows = await db.sprint_logs.aggregate(pipeline).to_list(1)
        if not rows:
            return 0, 0
        return int(rows[0].get("n") or 0), int(rows[0].get("minutes") or 0)

    n, minutes = await _count(_dates(local_now.weekday()))  # Monday..today
    if n:
        return n, minutes, "this week"
    n, minutes = await _count(_dates(6))  # rolling 7 days
    return n, minutes, "in the last 7 days"


def _peak_window_line(user: Dict[str, Any]) -> Optional[str]:
    """The user's chronotype peak-energy window, only when they've actually set a
    chronotype — a guessed curve must never read as a confident claim (honesty
    guardrail shared with the capacity model)."""
    chronotype = user.get("chronotype")
    try:
        from services.capacity_model import _BAND_WINDOWS, BAND_PEAK, CHRONOTYPES

        if not isinstance(chronotype, str) or chronotype.strip().lower() not in CHRONOTYPES:
            return None
        windows = _BAND_WINDOWS[chronotype.strip().lower()]
        for i, (start, band) in enumerate(windows):
            if band == BAND_PEAK:
                end = windows[i + 1][0] if i + 1 < len(windows) else 24.0
                return (
                    f"Peak energy window: {_fmt_hour_float(start)}-{_fmt_hour_float(end)}. "
                    "Guard it for your hardest work."
                )
    except Exception as e:  # noqa: BLE001 — the peak line is a bonus, never a blocker
        logger.warning(f"Peak window unavailable for {user.get('email')}: {e}")
    return None


async def build_reminder_message(
    user: Dict[str, Any], local_now: datetime, tz: ZoneInfo
) -> str:
    """Compose the friendly, no-emoji morning text: rotating opener, real
    momentum stats, the user's peak-energy window, today's rooms + top tasks."""
    first_name = _sms_safe(
        (user.get("name") or (user.get("email") or "there").split("@")[0]).split(" ")[0]
    ) or "there"
    user_id = user["user_id"]
    date_str = local_now.date().isoformat()
    weekday = local_now.strftime("%A")

    rooms = await _get_rooms_today(user, local_now, tz)

    try:
        from digest_scheduler import get_user_commitments_for_today

        tasks = await get_user_commitments_for_today(user_id)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Could not load tasks for {user.get('email')}: {e}")
        tasks = []

    try:
        sprints, minutes, period = await _week_stats(user_id, local_now)
    except Exception as e:  # noqa: BLE001 — stats are a bonus, never a blocker
        logger.warning(f"Week stats unavailable for {user.get('email')}: {e}")
        sprints, minutes, period = 0, 0, ""

    opener = _pick(_OPENERS, user_id, date_str, "opener").format(
        name=first_name, weekday=weekday
    )
    lines = [opener]

    if sprints:
        plural = "Sprints" if sprints != 1 else "Sprint"
        if minutes:
            lines.append(
                f"Momentum: {sprints} {plural} banked {period} ({_fmt_hours(minutes)} of deep focus)."
            )
        else:
            lines.append(f"Momentum: {sprints} {plural} banked {period}.")

    peak = _peak_window_line(user)
    if peak:
        lines.append(peak)

    if rooms:
        lines.append("")
        lines.append("Today's rooms:")
        for dt, name in rooms:
            lines.append(f"- {_fmt_time(dt)} {_sms_safe(name) or 'Focus room'}")

    if tasks:
        lines.append("")
        lines.append("Top focus:")
        for t in tasks[:MAX_TASKS]:
            title = _sms_safe((t.get("title") or "").strip()) or "Untitled"
            lines.append(f"- {title}")

    if not rooms and not tasks:
        lines.append("")
        lines.append(_pick(_EMPTY_DAY_LINES, user_id, date_str, "empty"))

    lines.append("")
    closer = _pick(_CLOSERS, user_id, date_str, "closer")
    lines.append(f"{closer} Reply STOP to opt out.")
    return "\n".join(lines)


async def send_reminder_to_user(user: Dict[str, Any]) -> bool:
    """Send today's reminder to one user, idempotent per (user, local date)."""
    user_id = user["user_id"]
    to = user.get("phone")
    if not to:
        return False

    tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    local_now = datetime.now(timezone.utc).astimezone(tz)
    local_date = local_now.date().isoformat()

    dedupe_key = {
        "user_id": user_id,
        "kind": "morning_reminder",
        "local_date": local_date,
    }

    # Atomically reserve today's slot BEFORE sending. The unique index on
    # (user_id, kind, local_date) makes this insert the single source of truth,
    # so a restart or a second worker racing the same minute can't double-send.
    try:
        await db.sms_reminder_log.insert_one(
            {**dedupe_key, "reserved_at": datetime.now(timezone.utc), "status": "pending"}
        )
    except DuplicateKeyError:
        return False  # already reserved/sent today

    try:
        body = await build_reminder_message(user, local_now, tz)
        result = await send_sms_async(
            to, body, media_url=SMS_LOGO_URL,
            automated_type="morning_reminder", user_id=user_id, database=db,
        )
    except Exception:
        await db.sms_reminder_log.delete_one({**dedupe_key, "status": "pending"})
        logger.exception("Morning reminder failed before provider confirmation")
        return False
    if not result.get("sid") or result.get("status") in (None, "error", "disabled", "failed", "undelivered"):
        await db.sms_reminder_log.delete_one({**dedupe_key, "status": "pending"})
        return False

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
    return True


async def run_sms_reminder_loop() -> None:
    """Hourly-aligned loop that sends 7 AM weekday reminders.

    Two independent gates must both pass: production environment AND the explicit
    default-off SMS_AUTOMATED_ENABLED flag (held off until Twilio 10DLC is
    approved). Manual /api/sms/test sends remain available regardless.
    """
    if not _is_production():
        logger.info(
            "SMS reminder loop disabled in non-production environment "
            "(manual test sends still available via /api/sms/test)."
        )
        return

    if not _automated_sending_enabled():
        logger.info(
            "SMS reminder loop idle: SMS_AUTOMATED_ENABLED is off "
            "(awaiting Twilio 10DLC approval). Set SMS_AUTOMATED_ENABLED=true to enable."
        )
        return

    logger.info(
        "Starting SMS morning-reminder loop (7 AM weekdays, per-user local timezone)"
    )
    while True:
        try:
            users = await get_users_for_reminder_now()
            if users:
                logger.info(f"SMS reminders: {len(users)} user(s) at 7 AM local")
                sent = 0
                for user in users:
                    try:
                        if await send_reminder_to_user(user):
                            sent += 1
                    except Exception as e:  # noqa: BLE001 — one user must not stop the loop
                        logger.error(
                            f"SMS reminder failed for {user.get('email')}: {e}"
                        )
                    await asyncio.sleep(0.3)
                logger.info(f"SMS reminders: sent {sent}/{len(users)}")
        except Exception as e:  # noqa: BLE001
            logger.error(f"SMS reminder loop error: {e}")

        # Sleep until the next hour boundary so the 7 AM check fires once per hour.
        now = datetime.now(timezone.utc)
        next_hour = (now + timedelta(hours=1)).replace(
            minute=0, second=0, microsecond=0
        )
        await asyncio.sleep(max(60.0, (next_hour - now).total_seconds()))

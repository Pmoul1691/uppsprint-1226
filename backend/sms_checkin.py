"""
Opt-in end-of-day accountability check-in (two-way SMS).

Fires once per weekday at 6:00 PM in each user's LOCAL timezone, listing the
day's top commitments and asking whether they got them done. The user replies:

    DONE / D / Y      -> mark every listed commitment complete
    1  /  1,3  /  2 3 -> mark the listed commitments at those positions complete
    N / NO            -> nothing completed (logged, no change)

Replies arrive on the existing Twilio inbound webhook (routes/sms.py), which
calls apply_checkin_reply() below AFTER the reserved STOP/START/HELP keywords.

Strictly opt-in and layered on top of the master SMS consent: a user must have a
phone number, sms_consent=True, NOT be opted out (sms_opted_out), AND have
explicitly enabled this category (sms_checkin_enabled=True). Legacy morning-only
opt-ins are therefore never texted here.

Gating, idempotency, and loop-leader wiring mirror sms_reminders.py: the
automated fan-out only runs in production with SMS_AUTOMATED_ENABLED on, and each
send atomically reserves a row in db.sms_reminder_log keyed by
(user_id, kind='evening_checkin', local_date) before sending.
"""
import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from db import db
from sms import SMS_LOGO_URL, send_sms_async
from sms_reminders import DEFAULT_TZ, _automated_sending_enabled, _is_production, _sms_safe

logger = logging.getLogger(__name__)

CHECKIN_HOUR = 18  # 6 PM, user's local time
MAX_CHECKIN_TASKS = 3
KIND = "evening_checkin"

# "I finished everything" words. Deliberately excludes YES, which the webhook
# consumes as a START (re-subscribe) keyword before we ever see the reply.
_DONE_WORDS = {"DONE", "D", "Y", "YEP", "YUP", "DID", "ALL", "ALLDONE", "COMPLETE", "FINISHED"}
_NOT_WORDS = {"N", "NO", "NOPE", "NONE", "NOT", "NOTYET", "NADA"}


async def get_users_for_checkin_now() -> List[Dict[str, Any]]:
    """Opted-in check-in users for whom it is currently 6 PM on a weekday."""
    utc_now = datetime.now(timezone.utc)
    users = await db.users.find(
        {
            "sms_consent": True,
            "sms_opted_out": {"$ne": True},
            "sms_checkin_enabled": True,
            "phone": {"$nin": [None, ""]},
            "do_not_disturb": {"$ne": True},
        },
        {"_id": 0},
    ).to_list(2000)

    due: List[Dict[str, Any]] = []
    for user in users:
        tz_str = user.get("timezone") or DEFAULT_TZ
        try:
            local = utc_now.astimezone(ZoneInfo(tz_str))
        except Exception as e:  # noqa: BLE001
            logger.warning(f"Invalid timezone {tz_str} for {user.get('email')}: {e}")
            continue
        # weekday(): Mon=0 .. Sun=6 -> weekdays are 0..4
        if local.hour == CHECKIN_HOUR and local.weekday() < 5:
            due.append(user)
    return due


async def _todays_commitments(user_id: str) -> List[Dict[str, Any]]:
    """Today's open commitments that carry a stable id we can complete on reply."""
    try:
        from digest_scheduler import get_user_commitments_for_today

        tasks = await get_user_commitments_for_today(user_id)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Could not load commitments for {user_id}: {e}")
        return []
    return [t for t in tasks if t.get("id")][:MAX_CHECKIN_TASKS]


async def _today_stats(user_id: str, local_date: str) -> Optional[Dict[str, int]]:
    """Today's completed sprints + tracked focus minutes (db.sprint_logs is the
    single source of truth for sprint counts). Returns None on any failure —
    the stats line is a bonus, never a blocker."""
    try:
        pipeline = [
            {"$match": {"user_id": user_id, "date": local_date, "completed": True}},
            {"$group": {
                "_id": None,
                "n": {"$sum": 1},
                "minutes": {"$sum": {"$ifNull": ["$duration_minutes", 0]}},
            }},
        ]
        rows = await db.sprint_logs.aggregate(pipeline).to_list(1)
        if not rows:
            return {"sprints": 0, "minutes": 0}
        return {
            "sprints": int(rows[0].get("n") or 0),
            "minutes": int(rows[0].get("minutes") or 0),
        }
    except Exception as e:  # noqa: BLE001
        logger.warning(f"Check-in day stats unavailable for {user_id}: {e}")
        return None


def _fmt_focus_hours(minutes: int) -> str:
    hours = minutes / 60.0
    if hours >= 1:
        rounded = round(hours * 2) / 2
        return f"{rounded:g}h"
    return f"{minutes}m"


def build_checkin_message(
    user: Dict[str, Any],
    commitments: List[Dict[str, Any]],
    day_stats: Optional[Dict[str, int]] = None,
) -> str:
    """Compose the friendly, no-emoji evening check-in text. day_stats (optional)
    is {'sprints': int, 'minutes': int} for today and adds a recap line."""
    first_name = _sms_safe(
        (user.get("name") or (user.get("email") or "there").split("@")[0]).split(" ")[0]
    ) or "there"
    lines = [f"Evening check-in, {first_name}. Did you finish today's focus?"]
    if day_stats and day_stats.get("sprints"):
        n = day_stats["sprints"]
        plural = "sprints" if n != 1 else "sprint"
        minutes = day_stats.get("minutes") or 0
        if minutes:
            lines.append(
                f"Today you banked {n} {plural} ({_fmt_focus_hours(minutes)} of deep focus) - solid."
            )
        else:
            lines.append(f"Today you banked {n} {plural} - solid.")
    lines.append("")
    for i, c in enumerate(commitments, start=1):
        title = _sms_safe((c.get("title") or "").strip()) or "Untitled"
        lines.append(f"{i}. {title}")
    lines.append("")
    if len(commitments) == 1:
        lines.append("Reply DONE if you got it, or N if not. Reply STOP to opt out.")
    else:
        lines.append(
            "Reply DONE if you got them all, the numbers you finished "
            "(e.g. 1,3), or N. Reply STOP to opt out."
        )
    return "\n".join(lines)


async def send_checkin_to_user(user: Dict[str, Any]) -> bool:
    """Send the evening check-in to one user, idempotent per (user, local date)."""
    user_id = user["user_id"]
    to = user.get("phone")
    if not to:
        return False

    commitments = await _todays_commitments(user_id)
    if not commitments:
        return False  # nothing to check in about today

    tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    local_date = datetime.now(timezone.utc).astimezone(tz).date().isoformat()
    day_stats = await _today_stats(user_id, local_date)

    dedupe_key = {"user_id": user_id, "kind": KIND, "local_date": local_date}
    # Reserve today's slot BEFORE sending; the unique (user_id, kind, local_date)
    # index makes this the single source of truth so a restart or a second worker
    # racing the same minute can't double-send. The listed commitment ids are
    # stored in order so a numbered reply (e.g. "1,3") maps to the right tasks.
    try:
        await db.sms_reminder_log.insert_one(
            {
                **dedupe_key,
                "reserved_at": datetime.now(timezone.utc),
                "status": "pending",
                "reply_status": "pending",
                "commitment_ids": [c["id"] for c in commitments],
            }
        )
    except DuplicateKeyError:
        return False

    body = build_checkin_message(user, commitments, day_stats)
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


def _parse_reply(raw_body: str, n: int) -> Tuple[str, List[int]]:
    """Map a raw inbound reply to (action, indices).

    action is one of 'all' | 'not' | 'select' | 'unknown'; indices are the
    1-based positions for 'select'. Numbers are parsed from the RAW body because
    the webhook's alpha-only keyword normalization would strip them.
    """
    alpha = re.sub(r"[^A-Za-z]", "", raw_body).upper()
    if alpha in _DONE_WORDS:
        return "all", []
    if alpha in _NOT_WORDS:
        return "not", []
    nums = [int(tok) for tok in re.findall(r"\d+", raw_body)]
    sel = sorted({k for k in nums if 1 <= k <= n})
    if sel:
        return "select", sel
    return "unknown", []


async def _mark_complete(user_id: str, commitment_id: str) -> bool:
    """Mark one of the user's commitments complete. Idempotent (no-op if already
    complete or gone). Returns True only when this call flipped it."""
    now_iso = datetime.now(timezone.utc).isoformat()
    res = await db.commitments.update_one(
        {"id": commitment_id, "user_id": user_id, "completed": {"$ne": True}},
        {
            "$set": {
                "completed": True,
                "completed_at": now_iso,
                "updated_at": now_iso,
                "completed_via": "sms_checkin",
            }
        },
    )
    return res.modified_count > 0


async def apply_checkin_reply(
    from_number: str, raw_body: str, message_sid: Optional[str] = None
) -> Optional[str]:
    """Apply an inbound check-in reply. Returns a confirmation message or None.

    Called by the Twilio webhook AFTER STOP/START/HELP have been handled, so
    opt-out always wins. Maps the sender's phone to their most recent evening
    check-in within ~30h and marks the indicated commitments complete.
    """
    raw_body = (raw_body or "").strip()
    if not raw_body:
        return None

    try:
        from routes.sms import _normalize_phone

        to = _normalize_phone(from_number) or (from_number or "").strip()
    except Exception:  # noqa: BLE001
        to = (from_number or "").strip()
    if not to:
        return None

    user_ids = [
        u["user_id"]
        for u in await db.users.find({"phone": to}, {"_id": 0, "user_id": 1}).to_list(20)
    ]
    if not user_ids:
        return None

    # Only a still-PENDING check-in can be consumed: once a reply has set a
    # terminal reply_status, a later distinct inbound message (new MessageSid)
    # must NOT re-apply against the same check-in. The MessageSid idempotency
    # below only covers Twilio retries of the *same* message, not a second reply.
    cutoff = datetime.now(timezone.utc) - timedelta(hours=30)
    checkin = await db.sms_reminder_log.find_one(
        {
            "kind": KIND,
            "user_id": {"$in": user_ids},
            "reserved_at": {"$gte": cutoff},
            "reply_status": "pending",
        },
        sort=[("reserved_at", -1)],
    )
    if not checkin:
        return None

    commitment_ids: List[str] = list(checkin.get("commitment_ids") or [])
    n = len(commitment_ids)
    action, indices = _parse_reply(raw_body, n)

    if action == "unknown":
        # Don't consume the check-in — leave it pending so a follow-up reply works.
        if n == 1:
            return "Reply DONE if you got it, or N if not."
        return "Reply DONE for all, the numbers you finished (e.g. 1,3), or N."

    # Idempotency: a Twilio retry of the SAME inbound message must not re-apply.
    sid = (message_sid or "").strip()
    if sid:
        try:
            await db.sms_inbound_events.insert_one(
                {"message_sid": sid, "received_at": datetime.now(timezone.utc)}
            )
        except DuplicateKeyError:
            return None

    # Atomically claim the check-in: flip pending -> terminal in a single update
    # so only the first actionable reply wins, even if two distinct replies race.
    reply_status = {"all": "done", "select": "partial", "not": "not_done"}[action]
    claimed = await db.sms_reminder_log.find_one_and_update(
        {"_id": checkin["_id"], "reply_status": "pending"},
        {"$set": {"reply_status": reply_status, "replied_at": datetime.now(timezone.utc)}},
    )
    if not claimed:
        return None  # another reply consumed this check-in first

    uid = checkin["user_id"]
    completed = 0
    if action == "all":
        for cid in commitment_ids:
            if await _mark_complete(uid, cid):
                completed += 1
    elif action == "select":
        for k in indices:
            if await _mark_complete(uid, commitment_ids[k - 1]):
                completed += 1

    if action == "not":
        return "No worries - tomorrow's a fresh 90-minute cycle. You've got this."
    if completed == 0:
        return "All set - looks like those are already done. Nice work!"
    if action == "all" or completed == n:
        return "Nice work finishing the day strong. See you tomorrow!"
    return f"Logged {completed} done. Every cycle counts - see you tomorrow!"


async def run_sms_checkin_loop() -> None:
    """Hourly-aligned loop that sends the 6 PM weekday accountability check-in.

    Two gates must both pass: production environment AND the default-off
    SMS_AUTOMATED_ENABLED flag (shared with the morning loop). Manual sends are
    unaffected.
    """
    if not _is_production():
        logger.info("SMS check-in loop disabled in non-production environment.")
        return
    if not _automated_sending_enabled():
        logger.info(
            "SMS check-in loop idle: SMS_AUTOMATED_ENABLED is off. "
            "Set SMS_AUTOMATED_ENABLED=true to enable."
        )
        return

    logger.info(
        "Starting SMS evening check-in loop (6 PM weekdays, per-user local timezone)"
    )
    while True:
        try:
            users = await get_users_for_checkin_now()
            if users:
                logger.info(f"SMS check-in: {len(users)} user(s) at 6 PM local")
                sent = 0
                for user in users:
                    try:
                        if await send_checkin_to_user(user):
                            sent += 1
                    except Exception as e:  # noqa: BLE001 — one user can't stop the loop
                        logger.error(f"SMS check-in failed for {user.get('email')}: {e}")
                    await asyncio.sleep(0.3)
                logger.info(f"SMS check-in: sent {sent}/{len(users)}")
        except Exception as e:  # noqa: BLE001
            logger.error(f"SMS check-in loop error: {e}")

        now = datetime.now(timezone.utc)
        next_hour = (now + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        await asyncio.sleep(max(60.0, (next_hour - now).total_seconds()))

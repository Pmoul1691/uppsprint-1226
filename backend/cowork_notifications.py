"""
Cowork schedule notifications: session reminders and body-double partner matches.

Two features share this module because they share the same privacy and
delivery discipline as email_nudges.py:

1) Session reminders (background loop, leader-gated in server.py):
   ~10-15 minutes before a booked cowork session starts, email the member a
   reminder linking to /schedule. Runs every REMINDER_TICK_S; each tick scans
   bookings whose slot_start falls inside (now, now + REMINDER_LEAD_S].

2) Partner-match notifications (fired from routes/cowork_calendar.py on
   booking): when a booking creates a pair on a slot where at least one side
   flagged "looking for a body-double partner", both sides get one email
   naming the other's FIRST NAME and the session time. At most ONE match
   email per user per slot.

Delivery discipline (memory: transactional-email-send-status):
  - Production-gated sends (_is_production from sms_reminders). The dev
    environment holds a real Resend key.
  - Reserve-before-send with a UNIQUE index; if the send does not come back
    status == "sent" the reservation is DELETED so a later tick can retry.
  - Consent: skip do_not_disturb users and anyone who set
    notifications.cowork_session_reminders / notifications.partner_match_alerts
    to False (default ON because booking a session is itself the opt-in signal).
  - Privacy: emails carry first names, catalogue room names and times only.
    never email addresses, never user ids.

Session reminders also go out by SMS for members with SMS consent
(sms_consent=True, not opted out, phone on file, and the
``sms_session_reminders_enabled`` category not explicitly False. Booking a
session is itself the opt-in signal, mirroring the email default). SMS sends
carry the same dual gate as every other automated SMS loop: production AND
SMS_AUTOMATED_ENABLED (memory: sms-reminders). Copy is ASCII-only GSM-7
(_sms_safe on the room name).

Dedupe collections (unique indexes created in server.py::create_db_indexes):
  - db.cowork_reminder_log   unique (user_id, slot_start, kind)
                             (kind "session_reminder" = email,
                              "session_reminder_sms" = SMS, independent rows)
  - db.cowork_match_notified unique (user_id, slot_start)
"""

from __future__ import annotations

import asyncio
import html as html_mod
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

from db import db
from sms_reminders import DEFAULT_TZ, _is_production

logger = logging.getLogger(__name__)

REMINDER_TICK_S = 5 * 60          # scan every 5 minutes
REMINDER_LEAD_S = 15 * 60         # remind for sessions starting within 15 min
REMINDER_KIND = "session_reminder"
SMS_REMINDER_KIND = "session_reminder_sms"
STALE_CLAIM_S = 15 * 60           # pending claims older than this are reclaimable
MAX_PER_TICK = 200

import os

# The app has one event loop, but isolated async test modules can use
# different loops in the same process. Keep the lock scoped to the active
# loop so a completed test loop cannot poison a later one.
_partner_match_delivery_lock: Optional[asyncio.Lock] = None
_partner_match_delivery_loop = None

PUBLIC_FRONTEND_URL = (
    os.environ.get("PUBLIC_FRONTEND_URL")
    or os.environ.get("PUBLIC_BACKEND_URL")
    or "https://upsprint.io"
).rstrip("/")


def _room_name(room_key: Optional[str]) -> str:
    try:
        from routes.live_rooms import LIVE_ROOMS
        for r in LIVE_ROOMS:
            if r["key"] == room_key:
                return r["name"]
    except Exception:
        pass
    return "a shared room"


def _first_name(user: Dict[str, Any]) -> str:
    name = user.get("name") or (user.get("email") or "").split("@")[0] or "A member"
    return name.split()[0]


def _local_time_str(slot_start_utc: datetime, user: Dict[str, Any]) -> str:
    try:
        tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    except Exception:
        tz = ZoneInfo(DEFAULT_TZ)
    local = slot_start_utc.astimezone(tz)
    hour = local.strftime("%I:%M %p").lstrip("0")
    return f"{hour} on {local.strftime('%A, %B')} {local.day}"


def _consented(user: Dict[str, Any], pref_key: str) -> bool:
    if user.get("do_not_disturb") is True:
        return False
    if not user.get("email"):
        return False
    prefs = user.get("notifications") or {}
    return prefs.get(pref_key) is not False  # default ON

async def _send_async(user: Dict[str, Any], subject: str, html_content: str,
                      tag: str) -> Dict[str, Any]:
    """Run the blocking Resend send off the event loop."""
    return await asyncio.to_thread(_send, user, subject, html_content, tag)


def _send(user: Dict[str, Any], subject: str, html_content: str, tag: str) -> Dict[str, Any]:
    """Synchronous transactional send; never raises. Prod-gated."""
    if not _is_production():
        logger.info(f"[dev] would send '{tag}' email to user {user.get('user_id')}")
        return {"status": "sent", "dev_skipped": True}
    try:
        from emails.service import BrevoEmailService, EmailRecipient
        svc = BrevoEmailService()
        return svc.send_email(
            to=[EmailRecipient(email=user["email"], name=user.get("name") or "")],
            subject=subject,
            html_content=html_content,
            tags=[tag],
        )
    except Exception as e:  # noqa: BLE001
        logger.error(f"cowork email send crashed ({tag}): {e}")
        return {"status": "error"}


def _email_shell(inner_html: str) -> str:
    return f"""
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#2A2724;">
      {inner_html}
      <p style="margin-top:28px;font-size:12px;color:#8A837A;">
        You can manage Sprint bookings and notification preferences any time at
        <a href="{PUBLIC_FRONTEND_URL}/schedule" style="color:#B45309;">upsprint.io/schedule</a>.
      </p>
    </div>
    """


# --------------------------------------------------------------------------
# 1) Session reminders
# --------------------------------------------------------------------------

def build_reminder_email(user: Dict[str, Any], booking: Dict[str, Any],
                         slot_utc: datetime) -> Dict[str, str]:
    room = html_mod.escape(_room_name(booking.get("room_key")))
    when = html_mod.escape(_local_time_str(slot_utc, user))
    first = html_mod.escape(_first_name(user))
    subject = f"Your Sprint in {room} starts soon"
    inner = f"""
      <h2 style="margin:0 0 12px;font-size:20px;">Your Sprint starts soon, {first}</h2>
      <p style="font-size:15px;line-height:1.5;">
        Your booked Sprint in <strong>{room}</strong> starts at
        <strong>{when}</strong>.
      </p>
      <a href="{PUBLIC_FRONTEND_URL}/schedule"
         style="display:inline-block;margin-top:14px;background:#B45309;color:#ffffff;
                text-decoration:none;padding:11px 22px;border-radius:9999px;font-weight:bold;">
        Join your Sprint
      </a>
    """
    return {"subject": subject, "html": _email_shell(inner)}


async def send_session_reminder(user: Dict[str, Any], booking: Dict[str, Any]) -> bool:
    """Reserve-before-send one reminder for one booking. Returns True if sent."""
    slot_naive = booking["slot_start"]
    slot_utc = slot_naive.replace(tzinfo=timezone.utc) if slot_naive.tzinfo is None else slot_naive
    dedupe_key = {"user_id": user["user_id"], "slot_start": slot_naive, "kind": REMINDER_KIND}
    try:
        await db.cowork_reminder_log.insert_one({
            **dedupe_key,
            "reserved_at": datetime.now(timezone.utc),
            "status": "pending",
            "room_key": booking.get("room_key"),
        })
    except DuplicateKeyError:
        return False

    email = build_reminder_email(user, booking, slot_utc)
    result = await _send_async(user, email["subject"], email["html"], "cowork-reminder")
    if result.get("status") != "sent":
        await db.cowork_reminder_log.delete_one(dedupe_key)
        return False
    await db.cowork_reminder_log.update_one(
        dedupe_key, {"$set": {"sent_at": datetime.now(timezone.utc), "status": "sent"}}
    )
    return True
def _sms_consented(user: Dict[str, Any]) -> bool:
    """Master SMS consent + not opted out + phone + category not explicitly off."""
    if user.get("do_not_disturb") is True:
        return False
    if not user.get("phone"):
        return False
    if user.get("sms_consent") is not True:
        return False
    if user.get("sms_opted_out") is True:
        return False
    # Default ON under master consent because booking the session is the opt-in
    # signal (same default as the email reminder); explicit False opts out.
    return user.get("sms_session_reminders_enabled") is not False


async def scan_and_remind_once(now: Optional[datetime] = None) -> int:
    """One reminder pass. Returns number of reminders sent."""
    now = now or datetime.now(timezone.utc)
    lo = now.replace(tzinfo=None) if now.tzinfo else now
    if now.tzinfo:
        lo = now.astimezone(timezone.utc).replace(tzinfo=None)
    hi = lo + timedelta(seconds=REMINDER_LEAD_S)

    bookings = await db.cowork_bookings.find(
        {"slot_start": {"$gt": lo, "$lte": hi}}, {"_id": 0}
    ).to_list(length=MAX_PER_TICK)
    if not bookings:
        return 0

    uids = list({b["user_id"] for b in bookings})
    users = await db.users.find(
        {"user_id": {"$in": uids}},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1, "timezone": 1,
         "do_not_disturb": 1, "notifications": 1, "phone": 1, "sms_consent": 1,
         "sms_opted_out": 1, "sms_session_reminders_enabled": 1},
    ).to_list(length=None)
    users_map = {u["user_id"]: u for u in users}

    sent = 0
    for b in bookings:
        user = users_map.get(b["user_id"])
        if not user:
            continue
        try:
            if _consented(user, "cowork_session_reminders"):
                if await send_session_reminder(user, b):
                    sent += 1
            # SMS is independent of the email outcome. A member with SMS
            # consent gets the text even if they have no email alerts.
            if _sms_consented(user):
                if await send_session_reminder_sms(user, b):
                    sent += 1
        except Exception as e:  # noqa: BLE001; one failure must not kill the pass
            logger.error(f"cowork reminder failed for {b.get('user_id')}: {e}")
    return sent


async def run_reminder_loop():
    """Forever loop; leader-gated + prod-gated by the caller/environment."""
    logger.info("cowork session-reminder loop started")
    while True:
        try:
            if _is_production():
                n = await scan_and_remind_once()
                if n:
                    logger.info(f"cowork reminders sent: {n}")
                try:
                    from cowork_calendar_invites import retry_calendar_invites
                    await retry_calendar_invites()
                except Exception:
                    logger.warning("Public booking calendar retry deferred")
        except Exception as e:  # noqa: BLE001
            logger.error(f"cowork reminder tick crashed: {e}")
        await asyncio.sleep(REMINDER_TICK_S)


# --------------------------------------------------------------------------
# 2) Partner-match notifications
# --------------------------------------------------------------------------

def build_match_email(recipient: Dict[str, Any], other: Dict[str, Any],
                      other_room_key: Optional[str], slot_utc: datetime,
                      recipient_seeking: bool) -> Dict[str, str]:
    other_first = html_mod.escape(_first_name(other))
    when = html_mod.escape(_local_time_str(slot_utc, recipient))
    room = html_mod.escape(_room_name(other_room_key))
    first = html_mod.escape(_first_name(recipient))
    if recipient_seeking:
        subject = f"You've got a body-double partner: {other_first} booked your Sprint"
        lead = (f"{first}, <strong>{other_first}</strong> has booked the same "
                f"Sprint as you at <strong>{when}</strong>.")
    else:
        subject = f"{other_first} booked the same Sprint as you"
        lead = (f"Hi {first}, <strong>{other_first}</strong> is looking for a body-double "
                f"partner and booked the same Sprint at <strong>{when}</strong>.")
    inner = f"""
      <h2 style="margin:0 0 12px;font-size:20px;">You've got a partner for this Sprint</h2>
      <p style="font-size:15px;line-height:1.5;">{lead}</p>
      <p style="font-size:15px;line-height:1.5;">They'll be in <strong>{room}</strong>. Show up and get it done together.</p>
      <a href="{PUBLIC_FRONTEND_URL}/schedule"
         style="display:inline-block;margin-top:14px;background:#B45309;color:#ffffff;
                text-decoration:none;padding:11px 22px;border-radius:9999px;font-weight:bold;">
        View your schedule
      </a>
    """
    return {"subject": subject, "html": _email_shell(inner)}


def pick_counterpart(mine: Dict[str, Any], others: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Shared counterpart-selection rule (email path AND schedule display):
    if I'm seeking → first seeker among the others, else the first other;
    if I'm not seeking → the first seeker (nobody seeking ⇒ no match)."""
    if not others:
        return None
    seekers = [b for b in others if b.get("looking_for_partner")]
    if mine.get("looking_for_partner"):
        return (seekers or others)[0]
    return seekers[0] if seekers else None


def _booking_identity_filter(booking: Dict[str, Any]) -> Dict[str, Any]:
    """Match the exact booking snapshot a notification was built from.

    New bookings have a token set when they are first created. Legacy rows do
    not, and must only match another token-less row: a cancellation followed by
    a rebook must never let an old sender treat the replacement as its original
    counterpart.
    """
    token = booking.get("booking_token")
    if token:
        return {"booking_token": token}
    return {"booking_token": {"$exists": False}}


def _claim_partner_filter(claim: Dict[str, Any], other: Dict[str, Any],
                          other_booking: Dict[str, Any]) -> Dict[str, Any]:
    """Return the claim identity tied to a specific counterpart booking."""
    partner_filter = {
        **claim,
        "status": "pending",
        "partner_user_id": other["user_id"],
    }
    token = other_booking.get("booking_token")
    if token:
        partner_filter["partner_booking_token"] = token
    else:
        partner_filter["partner_booking_token"] = {"$exists": False}
    return partner_filter


def partner_match_delivery_lock() -> asyncio.Lock:
    """Serialize partner delivery with cancellation in this single-worker app.

    We deliberately use one small lock rather than an unbounded per-slot lock
    map. Partner-match emails are low volume, while a cancellation must not
    race a provider call after its final booking/claim check. If delivery began
    first, cancellation waits and follows with its normal update; if
    cancellation acquired the lock first, the sender sees the invalidated
    booking or claim and exits without sending.
    """
    global _partner_match_delivery_lock, _partner_match_delivery_loop

    loop = asyncio.get_running_loop()
    if _partner_match_delivery_lock is None:
        _partner_match_delivery_lock = asyncio.Lock()
        _partner_match_delivery_loop = loop
    elif _partner_match_delivery_loop is not loop:
        if _partner_match_delivery_lock.locked():
            raise RuntimeError(
                "partner-match delivery lock is active on a different event loop"
            )
        _partner_match_delivery_lock = asyncio.Lock()
        _partner_match_delivery_loop = loop
    return _partner_match_delivery_lock


async def _notify_one(recipient: Dict[str, Any], other: Dict[str, Any],
                      other_booking: Dict[str, Any], slot_naive: datetime,
                      recipient_seeking: bool) -> bool:
    """At most ONE match email per user per slot (atomic claim).

    Claim semantics: insert a `pending` row, atomically mark it `sending`
    immediately before provider handoff, then flip it to `sent` on success.
    A cancellation keeps a `sending` row as evidence that a delivery may have
    been accepted and sends the corrective update. Stale pending/sending rows
    are reclaimable so a process crash cannot suppress the notification
    forever; the intentional tradeoff is a rare duplicate over silence.
    """
    if not _consented(recipient, "partner_match_alerts"):
        return False
    now = datetime.now(timezone.utc)
    claim = {"user_id": recipient["user_id"], "slot_start": slot_naive}
    partner_token = other_booking.get("booking_token")
    pending_claim = _claim_partner_filter(claim, other, other_booking)
    claim_doc = {
        **claim,
        "reserved_at": now,
        "status": "pending",
        "partner_user_id": other["user_id"],
    }
    if partner_token:
        claim_doc["partner_booking_token"] = partner_token
    try:
        await db.cowork_match_notified.insert_one(claim_doc)
    except DuplicateKeyError:
        # Reclaim only a STALE pending/sending row (crashed sender); sent rows
        # and fresh claims from a concurrent sender stay untouched.
        res = await db.cowork_match_notified.update_one(
            {**claim, "status": {"$in": ["pending", "sending"]},
             "reserved_at": {"$lt": now - timedelta(seconds=STALE_CLAIM_S)}},
            {"$set": {
                "reserved_at": now,
                "status": "pending",
                "partner_user_id": other["user_id"],
                **({"partner_booking_token": partner_token} if partner_token
                   else {}),
             },
             "$unset": {
                 **({"partner_booking_token": ""} if not partner_token else {}),
                 "sending_at": "",
             }},
        )
        if not res.modified_count:
            return False
    slot_utc = slot_naive.replace(tzinfo=timezone.utc)
    email = build_match_email(recipient, other, other_booking.get("room_key"),
                              slot_utc, recipient_seeking)
    # The final reads and provider handoff share a lock with cancellation. This
    # closes the otherwise unavoidable "checked, then cancelled, then sent"
    # window: cancellation either wins and invalidates the pair first, or waits
    # for an already-started delivery then sends the established cancel update.
    async with partner_match_delivery_lock():
        still_booked = await db.cowork_bookings.find_one(
            {
                "user_id": other["user_id"],
                "slot_start": slot_naive,
                **_booking_identity_filter(other_booking),
            },
            {"_id": 1},
        )
        if not still_booked:
            # Never let an old task delete a newer claim created for a
            # replacement counterpart after a cancel/rebook.
            await db.cowork_match_notified.delete_one(pending_claim)
            return False
        # Cancellation synchronously removes pending claims. Check the exact
        # claim after the booking verification so a stale task cannot send.
        still_claimed = await db.cowork_match_notified.find_one(
            pending_claim, {"_id": 1}
        )
        if not still_claimed:
            return False
        sending_claim = {**pending_claim, "status": "sending"}
        handoff = await db.cowork_match_notified.update_one(
            pending_claim,
            {"$set": {"status": "sending", "sending_at": datetime.now(timezone.utc)}},
        )
        if not handoff.modified_count:
            return False
        result = await _send_async(recipient, email["subject"], email["html"],
                                   "cowork-partner-match")
        if result.get("status") != "sent":
            await db.cowork_match_notified.delete_one(sending_claim)
            return False
        # Keep finalization inside the delivery/cancellation lock. If the
        # provider accepted the message first, cancellation must see `sent`
        # and send its corrective update rather than deleting a `pending`
        # record and losing the notice.
        finalized = await db.cowork_match_notified.update_one(
            sending_claim,
            {"$set": {"sent_at": datetime.now(timezone.utc), "status": "sent",
                      "partner_user_id": other["user_id"]},
             "$unset": {"sending_at": ""}}
        )
        return bool(finalized.modified_count)

async def notify_partner_matches(booker_user_id: str, slot_naive: datetime) -> int:
    """Called after a booking upsert. Pairs the new booker with one counterpart
    when at least one side is looking for a partner. Never raises."""
    try:
        bookings = await db.cowork_bookings.find(
            {"slot_start": slot_naive}, {"_id": 0}
        ).to_list(length=500)
        mine = next((b for b in bookings if b["user_id"] == booker_user_id), None)
        others = [b for b in bookings if b["user_id"] != booker_user_id]
        if not mine or not others:
            return 0

        i_seek = bool(mine.get("looking_for_partner"))
        counterpart = pick_counterpart(mine, others)
        if not counterpart:
            return 0  # nobody on this slot is looking for a partner

        uids = [booker_user_id, counterpart["user_id"]]
        docs = await db.users.find(
            {"user_id": {"$in": uids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "timezone": 1,
             "do_not_disturb": 1, "notifications": 1},
        ).to_list(length=None)
        umap = {u["user_id"]: u for u in docs}
        me_u, other_u = umap.get(booker_user_id), umap.get(counterpart["user_id"])
        if not me_u or not other_u:
            return 0

        sent = 0
        if await _notify_one(me_u, other_u, counterpart, slot_naive, i_seek):
            sent += 1
        if await _notify_one(other_u, me_u, mine, slot_naive,
                             bool(counterpart.get("looking_for_partner"))):
            sent += 1
        return sent
    except Exception as e:  # noqa: BLE001; fire-and-forget hook must not raise
        logger.error(f"partner match notify failed: {e}")
        return 0

def build_partner_cancel_email(recipient: Dict[str, Any], other_first: str,
                               slot_utc: datetime) -> Dict[str, str]:
    other = html_mod.escape(other_first)
    when = html_mod.escape(_local_time_str(slot_utc, recipient))
    first = html_mod.escape(_first_name(recipient))
    subject = f"{other} cancelled your shared Sprint at {when.split(' on ')[0]}"
    inner = f"""
      <h2 style="margin:0 0 12px;font-size:20px;">Plans changed 📅</h2>
      <p style="font-size:15px;line-height:1.5;">Hi {first}, <strong>{other}</strong> had to cancel
      the Sprint you were both booked for at <strong>{when}</strong>.</p>
      <p style="font-size:15px;line-height:1.5;">Your booking still stands. Other members may join
      the room. If you want a new body-double partner, keep the "looking for a partner" flag on
      and we'll let you know when someone books alongside you.</p>
      <a href="{PUBLIC_FRONTEND_URL}/schedule"
         style="display:inline-block;margin-top:14px;background:#B45309;color:#ffffff;
                text-decoration:none;padding:11px 22px;border-radius:9999px;font-weight:bold;">
        View your schedule
      </a>
    """
    return {"subject": subject, "html": _email_shell(inner)}


async def invalidate_pending_partner_claims(canceler_user_id: str,
                                            slot_naive: datetime) -> int:
    """Discard unsent match claims naming a cancelled partner.

    This is awaited by the cancellation endpoint before it responds. Claims
    created after it runs are still fenced by the exact-booking check in
    ``_notify_one``.
    """
    result = await db.cowork_match_notified.delete_many(
        {
            "slot_start": slot_naive,
            "status": "pending",
            "partner_user_id": canceler_user_id,
        }
    )
    return result.deleted_count


async def notify_partner_cancel(canceler_user_id: str, slot_naive: datetime) -> int:
    """Called after a booking is cancelled. Never raises.

    1) Deletes the canceler's own match-notified row for the slot so a
       rebook can be matched/notified again.
    2) For anyone on the slot whose claimed match names the canceler
       (partner_user_id; legacy rows without it are skipped, fail-quiet):
        - pending rows are discarded silently because no match email was sent;
        - sending rows are treated like sent rows because the provider may
          have accepted the message before a process/database failure;
       - if a replacement counterpart exists, clear the stale row and re-run
         matching so they get a fresh match email for the new pairing;
       - otherwise send one "your partner cancelled" update (atomic status
         claim sent→partner_cancelled; reverted on send failure so a later
         cancel event could retry).
    """
    try:
        canceled = 0
        rematch_user_ids: List[str] = []
        stale = await db.cowork_match_notified.find(
            {"slot_start": slot_naive, "status": {"$in": ["pending", "sending", "sent"]},
             "partner_user_id": canceler_user_id},
        ).to_list(length=50)
        if not stale:
            return 0
        canceler_first = "Your partner"
        canceler_doc = await db.users.find_one(
            {"user_id": canceler_user_id}, {"_id": 0, "name": 1, "email": 1})
        if canceler_doc:
            canceler_first = _first_name(canceler_doc)
        # Resolve each stale pairing under the same lock as booking/rebooking.
        # The only work intentionally deferred until after the lock is a fresh
        # match attempt, which would otherwise re-enter this non-reentrant lock.
        for row in stale:
            uid = row["user_id"]
            async with partner_match_delivery_lock():
                current = await db.cowork_match_notified.find_one(
                    {
                        "user_id": uid,
                        "slot_start": slot_naive,
                        "status": {"$in": ["pending", "sending", "sent"]},
                        "partner_user_id": canceler_user_id,
                    },
                    {"_id": 0},
                )
                if not current:
                    continue
                row_status = current.get("status")
                stale_filter_base = {
                    "user_id": uid,
                    "slot_start": slot_naive,
                    "status": row_status,
                    "partner_user_id": canceler_user_id,
                }
                bookings = await db.cowork_bookings.find(
                    {"slot_start": slot_naive}, {"_id": 0}).to_list(length=500)
                by_uid = {b["user_id"]: b for b in bookings}
                mine = by_uid.get(uid)
                if canceler_user_id in by_uid:
                    # The member rebooked before this cancellation resolution
                    # won the lock. Drop the obsolete pairing and explicitly
                    # re-run matching after unlocking.
                    await db.cowork_match_notified.delete_one(stale_filter_base)
                    if mine:
                        rematch_user_ids.append(uid)
                    continue
                if not mine:
                    await db.cowork_match_notified.delete_one(stale_filter_base)
                    continue
                others = [b for b in bookings
                          if b["user_id"] not in (uid, canceler_user_id)]
                replacement = pick_counterpart(mine, others)
                if replacement:
                    await db.cowork_match_notified.delete_one(stale_filter_base)
                    rematch_user_ids.append(uid)
                    continue
                if row_status == "pending":
                    # No email was delivered yet, so no corrective notice is
                    # necessary. Free the dedupe slot for a future partner.
                    await db.cowork_match_notified.delete_one(stale_filter_base)
                    continue
                res = await db.cowork_match_notified.update_one(
                    stale_filter_base,
                    {"$set": {"status": "partner_cancelled",
                              "cancelled_at": datetime.now(timezone.utc)}},
                )
                if not res.modified_count:
                    continue
                claim_cancelled = {
                    "user_id": uid,
                    "slot_start": slot_naive,
                    "status": "partner_cancelled",
                    "partner_user_id": canceler_user_id,
                }
                user = await db.users.find_one(
                    {"user_id": uid},
                    {"_id": 0, "user_id": 1, "name": 1, "email": 1, "timezone": 1,
                     "do_not_disturb": 1, "notifications": 1})
                if not user or not _consented(user, "partner_match_alerts"):
                    await db.cowork_match_notified.delete_one(claim_cancelled)
                    continue
                email = build_partner_cancel_email(
                    user, canceler_first, slot_naive.replace(tzinfo=timezone.utc))
                result = await _send_async(user, email["subject"], email["html"],
                                           "cowork-partner-cancel")
                if result.get("status") != "sent":
                    await db.cowork_match_notified.update_one(
                        claim_cancelled,
                        {"$set": {"status": "sent"}, "$unset": {"cancelled_at": ""}})
                    continue
                await db.cowork_match_notified.delete_one(claim_cancelled)
                canceled += 1
        for uid in dict.fromkeys(rematch_user_ids):
            await notify_partner_matches(uid, slot_naive)
        return canceled
    except Exception as e:  # noqa: BLE001; fire-and-forget hook must not raise
        logger.error(f"partner cancel notify failed: {e}")
        return 0


async def send_session_reminder_sms(user: Dict[str, Any], booking: Dict[str, Any]) -> bool:
    """Reserve-before-send one SMS reminder for one booking. Returns True if sent.

    Dual-gated like every automated SMS loop: production AND
    SMS_AUTOMATED_ENABLED. Checked per-send (not once at loop start) so a flag
    flip takes effect without a restart, matching the email loop's per-tick
    prod check.
    """
    from sms_reminders import _automated_sending_enabled
    if not (_is_production() and _automated_sending_enabled()):
        return False

    slot_naive = booking["slot_start"]
    slot_utc = slot_naive.replace(tzinfo=timezone.utc) if slot_naive.tzinfo is None else slot_naive
    dedupe_key = {"user_id": user["user_id"], "slot_start": slot_naive,
                  "kind": SMS_REMINDER_KIND}
    try:
        await db.cowork_reminder_log.insert_one({
            **dedupe_key,
            "reserved_at": datetime.now(timezone.utc),
            "status": "pending",
            "room_key": booking.get("room_key"),
        })
    except DuplicateKeyError:
        return False

    body = build_reminder_sms(user, booking, slot_utc)
    try:
        from sms import SMS_LOGO_URL, send_sms_async
        result = await send_sms_async(
            user["phone"],
            body,
            media_url=SMS_LOGO_URL,
            automated_type=SMS_REMINDER_KIND, user_id=user["user_id"], database=db,
        )
    except Exception as e:  # noqa: BLE001; treat like an error status below
        logger.error(f"cowork SMS reminder crashed for {user.get('user_id')}: {e}")
        result = {"status": "error"}

    if result.get("status") not in ("queued", "accepted", "sending", "sent", "delivered") or not result.get("sid"):
        # Roll back so a transient failure doesn't permanently suppress this
        # booking's SMS (memory: transactional-email-send-status pattern).
        await db.cowork_reminder_log.delete_one(dedupe_key)
        return False

    await db.cowork_reminder_log.update_one(
        dedupe_key,
        {"$set": {"sent_at": datetime.now(timezone.utc),
                  "status": result.get("status"), "sid": result.get("sid")}},
    )
    return True

def build_reminder_sms(user: Dict[str, Any], booking: Dict[str, Any],
                       slot_utc: datetime) -> str:
    """ASCII-only (GSM-7) reminder text. Room name folded via _sms_safe."""
    from sms_reminders import _sms_safe
    try:
        tz = ZoneInfo(user.get("timezone") or DEFAULT_TZ)
    except Exception:  # noqa: BLE001
        tz = ZoneInfo(DEFAULT_TZ)
    local = slot_utc.astimezone(tz)
    when = local.strftime("%I:%M %p").lstrip("0")
    room = _sms_safe(_room_name(booking.get("room_key"))) or "your shared room"
    return (
        f"UpSprint.io: your Sprint in {room} starts at {when}. "
        f"Join: upsprint.io/schedule\nReply STOP to opt out."
    )

"""
Scheduled Sprint Rooms, user-created one-off or recurring coworking sessions.

Different from team-wide Sprint Rooms (which fire at the fixed daily slots and
are gated by team membership), these are individual creations. Anyone with a
paid plan can spin up a recurring sprint at any time, invite teammates or
outside agents by email or shareable link, and the platform handles the
calendar reminder + LiveKit room provisioning.

Plan gating
-----------
* Owner must be on a paid plan (Pro Monthly/Annual, or Team/Brokerage member).
* Invitees join free for ONE session per email address. After that they are
  prompted to sign up.

Recurrence
----------
* once, single occurrence on `first_date` at `start_local_time`
* daily, every weekday from `first_date` until `end_date` (or 90 days)
* weekly, specific `days_of_week` (0=Mon..6=Sun) from `first_date`..`end_date`

Calendar
--------
* ICS file attached to a Brevo email, works in Google, Apple, Outlook, etc.
* If the owner has Google tokens stored, we also insert the event onto their
  primary Google Calendar at create time.
"""

from __future__ import annotations

import asyncio
import os
import asyncio
import hashlib
import html
import uuid
import secrets
import base64
import logging
from datetime import datetime, timedelta, timezone, date as date_cls, time as time_cls
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo
from pymongo.errors import DuplicateKeyError

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, EmailStr

from emails.service import BrevoEmailService, EmailRecipient, SENDER_EMAIL

# LiveKit is loaded lazily on the first request (see _ensure_livekit) so its
# ~1 s import cost (SDK + protobuf) is not paid during cold-start.
_LIVEKIT_AVAILABLE: Optional[bool] = None  # None = not yet tried
AccessToken = VideoGrants = LiveKitAPI = CreateRoomRequest = None
DeleteRoomRequest = ListParticipantsRequest = None


def _ensure_livekit() -> None:
    """Import the LiveKit SDK the first time it is needed (idempotent)."""
    global _LIVEKIT_AVAILABLE
    global AccessToken, VideoGrants, LiveKitAPI, CreateRoomRequest
    global DeleteRoomRequest, ListParticipantsRequest
    if _LIVEKIT_AVAILABLE is not None:
        return
    try:
        from livekit.api import (
            AccessToken as _AT,
            VideoGrants as _VG,
            LiveKitAPI as _LK,
            CreateRoomRequest as _CR,
            DeleteRoomRequest as _DR,
            ListParticipantsRequest as _LP,
        )
        AccessToken = _AT
        VideoGrants = _VG
        LiveKitAPI = _LK
        CreateRoomRequest = _CR
        DeleteRoomRequest = _DR
        ListParticipantsRequest = _LP
        _LIVEKIT_AVAILABLE = True
    except Exception as _e:  # pragma: no cover
        _LIVEKIT_AVAILABLE = False
        logging.getLogger(__name__).warning(f"LiveKit SDK missing in scheduled_rooms: {_e}")


logger = logging.getLogger(__name__)
router = APIRouter()

from db import db

LIVEKIT_URL = os.environ.get("LIVEKIT_URL")
LIVEKIT_API_KEY = os.environ.get("LIVEKIT_API_KEY")
LIVEKIT_API_SECRET = os.environ.get("LIVEKIT_API_SECRET")
PUBLIC_FRONTEND_URL = os.environ.get("PUBLIC_FRONTEND_URL") or os.environ.get("PUBLIC_BACKEND_URL") or "https://upsprint.io"
JWT_SECRET = os.environ["JWT_SECRET"]


# ---------------------------------------------------------------------------
# Auth helpers (lazy import to avoid circular imports with server_legacy_routes)
# ---------------------------------------------------------------------------
import jwt as _pyjwt


async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = _pyjwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except _pyjwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def _get_user_optional(request: Request) -> Optional[Dict[str, Any]]:
    try:
        return await _get_user(request)
    except Exception:
        return None


def _is_paying(user: Dict[str, Any]) -> bool:
    """User must be on any paid plan to schedule rooms.
    Pro/Team/Brokerage subscribers count, plus the discounted 'student' tier and
    the 'coaching' tier, students can create their own (incl. private) rooms.
    Anyone with a team_id also counts (seat-billed)."""
    tier = (user.get("subscription_tier") or "").lower()
    status = (user.get("subscription_status") or "").lower()
    paying_tiers = {"pro", "team", "brokerage", "coaching", "student"}
    if tier in paying_tiers and status in ("active", "trialing", "trial"):
        return True
    if user.get("team_id") and status in ("active", "trialing", "trial"):
        return True
    if user.get("stripe_subscription_id") and status in ("active", "trialing"):
        return True
    return False


async def _can_create_rooms(user: Dict[str, Any]) -> bool:
    """Active Pro entitlements, including OneDay and partner seats, may host."""
    from services.freemium import has_pro_access

    return await has_pro_access(user, db)


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class Recurrence(BaseModel):
    kind: str = Field(..., pattern="^(once|daily|weekly)$")
    days_of_week: List[int] = Field(default_factory=list)
    start_local_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    timezone: str = "UTC"
    duration_minutes: int = Field(default=90, ge=30, le=180)
    first_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class CreateScheduledRoomRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, max_length=400)
    privacy: str = Field(..., pattern="^(private|shareable)$")
    recurrence: Recurrence
    invitees: List[EmailStr] = Field(default_factory=list, max_length=20)
    category: Optional[str] = Field(default=None, pattern="^(cold_calling|listing_prep|admin|heads_down|misc)$")


class InviteRoomRequest(BaseModel):
    emails: List[EmailStr] = Field(..., min_length=1, max_length=20)


class GuestJoinRequest(BaseModel):
    scheduled_room_id: str
    share_token: Optional[str] = None
    guest_email: Optional[EmailStr] = None
    guest_name: Optional[str] = Field(default=None, max_length=80)


# ---------------------------------------------------------------------------
# Recurrence helpers
# ---------------------------------------------------------------------------
def next_occurrences(rec: Dict[str, Any], n: int = 10, *, after: Optional[datetime] = None) -> List[datetime]:
    """Compute the next `n` UTC datetime occurrences for a recurrence rule."""
    tz_str = rec.get("timezone") or "UTC"
    try:
        tz = ZoneInfo(tz_str)
    except Exception:
        tz = ZoneInfo("UTC")
    hh, mm = (int(x) for x in rec["start_local_time"].split(":"))
    first = date_cls.fromisoformat(rec["first_date"])
    end = date_cls.fromisoformat(rec["end_date"]) if rec.get("end_date") else first + timedelta(days=90)
    cursor_start = (after.astimezone(tz).date() if after else datetime.now(timezone.utc).astimezone(tz).date())
    # Always start from max(first_date, today / cursor)
    cursor = max(first, cursor_start)

    out: List[datetime] = []
    kind = rec["kind"]
    days = set(rec.get("days_of_week") or [])
    safety = 0
    while len(out) < n and cursor <= end and safety < 365:
        safety += 1
        # Mon=0..Sun=6
        wd = cursor.weekday()
        eligible = (
            (kind == "once" and cursor == first) or
            (kind == "daily" and wd <= 4) or  # weekdays only for "daily", keep it sane
            (kind == "weekly" and wd in days)
        )
        if eligible:
            local_dt = datetime.combine(cursor, time_cls(hh, mm)).replace(tzinfo=tz)
            if (after is None) or local_dt.astimezone(timezone.utc) > after:
                out.append(local_dt.astimezone(timezone.utc))
            if kind == "once":
                break
        cursor += timedelta(days=1)
    return out


# ---------------------------------------------------------------------------
# ICS generator
# ---------------------------------------------------------------------------
def _ics_dt(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _ics_escape(s: str) -> str:
    return (s or "").replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;").replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\\n")


def _ics_timezone(tz: ZoneInfo, year: int) -> List[str]:
    """Include transition offsets so calendar clients interpret local recurring times."""
    lines = ["BEGIN:VTIMEZONE", f"TZID:{tz.key}"]
    scan = datetime(year - 1, 1, 1, tzinfo=timezone.utc)
    stop = datetime(year + 2, 1, 1, tzinfo=timezone.utc)
    previous = scan.astimezone(tz).utcoffset()
    transitions = 0
    while scan < stop:
        following = min(scan + timedelta(hours=6), stop)
        current = following.astimezone(tz).utcoffset()
        if current != previous:
            low, high = scan, following
            while high - low > timedelta(minutes=1):
                middle = low + (high - low) / 2
                if middle.astimezone(tz).utcoffset() == previous:
                    low = middle
                else:
                    high = middle
            before = previous
            def offset(value):
                sign = "+" if value >= timedelta(0) else "-"
                minutes = int(abs(value.total_seconds()) // 60)
                return f"{sign}{minutes // 60:02d}{minutes % 60:02d}"
            # At the transition, DTSTART is written in pre-transition wall time.
            local = (high + before).replace(tzinfo=None)
            lines += [
                "BEGIN:DAYLIGHT" if current > before else "BEGIN:STANDARD",
                f"DTSTART:{local.strftime('%Y%m%dT%H%M%S')}",
                f"TZOFFSETFROM:{offset(before)}",
                f"TZOFFSETTO:{offset(current)}",
                "END:DAYLIGHT" if current > before else "END:STANDARD",
            ]
            transitions += 1
        previous, scan = current, following
    if not transitions:
        offset = scan.astimezone(tz).strftime("%z")
        lines += ["BEGIN:STANDARD", f"DTSTART:{year}0101T000000",
                  f"TZOFFSETFROM:{offset}", f"TZOFFSETTO:{offset}", "END:STANDARD"]
    return lines + ["END:VTIMEZONE"]


def build_ics(room: Dict[str, Any], *, join_url: str, attendee_email: Optional[str] = None) -> str:
    """Build an ICS calendar string for a scheduled room.
    Includes a single VEVENT with an RRULE so the invitee's calendar handles
    the recurrence client-side. For one-offs we just emit one VEVENT.
    """
    rec = room["recurrence"]
    occurrences = next_occurrences(rec, n=1)
    if not occurrences:
        raise ValueError("No future occurrences")
    start_utc = occurrences[0]
    tz = ZoneInfo(rec.get("timezone") or "UTC")
    start_local = start_utc.astimezone(tz)
    end_local = (start_utc + timedelta(minutes=int(rec["duration_minutes"]))).astimezone(tz)
    tzid = tz.key

    rrule = ""
    last_date = date_cls.fromisoformat(rec["end_date"]) if rec.get("end_date") else date_cls.fromisoformat(rec["first_date"]) + timedelta(days=90)
    end_local_day = datetime.combine(last_date, time_cls.max, tzinfo=tz)
    if rec["kind"] == "daily":
        rrule = f"RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;UNTIL={_ics_dt(end_local_day)}"
    elif rec["kind"] == "weekly":
        day_map = {0: "MO", 1: "TU", 2: "WE", 3: "TH", 4: "FR", 5: "SA", 6: "SU"}
        byday = ",".join(day_map[d] for d in sorted(rec.get("days_of_week") or []))
        if not byday:
            byday = day_map[start_local.weekday()]
        rrule = f"RRULE:FREQ=WEEKLY;BYDAY={byday};UNTIL={_ics_dt(end_local_day)}"

    description = _ics_escape(
        (room.get("description") or "") +
        f"\n\nJoin the UpSprint room: {join_url}\n\nCameras optional. Any recording is announced in the room."
    )
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//UpSprint.io//Sprint Rooms//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:REQUEST",
        f"X-WR-TIMEZONE:{tzid}",
        *_ics_timezone(tz, start_local.year),
        "BEGIN:VEVENT",
        f"UID:{room['id']}@upsprint.io",
        f"DTSTAMP:{_ics_dt(datetime.now(timezone.utc))}",
        f"DTSTART;TZID={tzid}:{start_local.strftime('%Y%m%dT%H%M%S')}",
        f"DTEND;TZID={tzid}:{end_local.strftime('%Y%m%dT%H%M%S')}",
        f"SUMMARY:{_ics_escape('Sprint Room, ' + room['name'])}",
        f"DESCRIPTION:{description}",
        f"URL:{join_url}",
        f"LOCATION:{_ics_escape(join_url)}",
        f"ORGANIZER;CN=UpSprint:mailto:{SENDER_EMAIL}",
        "BEGIN:VALARM",
        "TRIGGER:-PT5M",
        "ACTION:DISPLAY",
        "DESCRIPTION:Sprint Room starts in 5 minutes",
        "END:VALARM",
    ]
    if attendee_email:
        lines.append(f"ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{attendee_email}")
    if rrule:
        lines.append(rrule)
    lines += ["END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(lines) + "\r\n"


def _ics_attachment(ics_str: str) -> Dict[str, str]:
    return {
        "name": "sprint-room.ics",
        "content": base64.b64encode(ics_str.encode("utf-8")).decode("ascii"),
    }


# ---------------------------------------------------------------------------
# Email sender
# ---------------------------------------------------------------------------
def _format_local_time(rec: Dict[str, Any]) -> str:
    try:
        tz = ZoneInfo(rec.get("timezone") or "UTC")
    except Exception:
        tz = ZoneInfo("UTC")
    occurrence = next_occurrences(rec, n=1, after=datetime.now(timezone.utc))
    if not occurrence:
        return rec["start_local_time"]
    dt = occurrence[0].astimezone(tz)
    return f"{dt.strftime('%-I:%M %p')} ({rec.get('timezone') or 'UTC'})"


def _recurrence_human(rec: Dict[str, Any]) -> str:
    kind = rec["kind"]
    if kind == "once":
        return f"on {rec['first_date']}"
    if kind == "daily":
        return "every weekday"
    if kind == "weekly":
        names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        days = sorted(rec.get("days_of_week") or [])
        return "every " + "/".join(names[d] for d in days) if days else "weekly"
    return kind




def send_invite_emails(room: Dict[str, Any], recipients: List[str], owner_name: str) -> Dict[str, Any]:
    if not recipients:
        return {"sent": 0, "failed": 0}
    try:
        join_url = f"{PUBLIC_FRONTEND_URL}/join/{room['id']}"
        if room.get("share_token") and room["privacy"] == "shareable":
            join_url += f"?t={room['share_token']}"
        time_local = _format_local_time(room["recurrence"])
        recurrence_human = _recurrence_human(room["recurrence"])
        # Strip CR/LF so user-supplied names can't inject email headers.
        subject = f"{owner_name} invited you to a Sprint Room: {room['name']}".replace("\r", " ").replace("\n", " ")
        html = _invite_email_html(room, owner_name, join_url, time_local, recurrence_human)
        text = (
            f"{owner_name} invited you to a Sprint Room.\n\n"
            f"Room: {room['name']}\n"
            f"When: {time_local}, {recurrence_human}\n"
            f"Length: {room['recurrence']['duration_minutes']} minutes\n\n"
            f"Join: {join_url}\n\n"
            f"The attached calendar invitation includes the time and join link. Your calendar may ask you to accept it.\n"
        )
        svc = BrevoEmailService()
        sent = 0
        for recipient in recipients:
            ics = build_ics(room, join_url=join_url, attendee_email=recipient)
            resp = svc.send_email(
                to=[EmailRecipient(email=recipient)],
                subject=subject,
                html_content=html,
                text_content=text,
                tags=["scheduled-room-invite"],
                attachments=[_ics_attachment(ics)],
                idempotency_key="room-invite-" + hashlib.sha256(
                    f"{room['id']}:{recipient.lower()}".encode()
                ).hexdigest(),
            )
            if resp.get("status") == "sent":
                sent += 1
        return {"sent": sent, "failed": len(recipients) - sent}
    except Exception as e:
        logger.warning("Room invitation delivery failed for room %s: %s", room.get("id"), type(e).__name__)
        return {"sent": 0, "failed": len(recipients)}


def _invite_email_html(room: Dict[str, Any], owner_name: str, join_url: str, time_local: str, recurrence_human: str) -> str:
    desc = html.escape(room.get("description") or "")
    room_name = html.escape(room["name"])
    owner_name = html.escape(owner_name)
    join_url = html.escape(join_url, quote=True)
    return f"""
<!DOCTYPE html>
<html><body style="margin:0;background:#FDFAF4;font-family:Georgia,serif;color:#2C2410">
  <div style="max-width:560px;margin:0 auto;padding:48px 24px">
    <p style="font-size:11px;letter-spacing:.25em;color:#C5392F;text-transform:uppercase;margin:0 0 12px;font-weight:600">You are invited</p>
    <h1 style="font-size:32px;line-height:1.2;margin:0 0 16px;color:#2C2410">Sprint Room: {room_name}</h1>
    <p style="font-size:16px;line-height:1.6;color:#2C2410;margin:0 0 24px"><strong>{owner_name}</strong> invited you to cowork in silence.</p>
    <div style="background:#fff;border:1px solid #E8DFC7;border-radius:12px;padding:20px;margin:0 0 24px">
      <p style="margin:0 0 6px;font-size:13px;color:#8A6A2E;text-transform:uppercase;letter-spacing:.18em;font-weight:600">When</p>
      <p style="margin:0 0 14px;font-size:18px;color:#2C2410;font-weight:600">{time_local}, {recurrence_human}</p>
      <p style="margin:0 0 6px;font-size:13px;color:#8A6A2E;text-transform:uppercase;letter-spacing:.18em;font-weight:600">Format</p>
      <p style="margin:0;font-size:14px;color:#2C2410;line-height:1.55">{room['recurrence']['duration_minutes']} minutes in UpSprint. Open the join link when your session begins.</p>
    </div>
    {f'<p style="font-size:15px;line-height:1.55;color:#2C2410;margin:0 0 24px">{desc}</p>' if desc else ''}
    <a href="{join_url}" style="display:inline-block;background:#C5392F;color:#fff;font-weight:600;font-size:16px;padding:14px 28px;border-radius:9999px;text-decoration:none">Join the room</a>
    <p style="margin:18px 0 0;font-size:13px;color:#8A6A2E">The attached .ics file adds this to your calendar so you don't miss the next session.</p>
    <p style="margin:36px 0 0;font-size:12px;color:#C15E5F;border-top:1px solid #E8DFC7;padding-top:16px">UpSprint.io · Recap recordings are announced in the room.</p>
  </div>
</body></html>
"""


async def _deliver_room_invites(room: Dict[str, Any], emails: List[str], owner_name: str) -> Dict[str, Any]:
    """Reserve per room/recipient before sending, so retries do not spam guests."""
    now = datetime.now(timezone.utc)
    result: Dict[str, Any] = {"sent": 0, "failed": 0, "already_invited": 0, "pending": 0, "failed_emails": []}
    newly_sent = []
    for email in dict.fromkeys(str(e).strip().lower() for e in emails):
        claim_id = hashlib.sha256(f"{room['id']}:{email}".encode()).hexdigest()
        claim = {"_id": claim_id, "room_id": room["id"], "email": email,
                 "status": "sending", "reserved_at": now}
        try:
            await db.scheduled_room_invite_deliveries.insert_one(claim)
        except DuplicateKeyError:
            existing = await db.scheduled_room_invite_deliveries.find_one({"_id": claim_id})
            if not existing:
                raise
            if existing["status"] == "sent":
                result["already_invited"] += 1
                continue
            reserved_at = existing["reserved_at"]
            if reserved_at.tzinfo is None:
                reserved_at = reserved_at.replace(tzinfo=timezone.utc)
            if existing["status"] == "sending" and reserved_at > now - timedelta(minutes=5):
                result["pending"] += 1
                continue
            reclaimed = await db.scheduled_room_invite_deliveries.update_one(
                {"_id": claim_id, "status": existing["status"], "reserved_at": existing["reserved_at"]},
                {"$set": {"status": "sending", "reserved_at": now}},
            )
            if not reclaimed.modified_count:
                result["pending"] += 1
                continue
        # The invitee must be on the room's allowlist before the email leaves.
        try:
            await db.scheduled_rooms.update_one(
                {"id": room["id"], "status": "active", "invitees.email": {"$ne": email}},
                {"$push": {"invitees": {"email": email, "invited_at": now.isoformat()}}},
            )
            if not await db.scheduled_rooms.find_one({"id": room["id"], "status": "active"}, {"_id": 1}):
                raise ValueError("Room was cancelled before invitation delivery")
            delivery = await asyncio.to_thread(send_invite_emails, room, [email], owner_name)
        except Exception as exc:
            logger.warning("Room invitation failed for room %s: %s", room["id"], type(exc).__name__)
            delivery = {"sent": 0}
        if delivery.get("sent") == 1:
            result["sent"] += 1
            newly_sent.append(email)
            await db.scheduled_room_invite_deliveries.update_one(
                {"_id": claim_id, "status": "sending"},
                {"$set": {"status": "sent", "sent_at": datetime.now(timezone.utc)}},
            )
        else:
            result["failed"] += 1
            result["failed_emails"].append(email)
            await db.scheduled_room_invite_deliveries.update_one(
                {"_id": claim_id, "status": "sending"}, {"$set": {"status": "failed"}},
            )
    result["newly_sent_emails"] = newly_sent
    return result


# ---------------------------------------------------------------------------
# Google Calendar add (best-effort), works for any user with stored tokens.
# Used for both the room owner AND for any invitee whose email maps to an
# existing Upsprint user with Google Calendar connected.
# ---------------------------------------------------------------------------
async def _add_to_google_calendar(user: Dict[str, Any], room: Dict[str, Any]) -> Optional[str]:
    try:
        from services.sprint_plan_calendar import _access_token
        access_token = await _access_token(user["user_id"])
        if not access_token:
            return None
        rec = room["recurrence"]
        occurrences = next_occurrences(rec, n=1)
        if not occurrences:
            return None
        tz = ZoneInfo(rec.get("timezone") or "UTC")
        start_local = occurrences[0].astimezone(tz)
        end_local = start_local + timedelta(minutes=int(rec["duration_minutes"]))
        join_url = f"{PUBLIC_FRONTEND_URL}/join/{room['id']}"
        if room["privacy"] == "shareable" and room.get("share_token"):
            join_url += f"?t={room['share_token']}"

        end_date = date_cls.fromisoformat(rec["end_date"]) if rec.get("end_date") else date_cls.fromisoformat(rec["first_date"]) + timedelta(days=90)
        until = _ics_dt(datetime.combine(end_date, time_cls.max, tzinfo=tz))
        recurrence_rule = []
        if rec["kind"] == "daily":
            recurrence_rule = [f"RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;UNTIL={until}"]
        elif rec["kind"] == "weekly":
            day_map = {0: "MO", 1: "TU", 2: "WE", 3: "TH", 4: "FR", 5: "SA", 6: "SU"}
            byday = ",".join(day_map[d] for d in sorted(rec.get("days_of_week") or []))
            if byday:
                recurrence_rule = [f"RRULE:FREQ=WEEKLY;BYDAY={byday};UNTIL={until}"]

        body = {
            "summary": f"Sprint Room, {room['name']}",
            "description": (room.get("description") or "") + f"\n\nJoin: {join_url}",
            "start": {"dateTime": start_local.isoformat(), "timeZone": tz.key},
            "end": {"dateTime": end_local.isoformat(), "timeZone": tz.key},
            "location": join_url,
            "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": 5}]},
        }
        if recurrence_rule:
            body["recurrence"] = recurrence_rule

        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                json=body,
                timeout=15,
            )
        if resp.status_code >= 400:
            logger.info(f"Google Calendar insert failed for {room['id']}: {resp.status_code} {resp.text[:200]}")
            return None
        return resp.json().get("id")
    except Exception as e:
        logger.info(f"Google Calendar add suppressed: {e}")
        return None


async def _fan_out_invitee_google_calendar(invitee_emails: List[str], room: Dict[str, Any]) -> Dict[str, Any]:
    """For each invitee email, if there's a matching Upsprint user with stored
    Google tokens, silently insert the room onto their primary calendar.

    Returns `{matched: int, added: int, event_ids: {email: gcal_event_id}}`.
    Never raises, Google failures are individually swallowed so one broken
    invitee can't kill the whole fan-out.
    """
    if not invitee_emails:
        return {"matched": 0, "added": 0, "event_ids": {}}
    emails = [e.lower() for e in invitee_emails]
    users = await db.users.find(
        {"email": {"$in": emails}},
        {"_id": 0, "user_id": 1, "email": 1},
    ).to_list(length=None)
    matched = len(users)
    event_ids: Dict[str, str] = {}
    added = 0
    for u in users:
        gid = await _add_to_google_calendar(u, room)
        if gid:
            event_ids[u["email"]] = gid
            added += 1
    if added > 0:
        await db.scheduled_rooms.update_one(
            {"id": room["id"]},
            {"$set": {"invitee_google_event_ids": {**(room.get("invitee_google_event_ids") or {}), **event_ids}}},
        )
    return {"matched": matched, "added": added, "event_ids": event_ids}


class CreateInstantRoomRequest(BaseModel):
    duration_minutes: int = Field(default=90, ge=15, le=180)
    name: Optional[str] = Field(default=None, max_length=80)
    task_name: Optional[str] = Field(default=None, max_length=140)
    # When False the room has no sprint timer, it's an always-open coworking
    # room (no focus/break countdown). The host is asked this at create time.
    timed: bool = True


# ---------------------------------------------------------------------------
# Shared helpers (used by both the instant-room endpoint and unified_sprints)
# ---------------------------------------------------------------------------
# The old default instant-room name. When a room still carries this we render a
# friendly display name derived from the owner's first name instead.
_LEGACY_INSTANT_NAME = "Instant room"


def _owner_first_name(user: Dict[str, Any]) -> str:
    """First word of the owner's name, or '' when the name is unknown."""
    name = (user.get("name") or "").strip()
    if name:
        return name.split()[0]
    return ""


def _default_room_name(user: Dict[str, Any]) -> str:
    """"[Host's first name]'s sprint room" when the host name is known,
    otherwise a neutral "Sprint room"."""
    first = _owner_first_name(user)
    return f"{first}'s sprint room" if first else "Sprint room"


async def delete_livekit_room_best_effort(room_id: str) -> None:
    """Best-effort delete of the LiveKit room(s) backing a scheduled room.

    LiveKit room names are minted as ``sched-<room_id>-<YYYYMMDD>`` in the join
    flow, so we can't always reconstruct the exact date suffix. We look up any
    tracked session names for this room and delete each, plus attempt today's
    computed name. All failures are swallowed, the room doc status is the
    source of truth, LiveKit teardown is a courtesy."""
    _ensure_livekit()
    if not (_LIVEKIT_AVAILABLE and LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET):
        return
    names: set = set()
    try:
        sessions = await db.scheduled_room_sessions.find(
            {"room_id": room_id}, {"_id": 0, "livekit_room_name": 1}
        ).to_list(length=50)
        for s in sessions:
            if s.get("livekit_room_name"):
                names.add(s["livekit_room_name"])
    except Exception:
        pass
    names.add(f"sched-{room_id}-{datetime.now(timezone.utc).strftime('%Y%m%d')}")
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            for name in names:
                try:
                    await lk.room.delete_room(DeleteRoomRequest(room=name))
                except Exception as e:
                    logger.info(f"delete_room {name}: {e}")
        finally:
            await lk.aclose()
    except Exception as e:
        logger.info(f"delete_livekit_room_best_effort {room_id}: {e}")


async def register_room_participant(room_id: str, user_id: str, display_name: str) -> None:
    """Idempotently add an authenticated member to a room's participants array.

    Guests are intentionally excluded (no stable identity). The filter guards
    against duplicate pushes so re-joining doesn't stack entries."""
    if not (room_id and user_id):
        return
    await db.scheduled_rooms.update_one(
        {"id": room_id, "participants.user_id": {"$ne": user_id}},
        {"$push": {"participants": {
            "user_id": user_id,
            "name": display_name,
            "joined_at": datetime.now(timezone.utc).isoformat(),
        }}},
    )


async def create_instant_room_doc(
    user: Dict[str, Any],
    *,
    name: Optional[str] = None,
    duration_minutes: int = 90,
    timed: bool = True,
    sprint_id: Optional[str] = None,
    name_explicit: bool = False,
) -> tuple[Dict[str, Any], str]:
    """Create + insert a shareable instant Sprint Room doc and return
    ``(room_doc, join_url)``.

    Factored out of :func:`create_instant_room` so a room created FOR a sprint
    (see unified_sprints) is identical. When ``sprint_id`` is provided it is
    stored on the room doc. When no explicit name is provided the room is named
    after the owner's first name.

    Join window anchoring
    ---------------------
    Instant rooms are joinable IMMEDIATELY. We persist an explicit
    ``session_start_utc`` (= creation instant) on the doc so join-window
    resolution (see :func:`resolve_session_window`) uses a concrete UTC instant
    rather than re-deriving from the minute-resolution recurrence, which could
    otherwise resolve a just-created room as already-past or not-yet-open
    depending on the seconds elapsed. The recurrence block is still populated
    (for calendar/ICS + the discovery UI) and its ``start_local_time`` is the
    same creation minute, but it is NOT the source of truth for the join gate.
    """
    tz = user.get("timezone") or "UTC"
    try:
        tz_obj = ZoneInfo(tz)
    except Exception:
        tz_obj = ZoneInfo("UTC")
    # The concrete anchor: creation instant in UTC. This is the join-window
    # source of truth for instant rooms.
    session_start_utc = datetime.now(timezone.utc)
    now_local = session_start_utc.astimezone(tz_obj)
    start_local_time = now_local.strftime("%H:%M")
    first_date = now_local.strftime("%Y-%m-%d")

    effective_duration = 180 if not timed else duration_minutes

    if name_explicit and name:
        room_name = name.strip()[:80] or _default_room_name(user)
    else:
        room_name = _default_room_name(user)[:80]

    room_id = f"sched_{uuid.uuid4().hex[:12]}"
    share_token = secrets.token_urlsafe(16)
    now_iso = session_start_utc.isoformat()

    doc = {
        "id": room_id,
        "owner_user_id": user["user_id"],
        "owner_team_id": user.get("team_id"),
        "name": room_name,
        "description": None,
        "category": None,
        "privacy": "shareable",
        "recurrence": {
            "kind": "once",
            "days_of_week": [],
            "start_local_time": start_local_time,
            "timezone": tz,
            "duration_minutes": effective_duration,
            "first_date": first_date,
            "end_date": None,
        },
        # Concrete join-window anchor (UTC ISO). Present ONLY on instant rooms;
        # scheduled rooms rely on the recurrence rule as before.
        "session_start_utc": now_iso,
        "share_token": share_token,
        "invitees": [],
        "participants": [],
        "sprint_id": sprint_id,
        "created_at": now_iso,
        "updated_at": now_iso,
        "status": "active",
        "instant": True,
        "timed": timed,
    }
    await db.scheduled_rooms.insert_one(doc)
    _DISCOVER_CACHE["key"] = None
    doc.pop("_id", None)

    join_url = f"{PUBLIC_FRONTEND_URL}/join/{room_id}?t={share_token}"
    return doc, join_url


async def persist_sprint_and_link(
    *,
    room: Dict[str, Any],
    user: Dict[str, Any],
    sprint_id: str,
    duration_minutes: int = 90,
    timed: bool = True,
    status: str = "live",
    scheduled_start: Optional[str] = None,
    work_type: str = "generative",
    supersede: bool = True,
    task_name: Optional[str] = None,
) -> str:
    """Persist the owning sprint for a freshly-created room, ATOMICALLY from the
    API's perspective: either both the room and its owning sprint exist, or
    neither is left usable.

    Serves BOTH room-creation paths so "Sprint owns Room" holds everywhere:

    * Instant rooms (Focus tab): ``status="live"``, the sprint starts now.
    * Scheduled/recurring rooms (Schedule tab): ``status="pending"`` with a
      ``scheduled_start`` (ISO of the room's first next_occurrence). Such a
      sprint owns a FUTURE booking and must NOT be superseded when the user
      starts a Focus sprint today, so scheduled callers pass ``supersede=False``.

    The room doc arrives already carrying ``sprint_id`` (pre-generated so both
    docs can be linked in one pass). We insert the sprint; on success the link
    stands and ``sprint_id`` is returned.

    On ANY sprint insert failure we must NOT leave behind an active, joinable
    room without its owning sprint (an orphan). We therefore COMPENSATE by
    cancelling the just-created room (status="cancelled", sprint_id=None),
    nothing else references it yet, and raise :class:`HTTPException` so the
    caller reports an honest error instead of returning a half-created room.

    Returns the linked ``sprint_id`` on success. Raises HTTPException(503) if
    the sprint could not be persisted (room rolled back to cancelled).
    """
    now_iso = datetime.now(timezone.utc).isoformat()

    # One-active invariant: end any prior CURRENT pending|live sprint (and its
    # room) for this owner BEFORE inserting the new sprint, so the invariant
    # holds on this insert path too. Skipped for scheduled rooms, a future
    # booking must not supersede (nor be superseded by) today's live work.
    # Imported lazily to avoid a circular import (unified_sprints imports from
    # this module at module scope).
    if supersede:
        try:
            from routes.unified_sprints import supersede_active_sprints
            await supersede_active_sprints(user["user_id"])
        except Exception as e:
            logger.warning(f"supersede before room sprint {room['id']} failed: {e}")

    sprint_doc = {
        "sprint_id": sprint_id,
        "task_name": (task_name or "").strip()[:140] or room["name"],
        "focus_duration_min": min(int(duration_minutes), 240) if timed else 75,
        "break_duration_min": 15,
        "scheduled_start_at": scheduled_start,
        "started_at": now_iso if status == "live" else None,
        "ended_at": None,
        "status": status,
        "work_type": work_type,
        "room_id": room["id"],
        "owner_user_id": user["user_id"],
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    try:
        await db.sprints.insert_one(sprint_doc)
        sprint_doc.pop("_id", None)
        return sprint_id
    except Exception as e:
        logger.error(f"auto-create sprint for instant room {room['id']} failed: {e}")
        # Compensation / rollback: cancel the just-created room so no active,
        # joinable orphan (a room without its owning sprint) can survive. The
        # room is brand-new and unreferenced, so cancelling is safe.
        try:
            await db.scheduled_rooms.update_one(
                {"id": room["id"]},
                {"$set": {"status": "cancelled", "sprint_id": None, "updated_at": now_iso}},
            )
        except Exception as e2:
            logger.error(f"rollback failed cancelling orphan room {room['id']}: {e2}")
        room["status"] = "cancelled"
        room["sprint_id"] = None
        raise HTTPException(
            status_code=503,
            detail="Couldn't start the Sprint for this Room, please try again.",
        )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.post("/api/scheduled-rooms/instant")
async def create_instant_room(payload: CreateInstantRoomRequest, request: Request):
    """Spin up a shareable Sprint Room starting 'right now'. Returns the
    join_url so the host can drop it anywhere. Anyone with the link can join,
    guests get the standard 'first session free' rule, the host enters by
    clicking through /join/:roomId.

    The room persists a concrete ``session_start_utc`` = creation instant, and
    join resolution uses that anchor directly (see :func:`resolve_session_window`)
    so the room is joinable immediately after creation through
    creation + duration, plus a few minutes of grace on each end.

    Same paid-plan gate as the scheduled flow. Trial users count.
    """
    user = await _get_user(request)
    if not await _can_create_rooms(user):
        raise HTTPException(status_code=402, detail="A paid plan, active trial, or OneDay membership is required to create a room.")
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        raise HTTPException(403, "Create a private Room in Fulton Grace Rooms.")

    # Create the room via the shared helper. It stamps a concrete
    # session_start_utc anchor so the create -> share -> join roundtrip always
    # lands inside the join window. A pre-generated sprint_id lets us link both
    # docs in a single pass.
    sprint_id = f"spr_{uuid.uuid4().hex[:12]}"
    name_explicit = bool(payload.name and payload.name.strip())
    doc, join_url = await create_instant_room_doc(
        user,
        name=payload.name,
        duration_minutes=payload.duration_minutes,
        timed=payload.timed,
        sprint_id=sprint_id,
        name_explicit=name_explicit,
    )
    duration_minutes = doc["recurrence"]["duration_minutes"]

    # "Sprint owns Room": creating a room without an active sprint creates BOTH.
    # This is atomic from the API's perspective, if the sprint insert fails the
    # helper rolls back (cancels) the just-created room and raises, so we never
    # return an active, joinable orphan room without its owning sprint.
    linked_sprint_id = await persist_sprint_and_link(
        room=doc,
        user=user,
        sprint_id=sprint_id,
        duration_minutes=payload.duration_minutes,
        timed=payload.timed,
        task_name=payload.task_name,
    )

    next_occ = next_occurrences(doc["recurrence"], n=1)
    return {
        "scheduled_room": doc,
        "room_id": doc["id"],
        "join_url": join_url,
        "share_token": doc["share_token"],
        "sprint_id": linked_sprint_id,
        "next_occurrence": next_occ[0].isoformat() if next_occ else None,
        "duration_minutes": duration_minutes,
        "timed": payload.timed,
    }


@router.post("/api/scheduled-rooms")
async def create_scheduled_room(payload: CreateScheduledRoomRequest, request: Request):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        raise HTTPException(403, "Create a Room in Fulton Grace Rooms.")
    if not await _can_create_rooms(user):
        raise HTTPException(status_code=402, detail="A paid plan or OneDay membership is required to schedule rooms.")
    room_id = f"sched_{uuid.uuid4().hex[:12]}"
    share_token = secrets.token_urlsafe(16) if payload.privacy == "shareable" else None
    rec = payload.recurrence.dict()
    # Default to user's timezone if owner didn't provide one
    if not rec.get("timezone"):
        rec["timezone"] = user.get("timezone") or "UTC"
    try:
        ZoneInfo(rec["timezone"])
        future = next_occurrences(rec, n=1, after=datetime.now(timezone.utc))
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=422, detail="Check the session time, timezone, and dates.") from exc
    if not future:
        raise HTTPException(status_code=422, detail="Pick a session date and time in the future.")

    # "Sprint owns Room": pre-generate the owning sprint id so the room carries
    # sprint_id from insert and both docs can be linked in one pass.
    sprint_id = f"spr_{uuid.uuid4().hex[:12]}"
    doc = {
        "id": room_id,
        "owner_user_id": user["user_id"],
        "owner_team_id": user.get("team_id"),
        "name": payload.name.strip(),
        "description": (payload.description or "").strip() or None,
        "category": payload.category or None,
        "privacy": payload.privacy,
        "recurrence": rec,
        "share_token": share_token,
        "sprint_id": sprint_id,
        "invitees": [{"email": str(e).lower(), "invited_at": datetime.now(timezone.utc).isoformat()} for e in payload.invitees],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "status": "active",
    }
    await db.scheduled_rooms.insert_one(doc)
    # Invalidate marketplace cache so the new room shows up immediately
    _DISCOVER_CACHE["key"] = None

    # Create + link the owning PENDING sprint. Its scheduled_start is the room's
    # first upcoming occurrence, marking it a FUTURE booking so the one-active
    # supersede logic leaves it alone. Atomic from the API's perspective: if the
    # sprint insert fails, the helper cancels the just-created room and raises
    # 503, we never return an active scheduled room without its owning sprint.
    first_occ = next_occurrences(doc["recurrence"], n=1)
    scheduled_start = first_occ[0].isoformat() if first_occ else None
    await persist_sprint_and_link(
        room=doc,
        user=user,
        sprint_id=sprint_id,
        duration_minutes=int(rec.get("duration_minutes") or 90),
        timed=True,
        status="pending",
        scheduled_start=scheduled_start,
        work_type="generative",
        supersede=False,
    )

    # Fan out invites + best-effort owner & invitee Google Calendar adds
    owner_name = user.get("name") or (user.get("email") or "").split("@")[0]
    invite_result = {"sent": 0}
    if payload.invitees:
        invite_result = await _deliver_room_invites(doc, list(payload.invitees), owner_name=owner_name)
    google_event_id = await _add_to_google_calendar(user, doc)
    if google_event_id:
        await db.scheduled_rooms.update_one({"id": room_id}, {"$set": {"google_event_id": google_event_id}})
        doc["google_event_id"] = google_event_id
    # Invitees' calendars are NOT written at invite time: that inserted events
    # into other people's Google Calendars without their consent and revealed
    # which emails have UpSprint accounts. The emailed .ics covers invitees, and
    # the event is added to a user's own calendar when they actually join.
    invite_result.pop("newly_sent_emails", None)
    invitee_gcal = {"matched": 0, "added": 0}

    # Strip mongo _id before returning
    doc.pop("_id", None)
    next_occ = next_occurrences(doc["recurrence"], n=3)
    return {
        "scheduled_room": doc,
        "sprint_id": sprint_id,
        "next_occurrences": [d.isoformat() for d in next_occ],
        "invite_result": invite_result,
        "google_event_added": bool(google_event_id),
        "join_url": f"{PUBLIC_FRONTEND_URL}/join/{room_id}" + (f"?t={share_token}" if share_token else ""),
    }


@router.get("/api/scheduled-rooms")
async def list_scheduled_rooms(request: Request):
    user = await _get_user(request)
    memberships = await db.partner_memberships.find(
        {"user_id": user["user_id"], "status": "active"}, {"organization_id": 1}
    ).to_list(length=100)
    orgs = await db.partner_organizations.find(
        {"organization_id": {"$in": [m["organization_id"] for m in memberships]}, "status": "active"},
        {"organization_id": 1, "name": 1}).to_list(length=100)
    org_names = {o["organization_id"]: o["name"] for o in orgs}
    docs = await db.scheduled_rooms.find(
        {"status": "active", "$or": [
            {"owner_user_id": user["user_id"], "organization_id": {"$exists": False}},
            {"organization_id": {"$in": list(org_names)}},
        ]},
        {"_id": 0},
    ).sort("created_at", -1).to_list(length=None)
    enriched = []
    from services.fulton_grace_rooms import visible_scheduled
    docs = await visible_scheduled(db, user, request, docs)
    for d in docs:
        next_occ = next_occurrences(d["recurrence"], n=3)
        enriched.append({
            **d,
            **({"organization_name": org_names[d["organization_id"]]} if d.get("organization_id") in org_names else {}),
            "next_occurrences": [t.isoformat() for t in next_occ],
            "join_url": f"{PUBLIC_FRONTEND_URL}/join/{d['id']}" + (f"?t={d['share_token']}" if d.get("share_token") else ""),
        })
    return {"scheduled_rooms": enriched}


@router.get("/api/scheduled-rooms/history")
async def list_scheduled_room_history(request: Request):
    """The caller's PAST rooms: rooms they own that have ended/been cancelled,
    OR instant rooms older than 24h. Most recent 20."""
    user = await _get_user(request)
    cutoff_iso = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    docs = await db.scheduled_rooms.find(
        {
            "owner_user_id": user["user_id"],
            "$or": [
                {"status": {"$in": ["ended", "cancelled"]}},
                {"instant": True, "created_at": {"$lt": cutoff_iso}},
            ],
        },
        {"_id": 0, "id": 1, "name": 1, "created_at": 1, "status": 1,
         "organization_id": 1, "owner_user_id": 1, "fulton_room_kind": 1, "invited_user_ids": 1},
    ).sort("created_at", -1).limit(20).to_list(length=20)
    from services.fulton_grace_rooms import visible_scheduled
    docs = await visible_scheduled(db, user, request, docs)
    rooms = [
        {
            "id": d["id"],
            "name": d.get("name"),
            "created_at": d.get("created_at"),
            "status": d.get("status"),
        }
        for d in docs
    ]
    return {"rooms": rooms}


@router.delete("/api/scheduled-rooms/{room_id}")
async def cancel_scheduled_room(room_id: str, request: Request):
    user = await _get_user(request)
    # Idempotent: cancelling an already-cancelled room is a no-op success.
    doc = await db.scheduled_rooms.find_one({"id": room_id, "owner_user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if doc.get("organization_id") == "partner_org_fulton_grace":
        from services.fulton_grace_rooms import require_member
        member = await require_member(db, user)
        if doc.get("fulton_room_kind", "office_hours") == "office_hours" and member["role"] != "admin":
            raise HTTPException(403, "Only Leadership can cancel Office Hours.")
    if doc.get("status") == "cancelled":
        return {"ok": True, "already_cancelled": True}
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.scheduled_rooms.update_one(
        {"id": room_id},
        {"$set": {"status": "cancelled", "sprint_id": None, "updated_at": now_iso}},
    )
    # Lifecycle contract: a dead room may not stay linked to a sprint.
    #   * A LIVE sprint (instant/Focus room) survives solo: detach room_id, the
    #     user is still mid-sprint.
    #   * A PENDING sprint only existed to OWN this booking (Schedule tab). With
    #     the room gone it has nothing to own, so it must END rather than linger
    #     as an orphaned pending sprint.
    await db.sprints.update_many(
        {"room_id": room_id, "status": "live"},
        {"$set": {"room_id": None, "updated_at": now_iso}},
    )
    await db.sprints.update_many(
        {"room_id": room_id, "status": "pending"},
        {"$set": {"status": "ended", "ended_at": now_iso, "room_id": None, "updated_at": now_iso}},
    )
    return {"ok": True}


@router.post("/api/scheduled-rooms/{room_id}/invite")
async def add_invitees(room_id: str, body: InviteRoomRequest, request: Request):
    user = await _get_user(request)
    doc = await db.scheduled_rooms.find_one({"id": room_id, "owner_user_id": user["user_id"], "status": "active"}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if doc.get("organization_id") == "partner_org_fulton_grace":
        raise HTTPException(403, "Choose Fulton Grace members from the private Room member list.")
    if not next_occurrences(doc["recurrence"], n=1, after=datetime.now(timezone.utc) - timedelta(minutes=int(doc["recurrence"]["duration_minutes"]))):
        raise HTTPException(status_code=410, detail="This session has ended.")
    owner_name = user.get("name") or (user.get("email") or "").split("@")[0]
    result = await _deliver_room_invites(doc, list(body.emails), owner_name=owner_name)
    # Invitees' calendars are NOT written at invite time: that inserted events
    # into other people's Google Calendars without their consent and revealed
    # which emails have UpSprint accounts. The emailed .ics covers invitees, and
    # the event is added to a user's own calendar when they actually join.
    result.pop("newly_sent_emails", None)
    invitee_gcal = {"matched": 0, "added": 0}
    return {"ok": True, **result, "invitee_google_calendar": invitee_gcal}


_DISCOVER_CACHE: Dict[str, Any] = {"at": 0.0, "key": None, "value": None}
_DISCOVER_CACHE_TTL = 60  # seconds. Empty/cold marketplace = same response for a minute.


@router.get("/api/rooms/discover")
async def discover_rooms(
    request: Request,
    limit: int = 20,
    category: Optional[str] = None,
    prefer_favorites: bool = False,
):
    """Public room marketplace, every shareable, non-cancelled room with at
    least one upcoming session in the next 14 days. Anonymous endpoint, no
    auth required. The most viral surface in the product: a cold visitor
    lands, sees rooms with countdowns, joins one with a single click.

    Optional filters:
      ?category=cold_calling|listing_prep|admin|heads_down|misc
      ?prefer_favorites=true: if caller is authed, surfaces their favorites first

    Cached for 60s for anonymous, non-personalized hits. Authed requests
    bypass the cache because `is_favorite` is per-user.
    """
    import time as _t
    caller = await _get_user_optional(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, caller, request):
        return {"rooms": [], "total": 0}
    cache_key = f"anon:{category}:{limit}"
    use_cache = caller is None and not prefer_favorites
    if use_cache and _DISCOVER_CACHE["key"] == cache_key and (_t.time() - _DISCOVER_CACHE["at"]) < _DISCOVER_CACHE_TTL:
        return _DISCOVER_CACHE["value"]
    mongo_filter: Dict[str, Any] = {"status": "active", "privacy": "shareable"}
    if category:
        mongo_filter["category"] = category
    docs = await db.scheduled_rooms.find(
        mongo_filter,
        {"_id": 0},
    ).sort("created_at", -1).limit(200).to_list(length=200)
    cutoff = datetime.now(timezone.utc) + timedelta(days=14)
    owner_ids = list({d["owner_user_id"] for d in docs})
    owners = await db.users.find(
        {"user_id": {"$in": owner_ids}},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "title": 1, "timezone": 1, "created_at": 1, "total_sprints": 1, "current_streak": 1},
    ).to_list(length=None)
    owner_map = {u["user_id"]: u for u in owners}

    # Best-effort caller resolution for favorite state (already resolved above for cache)
    favorite_room_ids: set = set()
    if caller:
        favs = await db.room_favorites.find(
            {"user_id": caller["user_id"]},
            {"_id": 0, "room_id": 1},
        ).to_list(length=500)
        favorite_room_ids = {f["room_id"] for f in favs}

    enriched: List[Dict[str, Any]] = []
    for d in docs:
        try:
            next_occ = next_occurrences(d["recurrence"], n=3)
        except Exception:
            continue
        if not next_occ:
            continue
        if next_occ[0] > cutoff:
            continue
        owner = owner_map.get(d["owner_user_id"]) or {}
        member_since = owner.get("created_at")
        if isinstance(member_since, datetime):
            member_since = member_since.isoformat()
        enriched.append({
            "id": d["id"],
            "name": d["name"],
            "description": d.get("description"),
            "category": d.get("category"),
            "featured": bool(d.get("featured")),
            "recurrence": d["recurrence"],
            "duration_minutes": int(d["recurrence"].get("duration_minutes") or 90),
            "next_occurrences": [o.isoformat() for o in next_occ],
            "owner_name": owner.get("name") or "An UpSprint.io member",
            "owner_picture": owner.get("picture"),
            "owner_title": owner.get("title"),
            "owner_timezone": owner.get("timezone"),
            "owner_member_since": member_since,
            "owner_total_sprints": int(owner.get("total_sprints") or 0),
            "owner_current_streak": int(owner.get("current_streak") or 0),
            "is_favorite": d["id"] in favorite_room_ids,
            "join_url": f"{PUBLIC_FRONTEND_URL}/join/{d['id']}" + (f"?t={d['share_token']}" if d.get("share_token") else ""),
        })
    # Sort: featured first, then favorites (if requested), then soonest
    if prefer_favorites and favorite_room_ids:
        enriched.sort(key=lambda r: (0 if r["featured"] else 1, 0 if r["is_favorite"] else 1, r["next_occurrences"][0]))
    else:
        enriched.sort(key=lambda r: (0 if r["featured"] else 1, r["next_occurrences"][0]))
    result = {"rooms": enriched[: max(1, min(limit, 50))]}
    if use_cache:
        _DISCOVER_CACHE.update({"at": _t.time(), "key": cache_key, "value": result})
    return result


# ---------------------------------------------------------------------------
# Favorites, Focusmate-style retention loop. Heart a room you keep dropping
# into; surface it first; (future) get notified before next session.
# ---------------------------------------------------------------------------
@router.post("/api/rooms/{room_id}/favorite")
async def favorite_room(room_id: str, request: Request):
    user = await _get_user(request)
    room = await db.scheduled_rooms.find_one({"id": room_id, "status": "active"}, {"_id": 0, "id": 1})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    await db.room_favorites.update_one(
        {"user_id": user["user_id"], "room_id": room_id},
        {"$setOnInsert": {
            "user_id": user["user_id"],
            "room_id": room_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }},
        upsert=True,
    )
    return {"ok": True, "is_favorite": True}


@router.delete("/api/rooms/{room_id}/favorite")
async def unfavorite_room(room_id: str, request: Request):
    user = await _get_user(request)
    await db.room_favorites.delete_one({"user_id": user["user_id"], "room_id": room_id})
    return {"ok": True, "is_favorite": False}


@router.get("/api/rooms/favorites")
async def list_favorites(request: Request):
    """Return the caller's favorited rooms, fully enriched (same shape as
    /api/rooms/discover entries). Past-only favorites (rooms that have ended
    or been cancelled) are silently omitted."""
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        return {"rooms": []}
    favs = await db.room_favorites.find(
        {"user_id": user["user_id"]},
        {"_id": 0, "room_id": 1, "created_at": 1},
    ).to_list(length=500)
    if not favs:
        return {"rooms": []}
    room_ids = [f["room_id"] for f in favs]
    docs = await db.scheduled_rooms.find(
        {"id": {"$in": room_ids}, "status": "active", "privacy": {"$in": ["shareable", "private"]}},
        {"_id": 0},
    ).to_list(length=500)
    owner_ids = list({d["owner_user_id"] for d in docs})
    owners = await db.users.find(
        {"user_id": {"$in": owner_ids}},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "title": 1, "timezone": 1, "created_at": 1, "total_sprints": 1, "current_streak": 1},
    ).to_list(length=None)
    owner_map = {u["user_id"]: u for u in owners}
    out: List[Dict[str, Any]] = []
    for d in docs:
        try:
            next_occ = next_occurrences(d["recurrence"], n=3)
        except Exception:
            continue
        if not next_occ:
            continue
        owner = owner_map.get(d["owner_user_id"]) or {}
        member_since = owner.get("created_at")
        if isinstance(member_since, datetime):
            member_since = member_since.isoformat()
        out.append({
            "id": d["id"], "name": d["name"], "description": d.get("description"),
            "category": d.get("category"),
            "recurrence": d["recurrence"],
            "duration_minutes": int(d["recurrence"].get("duration_minutes") or 90),
            "next_occurrences": [o.isoformat() for o in next_occ],
            "owner_name": owner.get("name") or "An UpSprint.io member",
            "owner_picture": owner.get("picture"),
            "owner_title": owner.get("title"),
            "owner_timezone": owner.get("timezone"),
            "owner_member_since": member_since,
            "owner_total_sprints": int(owner.get("total_sprints") or 0),
            "owner_current_streak": int(owner.get("current_streak") or 0),
            "is_favorite": True,
            "join_url": f"{PUBLIC_FRONTEND_URL}/join/{d['id']}" + (f"?t={d['share_token']}" if d.get("share_token") else ""),
        })
    out.sort(key=lambda r: r["next_occurrences"][0])
    return {"rooms": out}


@router.get("/api/scheduled-rooms/public/{room_id}")
async def public_room_detail(room_id: str, request: Request, t: Optional[str] = None):
    """Public-facing room metadata for the guest join page.
    Privacy rules:
      - shareable rooms require a valid `?t=share_token` query param
      - private rooms require either the owner OR an invitee email to be the
        authenticated caller (404 otherwise to avoid leaking existence)
    """
    doc = await db.scheduled_rooms.find_one(
        {"id": room_id, "status": "active"},
        {"_id": 0},
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Room not found")
    if doc.get("organization_id"):
        from services.brokerage_programs import authorize_organization_room
        await authorize_organization_room(db, doc, await _get_user_optional(request))
    from services.fulton_grace_rooms import restricted
    if await restricted(db, await _get_user_optional(request), request) and doc.get("organization_id") != "partner_org_fulton_grace":
        raise HTTPException(404, "Room not found")
    if not doc.get("organization_id") and doc.get("community_schedule"):
        from services.sprint_days import authorize_community_room
        await authorize_community_room(doc, await _get_user_optional(request))
    elif not doc.get("organization_id") and doc["privacy"] == "shareable":
        if not t or t != doc.get("share_token"):
            raise HTTPException(status_code=403, detail="Invalid share link")
    elif not doc.get("organization_id"):  # private
        caller = await _get_user_optional(request)
        if not caller:
            raise HTTPException(status_code=404, detail="Room not found")
        is_owner = caller["user_id"] == doc.get("owner_user_id")
        invitee_emails = {(i.get("email") or "").lower() for i in (doc.get("invitees") or [])}
        if not is_owner and (caller.get("email") or "").lower() not in invitee_emails:
            raise HTTPException(status_code=404, detail="Room not found")
    owner = await db.users.find_one({"user_id": doc.get("owner_user_id") or ""}, {"_id": 0, "name": 1, "picture": 1})
    owner_first_name = _owner_first_name(owner or {})
    next_occ = next_occurrences(doc["recurrence"], n=3)

    stored_name = doc["name"]
    # Old default rooms get a friendly derived display name; everything else
    # keeps its explicit stored name.
    if stored_name == _LEGACY_INSTANT_NAME:
        display_name = _default_room_name(owner or {})
    else:
        display_name = stored_name

    participant_count = await _live_participant_count(doc)

    # next_session_starts_at: first upcoming occurrence, or null for
    # always-open / instant rooms (which have no meaningful future schedule).
    next_session_starts_at = None
    if not doc.get("instant"):
        next_session_starts_at = next_occ[0].isoformat() if next_occ else None

    return {
        "id": doc["id"],
        **({"organization_id": doc["organization_id"]}
           if doc.get("organization_id") == "partner_org_fulton_grace" else {}),
        "community_schedule": bool(doc.get("community_schedule")),
        "community_scope": doc.get("community_scope"),
        "name": doc["name"],
        "display_name": display_name,
        "owner_first_name": owner_first_name,
        "description": doc.get("description"),
        "privacy": doc["privacy"],
        "recurrence": doc["recurrence"],
        "next_occurrences": [d.isoformat() for d in next_occ],
        "next_session_starts_at": next_session_starts_at,
        "participant_count": participant_count,
        "owner_name": (owner or {}).get("name") or "An UpSprint.io member",
        "share_token_required": doc["privacy"] == "shareable",
        "timed": doc.get("timed", True),
        # Authoritative live-state fields for instant rooms: the persisted
        # anchor (same one the join gate uses via resolve_session_window) so
        # the join page can honestly show "Live now" right after creation.
        "instant": bool(doc.get("instant")),
        "session_start_utc": doc.get("session_start_utc"),
        "live_now": _is_live_now(doc),
    }


def _is_live_now(room: Dict[str, Any]) -> bool:
    """True when the room's current session window (same resolution the join
    gate uses) contains now, i.e. a join attempt would pass the time gate."""
    try:
        window = resolve_session_window(room)
        if not window:
            return False
        start_utc, end_utc = window
        now = datetime.now(timezone.utc)
        return start_utc - timedelta(minutes=_JOIN_GRACE_MIN) <= now <= end_utc + timedelta(minutes=_JOIN_GRACE_MIN)
    except Exception:
        return False


async def _live_participant_count(room: Dict[str, Any]) -> int:
    """Best-effort live participant count for a room. Tries LiveKit
    ListParticipants for the current session's room name; falls back to the
    count of tracked session identities; else 0."""
    rec = room.get("recurrence") or {}
    try:
        lookback = timedelta(minutes=int(rec.get("duration_minutes") or 90) + 5)
        occ = next_occurrences(rec, n=1, after=datetime.now(timezone.utc) - lookback)
        start_utc = occ[0] if occ else None
    except Exception:
        start_utc = None

    room_name = None
    if start_utc:
        room_name = f"sched-{room['id']}-{start_utc.strftime('%Y%m%d')}"

    # 1) LiveKit live count (best-effort).
    _ensure_livekit()
    if room_name and _LIVEKIT_AVAILABLE and LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET:
        try:
            lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
            try:
                res = await lk.room.list_participants(ListParticipantsRequest(room=room_name))
                return len(res.participants)
            finally:
                await lk.aclose()
        except Exception as e:
            logger.info(f"list_participants {room_name}: {e}")

    # 2) Fallback: identities tracked for the current session.
    if start_utc:
        try:
            sess = await db.scheduled_room_sessions.find_one(
                {"room_id": room["id"], "session_start": start_utc.isoformat()},
                {"_id": 0, "identities": 1},
            )
            if sess and sess.get("identities"):
                return len(sess["identities"])
        except Exception:
            pass
    return 0


# Grace applied on both ends of the join window (minutes).
_JOIN_GRACE_MIN = 5


def resolve_session_window(room: Dict[str, Any]) -> Optional[tuple[datetime, datetime]]:
    """Resolve the ``(start_utc, end_utc)`` join window for a room.

    For instant rooms we use the persisted concrete ``session_start_utc`` anchor
    directly, so a freshly created room is ALWAYS joinable from creation through
    creation + duration (+ grace applied by the caller). This removes the
    dependency on minute-resolution recurrence re-derivation, which could
    resolve a just-created room as already-past or not-yet-open depending on the
    seconds elapsed at create time.

    For scheduled (non-instant) rooms we fall back to the recurrence rule,
    looking back by the room's own duration (+grace) so an in-progress once/open
    room is still found right up to the end of its window.

    Returns ``None`` when no window can be resolved (no upcoming sessions).
    """
    from services.preview_sprints import guard_room
    guard_room(room)
    rec = room.get("recurrence") or {}
    duration_min = int(rec.get("duration_minutes") or 90)

    anchor = room.get("session_start_utc")
    if anchor:
        try:
            start_utc = datetime.fromisoformat(anchor)
            if start_utc.tzinfo is None:
                start_utc = start_utc.replace(tzinfo=timezone.utc)
            end_utc = start_utc + timedelta(minutes=duration_min)
            return start_utc, end_utc
        except Exception:
            # Corrupt anchor, fall through to recurrence resolution.
            pass

    lookback = timedelta(minutes=duration_min + _JOIN_GRACE_MIN)
    next_occ = next_occurrences(rec, n=1, after=datetime.now(timezone.utc) - lookback)
    if not next_occ:
        return None
    start_utc = next_occ[0]
    end_utc = start_utc + timedelta(minutes=duration_min)
    return start_utc, end_utc


@router.post("/api/scheduled-rooms/join")
async def join_scheduled_room(payload: GuestJoinRequest, request: Request):
    """Mint a LiveKit access token for either an authenticated user or a guest.

    Guest gating:
      - guest_email + guest_name required
      - one free session per email; subsequent joins return 402 with
        `requires_signup: true`
    """
    room = await db.scheduled_rooms.find_one({"id": payload.scheduled_room_id, "status": "active"}, {"_id": 0})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")

    # Privacy gate
    from services.fulton_grace_rooms import restricted
    if await restricted(db, await _get_user_optional(request), request) and room.get("organization_id") != "partner_org_fulton_grace":
        raise HTTPException(404, "Room not found")
    if room.get("organization_id"):
        from services.brokerage_programs import authorize_organization_room
        await authorize_organization_room(db, room, await _get_user_optional(request))
    if room.get("community_schedule"):
        from services.sprint_days import authorize_community_room
        await authorize_community_room(room, await _get_user_optional(request))
    if room["privacy"] == "shareable":
        if payload.share_token != room.get("share_token"):
            raise HTTPException(status_code=403, detail="Invalid share link")

    _ensure_livekit()
    if not _LIVEKIT_AVAILABLE or not (LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET):
        raise HTTPException(status_code=503, detail="Sprint Rooms are currently unavailable.")

    # Time gate: only allow join within ±grace of the resolved session window.
    rec = room["recurrence"]
    window = resolve_session_window(room)
    if window is None:
        raise HTTPException(status_code=410, detail="This Room has no upcoming Sprints.")
    start_utc, end_utc = window
    now_utc = datetime.now(timezone.utc)
    if now_utc < start_utc - timedelta(minutes=_JOIN_GRACE_MIN):
        raise HTTPException(status_code=409, detail=f"The Sprint opens at {start_utc.isoformat()}")
    if now_utc > end_utc + timedelta(minutes=_JOIN_GRACE_MIN):
        raise HTTPException(status_code=409, detail="This Sprint has ended.")
    planned = None
    if room.get("community_schedule"):
        participant = await _get_user(request)
        planned = await db.sprint_day_sessions.find_one({
            "user_id": participant["user_id"], "room_id": room["id"],
            "occurrence_start": start_utc.isoformat(), "result": None,
        })
        if not planned:
            raise HTTPException(409, detail="Choose what you will finish on Today before joining this Sprint.")

    # Determine identity (auth user vs guest)
    user = await _get_user_optional(request)
    is_guest = False
    if user:
        # Pro, or the Free plan's weekly Room pass already spent on this Sprint.
        from services.room_pass import covers_session
        if not (planned and await covers_session(user, planned.get("id"), db)):
            from services.freemium import ensure_pro_access
            await ensure_pro_access(user, db)
        identity = user["user_id"]
        display_name = user.get("name") or (user.get("email") or "").split("@")[0]
        # If room is private + owner is enforcing the email allowlist:
        if room["privacy"] == "private" and not room.get("organization_id") and user["user_id"] != room["owner_user_id"]:
            allowed_emails = {(i.get("email") or "").lower() for i in (room.get("invitees") or [])}
            if (user.get("email") or "").lower() not in allowed_emails:
                raise HTTPException(status_code=403, detail="You are not on the invite list.")
    else:
        is_guest = True
        if not payload.guest_email or not payload.guest_name:
            raise HTTPException(status_code=400, detail="Guest name + email required.")
        email = payload.guest_email.lower()
        # Private rooms require the email be on the invite list
        if room["privacy"] == "private":
            allowed_emails = {(i.get("email") or "").lower() for i in (room.get("invitees") or [])}
            if email not in allowed_emails:
                raise HTTPException(status_code=403, detail="You are not on the invite list.")
        # Free-trial gate: one session per guest email lifetime
        prior = await db.scheduled_room_guest_uses.find_one({"email": email})
        if prior and prior.get("session_count", 0) >= 1:
            raise HTTPException(status_code=402, detail={
                "code": "guest_trial_used",
                "message": "Your free Sprint Room is done. Sign up to keep joining.",
                "signup_url": f"{PUBLIC_FRONTEND_URL}/auth?mode=register&email={email}",
            })
        identity = f"guest_{uuid.uuid4().hex[:10]}"
        display_name = payload.guest_name.strip()

    # Lazy-provision the LiveKit room (idempotent)
    room_name = f"sched-{room['id']}-{start_utc.strftime('%Y%m%d')}"
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            await lk.room.create_room(CreateRoomRequest(
                name=room_name,
                empty_timeout=15 * 60,
                max_participants=30,
            ))
        finally:
            await lk.aclose()
    except Exception as e:
        logger.info(f"LiveKit create_room note for {room_name}: {e}")

    grants = VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=True,
        can_subscribe=True,
        can_publish_data=True,
        can_update_own_metadata=True,
    )
    import json as _json
    metadata = _json.dumps({"name": display_name, "is_guest": is_guest})
    at = AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
    at = at.with_identity(identity).with_name(display_name).with_grants(grants).with_ttl(timedelta(minutes=20)).with_metadata(metadata)
    token = at.to_jwt()

    # Record guest use AFTER successful token mint
    if is_guest:
        await db.scheduled_room_guest_uses.update_one(
            {"email": payload.guest_email.lower()},
            {
                "$setOnInsert": {"email": payload.guest_email.lower(), "first_seen": datetime.now(timezone.utc).isoformat()},
                "$inc": {"session_count": 1},
                "$push": {"room_ids": room["id"]},
                "$set": {"last_room_id": room["id"], "last_used_at": datetime.now(timezone.utc).isoformat()},
            },
            upsert=True,
        )
    else:
        # Authenticated user: silently add to their Google Calendar if they
        # have it connected AND we haven't already (covers the shareable-link
        # path where the invitee wasn't on the original email list).
        existing_gids = (room.get("invitee_google_event_ids") or {})
        user_email = (user.get("email") or "").lower()
        if user_email and user_email not in existing_gids and user_email != "":
            gid = await _add_to_google_calendar(user, room)
            if gid:
                await db.scheduled_rooms.update_one(
                    {"id": room["id"]},
                    {"$set": {f"invitee_google_event_ids.{user_email}": gid}},
                )
        # Maintain the participants contract: authenticated members are tracked
        # on the room doc so the persistent room panel can render "You + N" and
        # /api/rooms/{id}/leave has something to pull. Guests are excluded.
        await register_room_participant(room["id"], user["user_id"], display_name)
    # Track per-room session
    await db.scheduled_room_sessions.update_one(
        {"room_id": room["id"], "session_start": start_utc.isoformat()},
        {
            "$setOnInsert": {
                "room_id": room["id"], "session_start": start_utc.isoformat(),
                "livekit_room_name": room_name,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
            "$addToSet": {"identities": identity},
        },
        upsert=True,
    )
    if room.get("community_schedule") and user:
        # Bind the intention to the actual occurrence that issued this token.
        # Reserving tomorrow's Sprint is not attendance at today's room.
        await db.sprint_day_sessions.update_one({
            "user_id": user["user_id"], "room_id": room["id"],
            "occurrence_start": start_utc.isoformat(), "result": None,
        }, {"$set": {"joined_at": now_utc.isoformat(), "status": "active"}})
        from services.circle_layer import post_start
        ledger = await db.sprint_day_sessions.find_one({
            "user_id": user["user_id"], "room_id": room["id"],
            "occurrence_start": start_utc.isoformat(), "result": None})
        if ledger:
            await post_start(ledger)

    ritual_token = None
    if is_guest:
        from services.room_rituals import guest_capability
        ritual_token = await guest_capability(room["id"], identity, display_name, end_utc)

    return {
        "ritual_token": ritual_token,
        **({"organization_id": room["organization_id"]}
           if room.get("organization_id") == "partner_org_fulton_grace" else {}),
        "server_url": LIVEKIT_URL,
        "token": token,
        "room_name": room_name,
        "session_start": start_utc.isoformat(),
        "session_end": end_utc.isoformat(),
        "focus_ends_at": ((end_utc - timedelta(minutes=15)).isoformat()
                         if room.get("community_schedule") else None),
        "duration_minutes": rec["duration_minutes"],
        "timed": room.get("timed", True),
        "is_guest": is_guest,
        # Whether THIS joiner owns the room, lets the client offer the owner-only
        # "End room for everyone" action (the /end endpoint still enforces this
        # server-side; this just avoids showing a doomed control to non-owners).
        "is_owner": bool(user and user.get("user_id") == room.get("owner_user_id")),
        "scheduled_room_id": room["id"],
        "display_name": display_name,
        "room_meta": {
            "name": room["name"],
            "description": room.get("description"),
        },
    }


@router.get("/api/scheduled-rooms/{room_id}/ics")
async def download_ics(room_id: str, request: Request, t: Optional[str] = None):
    """Public ICS download endpoint, used by 'Add to calendar' buttons.
    Validates share_token for shareable rooms.
    Returns 410 (Gone) for rooms whose final occurrence is in the past."""
    doc = await db.scheduled_rooms.find_one({"id": room_id, "status": "active"}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if doc.get("organization_id"):
        from services.brokerage_programs import authorize_organization_room
        await authorize_organization_room(db, doc, await _get_user_optional(request))
    elif doc["privacy"] == "shareable":
        if not t or t != doc.get("share_token"):
            raise HTTPException(status_code=403, detail="Invalid share link")
    else:
        user = await _get_user_optional(request)
        invitees = {(entry.get("email") or "").lower() for entry in doc.get("invitees", [])}
        if not user or (
            user.get("user_id") != doc.get("owner_user_id")
            and (user.get("email") or "").lower() not in invitees
        ):
            raise HTTPException(status_code=404, detail="Not found")
    join_url = f"{PUBLIC_FRONTEND_URL}/join/{room_id}" + (f"?t={doc['share_token']}" if doc.get("share_token") else "")
    try:
        ics = build_ics(doc, join_url=join_url)
    except ValueError:
        raise HTTPException(status_code=410, detail="This Room has no upcoming Sprints.")
    from fastapi.responses import Response
    return Response(
        content=ics,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="sprint-room.ics"'},
    )



# ---------------------------------------------------------------------------
# Live counter, quick anonymous endpoint for the landing-page hero.
# Counts rooms that are CURRENTLY in session (between start and start+duration).
# Heavily cached (15s) because it powers the landing hero on every cold visit.
# ---------------------------------------------------------------------------
_LIVE_CACHE: Dict[str, Any] = {"at": 0.0, "value": None}
_LIVE_CACHE_TTL = 15


@router.get("/api/rooms/live-count")
async def live_count():
    import time as _t
    if _LIVE_CACHE["value"] is not None and (_t.time() - _LIVE_CACHE["at"]) < _LIVE_CACHE_TTL:
        return _LIVE_CACHE["value"]
    docs = await db.scheduled_rooms.find(
        {"status": "active", "privacy": "shareable"},
        {"_id": 0, "recurrence": 1},
    ).limit(500).to_list(length=500)
    now = datetime.now(timezone.utc)
    live = 0
    for d in docs:
        rec = d.get("recurrence") or {}
        try:
            occ = next_occurrences(rec, n=1, after=now - timedelta(hours=3))
        except Exception:
            continue
        if not occ:
            continue
        start = occ[0]
        duration = int(rec.get("duration_minutes") or 90)
        if start <= now < start + timedelta(minutes=duration):
            live += 1
    result = {"live": live, "as_of": now.isoformat()}
    _LIVE_CACHE.update({"at": _t.time(), "value": result})
    return result


# ---------------------------------------------------------------------------
# Featured rooms, admin flag so the marketplace never indexes empty on Google.
# Featured rooms float to the top of `/api/rooms/discover` and are surfaced in
# their own marquee section on the frontend.
# ---------------------------------------------------------------------------
@router.patch("/api/admin/scheduled-rooms/{room_id}/featured")
async def admin_set_featured(room_id: str, featured: bool, request: Request):
    user = await _get_user(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin only.")
    r = await db.scheduled_rooms.update_one(
        {"id": room_id},
        {"$set": {"featured": bool(featured), "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Room not found")
    _DISCOVER_CACHE["key"] = None  # bust marketplace cache
    return {"ok": True, "room_id": room_id, "featured": bool(featured)}


# ---------------------------------------------------------------------------
# Notify-on-next-session loop. Every 5 minutes, look at all favorited rooms
# that start in the next 15 minutes and fan out a single Brevo email + an
# in-app feed_item per (user, room) pair. The composite key
# {user_id, room_id, occurrence_iso} is recorded in `room_favorite_notifications`
# so we never double-send for the same occurrence.
# ---------------------------------------------------------------------------
async def _notify_favorite_loop():
    import asyncio as _aio
    await _aio.sleep(20)  # let app fully boot
    while True:
        try:
            await _scan_and_notify_once()
        except Exception as e:
            logger.warning(f"notify-favorite loop error: {e}")
        await _aio.sleep(5 * 60)  # every 5 minutes


async def _scan_and_notify_once() -> Dict[str, int]:
    """Find favorited rooms starting in the next 15 min, send reminders."""
    now = datetime.now(timezone.utc)
    window_end = now + timedelta(minutes=15)
    # Step 1: collect all favorited room ids (deduped)
    fav_pairs = await db.room_favorites.find(
        {}, {"_id": 0, "user_id": 1, "room_id": 1}
    ).to_list(length=10000)
    if not fav_pairs:
        return {"sent": 0, "skipped": 0}
    room_ids = list({f["room_id"] for f in fav_pairs})
    rooms = await db.scheduled_rooms.find(
        {"id": {"$in": room_ids}, "status": "active"},
        {"_id": 0},
    ).to_list(length=len(room_ids))
    if not rooms:
        return {"sent": 0, "skipped": 0}
    # Map room_id -> (next_start, room_doc)
    upcoming: Dict[str, Dict[str, Any]] = {}
    for r in rooms:
        try:
            occ = next_occurrences(r["recurrence"], n=1, after=now)
        except Exception:
            continue
        if occ and now < occ[0] <= window_end:
            upcoming[r["id"]] = {"room": r, "start": occ[0]}
    if not upcoming:
        return {"sent": 0, "skipped": 0}

    # Step 2: gather (user, room) pairs in the window
    targets: List[Dict[str, Any]] = [
        f for f in fav_pairs if f["room_id"] in upcoming
    ]
    user_ids = list({t["user_id"] for t in targets})
    users = await db.users.find(
        {"user_id": {"$in": user_ids}},
        {"_id": 0, "user_id": 1, "email": 1, "name": 1, "notifications": 1, "do_not_disturb": 1},
    ).to_list(length=len(user_ids))
    user_map = {u["user_id"]: u for u in users}

    sent = 0
    skipped = 0
    for t in targets:
        room_pack = upcoming[t["room_id"]]
        room = room_pack["room"]
        start = room_pack["start"]
        occ_iso = start.isoformat()
        # Idempotency: skip if we've already notified for this occurrence
        exists = await db.room_favorite_notifications.find_one(
            {"user_id": t["user_id"], "room_id": room["id"], "occurrence_iso": occ_iso},
            {"_id": 1},
        )
        if exists:
            skipped += 1
            continue
        user = user_map.get(t["user_id"])
        if not user or not user.get("email"):
            skipped += 1
            continue
        # Respect user's notification preferences (default ON)
        notif_prefs = user.get("notifications") or {}
        if notif_prefs.get("favorite_room_reminders") is False:
            skipped += 1
            continue
        # Do Not Disturb pauses discretionary reminders
        if user.get("do_not_disturb") is True:
            skipped += 1
            continue
        try:
            _send_favorite_reminder(user, room, start)
            sent += 1
        except Exception as e:
            logger.warning(f"reminder send failed for {user.get('email')}: {e}")
            skipped += 1
            continue
        # In-app feed item
        try:
            await db.feed_items.insert_one({
                "id": f"fav_remind_{uuid.uuid4().hex[:12]}",
                "user_id": t["user_id"],
                "type": "favorite_room_reminder",
                "payload": {
                    "room_id": room["id"],
                    "room_name": room["name"],
                    "owner_name": (await db.users.find_one({"user_id": room["owner_user_id"]}, {"_id": 0, "name": 1}) or {}).get("name") or "Host",
                    "starts_at": occ_iso,
                    "join_url": f"{PUBLIC_FRONTEND_URL}/join/{room['id']}" + (f"?t={room['share_token']}" if room.get("share_token") else ""),
                },
                "created_at": now.isoformat(),
            })
        except Exception as e:
            logger.debug(f"feed_item insert skipped: {e}")
        # Record so we don't re-send
        await db.room_favorite_notifications.insert_one({
            "user_id": t["user_id"],
            "room_id": room["id"],
            "occurrence_iso": occ_iso,
            "sent_at": now.isoformat(),
        })
    return {"sent": sent, "skipped": skipped}


def _send_favorite_reminder(user: Dict[str, Any], room: Dict[str, Any], start: datetime) -> None:
    svc = BrevoEmailService()
    join_url = f"{PUBLIC_FRONTEND_URL}/join/{room['id']}" + (f"?t={room['share_token']}" if room.get("share_token") else "")
    try:
        local_str = start.astimezone(ZoneInfo(user.get("timezone") or "UTC")).strftime("%-I:%M %p %Z")
    except Exception:
        local_str = start.strftime("%H:%M UTC")
    name = (user.get("name") or "").split(" ")[0] or "there"
    subject = f"Sprint Room reminder, {room['name']} starts in 15 min"
    html = f"""
    <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#2C2410">
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
        UpSprint.io · 15-MIN REMINDER
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:28px;line-height:1.2;margin:0 0 16px">
        Hey {name}, {room['name']} starts at {local_str}.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
        You favorited this room. The host is opening it in 15 minutes. Drop in, sit shoulder-to-shoulder, ship the next thing.
      </p>
      <p style="margin:24px 0">
        <a href="{join_url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Join the room →
        </a>
      </p>
      <p style="font-size:12px;color:#7a6a44;margin:32px 0 0;border-top:1px solid #E8DFC7;padding-top:16px">
        You're getting this because you favorited this room. <a href="{PUBLIC_FRONTEND_URL}/settings" style="color:#7a6a44">Manage reminders</a>.
      </p>
    </div>
    """
    svc.send_email(
        to=[EmailRecipient(email=user["email"], name=user.get("name") or "")],
        subject=subject,
        html_content=html,
        measurement_type="favorite-room-alert",
    )


@router.post("/api/admin/scheduled-rooms/notify-favorites/run")
async def admin_force_notify(request: Request):
    """Manually trigger the favorite-reminder scan (admin only).
    Useful for testing without waiting for the 5-minute loop."""
    user = await _get_user(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin only.")
    return await _scan_and_notify_once()


# ---------------------------------------------------------------------------
# Anchor-room email capture (T007), a PUBLIC, no-auth endpoint for anonymous
# landing-page visitors who want a one-time email reminder before a specific
# anchor room starts. One signup per (email, room), deduped via `dedupe_key`.
# The reminder fan-out lives in the leader-gated loop below (T008).
# ---------------------------------------------------------------------------
class RoomReminderRequest(BaseModel):
    email: EmailStr
    room_id: Optional[str] = None
    # Free-text label (e.g. "9:00 AM CT") for capture-only signups that aren't
    # tied to a concrete room yet. The reminder loop only fires for signups that
    # carry a real `room_id` (it needs a recurrence to compute the next start).
    room_time: Optional[str] = Field(default=None, max_length=120)
    timezone: Optional[str] = Field(default="UTC", max_length=64)


@router.post("/api/room-reminders")
async def create_room_reminder(payload: RoomReminderRequest):
    """Capture an anonymous visitor's email for a pre-start room reminder.

    Public (no auth). Idempotent: re-submitting the same (email, room) is a
    no-op and still returns ok so the widget always shows success. When a
    `room_id` is supplied it must reference a real active room (so the reminder
    loop can actually compute the next occurrence); otherwise we store the
    free-text `room_time` label for a capture-only signup.
    """
    email = (payload.email or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Email required")
    room_id = (payload.room_id or "").strip() or None
    room_name = None
    if room_id:
        room = await db.scheduled_rooms.find_one(
            {"id": room_id, "status": "active"}, {"_id": 0, "name": 1}
        )
        if not room:
            raise HTTPException(status_code=404, detail="Room not found")
        room_name = room.get("name")
    now_iso = datetime.now(timezone.utc).isoformat()
    dedupe_key = f"{email}::{room_id or (payload.room_time or 'any')}"
    from pymongo.errors import DuplicateKeyError
    try:
        await db.room_reminder_signups.update_one(
            {"dedupe_key": dedupe_key},
            {
                "$setOnInsert": {
                    "dedupe_key": dedupe_key,
                    "email": email,
                    "room_id": room_id,
                    "room_name": room_name,
                    "room_time": (payload.room_time or None),
                    "timezone": payload.timezone or "UTC",
                    "source": "landing",
                    "created_at": now_iso,
                },
            },
            upsert=True,
        )
    except DuplicateKeyError:
        # Concurrent duplicate insert, that IS the desired "already signed up"
        # outcome, so swallow it and report success. Any OTHER persistence error
        # propagates as a 5xx so we never report a false success on a real failure.
        pass
    return {"ok": True, "room_id": room_id}


# ---------------------------------------------------------------------------
# Anchor-room reminder loop (T008). Mirrors the favorites loop above but feeds
# off the public `room_reminder_signups` capture list instead of logged-in
# favorites. Every 5 minutes it finds signups whose room starts within 30 min
# and sends a single reminder email per (email, occurrence). The composite
# `reminder_id` = {email}::{room_id}::{occurrence_iso} is reserved BEFORE the
# send (unique index) so a crash or overlapping scan never double-emails.
# ---------------------------------------------------------------------------
async def _room_reminder_loop():
    import asyncio as _aio
    await _aio.sleep(25)  # let app fully boot
    while True:
        try:
            await _scan_and_send_room_reminders_once()
        except Exception as e:
            logger.warning(f"room-reminder loop error: {e}")
        await _aio.sleep(5 * 60)  # every 5 minutes


async def _scan_and_send_room_reminders_once() -> Dict[str, int]:
    """Find anchor rooms starting in the next 30 min that have email signups and
    send a single pre-start reminder per (email, occurrence)."""
    now = datetime.now(timezone.utc)
    window_end = now + timedelta(minutes=30)
    signups = await db.room_reminder_signups.find(
        {"room_id": {"$ne": None}},
        {"_id": 0, "email": 1, "room_id": 1, "timezone": 1},
    ).to_list(length=20000)
    if not signups:
        return {"sent": 0, "skipped": 0}
    room_ids = list({s["room_id"] for s in signups if s.get("room_id")})
    if not room_ids:
        return {"sent": 0, "skipped": 0}
    rooms = await db.scheduled_rooms.find(
        {"id": {"$in": room_ids}, "status": "active"}, {"_id": 0},
    ).to_list(length=len(room_ids))
    upcoming: Dict[str, Dict[str, Any]] = {}
    for r in rooms:
        try:
            occ = next_occurrences(r["recurrence"], n=1, after=now)
        except Exception:
            continue
        if occ and now < occ[0] <= window_end:
            upcoming[r["id"]] = {"room": r, "start": occ[0]}
    if not upcoming:
        return {"sent": 0, "skipped": 0}

    sent = 0
    skipped = 0
    for s in signups:
        rid = s.get("room_id")
        if rid not in upcoming:
            continue
        email = (s.get("email") or "").strip().lower()
        if not email:
            skipped += 1
            continue
        room = upcoming[rid]["room"]
        start = upcoming[rid]["start"]
        occ_iso = start.isoformat()
        reminder_id = f"{email}::{rid}::{occ_iso}"
        # Reserve-before-send: claim the unique reminder_id FIRST so a crash or a
        # second worker can't double-email this occurrence.
        try:
            await db.room_reminder_sends.insert_one({
                "reminder_id": reminder_id,
                "email": email,
                "room_id": rid,
                "occurrence_iso": occ_iso,
                "sent_at": now.isoformat(),
            })
        except Exception:
            skipped += 1  # already reserved/sent for this occurrence
            continue
        try:
            result = _send_anchor_reminder(email, room, start, s.get("timezone") or "UTC")
            if (result or {}).get("status") != "sent":
                raise RuntimeError((result or {}).get("status") or "send-failed")
            sent += 1
        except Exception as e:
            logger.warning(f"anchor reminder send failed for {email}: {e}")
            # Release the claim so a later scan can retry, don't permanently
            # suppress a reminder because one send attempt failed/was disabled.
            try:
                await db.room_reminder_sends.delete_one({"reminder_id": reminder_id})
            except Exception:
                pass
            skipped += 1
    return {"sent": sent, "skipped": skipped}


def _send_anchor_reminder(email: str, room: Dict[str, Any], start: datetime, tz_name: str) -> Dict[str, Any]:
    import html as _html
    svc = BrevoEmailService()
    join_url = f"{PUBLIC_FRONTEND_URL}/join/{room['id']}" + (f"?t={room['share_token']}" if room.get("share_token") else "")
    try:
        local_str = start.astimezone(ZoneInfo(tz_name or "UTC")).strftime("%-I:%M %p %Z")
    except Exception:
        local_str = start.strftime("%H:%M UTC")
    room_name = room.get("name") or "your room"
    # Room names can be user-authored, escape before embedding in the HTML body.
    safe_name = _html.escape(room_name)
    subject = f"Starting soon, {room_name} at {local_str}"
    html = f"""
    <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#2C2410">
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
        UpSprint.io · STARTING SOON
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:28px;line-height:1.2;margin:0 0 16px">
        {safe_name} starts at {local_str}.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
        You asked us to remind you. The room opens shortly, drop in, name your one task, and get it done alongside other people doing the same.
      </p>
      <p style="margin:24px 0">
        <a href="{join_url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Join the room →
        </a>
      </p>
      <p style="font-size:12px;color:#7a6a44;margin:32px 0 0;border-top:1px solid #E8DFC7;padding-top:16px">
        You're getting this because you signed up for a reminder through UpSprint.io.
      </p>
    </div>
    """
    return svc.send_email(
        to=[EmailRecipient(email=email)],
        subject=subject,
        html_content=html,
        measurement_type="room-reminder",
    )


@router.post("/api/admin/room-reminders/run")
async def admin_force_room_reminders(request: Request):
    """Manually trigger the anchor-room reminder scan (admin only), the same
    convenience hook as the favorites scanner, for testing without the loop."""
    user = await _get_user(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin only.")
    return await _scan_and_send_room_reminders_once()

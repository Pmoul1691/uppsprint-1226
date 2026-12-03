"""
Email-me-a-calendar-invite for the daily sprint schedule.

POST /api/sprints/calendar-email {"slots": [1, 2, 3]} emails the signed-in user
one .ics file containing a weekday-recurring event per requested sprint slot,
so they can drop their sprints into whatever calendar they use (Google, Apple,
Outlook, anything that opens an ICS attachment).

Design notes:
- Times come from sprint_windows.SPRINT_WINDOWS (the canonical six-sprint
  schedule) shifted by the user's personal ``day_start_time`` (the same shift
  the Focus page applies), so the invite matches the clock the user actually
  sees in the app.
- Events are emitted as FLOATING local times (no TZID, no Z suffix). A floating
  "08:00" renders at 08:00 in whatever timezone the recipient's calendar is set
  to, and stays correct across DST changes and travel, exactly the semantics
  of a personal wall-clock routine. Converting to UTC here would pin the event
  to one offset and drift an hour at every DST boundary.
- The send is best-effort transactional email: we check the service's returned
  status (it never raises) and surface an honest error to the caller.
"""

from __future__ import annotations

import base64
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from db import db
from sprint_windows import SPRINT_LABELS, SPRINT_WINDOWS

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sprints", tags=["sprint-calendar"])

JWT_SECRET = os.environ["JWT_SECRET"]
PUBLIC_FRONTEND_URL = (
    os.environ.get("PUBLIC_FRONTEND_URL")
    or os.environ.get("PUBLIC_BACKEND_URL")
    or "https://upsprint.io"
)
DEFAULT_TZ = "America/Chicago"
BASE_DAY_START_MIN = 8 * 60  # canonical schedule anchors at 08:00
COOLDOWN_S = 10 * 60  # one calendar email per user per 10 minutes


# ---- auth (same pattern as routes/live_rooms.py) -----------------------------
async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


# ---- schedule math -----------------------------------------------------------
def _parse_hhmm(raw: Any, fallback_min: int) -> int:
    """'HH:MM' -> minutes since midnight, falling back on any malformed value."""
    try:
        hh, mm = str(raw).split(":")
        v = int(hh) * 60 + int(mm)
        if 0 <= v < 24 * 60:
            return v
    except Exception:  # noqa: BLE001, a bad stored value must not 500 the invite
        pass
    return fallback_min


def _shifted_window(slot: int, day_start_min: int) -> (int, int):
    """(start_min, end_min) for a slot, shifted by the personal day start.

    The canonical schedule anchors sprint 1 at 08:00; a user who starts their
    day at 09:00 runs every sprint 60 minutes later. Minutes are kept modulo
    24h so a late day start wraps instead of overflowing (same rule as the
    frontend's day-start-relative helpers).
    """
    start_raw, end_raw = SPRINT_WINDOWS[slot]
    shift = day_start_min - BASE_DAY_START_MIN
    start = (_parse_hhmm(start_raw, 0) + shift) % (24 * 60)
    duration = (_parse_hhmm(end_raw, 0) - _parse_hhmm(start_raw, 0)) % (24 * 60)
    return start, duration


# ---- ICS builder (floating local times, see module docstring) ---------------
def _ics_escape(s: str) -> str:
    return (s or "").replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;").replace("\n", "\\n")


def _next_weekday_date(local_now: datetime, start_min: int) -> datetime:
    """First date (today or later) that is a weekday and hasn't passed yet."""
    candidate = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    for _ in range(8):
        is_weekday = candidate.weekday() <= 4
        started_already = (
            candidate.date() == local_now.date()
            and (local_now.hour * 60 + local_now.minute) >= start_min
        )
        if is_weekday and not started_already:
            return candidate
        candidate += timedelta(days=1)
    return candidate  # unreachable in practice


def build_sprint_ics(user: Dict[str, Any], slots: List[int]) -> str:
    """One VCALENDAR with a weekday-recurring floating-time VEVENT per slot."""
    tz_str = user.get("timezone") or DEFAULT_TZ
    try:
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str))
    except Exception:  # noqa: BLE001, bad stored timezone must not block
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(DEFAULT_TZ))
    day_start_min = _parse_hhmm(user.get("day_start_time"), BASE_DAY_START_MIN)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//UpSprint.io//Sprint Schedule//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
    ]
    for slot in slots:
        start_min, duration = _shifted_window(slot, day_start_min)
        first_day = _next_weekday_date(local_now, start_min)
        start_dt = first_day + timedelta(minutes=start_min)
        end_dt = start_dt + timedelta(minutes=duration)
        label = SPRINT_LABELS.get(slot, f"Sprint {slot}")
        description = _ics_escape(
            f"Sprint {slot} of your UpSprint.io day: {label}.\n"
            f"75-90 minutes of single-task deep focus, then a real break.\n\n"
            f"Join a live coworking room: {PUBLIC_FRONTEND_URL}/rooms"
        )
        lines += [
            "BEGIN:VEVENT",
            f"UID:sprint-{slot}-{user['user_id']}@upsprint.io",
            f"DTSTAMP:{stamp}",
            # Floating local times (no Z / no TZID) on purpose, wall-clock
            # routine that follows the user across timezones and DST.
            f"DTSTART:{start_dt.strftime('%Y%m%dT%H%M%S')}",
            f"DTEND:{end_dt.strftime('%Y%m%dT%H%M%S')}",
            f"SUMMARY:{_ics_escape(f'Sprint {slot}: {label} (UpSprint.io)')}",
            f"DESCRIPTION:{description}",
            f"URL:{PUBLIC_FRONTEND_URL}/rooms",
            "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
            "BEGIN:VALARM",
            "TRIGGER:-PT5M",
            "ACTION:DISPLAY",
            f"DESCRIPTION:Sprint {slot} starts in 5 minutes",
            "END:VALARM",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


# ---- endpoint ----------------------------------------------------------------
class CalendarEmailBody(BaseModel):
    slots: List[int] = Field(default_factory=list)


@router.post("/calendar-email")
async def email_sprint_calendar(body: CalendarEmailBody, request: Request):
    user = await _get_user(request)

    slots = sorted({s for s in body.slots if isinstance(s, int) and s in SPRINT_WINDOWS})
    if not slots:
        raise HTTPException(status_code=400, detail="Pick at least one sprint (1-6).")

    # Simple cooldown so a stuck button can't fire a burst of emails.
    now = datetime.now(timezone.utc)
    last = user.get("sprint_ics_last_sent_at")
    if isinstance(last, datetime):
        last = last if last.tzinfo else last.replace(tzinfo=timezone.utc)
        if (now - last).total_seconds() < COOLDOWN_S:
            raise HTTPException(
                status_code=429,
                detail="A calendar email was just sent - check your inbox (and spam), then try again in a few minutes.",
            )

    ics_str = build_sprint_ics(user, slots)
    first = ((user.get("name") or "there").split(" ")[0]) or "there"
    slot_lines = "".join(
        f"<li style='margin:0 0 6px'>Sprint {s}: {SPRINT_LABELS.get(s, '')} "
        f"({SPRINT_WINDOWS[s][0]}&ndash;{SPRINT_WINDOWS[s][1]} anchored to your day start)</li>"
        for s in slots
    )
    inner = f"""
    <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#2C2410">
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
        UpSprint.io &middot; SPRINT CALENDAR
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:26px;line-height:1.25;margin:0 0 16px">
        Your sprints, ready for your calendar.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 16px">
        Hey {first}, the attached file adds {"this sprint" if len(slots) == 1 else "these sprints"} to your
        calendar as a repeating weekday block:
      </p>
      <ul style="font-size:15px;line-height:1.6;margin:0 0 20px;padding-left:20px">{slot_lines}</ul>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
        Open the attachment and your calendar app (Google, Apple, Outlook) will offer to add the events.
        Each one carries a 5-minute heads-up alarm.
      </p>
      <p style="margin:24px 0 0">
        <a href="{PUBLIC_FRONTEND_URL}/rooms" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Join a live room &rarr;
        </a>
      </p>
      <p style="font-size:12px;color:#7a6a44;margin:32px 0 0;border-top:1px solid #E8DFC7;padding-top:16px">
        <span style="color:#C15E5F">UpSprint.io</span> &middot; You requested this from your UpSprint.io account.
      </p>
    </div>
    """

    try:
        from emails.service import BrevoEmailService, EmailRecipient

        svc = BrevoEmailService()
        result = svc.send_email(
            to=[EmailRecipient(email=user["email"], name=user.get("name") or "")],
            subject="Your UpSprint.io sprint calendar invite",
            html_content=inner,
            tags=["sprint-calendar"],
            attachments=[{
                "name": "ultradia-sprints.ics",
                "content": base64.b64encode(ics_str.encode("utf-8")).decode("ascii"),
            }],
        )
    except Exception:
        logger.exception("sprint calendar email failed")
        raise HTTPException(status_code=502, detail="Could not send the calendar email. Try again shortly.")

    status = result.get("status")
    if status == "disabled":
        raise HTTPException(status_code=503, detail="Email sending is not configured on this server.")
    if status != "sent":
        raise HTTPException(status_code=502, detail="Could not send the calendar email. Try again shortly.")

    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"sprint_ics_last_sent_at": now}},
    )
    return {"success": True, "slots": slots, "email": user["email"]}

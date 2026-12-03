"""
Friday Six-Touch Health Report (Pete-voiced).

Generates and sends a personalized Friday-morning relationship-management
health email to FUB-connected users. Pulls last-7-day touch metrics from
relationship_touches, current-cycle progress from users.fub.outreach, the
streak from active days, and a roster snapshot from the FUB API for the
"90+ days untouched" callout.

Hooked into digest_scheduler.run_scheduler() — fires every Friday at 8 AM in
the user's local timezone. Respects users.notifications.weekly_summary
(default True), skips seed users.

Sections (see PRD May 2 entry):
  - Cycle progress (Day X of Y)
  - Channel coverage breakdown for last 7 days
  - Contacts last touched 90+ days ago (top 10)
  - Streak status
  - Top wins this week (3 most recent contacts)
  - One-click CTA → upsprint.io/app?tab=Relationships
"""
from __future__ import annotations

import logging
import os
import random
from datetime import datetime, timezone, timedelta, date
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")

HEALTH_DIGEST_DOW = 4   # Friday (Monday=0)
HEALTH_DIGEST_HOUR = 8  # 8 AM local

# Channel order matches Six-Touch guide. Simple mode actions get bucketed too.
CHANNEL_ORDER = ["text", "fb_dm", "ig_dm", "linkedin", "call", "note"]
CHANNEL_LABELS = {
    "text": "Text",
    "fb_dm": "Facebook DM",
    "ig_dm": "Instagram DM",
    "linkedin": "LinkedIn",
    "call": "Phone Call",
    "note": "Handwritten Note",
    # Simple-mode action aliases (so simple users still get a meaningful breakdown)
    "called": "Phone Call",
    "texted": "Text",
    "emailed": "Email",
    "noted": "Note",
}


# Shared single client/pool for the whole process (see backend/db.py).
from db import db as _db


class _SharedClientHandle:
    """No-op stand-in so existing ``client.close()`` callers never close the
    shared module-level client."""

    @staticmethod
    def close():
        return None


def _get_db():
    return _db, _SharedClientHandle()


def _app_base_url() -> str:
    return os.environ.get("PUBLIC_APP_URL", "https://upsprint.io")


# -----------------------------------------------------------------------------
# Pete-voice copy
# -----------------------------------------------------------------------------
def _pete_opener(week_total: int, streak: int, stale_count: int) -> str:
    if week_total == 0:
        return random.choice([
            "Quiet week on the relationship side. I'm not mad. I'm just keeping receipts. Reset Monday.",
            "Zero touches logged this week. The roster doesn't shrink while you're not looking. Let's reset.",
        ])
    if week_total >= 30 and streak >= 5:
        return random.choice([
            f"{week_total} touches this week, {streak}-day streak. That's a real practice. Don't break it on the weekend.",
            f"{week_total} this week, {streak} days running. The compounding starts around week six. You're building it right.",
        ])
    if stale_count >= 20:
        return random.choice([
            f"You touched {week_total} this week. Solid. But {stale_count} contacts haven't heard from you in 90+ days. Let's go fix that.",
            f"{week_total} touches landed. Good. Now look at the 90-day list — that's where your business is leaking.",
        ])
    return random.choice([
        f"{week_total} touches this week. The work shows up in the roster, not in the intentions. Keep going.",
        f"{week_total} touches in the books. Steady is how you stop riding the ups and downs.",
    ])


def _pete_prompt(week_total: int, channel_gap: Optional[str], stale_count: int, upcoming_birthdays: Optional[List[Dict[str, Any]]] = None) -> str:
    # Birthday nudge takes priority — there's a ticking clock attached.
    if upcoming_birthdays:
        b = upcoming_birthdays[0]
        first = (b.get("name") or "").split(" ")[0] or "your contact"
        days = b.get("days_away", 0)
        when = "today" if days == 0 else "tomorrow" if days == 1 else f"in {days} days"
        return f"Pete here. {first}'s birthday is {when}. Pick up the phone or write a 60-second handwritten note. Birthdays are the highest-ROI touch on the calendar."
    if week_total == 0:
        return "Open the app right now. Pick three contacts. Send three texts. That's it. Reset starts with one easy win."
    if channel_gap:
        return random.choice([
            f"Your weakest channel this week was {channel_gap}. Pick five contacts and run that channel Monday. Coverage is the whole point.",
            f"You skipped {channel_gap} this week. The cycle only works if every channel gets used. Plan five {channel_gap}s for Monday.",
        ])
    if stale_count >= 10:
        return "This weekend, take 15 minutes and pick five names from the 90-day list below. Send a personal text. No script. Just connection."
    return random.choice([
        "Next week, lead with phone calls. The voice does what a text can't.",
        "Pick the contact you've been avoiding. Call them Monday. That's the play.",
    ])


def _pete_subject(first_name: str, week_total: int, stale_count: int, streak: int) -> str:
    if week_total == 0:
        return f"{first_name}, the relationship work was quiet this week. Reset Monday."
    if streak >= 5:
        return f"{first_name}, {streak} days running. Don't break it on the weekend."
    if stale_count >= 20:
        return f"{first_name}, {stale_count} contacts haven't heard from you in 90 days."
    return f"{first_name}, your Six-Touch health report."


# -----------------------------------------------------------------------------
# Metric builders (DB-only)
# -----------------------------------------------------------------------------
async def _channel_coverage(db, user_id: str, week_start_iso: str) -> Dict[str, Any]:
    """Group last-7-day non-skipped touches by channel. Surfaces the weakest channel."""
    # PERF (1.8): group in MongoDB and reduce the handful of groups in Python,
    # instead of loading up to 2000 rows and counting them client-side.
    grouped = await db.relationship_touches.aggregate([
        {"$match": {
            "user_id": user_id,
            "action": {"$ne": "skipped"},
            "date": {"$gte": week_start_iso},
        }},
        {"$group": {"_id": {"touch_type": "$touch_type", "action": "$action"}, "count": {"$sum": 1}}},
    ]).to_list(200)

    counts = {k: 0 for k in CHANNEL_ORDER}
    total = 0
    for g in grouped:
        gid = g.get("_id") or {}
        # Six-Touch logs touch_type; simple mode logs action ('called'/'texted'/etc.)
        key = gid.get("touch_type")
        if not key:
            a = (gid.get("action") or "").lower()
            key = {"called": "call", "texted": "text", "noted": "note"}.get(a) or a
        if key in counts:
            counts[key] += g.get("count", 0)
            total += g.get("count", 0)

    breakdown = [
        {"channel": k, "label": CHANNEL_LABELS.get(k, k), "count": counts[k]}
        for k in CHANNEL_ORDER
    ]

    # Weakest channel = first zero, else min count
    weakest = None
    if any(c["count"] > 0 for c in breakdown):
        zeros = [c for c in breakdown if c["count"] == 0]
        if zeros:
            weakest = zeros[0]["label"]
        else:
            weakest = min(breakdown, key=lambda c: c["count"])["label"]

    return {
        "total": total,
        "breakdown": breakdown,
        "weakest_channel_label": weakest,
    }


async def _streak_days(db, user_id: str, today: date) -> int:
    """Consecutive calendar-day streak of non-skipped touches anchored at today."""
    # PERF (1.8): distinct active dates via $group (bounded to ~400 days) instead of
    # loading up to 5000 raw touch rows.
    cutoff = (today - timedelta(days=400)).isoformat()
    rows = await db.relationship_touches.aggregate([
        {"$match": {"user_id": user_id, "action": {"$ne": "skipped"}, "date": {"$gte": cutoff}}},
        {"$group": {"_id": "$date"}},
    ]).to_list(500)
    active = {r["_id"] for r in rows if r.get("_id")}
    anchor = today
    if anchor.isoformat() not in active:
        anchor = anchor - timedelta(days=1)
    cur = 0
    cursor = anchor
    while cursor.isoformat() in active:
        cur += 1
        cursor = cursor - timedelta(days=1)
    return cur


async def _top_wins_this_week(db, user_id: str, week_start_iso: str) -> List[Dict[str, Any]]:
    """3 most recent non-skipped touches this week, with contact name + channel."""
    cursor = db.relationship_touches.find(
        {
            "user_id": user_id,
            "action": {"$ne": "skipped"},
            "date": {"$gte": week_start_iso},
        },
        {"_id": 0, "fub_person_id": 1, "person_name": 1, "touch_type": 1, "action": 1, "created_at": 1},
    ).sort("created_at", -1).limit(3)
    rows = await cursor.to_list(3)
    out = []
    for r in rows:
        ttype = r.get("touch_type")
        if not ttype:
            a = (r.get("action") or "").lower()
            ttype = {"called": "call", "texted": "text", "noted": "note"}.get(a) or a
        out.append({
            "name": r.get("person_name") or "Contact",
            "channel_label": CHANNEL_LABELS.get(ttype, "Touch"),
        })
    return out


# -----------------------------------------------------------------------------
# Roster snapshot (FUB API, best-effort)
# -----------------------------------------------------------------------------
async def _stale_contacts(
    api_key: str, tag: str, today: date, threshold_days: int = 90, limit: int = 10
) -> Dict[str, Any]:
    """Pull tagged FUB contacts and surface those whose lastCommunication.date is
    older than threshold_days. Returns {top: top `limit` ordered oldest first, total: full count}.
    Best-effort: returns {top: [], total: 0} on any FUB API error."""
    try:
        from services import fub_service
    except ImportError:
        return {"top": [], "total": 0}
    try:
        all_people: List[Dict[str, Any]] = []
        offset = 0
        page_size = 100
        while True:
            page = await fub_service.fetch_people_by_tag(
                api_key, tag, sort="lastName", offset=offset, limit=page_size
            )
            people = page["people"]
            all_people.extend(people)
            if len(people) < page_size or len(all_people) >= 2000:
                break
            offset += page_size
    except Exception as e:
        logger.warning(f"Health digest stale-fetch failed: {e}")
        return {"top": [], "total": 0}

    stale: List[Dict[str, Any]] = []
    for p in all_people:
        lc = p.get("lastCommunication") or {}
        last_iso = (lc.get("date") or "")[:10]
        if not last_iso:
            days_since = 9999  # never communicated
        else:
            try:
                last_dt = date.fromisoformat(last_iso)
                days_since = (today - last_dt).days
            except ValueError:
                continue
        if days_since >= threshold_days:
            stale.append({
                "id": p.get("id"),
                "name": fub_service.lead_display_name(p),
                "phone": fub_service.lead_primary_phone(p),
                "email": fub_service.lead_primary_email(p),
                "last_touch_date": last_iso or None,
                "days_since": days_since if days_since < 9999 else None,
            })

    stale.sort(key=lambda c: c["days_since"] if c["days_since"] is not None else 99999, reverse=True)
    return {"top": stale[:limit], "total": len(stale)}


async def _upcoming_birthdays(db, user_id: str, today: date, window_days: int = 14, limit: int = 8) -> List[Dict[str, Any]]:
    """Return synced Google Contacts whose next birthday is within window_days.
    Returns [] if Google Contacts isn't connected or no birthdays in window."""
    # PERF (1.8): narrow to the 1-2 birthday months that can fall in the window and
    # cap the scan, instead of streaming every contact with a birthday. Birthdays are
    # recurring month/day, so a plain date range isn't possible, but the month filter
    # (backed by a (user_id, birthday.month) index) cuts the working set hard.
    months = sorted({today.month, (today + timedelta(days=window_days)).month})
    cur = db.google_contacts.find(
        {"user_id": user_id, "birthday.month": {"$in": months}},
        {"_id": 0, "name": 1, "given_name": 1, "emails": 1, "phones": 1, "birthday": 1, "photo_url": 1},
    ).limit(2000)
    upcoming: List[Dict[str, Any]] = []
    async for c in cur:
        bd = c.get("birthday") or {}
        m, d = bd.get("month"), bd.get("day")
        if not m or not d:
            continue
        try:
            candidate = date(today.year, int(m), int(d))
        except ValueError:
            continue
        if candidate < today:
            try:
                candidate = date(today.year + 1, int(m), int(d))
            except ValueError:
                continue
        delta = (candidate - today).days
        if 0 <= delta <= window_days:
            turning_age = None
            if bd.get("year"):
                try:
                    turning_age = candidate.year - int(bd["year"])
                except (TypeError, ValueError):
                    pass
            primary_email = None
            for e in c.get("emails") or []:
                if e.get("is_primary"):
                    primary_email = e.get("email")
                    break
            if not primary_email and c.get("emails"):
                primary_email = c["emails"][0].get("email")
            primary_phone = None
            for p in c.get("phones") or []:
                if p.get("is_primary"):
                    primary_phone = p.get("phone")
                    break
            if not primary_phone and c.get("phones"):
                primary_phone = c["phones"][0].get("phone")
            upcoming.append({
                "name": c.get("name") or c.get("given_name") or "Unnamed",
                "email": primary_email,
                "phone": primary_phone,
                "days_away": delta,
                "month": int(m),
                "day": int(d),
                "turning_age": turning_age,
            })
    upcoming.sort(key=lambda x: (x["days_away"], (x.get("name") or "").lower()))
    return upcoming[:limit]


# -----------------------------------------------------------------------------
# Context + send
# -----------------------------------------------------------------------------
async def build_health_context(db, user: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Build template context for one user. Returns None if user has no FUB outreach config."""
    fub = user.get("fub") or {}
    outreach = fub.get("outreach") or {}
    if not outreach.get("tag"):
        return None

    # Decrypt FUB key (best-effort — required only for stale roster section)
    api_key = None
    try:
        from services import fub_service
        enc = user.get("fub_api_key_encrypted")
        if enc:
            api_key = fub_service.decrypt_api_key(enc)
    except Exception:
        api_key = None

    today = datetime.now(timezone.utc).date()
    week_start = today - timedelta(days=7)
    week_start_iso = week_start.isoformat()

    method = outreach.get("method") or "simple"
    cycle_days = int(outreach.get("cycle_days") or 30)
    cycle_months = outreach.get("cycle_months")
    anchor_iso = outreach.get("anchor_date") or today.isoformat()
    try:
        anchor = date.fromisoformat(anchor_iso)
    except ValueError:
        anchor = today
    days_into_cycle = max(0, (today - anchor).days % max(1, cycle_days)) + 1
    cycle_progress_pct = int(100 * days_into_cycle / max(1, cycle_days))

    coverage = await _channel_coverage(db, user["user_id"], week_start_iso)
    streak = await _streak_days(db, user["user_id"], today)
    top_wins = await _top_wins_this_week(db, user["user_id"], week_start_iso)
    upcoming_bdays = await _upcoming_birthdays(db, user["user_id"], today, window_days=14)

    stale_list: List[Dict[str, Any]] = []
    stale_total = 0
    if api_key:
        result = await _stale_contacts(api_key, outreach["tag"], today)
        stale_list = result["top"]
        stale_total = result["total"]

    name = user.get("name") or user.get("email", "").split("@")[0]
    first_name = name.split(" ")[0] if name else "there"

    week_total = coverage["total"]
    weakest = coverage["weakest_channel_label"] if week_total > 0 else None

    return {
        "first_name": first_name,
        "method": method,
        "method_label": "Six-Touch nurturing" if method == "six-touch" else "Simple cycle",
        "tag": outreach["tag"],
        "week_label": week_start.strftime("%b %d") + " – " + today.strftime("%b %d"),
        "today_label": today.strftime("%A, %b %d"),
        "cycle_days": cycle_days,
        "cycle_months": cycle_months,
        "days_into_cycle": days_into_cycle,
        "cycle_progress_pct": cycle_progress_pct,
        "roster_count": outreach.get("roster_count") or 0,
        "week_total": week_total,
        "channel_breakdown": coverage["breakdown"],
        "weakest_channel_label": weakest,
        "streak_days": streak,
        "top_wins": top_wins,
        "stale_contacts": stale_list,
        "stale_total": stale_total,
        "upcoming_birthdays": upcoming_bdays,
        "pete_opener": _pete_opener(week_total, streak, stale_total),
        "pete_prompt": _pete_prompt(week_total, weakest, stale_total, upcoming_bdays),
        "app_url": _app_base_url(),
    }


async def get_users_for_health_digest() -> List[Dict[str, Any]]:
    """Friday 8 AM in user's timezone, FUB-connected with outreach configured,
    notifications.weekly_summary on (default true), skip seed users."""
    db, client = _get_db()
    try:
        utc_now = datetime.now(timezone.utc)
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},
                ],
                "is_seed_user": {"$ne": True},
                "fub_api_key_encrypted": {"$exists": True, "$ne": None},
                "fub.outreach.tag": {"$exists": True, "$ne": None},
                "email": {"$exists": True, "$ne": None},
            },
            {"_id": 0},
        )
        all_users = await cursor.to_list(2000)

        out = []
        for u in all_users:
            tz_str = u.get("timezone", "America/New_York")
            try:
                tz = ZoneInfo(tz_str)
                local = utc_now.astimezone(tz)
                if local.weekday() == HEALTH_DIGEST_DOW and local.hour == HEALTH_DIGEST_HOUR:
                    out.append(u)
            except Exception as e:
                logger.warning(f"Invalid tz {tz_str} for {u.get('email')}: {e}")
        return out
    finally:
        client.close()


async def send_health_digest_to_user(user: Dict[str, Any]) -> bool:
    """Render and send the Friday Six-Touch health report to one user."""
    db, client = _get_db()
    try:
        context = await build_health_context(db, user)
        if not context:
            logger.info(f"Skipping health digest for {user.get('email')} — no outreach config")
            return False

        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()
        html = email_service.render_template("six_touch_health_report.html", context)
        subject = _pete_subject(
            context["first_name"],
            context["week_total"],
            context["stale_total"],
            context["streak_days"],
        )

        result = email_service.send_email(
            to=[EmailRecipient(email=user["email"], name=user.get("name"))],
            subject=subject,
            html_content=html,
            tags=["six-touch-health-report"],
        )
        logger.info(
            f"Health digest sent to {user['email']} "
            f"(status={result.get('status') if isinstance(result, dict) else 'unknown'})"
        )
        return True
    except Exception as e:
        logger.error(f"Failed to send health digest to {user.get('email')}: {e}")
        return False
    finally:
        client.close()


async def send_health_digests_now() -> Dict[str, int]:
    """Admin override: send the report to ALL eligible users immediately."""
    db, client = _get_db()
    try:
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},
                ],
                "is_seed_user": {"$ne": True},
                "fub_api_key_encrypted": {"$exists": True, "$ne": None},
                "fub.outreach.tag": {"$exists": True, "$ne": None},
                "email": {"$exists": True, "$ne": None},
            },
            {"_id": 0},
        )
        users = await cursor.to_list(2000)
        sent = 0
        for u in users:
            if await send_health_digest_to_user(u):
                sent += 1
        return {"eligible": len(users), "sent": sent}
    finally:
        client.close()

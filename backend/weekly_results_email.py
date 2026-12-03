"""
Weekly Progress dashboard email.

Sends a personalized Progress recap to each user every Friday at 3 PM in their
LOCAL timezone. Mirrors the in-app Progress view: current streak, Commitments
completed this week, Sprints this week, a 7-day focus rhythm, weekly focus
hours / average Sprint length / all-time Sprints, and the Commitments they most
recently completed.

Replaces the old Sunday 5 PM "weekly wins" recap as the single automated weekly
email. Only goes to people who ACTUALLY used Upsprint that week — quiet weeks
are skipped entirely (no empty reports).

Hooked into the existing digest_scheduler.run_scheduler() hourly loop.
Respects users.notifications.weekly_summary (default True) and skips seed agents.

Idempotency: each send reserves a once-per-(user, ISO week) row in
db.weekly_results_log (unique index in server.create_db_indexes), so a process
restart inside the 3 PM hour can't double-send.
"""
import logging
import os
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List
from zoneinfo import ZoneInfo

from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)

RESULTS_EMAIL_DOW = 4    # Friday (Mon=0)
RESULTS_EMAIL_HOUR = 15  # 3 PM local
RESULTS_LOG_KIND = "weekly_results"

# 7-day rhythm bar chart geometry (px), precomputed so the email template needs
# no math (keeps it portable across email clients).
_BAR_TRACK_PX = 64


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
    """Production-ready base URL for email CTAs."""
    return os.environ.get("PUBLIC_APP_URL", "https://upsprint.io")


def _legacy_current_streak(date_strs, today) -> int:
    """Replicate get_user_profile_with_stats current_streak exactly, from a list
    of 'YYYY-MM-DD' strings (days with >=1 completed sprint). Kept in sync with
    the in-app Results dashboard so the email matches what the user sees."""
    if not date_strs:
        return 0
    dates_desc = sorted({d for d in date_strs if d}, reverse=True)
    streak = 0
    check_date = today
    for date_str in dates_desc:
        try:
            log_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except (ValueError, TypeError):
            continue
        if log_date == check_date or log_date == check_date - timedelta(days=1):
            streak += 1
            check_date = log_date
        else:
            break
    return streak


async def _results_week_stats(db, user_id: str) -> Dict[str, Any]:
    """Aggregate the same numbers the in-app Results dashboard shows for one
    user over the trailing 7 days (plus all-time streak + sprint count)."""
    now = datetime.now(timezone.utc)
    today = now.date()
    today_str = today.strftime("%Y-%m-%d")
    window_start = today - timedelta(days=6)  # 7 calendar days incl. today
    window_start_str = window_start.strftime("%Y-%m-%d")
    week_start_iso = (now - timedelta(days=7)).isoformat()

    # Completed sprint logs over the last 7 calendar days (date-based — mirrors
    # GET /api/sprints/stats, which powers the dashboard's weekly rhythm).
    logs = await db.sprint_logs.find(
        {"user_id": user_id, "date": {"$gte": window_start_str}},
        {"_id": 0, "date": 1, "completed": 1, "duration_minutes": 1},
    ).to_list(2000)
    completed_logs = [l for l in logs if l.get("completed")]
    sprints_run = len(completed_logs)
    focus_minutes = sum(int(l.get("duration_minutes") or 0) for l in completed_logs)
    avg_sprint_min = round(focus_minutes / sprints_run) if sprints_run else 0

    # 7-day rhythm buckets (oldest -> today)
    day_names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    daily: List[Dict[str, Any]] = []
    for i in range(7):
        d = window_start + timedelta(days=i)
        ds = d.strftime("%Y-%m-%d")
        cnt = sum(1 for l in completed_logs if l.get("date") == ds)
        daily.append({
            "day": day_names[d.weekday()],
            "date": ds,
            "sprints": cnt,
            "is_today": ds == today_str,
        })
    max_sprints = max((x["sprints"] for x in daily), default=0)
    for x in daily:
        bar_px = max(3, round(x["sprints"] / max_sprints * _BAR_TRACK_PX)) if max_sprints else 3
        x["bar_px"] = bar_px
        x["bar_top"] = _BAR_TRACK_PX - bar_px

    # Tasks executed this week (commitments completed in the last 7 days)
    tasks_executed = await db.commitments.count_documents({
        "user_id": user_id,
        "completed": True,
        "completed_at": {"$gte": week_start_iso},
    })

    # Recently completed (up to 5, most recent first)
    recent_cursor = db.commitments.find(
        {"user_id": user_id, "completed": True, "completed_at": {"$gte": week_start_iso}},
        {"_id": 0, "title": 1, "duration_minutes": 1, "completed_at": 1},
    ).sort("completed_at", -1).limit(5)
    recent = [
        {"title": c.get("title") or "Untitled Commitment", "duration": int(c.get("duration_minutes") or 0)}
        for c in await recent_cursor.to_list(5)
    ]

    # All-time streak (faithful to the dashboard) + all-time sprint count
    all_dates_docs = await db.sprint_logs.find(
        {"user_id": user_id, "completed": True},
        {"_id": 0, "date": 1},
    ).sort("date", -1).to_list(365)
    current_streak = _legacy_current_streak([d.get("date") for d in all_dates_docs], today)
    total_sprints_all_time = await db.sprint_logs.count_documents(
        {"user_id": user_id, "completed": True}
    )

    return {
        "tasks_executed": tasks_executed,
        "sprints_run": sprints_run,
        "current_streak": current_streak,
        "focus_minutes": focus_minutes,
        "focus_hours": round(focus_minutes / 60, 1),
        "avg_sprint_min": avg_sprint_min,
        "total_sprints_all_time": total_sprints_all_time,
        "daily_breakdown": daily,
        "recent": recent,
        # "Active this week" = they actually used Upsprint. Drives the quiet-week skip.
        "is_active": (sprints_run > 0 or tasks_executed > 0),
    }


async def build_results_context(db, user: Dict[str, Any]) -> Dict[str, Any]:
    """Build the full template context for one user's Results email."""
    now = datetime.now(timezone.utc)
    week_start = now - timedelta(days=6)
    stats = await _results_week_stats(db, user["user_id"])

    name = user.get("name") or user.get("email", "").split("@")[0]
    first_name = name.split(" ")[0] if name else "there"

    return {
        "first_name": first_name,
        "week_label": week_start.strftime("%b %d") + " – " + now.strftime("%b %d"),
        "tasks_executed": stats["tasks_executed"],
        "sprints_run": stats["sprints_run"],
        "current_streak": stats["current_streak"],
        "focus_hours": stats["focus_hours"],
        "avg_sprint_min": stats["avg_sprint_min"],
        "total_sprints_all_time": stats["total_sprints_all_time"],
        "daily_breakdown": stats["daily_breakdown"],
        "recent": stats["recent"],
        "is_active": stats["is_active"],
        "app_url": _app_base_url(),
    }


def _local_iso_week(user: Dict[str, Any]) -> str:
    """The user's local ISO year-week, e.g. '2026-W24'. Used as the idempotency
    key so the email goes out at most once per calendar week per user."""
    tz_str = user.get("timezone", "America/New_York")
    try:
        tz = ZoneInfo(tz_str)
    except Exception:
        tz = ZoneInfo("America/New_York")
    local = datetime.now(timezone.utc).astimezone(tz)
    iso = local.isocalendar()
    return f"{iso[0]}-W{iso[1]:02d}"


async def _reserve_weekly_results(db, user_id: str, local_week: str) -> bool:
    """Reserve the once-per-(user, ISO week) send slot. Returns True if reserved
    (caller should send), False if a row already exists (already sent this week).
    The unique index on db.weekly_results_log makes this the source of truth."""
    try:
        await db.weekly_results_log.insert_one({
            "user_id": user_id,
            "kind": RESULTS_LOG_KIND,
            "local_week": local_week,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        return True
    except DuplicateKeyError:
        return False


async def get_users_for_results_email() -> List[Dict[str, Any]]:
    """Get users where it's Friday 3 PM in their local timezone AND they have
    weekly_summary opted in (default True). Seed agents excluded."""
    db, client = _get_db()
    try:
        utc_now = datetime.now(timezone.utc)
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},  # default true
                ],
                "is_seed_user": {"$ne": True},
                "email": {"$exists": True, "$ne": None},
                "do_not_disturb": {"$ne": True},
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
                if local.weekday() == RESULTS_EMAIL_DOW and local.hour == RESULTS_EMAIL_HOUR:
                    out.append(u)
            except Exception as e:
                logger.warning(f"Invalid timezone {tz_str} for {u.get('email')}: {e}")
        return out
    finally:
        client.close()


async def _build_ai_insight(db, user: Dict[str, Any], context: Dict[str, Any]):
    """Detect the user's rhythm and generate the AI insight. Fail-open: returns
    None on ANY failure so the Results email always goes out. Module-level so
    tests can monkeypatch it away from the model call."""
    try:
        from services.freemium import has_pro_access
        if not await has_pro_access(user, db):
            return None
        from services.rhythm_stats import get_user_rhythm_stats
        from services.weekly_insight_generator import generate_weekly_insight
        rhythm = await get_user_rhythm_stats(db, user)
        return await generate_weekly_insight(
            stats=context, rhythm=rhythm, first_name=context.get("first_name", "")
        )
    except Exception as e:
        logger.warning(f"Weekly AI insight skipped (fail-open): {e}")
        return None


async def send_results_email_to_user(user: Dict[str, Any]) -> bool:
    """Render and send the weekly Results email to one user. Returns True only
    if an email was actually sent. Quiet weeks (no activity) and already-sent
    weeks are skipped and return False."""
    db, client = _get_db()
    try:
        from services.freemium import has_pro_access
        if not await has_pro_access(user, db):
            return False
        context = await build_results_context(db, user)

        # Only people who actually used Upsprint this week — skip quiet weeks.
        if not context.get("is_active"):
            logger.info(f"Skipping results email for {user.get('email')} — no activity this week")
            return False

        local_week = _local_iso_week(user)

        # Cheap duplicate pre-check BEFORE the AI call so repeat scheduler ticks
        # in the same hour don't burn an LLM call. The unique-index reserve below
        # remains the race-safe source of truth.
        already = await db.weekly_results_log.find_one(
            {"user_id": user["user_id"], "kind": RESULTS_LOG_KIND, "local_week": local_week},
            {"_id": 1},
        )
        if already:
            logger.info(f"Results email already sent to {user.get('email')} for {local_week}")
            return False

        # AI rhythm insight — strictly best-effort: any failure yields None and
        # the email renders without the block. Never blocks or delays the send
        # path beyond the one bounded model call.
        context["ai_insight"] = await _build_ai_insight(db, user, context)

        if not await _reserve_weekly_results(db, user["user_id"], local_week):
            logger.info(f"Results email already sent to {user.get('email')} for {local_week}")
            return False

        try:
            from emails.service import get_email_service, EmailRecipient
            email_service = get_email_service()
            html = email_service.render_template("weekly_results.html", context)
            subject = (
                f"{context['first_name']}, your Progress this week: "
                f"{context['tasks_executed']} Commitments, {context['sprints_run']} Sprints"
            )
            result = email_service.send_email(
                to=[EmailRecipient(email=user["email"], name=user.get("name"))],
                subject=subject,
                html_content=html,
                tags=["weekly-results-email"],
            )
            # send_email returns {"status": "sent"|"disabled"|"error"} WITHOUT
            # raising on failure. Anything other than "sent" means no email went
            # out, so roll the reservation back to keep the week retryable —
            # otherwise a transient Resend error / missing key would permanently
            # suppress this user's weekly recap.
            status = result.get("status") if isinstance(result, dict) else None
            if status != "sent":
                await db.weekly_results_log.delete_one({
                    "user_id": user["user_id"],
                    "kind": RESULTS_LOG_KIND,
                    "local_week": local_week,
                })
                logger.error(
                    f"Results email NOT sent to {user.get('email')} (status={status}); "
                    f"reservation rolled back for retry"
                )
                return False
            logger.info(f"Results email sent to {user['email']} (status={status})")
            return True
        except Exception as e:
            # Roll back the reservation so a restart in the same hour can retry.
            await db.weekly_results_log.delete_one({
                "user_id": user["user_id"],
                "kind": RESULTS_LOG_KIND,
                "local_week": local_week,
            })
            logger.error(f"Failed to send results email to {user.get('email')}: {e}")
            return False
    finally:
        client.close()


async def send_results_emails_now() -> Dict[str, int]:
    """Send the Results email to ALL eligible users immediately (manual/admin
    trigger). Honors the same quiet-week skip and once-per-week idempotency."""
    db, client = _get_db()
    try:
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},
                ],
                "is_seed_user": {"$ne": True},
                "email": {"$exists": True, "$ne": None},
            },
            {"_id": 0},
        )
        users = await cursor.to_list(2000)
        sent = 0
        for u in users:
            if await send_results_email_to_user(u):
                sent += 1
        return {"eligible": len(users), "sent": sent, "skipped": len(users) - sent}
    finally:
        client.close()

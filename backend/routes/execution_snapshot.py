"""Current-week execution metrics. No lifetime totals or circle-size proxies."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import APIRouter, Request, Query
from db import db
from routes.teams import _get_user

router = APIRouter(prefix="/api/stats", tags=["execution"])


@router.get("/personal-results")
async def personal_results(request: Request, period: str = Query("week", pattern="^(today|week)$")):
    from services.personal_results import personal_results_for
    return await personal_results_for(db, await _get_user(request), period)


def bounds(user, now=None):
    try:
        tz = ZoneInfo(user.get("timezone") or "America/Chicago")
    except (ZoneInfoNotFoundError, TypeError):
        tz = ZoneInfo("America/Chicago")
    current = (now or datetime.now(timezone.utc)).astimezone(tz)
    today = current.replace(hour=0, minute=0, second=0, microsecond=0)
    week = today - timedelta(days=today.weekday())
    return today, week, current


def timestamp_range(start, end, field="completed_at", fallback="created_at"):
    timestamp = {"$convert": {"input": {"$ifNull": [f"${field}", f"${fallback}"]},
                              "to": "date", "onError": None, "onNull": None}}
    return {"$and": [{"$gte": [timestamp, start]}, {"$lt": [timestamp, end]}]}


def weekly_score(sprints_done, sprints_chosen, commitments_done, commitments_total):
    if not sprints_done:
        return None
    sprint_share = min(sprints_done / sprints_chosen, 1) if sprints_chosen else 0
    commitment_share = min(commitments_done / commitments_total, 1) if commitments_total else 0
    return round(50 * sprint_share + 50 * commitment_share)


@router.get("/execution-snapshot")
async def execution_snapshot(request: Request):
    user = await _get_user(request)
    uid = user["user_id"]
    today, week, now = bounds(user)
    end = now + timedelta(microseconds=1)
    sprint_filter = {"user_id": uid, "completed": True,
                     "$expr": timestamp_range(week, end)}
    sprints_done = await db.sprint_logs.count_documents(sprint_filter)
    completed_filter = {"user_id": uid, "$or": [{"completed": True}, {"status": "completed"}],
                        "$expr": timestamp_range(week, end)}
    commitments_done = await db.commitments.count_documents(completed_filter)
    commitments_total = await db.commitments.count_documents({
        "user_id": uid, "$expr": {"$or": [
            timestamp_range(week, end, "created_at", "createdAt"),
            timestamp_range(week, end, "completed_at", "completedAt")]}})
    choices = await db.daily_sprint_choices.find({
        "user_id": uid, "date": {"$gte": week.date().isoformat(), "$lte": today.date().isoformat()}
    }, {"count": 1}).to_list(length=7)
    chosen = sum(max(1, min(6, int(row["count"]))) for row in choices)
    circles = await db.circle_memberships.distinct("circle_id", {"user_id": uid, "status": "active"})
    members = await db.circle_memberships.distinct("user_id", {
        "circle_id": {"$in": circles}, "status": "active"}) if circles else []
    working = await db.sprint_logs.distinct("user_id", {
        "user_id": {"$in": members}, "completed": True,
        "$expr": timestamp_range(today, end)}) if members else []
    return {
        "week_start": week.date().isoformat(), "local_date": today.date().isoformat(),
        "sprints_done": sprints_done, "sprints_chosen": chosen,
        "commitments_done": commitments_done, "commitments_total": commitments_total,
        "members_working_today": len(set(working)),
        "score": weekly_score(sprints_done, chosen, commitments_done, commitments_total),
        "score_basis": "50% of daily Sprint goals reached + 50% of this week's Commitments completed",
    }


def _local_date(value, tz):
    """Local calendar date for a stored timestamp (ISO string or datetime)."""
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(tz).date()


def streak_from_days(days, today):
    """Consecutive local days with a completed Sprint, ending today.

    A day without a Sprint yet doesn't break the streak until it ends, so the
    count starts from yesterday when today has nothing so far."""
    days = set(days)
    cursor = today if today in days else today - timedelta(days=1)
    streak = 0
    while cursor in days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


async def today_progress_for(user, now=None):
    """One source for Today's Progress numbers, in the member's local day.

    The Progress row, the Progress dashboard and the coach note all read
    this, so the streak, Sprint and Commitment counts can't disagree."""
    uid = user["user_id"]
    today, week, current = bounds(user, now)
    tz = today.tzinfo
    end = current + timedelta(microseconds=1)
    since = today - timedelta(days=120)
    logs = await db.sprint_logs.find({
        "user_id": uid, "completed": True,
        "$expr": timestamp_range(since, end)},
        {"_id": 0, "completed_at": 1, "created_at": 1, "date": 1, "duration_minutes": 1},
    ).to_list(length=5000)
    today_date = today.date()
    week_date = week.date()
    days, sprints_today, minutes_today, sprints_week = set(), 0, 0, 0
    for log in logs:
        day = _local_date(log.get("completed_at") or log.get("created_at"), tz)
        if day is None:
            try:
                day = datetime.strptime(str(log.get("date")), "%Y-%m-%d").date()
            except ValueError:
                continue
        days.add(day)
        if day == today_date:
            sprints_today += 1
            minutes_today += int(log.get("duration_minutes") or 0)
        if week_date <= day <= today_date:
            sprints_week += 1
    done = {"user_id": uid, "$or": [{"completed": True}, {"status": "completed"}]}
    commitments_today = await db.commitments.count_documents({**done, "$expr": timestamp_range(today, end)})
    commitments_week = await db.commitments.count_documents({**done, "$expr": timestamp_range(week, end)})
    return {
        "local_date": today_date.isoformat(), "week_start": week_date.isoformat(),
        "sprints_today": sprints_today, "focus_minutes_today": minutes_today,
        "sprints_week": sprints_week,
        "commitments_today": commitments_today, "commitments_week": commitments_week,
        "streak_days": streak_from_days(days, today_date),
        "days_active_week": len({d for d in days if week_date <= d <= today_date}),
    }


@router.get("/today-progress")
async def today_progress(request: Request):
    return await today_progress_for(await _get_user(request))

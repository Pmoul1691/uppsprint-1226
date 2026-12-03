"""Coach tab endpoints.

POST /api/coach/ask, ask-anything coach chat (one bounded model call).
GET  /api/coach/history, recent coach interactions (recommendations + Q&A),
                          newest first, so the Coach tab can show reasoning
                          history.

Interactions live in db.coach_interactions, one doc per exchange:
  {id, user_id, kind: "recommendation"|"question", question?, intention?,
   reason?, first_step?, answer?, created_at}

Honest failure contract: /ask 503s when the model is unavailable, it never
fabricates an answer. Recording history is best-effort and never blocks the
response.
"""

import os
import uuid
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db
from services.rate_limit import check_rate_limit
from services.rhythm_stats import get_user_rhythm_stats
from services.coach_chat import generate_coach_answer, generate_results_narration, CoachChatError
from services.user_time import resolve_capacity_timezone

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/coach", tags=["coach"])

JWT_SECRET = os.environ["JWT_SECRET"]

HISTORY_LIMIT = 30


# Auth (mirrors routes/focus_ai.py::_get_user)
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


async def record_interaction(user_id: str, doc: Dict[str, Any]) -> None:
    """Best-effort history write, never let a logging failure break the answer."""
    try:
        await db.coach_interactions.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
            **doc,
        })
    except Exception as e:
        logger.warning(f"Failed to record coach interaction: {e}")


class AskBody(BaseModel):
    question: str


class ScheduleSprintBody(BaseModel):
    title: str
    description: str | None = None


def _next_sprint_window(user: Dict[str, Any]):
    """Next upcoming personal sprint window: (local_start_dt, duration_min, slot, tz_name).

    Honors the member's day_start_time shift (day-start-relative helpers).
    Shift is applied WITHOUT the 24h modulo so a late day start that pushes
    later sprints past midnight lands them on the correct next calendar date;
    all candidates are compared chronologically and the minimum future start
    wins. The sprint schedule recurs on weekdays (anchored to the day the
    shifted operational day starts on)."""
    from routes.sprint_ics import _parse_hhmm, BASE_DAY_START_MIN, DEFAULT_TZ
    from sprint_windows import SPRINT_WINDOWS
    from datetime import timedelta

    tz_name = user.get("timezone") or DEFAULT_TZ
    try:
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name))
    except Exception:  # noqa: BLE001, bad stored tz must not 500
        tz_name = DEFAULT_TZ
        local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name))
    day_start_min = _parse_hhmm(user.get("day_start_time"), BASE_DAY_START_MIN)
    shift = day_start_min - BASE_DAY_START_MIN

    midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    best = None
    for day_offset in range(-1, 9):  # -1: yesterday's shifted schedule may spill past midnight
        anchor = midnight + timedelta(days=day_offset)
        if anchor.weekday() > 4:
            continue
        for slot in range(1, 7):
            start_raw, end_raw = SPRINT_WINDOWS[slot]
            start_abs = _parse_hhmm(start_raw, 0) + shift
            duration = (_parse_hhmm(end_raw, 0) - _parse_hhmm(start_raw, 0)) % (24 * 60)
            start_dt = anchor + timedelta(minutes=start_abs)
            if start_dt <= local_now:
                continue
            if best is None or start_dt < best[0]:
                best = (start_dt, duration, slot)
    start_dt, duration, slot = best  # 10-day scan always yields a weekday window
    return start_dt, duration, slot, tz_name


@router.post("/schedule-sprint")
async def schedule_sprint(request: Request, body: ScheduleSprintBody):
    """Put an action item on the member's Google Calendar as an appointment
    that coincides with their next scheduled sprint window."""
    from services.sprint_plan_calendar import _access_token, _gcal_request, GCAL_BASE
    from sprint_windows import SPRINT_LABELS
    import httpx

    user = await _get_user(request)
    # External-write endpoint: fixed-window abuse guard (same helper as /ask).
    await check_rate_limit(user["user_id"], "coach-schedule-sprint", 15, 3600)
    title = " ".join((body.title or "").split()).strip()
    if not title:
        raise HTTPException(status_code=422, detail="Nothing to schedule.")

    access = await _access_token(user["user_id"])
    if not access:
        raise HTTPException(
            status_code=409,
            detail="Connect Google Calendar first, then Commitments can be scheduled into your Sprints.",
        )

    start_dt, duration, slot, tz_name = _next_sprint_window(user)
    end_dt = start_dt + timedelta(minutes=duration)
    label = SPRINT_LABELS.get(slot, f"Sprint {slot}")

    # Idempotency: one event per (user, title, window start). A double-click or
    # retry after a slow Google call reuses the reserved row instead of creating
    # a duplicate appointment. Reserve BEFORE the external write; roll the
    # reservation back if Google rejects it so a real retry can succeed.
    dedupe_key = {
        "user_id": user["user_id"],
        "title": title[:200],
        "start": start_dt.isoformat(),
    }
    existing = await db.coach_scheduled_sprints.find_one(dedupe_key, {"_id": 0})
    if existing and existing.get("event_id"):
        return {
            "scheduled": True, "start": start_dt.isoformat(),
            "duration_minutes": duration, "slot": slot, "label": label,
            "event_id": existing["event_id"], "duplicate": True,
        }
    await db.coach_scheduled_sprints.update_one(
        dedupe_key,
        {"$setOnInsert": {**dedupe_key, "created_at": datetime.now(timezone.utc).isoformat()}},
        upsert=True,
    )
    desc = (body.description or "").strip()
    event_body = {
        "summary": f"UpSprint.io Sprint: {title[:200]}",
        "description": (desc + "\n\n" if desc else "") + "via UpSprint.io Coach",
        "start": {"dateTime": start_dt.isoformat(), "timeZone": tz_name},
        "end": {"dateTime": end_dt.isoformat(), "timeZone": tz_name},
        "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": 10}]},
    }
    async with httpx.AsyncClient(timeout=15) as client:
        resp, access = await _gcal_request(client, "POST", GCAL_BASE, user["user_id"], access, event_body)
    if resp.status_code >= 400:
        logger.info(f"coach schedule-sprint gcal insert failed {resp.status_code}: {resp.text[:200]}")
        # Roll back the reservation so a genuine retry isn't permanently suppressed.
        try:
            await db.coach_scheduled_sprints.delete_one({**dedupe_key, "event_id": None})
        except Exception:  # noqa: BLE001
            pass
        raise HTTPException(status_code=502, detail="Google Calendar didn't accept the event. Try again in a moment.")
    event_id = resp.json().get("id")
    try:
        await db.coach_scheduled_sprints.update_one(dedupe_key, {"$set": {"event_id": event_id}})
    except Exception:  # noqa: BLE001, dedupe bookkeeping must not fail the success path
        pass
    return {
        "scheduled": True,
        "start": start_dt.isoformat(),
        "duration_minutes": duration,
        "slot": slot,
        "label": label,
        "event_id": resp.json().get("id"),
    }


@router.post("/ask")
async def ask(request: Request, body: AskBody):
    user = await _get_user(request)
    # Paid-model endpoint: per-user fixed-window cost guard (opt-in per route).
    await check_rate_limit(user["user_id"], "coach-ask", 20, 3600)

    question = " ".join((body.question or "").split()).strip()
    if not question:
        raise HTTPException(status_code=422, detail="Ask a question first.")

    commitments = await db.commitments.find(
        {"user_id": user["user_id"], "completed": {"$ne": True}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(60)

    try:
        rhythm = await get_user_rhythm_stats(db, user)
    except Exception as e:
        logger.warning(f"Rhythm stats failed for coach ask (continuing without): {e}")
        rhythm = {}

    tz_name, _tz_src = resolve_capacity_timezone(user)
    if tz_name:
        local_now_str = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name)).strftime("%A %I:%M %p")
    else:
        local_now_str = "not set"

    try:
        result = await generate_coach_answer(
            question=question,
            commitments=commitments,
            rhythm=rhythm,
            local_now_str=local_now_str,
        )
    except CoachChatError as e:
        logger.warning(f"Coach ask unavailable for {user.get('email')}: {e}")
        raise HTTPException(status_code=503, detail="Your coach is unavailable right now. Try again in a moment.")

    entry = {
        "kind": "question",
        "question": question[:500],
        "answer": result["answer"],
        "first_step": result.get("first_step"),
    }
    await record_interaction(user["user_id"], entry)
    return {"answer": result["answer"], "first_step": result.get("first_step")}


@router.get("/results-narration")
async def results_narration(request: Request, scope: str | None = None):
    """Weekly coach paragraph for the Results scoreboard.

    Cached per user per ISO week in db.coach_narrations, one model call a
    week, every later load is a cache hit. Honest failure: 503 when the model
    is unavailable and there is no cached paragraph (the UI degrades quietly).

    ``scope=today`` (one-screen Today) dates the note to the member's local
    day and narrates the same numbers the Progress cards show.
    """
    user = await _get_user(request)
    user_id = user["user_id"]
    if scope == "today":
        return await _today_narration(user)

    now = datetime.now(timezone.utc)
    iso = now.isocalendar()
    week_key = f"{iso[0]}-W{iso[1]:02d}"

    cached = await db.coach_narrations.find_one(
        {"user_id": user_id, "week_key": week_key}, {"_id": 0}
    )
    if cached and cached.get("narration"):
        return {"narration": cached["narration"], "week_key": week_key, "cached": True}

    # Paid-model endpoint: fixed-window cost guard (only reached on cache miss).
    await check_rate_limit(user_id, "results-narration", 6, 3600)

    # Weekly numbers from the authoritative source: db.sprint_logs completed:True.
    week_start = (now - timedelta(days=7)).strftime("%Y-%m-%d")
    logs = await db.sprint_logs.find(
        {"user_id": user_id, "date": {"$gte": week_start}, "completed": True},
        {"_id": 0, "date": 1, "duration_minutes": 1},
    ).to_list(500)
    week_sprints = len(logs)
    week_minutes = sum(int(l.get("duration_minutes") or 0) for l in logs)
    days_active = len({l.get("date") for l in logs if l.get("date")})

    lifetime_sprints = await db.sprint_logs.count_documents({"user_id": user_id, "completed": True})
    commitments_done = await db.commitments.count_documents({
        "user_id": user_id,
        "$or": [{"completed": True}, {"status": "completed"}],
    })

    stats = {
        "this_week": {
            "sprints_completed": week_sprints,
            "focus_minutes": week_minutes,
            "days_active": days_active,
        },
        "lifetime": {
            "sprints_completed": lifetime_sprints,
            "commitments_completed": commitments_done,
            "current_streak_days": user.get("current_streak", user.get("current_streak_days", 0)) or 0,
        },
        "member_name": (user.get("name") or "").split(" ")[0] or None,
    }

    tz_name, _tz_src = resolve_capacity_timezone(user)
    if tz_name:
        local_now_str = now.astimezone(ZoneInfo(tz_name)).strftime("%A %I:%M %p")
    else:
        local_now_str = "not set"

    try:
        narration = await generate_results_narration(stats=stats, local_now_str=local_now_str)
    except CoachChatError as e:
        logger.warning(f"Results narration unavailable for {user.get('email')}: {e}")
        raise HTTPException(status_code=503, detail="Your coach's weekly note is unavailable right now.")

    try:
        await db.coach_narrations.update_one(
            {"user_id": user_id, "week_key": week_key},
            {"$set": {
                "narration": narration,
                "created_at": now.isoformat(),
            }},
            upsert=True,
        )
    except Exception as e:
        logger.warning(f"Failed to cache results narration: {e}")

    return {"narration": narration, "week_key": week_key, "cached": False}


async def _today_narration(user):
    from routes.execution_snapshot import today_progress_for
    user_id = user["user_id"]
    progress = await today_progress_for(user)
    # The key carries the numbers, so a new Sprint or Commitment today gets a
    # fresh note instead of an older one that no longer matches the cards.
    key = "day-{local_date}-{sprints_today}-{commitments_today}-{commitments_week}-{streak_days}".format(**progress)
    cached = await db.coach_narrations.find_one({"user_id": user_id, "week_key": key}, {"_id": 0})
    if cached and cached.get("narration"):
        return {"narration": cached["narration"], "local_date": progress["local_date"], "progress": progress, "cached": True}
    await check_rate_limit(user_id, "results-narration", 6, 3600)
    stats = {
        "today": {
            "date": progress["local_date"],
            "sprints_completed": progress["sprints_today"],
            "focus_minutes": progress["focus_minutes_today"],
            "commitments_completed": progress["commitments_today"],
        },
        "this_week": {
            "sprints_completed": progress["sprints_week"],
            "commitments_completed": progress["commitments_week"],
            "days_active": progress["days_active_week"],
        },
        "current_streak_days": progress["streak_days"],
        "member_name": (user.get("name") or "").split(" ")[0] or None,
    }
    tz_name, _tz_src = resolve_capacity_timezone(user)
    now = datetime.now(timezone.utc)
    local_now_str = now.astimezone(ZoneInfo(tz_name)).strftime("%A %I:%M %p") if tz_name else "not set"
    try:
        narration = await generate_results_narration(stats=stats, local_now_str=local_now_str)
    except CoachChatError as e:
        logger.warning(f"Today narration unavailable: {e}")
        raise HTTPException(status_code=503, detail="Your coach's note is unavailable right now.")
    try:
        await db.coach_narrations.update_one(
            {"user_id": user_id, "week_key": key},
            {"$set": {"narration": narration, "created_at": now.isoformat()}}, upsert=True)
    except Exception as e:
        logger.warning(f"Failed to cache today narration: {e}")
    return {"narration": narration, "local_date": progress["local_date"], "progress": progress, "cached": False}


@router.get("/history")
async def history(request: Request):
    user = await _get_user(request)
    items = await db.coach_interactions.find(
        {"user_id": user["user_id"]},
        {"_id": 0},
    ).sort("created_at", -1).to_list(HISTORY_LIMIT)
    # Harden per-doc: one bad legacy row must never 500 the whole list.
    safe = []
    for it in items:
        try:
            safe.append({
                "id": str(it.get("id") or ""),
                "kind": str(it.get("kind") or "question"),
                "question": it.get("question"),
                "intention": it.get("intention"),
                "reason": it.get("reason"),
                "answer": it.get("answer"),
                "first_step": it.get("first_step"),
                "created_at": it.get("created_at"),
            })
        except Exception as e:
            logger.warning(f"Skipping malformed coach interaction: {type(e).__name__}")
    return {"items": safe}

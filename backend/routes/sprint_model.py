"""Canonical rhythm and per-member, timezone-local daily Sprint choices."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from db import db
from routes.teams import _get_user
from sprint_windows import SPRINT_MODEL, SPRINT_WINDOWS

router = APIRouter(prefix="/api/sprints", tags=["sprint-model"])


def local_day(user):
    try:
        tz = ZoneInfo(user.get("timezone") or "America/Chicago")
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("America/Chicago")
    return datetime.now(timezone.utc).astimezone(tz).date()


@router.get("/model")
async def sprint_model():
    return {**SPRINT_MODEL, "windows": SPRINT_WINDOWS}


class DailyChoice(BaseModel):
    count: int = Field(ge=1, le=SPRINT_MODEL["max_daily_sprints"], strict=True)


@router.get("/daily-choice")
async def daily_choice(request: Request):
    user = await _get_user(request)
    day = local_day(user)
    doc = await db.daily_sprint_choices.find_one({"_id": f"{user['user_id']}:{day}"})
    yesterday = await db.daily_sprint_choices.find_one(
        {"_id": f"{user['user_id']}:{day - timedelta(days=1)}"})
    count = (doc or yesterday or {}).get("count", SPRINT_MODEL["default_daily_sprints"])
    return {"date": str(day), "count": count, "chosen": bool(doc),
            "focus_minutes_goal": count * SPRINT_MODEL["focus_minutes"]}


@router.put("/daily-choice")
async def save_daily_choice(body: DailyChoice, request: Request):
    user = await _get_user(request)
    day = local_day(user)
    await db.daily_sprint_choices.update_one(
        {"_id": f"{user['user_id']}:{day}"},
        {"$set": {"user_id": user["user_id"], "date": str(day), "count": body.count,
                  "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"date": str(day), "count": body.count, "chosen": True,
            "focus_minutes_goal": body.count * SPRINT_MODEL["focus_minutes"]}

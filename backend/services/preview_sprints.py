"""Short rehearsal Sprints are local-preview only, checked on every request."""
import os
from pathlib import Path
from datetime import timedelta
from fastapi import HTTPException
from db import db

BUILD_DIR = Path(__file__).resolve().parents[2] / "frontend" / "build"


def available():
    return not os.environ.get("REPLIT_DEPLOYMENT") and not BUILD_DIR.is_dir()


async def settings():
    if not available():
        return {"available": False, "enabled": False, "focus_minutes": 75}
    doc = await db.preview_settings.find_one({"_id": "short-sprints"})
    enabled = bool(doc and doc.get("enabled"))
    return {"available": True, "enabled": enabled, "focus_minutes": 5 if enabled else 75}


async def focus_minutes():
    return (await settings())["focus_minutes"]


def guard_room(room):
    if room.get("preview_test") and not available():
        raise HTTPException(404, "Room not found")


async def room(scope, now, config):
    """One shared rehearsal window per scope, never a separate clock per user."""
    from services.sprint_days import key
    rid = "preview_" + key(scope)
    old = await db.scheduled_rooms.find_one({"id": rid})
    if old and old.get("instant_expires_at", "") > now.isoformat():
        return old
    # A single atomic update lets simultaneous participants share the window.
    start = now.replace(second=0, microsecond=0)
    doc = {
        "id": rid, "name": "Preview test Room · 5-minute focus",
        "owner_user_id": config.get("host_user_id"), "preview_test": True,
        "description": "Preview only. 5 minutes of focus, 15 minutes of recovery.",
        "privacy": "community", "community_scope": scope, "community_schedule": True,
        "status": "active", "timed": True, "instant": True, "invitees": [],
        "instant_created_at": start.isoformat(),
        "session_start_utc": start.isoformat(),
        "instant_expires_at": (start + timedelta(minutes=20)).isoformat(),
        "recurrence": {"kind": "once", "timezone": "UTC",
            "start_local_time": start.strftime("%H:%M"), "first_date": start.date().isoformat(),
            "duration_minutes": 20},
    }
    await db.scheduled_rooms.update_one({"id": rid}, {"$setOnInsert": {"id": rid}}, upsert=True)
    await db.scheduled_rooms.update_one(
        {"id": rid, "$or": [{"instant_expires_at": {"$lte": now.isoformat()}},
                            {"instant_expires_at": {"$exists": False}}]},
        {"$set": doc})
    return await db.scheduled_rooms.find_one({"id": rid})

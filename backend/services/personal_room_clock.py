"""A member's Room clock is independent of the shared Room schedule."""
from datetime import timedelta
from db import db
from services import sprint_days as days
from services.preview_sprints import focus_minutes


async def start_or_restore(user, room_id):
    from services.room_rituals import room_access
    # A URL alone is not permission. Require successful Room admission and ACL.
    await room_access(user, room_id)
    now = days.utcnow()
    key = days.key(user["user_id"], room_id)
    minutes = await focus_minutes()
    clock = {
        "_id": key, "user_id": user["user_id"], "room_id": room_id,
        "started_at": now.isoformat(),
        "focus_ends_at": (now + timedelta(minutes=minutes)).isoformat(),
        "ends_at": (now + timedelta(minutes=minutes + 15)).isoformat(),
        "focus_minutes": minutes,
    }
    await db.personal_room_clocks.update_one(
        {"_id": key}, {"$setOnInsert": clock}, upsert=True)
    # Concurrent joins converge on one deadline. Refreshing during focus or
    # recovery never restarts it; joining after the full cycle starts a new one.
    await db.personal_room_clocks.update_one(
        {"_id": key, "ends_at": {"$lte": now.isoformat()}},
        {"$set": {k: v for k, v in clock.items() if k != "_id"}})
    saved = await db.personal_room_clocks.find_one({"_id": key})
    # Align existing daily Sprint check-ins with the clock started on admission.
    await db.sprint_day_sessions.update_many({
        "user_id": user["user_id"], "room_id": room_id, "result": None,
        "mode": {"$in": ["room", "community"]},
        # A Room added mid-Sprint inherits the already-running solo timer.
        # Concurrent admission must not replace that deadline with a fresh 75.
        "solo_timer_owned": {"$ne": True},
    }, {"$set": {k: saved[k] for k in ("focus_ends_at", "ends_at", "started_at")}})
    return {k: v for k, v in saved.items() if k != "_id"}

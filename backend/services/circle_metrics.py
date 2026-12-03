"""Explicitly scoped room execution and day-seven return measures."""
from datetime import timedelta
from db import db
from services.circle_layer import now, stamp


async def metrics():
    current = now()
    start = (current - timedelta(days=current.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    active = await db.sprint_logs.distinct("user_id", {
        "completed": True, "date": {"$gte": start.date().isoformat(), "$lte": current.date().isoformat()}})
    room_sprints = await db.sprint_day_sessions.count_documents({
        "mode": {"$in": ["room", "community"]}, "joined_at": {"$ne": None},
        "result": {"$in": ["done", "not_done"]}, "recorded_at": {"$gte": start.isoformat()}})
    cohorts = {"circle": {"eligible": 0, "returned": 0}, "solo": {"eligible": 0, "returned": 0}}
    users = await db.users.find({}, {"user_id": 1, "created_at": 1}).to_list(100000)
    for user in users:
        created = stamp(user.get("created_at"))
        if not created or created > current - timedelta(days=8):
            continue
        exposure = await db.circle_exposures.find_one({"user_id": user["user_id"]})
        joined = stamp((exposure or {}).get("first_joined_at"))
        cohort = cohorts["circle" if joined and joined < created + timedelta(days=7) else "solo"]
        cohort["eligible"] += 1
        returned = await db.sprint_day_sessions.find_one({
            "user_id": user["user_id"], "started_at": {
                "$gte": (created + timedelta(days=7)).isoformat(),
                "$lt": (created + timedelta(days=8)).isoformat()},
            "$or": [{"mode": "solo"}, {"joined_at": {"$ne": None}}]})
        if returned:
            cohort["returned"] += 1
    for item in cohorts.values():
        item["rate"] = round(item["returned"] / item["eligible"] * 100, 1) if item["eligible"] else None
    return {"week": {"start": start.isoformat(), "end": current.isoformat()},
        "active_members": len(active), "room_sprints": room_sprints,
        "room_sprints_per_active_member": round(room_sprints / len(active), 2) if active else None,
        "day7": cohorts, "definitions": [
            "Week to date, Monday 00:00 UTC. Active means at least one saved completed Sprint.",
            "Room Sprints count saved room results with confirmed joining, not reservations.",
            "Day-7 return means starting a Sprint 168 to 192 hours after signup.",
            "Circle comparison uses first Circle exposure before day 7; later joins stay in the solo comparison.",
            "Room-linked results and return tracking begin with the Sprint ledger; older unlinked activity is not backfilled.",
            "These are observational cohorts, not evidence that Circle membership caused a return."]}

"""Read-only reporting for the existing brokerage program workspace."""
from datetime import date as civil_date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException


def _ends_after(value, now_utc):
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str) and value:
        try:
            moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return False
    else:
        return False
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment > now_utc


async def execution_summary(database, org, user, membership, date=None):
    tz = ZoneInfo(org.get("timezone") or "America/Chicago")
    try:
        day = civil_date.fromisoformat(date) if date else datetime.now(tz).date()
    except ValueError:
        raise HTTPException(422, "Use a date in YYYY-MM-DD format")
    start = datetime.combine(day, time.min, tzinfo=tz).astimezone(timezone.utc)
    end = datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz).astimezone(timezone.utc)
    week_start = day - timedelta(days=day.weekday())
    week = datetime.combine(week_start, time.min, tzinfo=tz).astimezone(timezone.utc)
    # One membership boundary for daily rows, weekly counts and names alike.
    query = {"organization_id": org["organization_id"], "status": "active", "role": "member"}
    if membership["role"] == "mentor":
        assignments = await database.partner_assignments.find(
            {"organization_id": org["organization_id"], "mentor_id": user["user_id"], "status": "active"},
            {"member_id": 1}).to_list(length=500)
        query["user_id"] = {"$in": [a["member_id"] for a in assignments]}
    members = await database.partner_memberships.find(query, {"user_id": 1}).to_list(length=500)
    ids = [m["user_id"] for m in members]
    people = await database.users.find({"user_id": {"$in": ids}},
        {"_id": 0, "user_id": 1, "name": 1}).sort("name", 1).to_list(length=500)
    # Open Commitments remain actionable; completed ones belong to the selected day.
    commitments = await database.commitments.find(
        {"user_id": {"$in": ids}, "$or": [
            {"completed": {"$ne": True}},
            {"completed_at": {"$gte": start.isoformat(), "$lt": end.isoformat()}},
        ]}, {"_id": 0, "id": 1, "title": 1, "completed": 1, "user_id": 1}
    ).to_list(length=10000)
    grouped = {uid: [] for uid in ids}
    for row in commitments:
        grouped[row["user_id"]].append({k: row.get(k) for k in ("id", "title", "completed")})
    completed = await database.commitments.aggregate([
        {"$match": {"user_id": {"$in": ids}, "completed": True,
                    "completed_at": {"$gte": week.isoformat(), "$lt": end.isoformat()}}},
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
    ]).to_list(length=500)
    # Sprint logs store ISO timestamps; normalize legacy Date values as well.
    sprints = await database.sprint_logs.aggregate([
        {"$match": {"user_id": {"$in": ids}, "completed": True}},
        {"$set": {"_time": {"$convert": {"input": {"$ifNull": ["$completed_at", "$created_at"]},
                                        "to": "date", "onError": None, "onNull": None}}}},
        {"$match": {"_time": {"$gte": week, "$lt": end}}},
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
    ]).to_list(length=500)
    # Who is in a Sprint right now (Team today panel). Same rule as the Circle
    # board: an unfinished day session whose focus window hasn't ended.
    now_utc = datetime.now(timezone.utc)
    live_rows = await database.sprint_day_sessions.find(
        {"user_id": {"$in": ids}, "result": {"$in": [None, ""]},
         "started_at": {"$gte": (now_utc - timedelta(days=1)).isoformat()}},
        {"_id": 0, "user_id": 1, "ends_at": 1, "mode": 1, "joined_at": 1}).to_list(length=2000)
    sprinting = {row["user_id"] for row in live_rows
                 if _ends_after(row.get("ends_at"), now_utc) and (row.get("mode") == "solo" or row.get("joined_at"))}
    counts = {row["_id"]: row["count"] for row in completed}
    sprint_counts = {row["_id"]: row["count"] for row in sprints}
    return {"date": day.isoformat(), "week_start": week_start.isoformat(),
            "agents": [{**p, "commitments": grouped.get(p["user_id"], []),
                        "sprinting_now": p["user_id"] in sprinting,
                        "week": {"completed_sprints": sprint_counts.get(p["user_id"], 0),
                                 "completed_commitments": counts.get(p["user_id"], 0)}}
                       for p in people]}

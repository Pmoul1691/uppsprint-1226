"""Daily Sprint ledger and fixed community occurrences.

Identifiers are deterministic so retries never duplicate a plan, room, or action.
Room membership is checked independently of knowing a URL or session identifier.
"""
import hashlib
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from db import db

CENTRAL = ZoneInfo("America/Chicago")
DEFAULT_TIMES = ["08:00", "09:30", "11:00", "13:00", "14:30"]


def utcnow():
    return datetime.now(timezone.utc)


def key(*parts):
    return hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:32]


def user_day(user, now=None):
    try:
        tz = ZoneInfo(user.get("timezone") or "America/Chicago")
    except (ValueError, KeyError):
        tz = CENTRAL
    return (now or utcnow()).astimezone(tz).date().isoformat()


async def scope_access(user, scope, *, manage=False, platform=False):
    if scope == "public":
        if manage and not platform:
            raise HTTPException(403, "Only platform administrators can edit the Room schedule")
        return
    org = await db.partner_organizations.find_one({
        "organization_id": scope, "status": "active",
    })
    if scope == "oneday" or (org and org.get("slug") == "oneday"):
        from services.oneday_membership import resolve_oneday_membership
        membership = await resolve_oneday_membership(user)
        if not membership and not platform:
            raise HTTPException(403, "This schedule is for OneDay members")
        if manage and not platform and (membership or {}).get("role") != "admin":
            raise HTTPException(403, "Only OneDay administrators can edit this schedule")
        return
    if not org:
        raise HTTPException(404, "Organization not found")
    member = await db.partner_memberships.find_one({
        "organization_id": scope, "user_id": user["user_id"], "status": "active",
    })
    if not member and not platform:
        raise HTTPException(403, "This schedule is for organization members")
    if manage and not platform and (member or {}).get("role") not in ("admin", "administrator"):
        raise HTTPException(403, "Only organization administrators can edit this schedule")


async def schedule(scope):
    doc = await db.community_sprint_schedules.find_one({"_id": scope})
    if doc:
        return doc
    # No fabricated owner account. Resolve Pete's real platform-owner account.
    import os
    owner_emails = ["peter@upsprint.io", "peter@1691inc.com"]
    owner_emails += [e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()]
    host = None
    for email in owner_emails:
        host = await db.users.find_one({"email": email}, {"user_id": 1, "name": 1})
        if host:
            break
    return {"scope": scope, "times": DEFAULT_TIMES, "timezone": "America/Chicago",
            "host_user_id": (host or {}).get("user_id"),
            "host_name": (host or {}).get("name") or "Pete Moulton"}


def next_window(times, now=None):
    """Next start, or a start in the last five minutes. Never join mid-focus."""
    now = now or utcnow()
    day = now.astimezone(CENTRAL).date()
    for offset in range(9):
        current = day + timedelta(days=offset)
        if current.weekday() >= 5:
            continue
        for clock in sorted(times):
            hour, minute = map(int, clock.split(":"))
            start = datetime(current.year, current.month, current.day, hour, minute,
                             tzinfo=CENTRAL).astimezone(timezone.utc)
            if start >= now - timedelta(minutes=5):
                return start
    return None


async def next_room(scope, now=None):
    from services import preview_sprints
    if (await preview_sprints.settings())["enabled"]:
        current = now or utcnow()
        doc = await preview_sprints.room(scope, current, await schedule(scope))
        start = datetime.fromisoformat(doc["instant_created_at"])
        attendance = await db.scheduled_room_sessions.find_one(
            {"room_id": doc["id"], "session_start": start.isoformat()})
        return {"id": doc["id"], "name": doc["name"], "scope": scope,
            "join_path": f"/join/{doc['id']}", "start_at": start.isoformat(),
            "focus_ends_at": (start + timedelta(minutes=5)).isoformat(),
            "ends_at": doc["instant_expires_at"],
            "joined_count": len(set((attendance or {}).get("identities") or []))}
    config = await schedule(scope)
    start = next_window(config["times"], now)
    if start is None:
        return None
    clock = start.astimezone(CENTRAL).strftime("%H:%M")
    room_id = "community_" + key(scope, clock)
    # Materialize the whole recurring schedule, not just whichever slot a
    # visitor happened to request first. No email or calendar fan-out here.
    for configured_clock in config["times"]:
        rid = "community_" + key(scope, configured_clock)
        await db.scheduled_rooms.update_one({"id": rid}, {"$set": {
            "id": rid, "name": "Sprint Room",
            "owner_user_id": config.get("host_user_id") if configured_clock == config["times"][0] else None,
            "description": "75 minutes of focus. 15 minutes of recovery.",
            "privacy": "community", "community_scope": scope, "community_schedule": True,
            "status": "active", "timed": True, "instant": False, "invitees": [],
            "recurrence": {"kind": "daily", "days_of_week": [0, 1, 2, 3, 4],
                "timezone": "America/Chicago", "start_local_time": configured_clock,
                "duration_minutes": 90, "first_date": "2026-01-01", "end_date": "2099-12-31"},
        }}, upsert=True)
    host_id = config.get("host_user_id") if clock == config["times"][0] else None
    room = {
        "id": room_id, "name": "Sprint Room",
        "owner_user_id": host_id, "description": "75 minutes of focus. 15 minutes of recovery.",
        "privacy": "community", "community_scope": scope, "community_schedule": True,
        "status": "active", "timed": True, "instant": False, "invitees": [],
        "recurrence": {"kind": "daily", "days_of_week": [0, 1, 2, 3, 4],
                       "timezone": "America/Chicago", "start_local_time": clock,
                       "duration_minutes": 90, "first_date": "2026-01-01",
                       "end_date": "2099-12-31"},
    }
    # Reuse the actual scheduled-room join and LiveKit path.
    await db.scheduled_rooms.update_one({"id": room_id}, {"$set": room}, upsert=True)
    attendance = await db.scheduled_room_sessions.find_one({
        "room_id": room_id, "session_start": start.isoformat(),
    }, {"identities": 1})
    joined = len(set((attendance or {}).get("identities") or []))
    return {"id": room_id, "name": room["name"], "scope": scope,
            "join_path": f"/join/{room_id}", "start_at": start.isoformat(),
            "focus_ends_at": (start + timedelta(minutes=75)).isoformat(),
            "ends_at": (start + timedelta(minutes=90)).isoformat(),
            "joined_count": joined,
            "host_name": config.get("host_name") if host_id else None}


def public_session(doc):
    return {k: v for k, v in doc.items() if not k.startswith("_")}


async def daily_state(user, scope, platform=False, include_room=True):
    from services.preview_sprints import settings
    date = user_day(user)
    choice = await db.daily_sprint_choices.find_one({"_id": f"{user['user_id']}:{date}"})
    rows = await db.sprint_day_sessions.find(
        {"user_id": user["user_id"], "date": date}, {"_id": 0},
    ).sort("ordinal", 1).to_list(6)
    return {"date": date, "count": (choice or {}).get("count", 2),
            "chosen": bool(choice), "sessions": rows,
            "completed_count": sum(r.get("result") in ("done", "not_done", "skipped") for r in rows),
            "next_room": await next_room(scope) if include_room else None, "is_admin": platform,
            "preview": await settings()}


async def ensure_action(user, session, supplied_id=None):
    if supplied_id:
        doc = await db.commitments.find_one({
            "id": supplied_id, "user_id": user["user_id"], "completed": {"$ne": True},
        })
        if not doc:
            raise HTTPException(404, "Choose one of your open Commitments")
        return doc["id"]
    cid = "sprint_action_" + session["id"]
    created = await db.commitments.update_one({"_id": cid}, {"$setOnInsert": {
        "id": cid, "user_id": user["user_id"], "title": session["intention"],
        "completed": False, "priority": "Med", "sprint": session["ordinal"],
        "sprint_day_session_id": session["id"], "source": "sprint",
        "created_at": utcnow().isoformat(),
    }}, upsert=True)
    if created.upserted_id:
        from services.google_tasks_sync import schedule_push_change
        schedule_push_change(user["user_id"], cid, "create", user=user)
    return cid


# A solo timer that is open in any tab reports its clock every 15 seconds.
SOLO_IDLE_SECONDS = 90


async def unresolved_to_close(user, operation_id):
    """Earlier unresolved Sprints today that nothing is still running. Live
    ones stay open, so start_session still refuses to stack Sprints."""
    now = utcnow()
    date = user_day(user, now)
    own = key(user["user_id"], date, operation_id)
    rows = await db.sprint_day_sessions.find({
        "user_id": user["user_id"], "date": date, "result": None, "_id": {"$ne": own},
    }).to_list(6)
    closable = []
    for s in rows:
        focus_over = now >= datetime.fromisoformat(s["focus_ends_at"])
        if s.get("mode") == "solo" or s.get("solo_timer_owned"):
            heard = s.get("solo_clock_updated_at") or s.get("created_at") or s["started_at"]
            idle = (now - datetime.fromisoformat(heard)).total_seconds() > SOLO_IDLE_SECONDS
            if s.get("focus_completed_at") or focus_over or idle:
                closable.append(s)
        elif focus_over or s.get("focus_completed_at"):
            closable.append(s)
    return closable


async def start_session(user, body):
    from services.preview_sprints import focus_minutes
    now = utcnow()
    date = user_day(user, now)
    session_id = key(user["user_id"], date, body.operation_id)
    existing = await db.sprint_day_sessions.find_one({"_id": session_id})
    if existing:
        return public_session(existing)
    # Reserve one ordinal per user-local day. All scopes share the daily plan.
    previous = await db.sprint_day_sessions.find({
        "user_id": user["user_id"], "date": date,
    }).sort("ordinal", 1).to_list(6)
    if any(not s.get("result") for s in previous):
        raise HTTPException(409, "Your last Sprint is still running in another tab or device. Finish it there, or try again in a minute if you closed it.")
    ordinal = len(previous) + 1
    if ordinal > body.count:
        raise HTTPException(409, "You have finished your planned Sprints for today")
    room = await next_room(body.scope, now) if body.mode == "community" else None
    if body.mode == "community" and not room:
        raise HTTPException(503, "No Room is scheduled. Try Sprint solo.")
    start = datetime.fromisoformat(room["start_at"]) if room else now
    focus = int((datetime.fromisoformat(room["focus_ends_at"]) - start).total_seconds() // 60) if room else (getattr(body, "focus_minutes", None) or await focus_minutes())
    session = {
        "_id": session_id, "id": session_id, "user_id": user["user_id"],
        "name": user.get("name") or "Member", "date": date, "ordinal": ordinal,
        "intention": body.intention.strip(), "mode": body.mode, "scope": body.scope,
        "room_id": room["id"] if room else None, "room": room,
        "occurrence_start": start.isoformat() if room else None,
        "status": "scheduled" if start > now else "active", "result": None,
        "started_at": start.isoformat(),
        "focus_duration_min": focus,
        "focus_ends_at": room["focus_ends_at"] if room else (start + timedelta(minutes=focus)).isoformat(),
        "ends_at": room["ends_at"] if room else (start + timedelta(minutes=focus + 15)).isoformat(),
        "created_at": now.isoformat(), "commitment_id": body.commitment_id,
    }
    # Validate before reserving. Deterministic commitment ID makes recovery safe.
    if body.commitment_id:
        await ensure_action(user, session, body.commitment_id)
    slot = key(user["user_id"], date, ordinal)
    reserved = await db.sprint_day_slots.find_one_and_update(
        {"_id": slot}, {"$setOnInsert": {"session_id": session_id}}, upsert=True,
        return_document=True)
    if reserved["session_id"] != session_id:
        raise HTTPException(409, "A Sprint was already started. Refresh Today to continue.")
    session["commitment_id"] = await ensure_action(user, session, body.commitment_id)
    try:
        await db.sprint_day_sessions.insert_one(session)
    except DuplicateKeyError:
        session = await db.sprint_day_sessions.find_one({"_id": session_id})
    await db.daily_sprint_choices.update_one({"_id": f"{user['user_id']}:{date}"},
        {"$set": {"user_id": user["user_id"], "date": date, "count": body.count,
                  "updated_at": now}}, upsert=True)
    return public_session(session)


async def authorize_community_room(room, user):
    """Shared by metadata and token endpoints; never trust a room URL as access."""
    if not room.get("community_schedule"):
        return
    if not user:
        raise HTTPException(401, "Sign in to join this Sprint")
    await scope_access(user, room["community_scope"])
    config = await schedule(room["community_scope"])
    if room["recurrence"]["start_local_time"] not in config["times"]:
        raise HTTPException(410, "This Sprint is no longer on the schedule")

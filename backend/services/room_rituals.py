"""Restore rituals from authorized, bounded room participation, never a browser key."""
import hashlib
import secrets
from datetime import timedelta
from fastapi import HTTPException
from db import db
from services import sprint_days as days
from services.circle_layer import stamp, now, post_start


async def guest_capability(room_id, identity, name, ends_at):
    token = secrets.token_urlsafe(32)
    await db.room_ritual_capabilities.insert_one({
        "_id": hashlib.sha256(token.encode()).hexdigest(), "room_id": room_id,
        "user_id": identity, "name": name, "expires_at": ends_at + timedelta(minutes=30)})
    return token


async def actor(request):
    from routes.teams import _get_user
    try:
        return await _get_user(request)
    except HTTPException as exc:
        if exc.status_code != 401:
            raise
    token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    cap = await db.room_ritual_capabilities.find_one({
        "_id": hashlib.sha256(token.encode()).hexdigest(), "expires_at": {"$gt": now()}})
    if not cap:
        raise HTTPException(401, "Sign in or rejoin the Room.")
    return {"user_id": cap["user_id"], "name": cap["name"], "is_guest": True,
            "ritual_room_id": cap["room_id"]}


async def room_access(user, room_id):
    """All room families use actual token-issuance participation plus current ACL."""
    if user.get("is_guest") and user.get("ritual_room_id") != room_id:
        raise HTTPException(403, "Rejoin this Room to take part.")
    room = await db.scheduled_rooms.find_one({
        "id": room_id, "active": {"$ne": False}, "status": {"$nin": ["ended", "archived", "cancelled"]}})
    if room:
        if room.get("organization_id"):
            from services.brokerage_programs import authorize_organization_room
            await authorize_organization_room(db, room, user)
        from services.preview_sprints import guard_room
        guard_room(room)
        from routes.scheduled_rooms import resolve_session_window
        if room.get("community_schedule"):
            await days.authorize_community_room(room, user)
        try:
            window = resolve_session_window(room)
        except (ValueError, KeyError, TypeError):
            raise HTTPException(410, "This Room's session time is unavailable.")
        if not window:
            raise HTTPException(410, "This Room has ended.")
        start, end = window
        if end + timedelta(minutes=15) < now():
            raise HTTPException(410, "This Room has ended.")
        if user.get("is_guest"):
            return start, end, "public"
        proof = await db.scheduled_room_sessions.find_one({
            "room_id": room_id, "session_start": start.isoformat(),
            "identities": user["user_id"]})
        if not proof:
            raise HTTPException(403, "Join the Room before posting your intention.")
        if room.get("privacy") == "private" and user["user_id"] != room.get("owner_user_id"):
            allowed_emails = {(i.get("email") or "").lower() for i in room.get("invitees", [])}
            if allowed_emails and (user.get("email") or "").lower() not in allowed_emails:
                raise HTTPException(403, "Your invitation is no longer active.")
        return start, end, room.get("community_scope") or "public"
    live = await db.live_room_joins.find_one({
        "user_id": user["user_id"], "$or": [{"room_name": room_id}, {"room_key": room_id}],
        "joined_at": {"$gte": (now() - timedelta(minutes=90)).isoformat()}
    }, sort=[("joined_at", -1)])
    if live:
        from routes.live_rooms import _ROOMS_BY_KEY, _can_access_private_room
        config = _ROOMS_BY_KEY.get(live.get("room_key"), {})
        if config.get("cohort_only") and not await _can_access_private_room(user, config):
            raise HTTPException(403, "This Room is for its members.")
        from routes.live_rooms import _rolling_phase
        _, focus_end, break_end = _rolling_phase()
        end = stamp(break_end)
        return end - timedelta(minutes=90), end, "public"
    team_room = await db.sprint_rooms.find_one({
        "$or": [{"livekit_room_name": room_id}, {"id": room_id}],
        "joined_user_ids": user["user_id"], "date": now().date().isoformat()})
    if team_room:
        member = await db.users.find_one({
            "user_id": user["user_id"], "team_id": team_room.get("team_id")})
        if not member:
            raise HTTPException(403, "This Room is for its members.")
        start = stamp(team_room.get("created_at")) or now()
        return start, start + timedelta(minutes=90), "public"
    raise HTTPException(403, "Join the Room before posting your intention.")


async def active(user, room_id=None):
    query = {"user_id": user["user_id"], "result": None}
    if room_id:
        # Keep the finished check-in visible until this Room window ends.
        # Otherwise submitting Done erases the shared board and asks to start
        # again, while other people are still recording their results.
        query.pop("result")
        query["room_id"] = room_id
        query["ends_at"] = {"$gte": (now() - timedelta(minutes=30)).isoformat()}
    elif user.get("is_guest"):
        query["room_id"] = user["ritual_room_id"]
    session = await db.sprint_day_sessions.find_one(query, sort=[("created_at", -1)])
    if session and session.get("scope"):
        await days.scope_access(user, session["scope"])
    if user.get("is_guest") and room_id != user.get("ritual_room_id"):
        raise HTTPException(403, "Rejoin this Room to take part.")
    return session


async def attach(user, room_id, intention, commitment_id=None, source_session_id=None):
    start, end, scope = await room_access(user, room_id)
    from services.personal_room_clock import start_or_restore
    clock = await start_or_restore(user, room_id)
    existing = await db.sprint_day_sessions.find_one({
        "user_id": user["user_id"], "room_id": room_id, "occurrence_start": start.isoformat()})
    if existing:
        return existing
    uid = user["user_id"]
    if source_session_id:
        # Adding a Room changes the location, not the chosen work or Sprint count.
        # Explicit confirmation shares the existing intention with this Room.
        source = await db.sprint_day_sessions.find_one({
            "id": source_session_id, "user_id": uid, "mode": "solo", "result": None})
        if not source or user.get("is_guest"):
            raise HTTPException(409, "This Sprint cannot move into the Room. Refresh and try again.")
        await days.scope_access(user, source.get("scope") or "public")
        focus_end = stamp(source.get("focus_ends_at"))
        if source.get("solo_paused") or source.get("focus_completed_at") or not focus_end or focus_end <= now():
            raise HTTPException(409, "Resume your focus timer before adding a Room, or finish this Sprint first.")
        values = {
            "mode": "room", "room_id": room_id, "occurrence_start": start.isoformat(),
            "joined_at": now().isoformat(), "status": "active",
            "solo_timer_owned": True,
            "ends_at": (focus_end + timedelta(minutes=15)).isoformat(),
        }
        updated = await db.sprint_day_sessions.update_one({
            "_id": source["_id"], "mode": "solo", "result": None,
            "focus_ends_at": source["focus_ends_at"], "solo_paused": {"$ne": True},
            "focus_completed_at": {"$in": [None, ""]},
        }, {"$set": values})
        if not updated.modified_count:
            # Another device may have confirmed the same handoff already.
            moved = await db.sprint_day_sessions.find_one({
                "_id": source["_id"], "room_id": room_id, "mode": "room"})
            if not moved:
                raise HTTPException(409, "Your Sprint changed. Refresh before adding the Room.")
        persisted = await db.sprint_day_sessions.find_one({"_id": source["_id"]})
        await db.personal_room_clocks.update_one({
            "_id": days.key(uid, room_id),
        }, {"$set": {
            "started_at": persisted["started_at"], "focus_ends_at": persisted["focus_ends_at"],
            "ends_at": persisted["ends_at"],
            "focus_minutes": persisted.get("focus_duration_min") or 75,
        }})
        await post_start(persisted)
        return persisted
    date = days.user_day(user)
    ordinal = 1 + await db.sprint_day_sessions.count_documents({"user_id": uid, "date": date})
    sid = days.key(uid, room_id, start.isoformat())
    session = {"_id": sid, "id": sid, "user_id": uid, "name": user.get("name") or "Member",
        "is_guest": bool(user.get("is_guest")), "date": date, "ordinal": ordinal,
        "intention": intention, "mode": "room", "scope": scope, "room_id": room_id,
        "occurrence_start": start.isoformat(), "started_at": start.isoformat(),
        "focus_ends_at": clock["focus_ends_at"], "ends_at": clock["ends_at"],
        "joined_at": clock["started_at"], "status": "active", "result": None,
        "created_at": now().isoformat(), "commitment_id": None}
    if not user.get("is_guest"):
        session["commitment_id"] = await days.ensure_action(user, session, commitment_id)
    await db.sprint_day_sessions.update_one({"_id": sid}, {"$setOnInsert": session}, upsert=True)
    persisted = await db.sprint_day_sessions.find_one({"_id": sid})
    await post_start(persisted)
    return persisted

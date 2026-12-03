"""Private, bounded people suggestions from favorites and shared Sprint facts."""
import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from services.feature_flags import enabled


def stamp(value):
    try:
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def focus_interval(session, now):
    """Require actual room-mode Sprint intervals, never same-bucket join guesses."""
    if session.get("mode") not in ("room", "community") or session.get("result") in ("skipped", "discarded"):
        return None
    if session.get("status") not in (None, "active", "completed", "finished", "left", "done"):
        return None
    start = stamp(session.get("joined_at") or session.get("started_at"))
    finish = stamp(session.get("focus_ends_at"))
    if not start or not finish or start >= now or finish <= start:
        return None
    ends = [finish, now]
    for field in ("room_left_at", "left_at", "ended_at", "completed_at", "focus_completed_at", "solo_paused_at"):
        value = stamp(session.get(field))
        if value:
            ends.append(value)
    end = min(ends)
    return (start, end) if end > start else None


def live_focus(session, now):
    start = stamp(session.get("started_at"))
    end = stamp(session.get("focus_ends_at"))
    return bool(start and end and start <= now < end
                and end - start <= timedelta(hours=4)
                and session.get("result") is None
                and not session.get("solo_paused")
                and not session.get("focus_completed_at")
                and session.get("status") in (None, "active"))


async def cohort_occupants(user, keys):
    """Read private presence only after its existing membership authorization.

    Never add cohort keys to the public catalogue/occupant cache to get a dot.
    """
    from routes import live_rooms as rooms
    cohort_keys = {r["key"] for r in rooms.COHORT_ROOMS}
    allowed = [key for key in keys if key in cohort_keys
               and await rooms._can_access_private_room(user, rooms._ROOMS_BY_KEY[key])]
    if not allowed:
        return {}
    rooms._ensure_livekit()
    if not rooms._LIVEKIT_AVAILABLE:
        return {}
    lk = rooms.LiveKitAPI(url=rooms.LIVEKIT_URL, api_key=rooms.LIVEKIT_API_KEY,
                         api_secret=rooms.LIVEKIT_API_SECRET)
    try:
        result = {key: [] for key in allowed}
        instances = await lk.room.list_rooms(rooms.ListRoomsRequest())
        for instance in instances.rooms:
            key = next((key for key in allowed if (instance.name or "").startswith(f"live-{key}-")), None)
            if key and int(getattr(instance, "num_participants", 0) or 0):
                people = await lk.room.list_participants(rooms.ListParticipantsRequest(room=instance.name))
                result[key].extend({"user_id": person.identity} for person in people.participants)
        return result
    finally:
        await lk.aclose()


async def suggestions(database, user, request, *, now=None):
    if not enabled(user, "meet_room_layout"):
        raise HTTPException(404, "Not found")
    from services.fulton_grace_rooms import restricted, require_member
    from services.brokerage_programs import FULTON_GRACE_ID
    from routes.member_messages import _blocked_ids, _safe_member

    now = now or datetime.now(timezone.utc)
    uid = user["user_id"]
    fulton_only = await restricted(database, user, request)
    if fulton_only:
        await require_member(database, user)
    memberships = await database.partner_memberships.find(
        {"user_id": uid, "status": "active"}, {"_id": 0, "organization_id": 1}
    ).to_list(100)
    org_ids = {m["organization_id"] for m in memberships if m.get("organization_id")}
    if org_ids:
        active_orgs = await database.partner_organizations.find(
            {"organization_id": {"$in": list(org_ids)}, "status": "active"},
            {"_id": 0, "organization_id": 1}
        ).to_list(100)
        org_ids = {o["organization_id"] for o in active_orgs}
    if fulton_only:
        org_ids = {FULTON_GRACE_ID}
    blocked = await _blocked_ids(uid, database)
    favorites = await database.member_favorites.find(
        {"user_id": uid}, {"_id": 0, "favorite_user_id": 1}
    ).sort("created_at", -1).to_list(100)
    favorite_ids = list(dict.fromkeys(f["favorite_user_id"] for f in favorites if f.get("favorite_user_id")))
    since = (now - timedelta(days=30)).isoformat()
    fields = {"_id": 0, "user_id": 1, "room_id": 1, "mode": 1, "status": 1,
              "started_at": 1, "joined_at": 1, "focus_ends_at": 1, "result": 1,
              "room_left_at": 1, "left_at": 1, "ended_at": 1, "completed_at": 1,
              "focus_completed_at": 1, "solo_paused": 1, "solo_paused_at": 1}
    mine = await database.sprint_day_sessions.find(
        {"user_id": uid, "mode": {"$in": ["room", "community"]}, "started_at": {"$gte": since}}, fields
    ).sort("started_at", -1).to_list(100)
    own = {}
    for session in mine:
        interval = focus_interval(session, now)
        if session.get("room_id") and interval:
            own.setdefault(session["room_id"], []).append(interval)
    recent = {}
    if own:
        others = await database.sprint_day_sessions.find(
            {"user_id": {"$ne": uid}, "mode": {"$in": ["room", "community"]}, "room_id": {"$in": list(own)},
             "started_at": {"$gte": since}}, fields
        ).sort("started_at", -1).to_list(4000)
        for session in others:
            peer, interval = session.get("user_id"), focus_interval(session, now)
            if not peer or not interval:
                continue
            for start, end in own.get(session["room_id"], []):
                overlap_start, overlap_end = max(start, interval[0]), min(end, interval[1])
                if overlap_end > overlap_start:
                    recent[peer] = max(recent.get(peer, overlap_start), overlap_end)
    ordered = list(dict.fromkeys([
        *favorite_ids, *sorted(recent, key=lambda key: (-recent[key].timestamp(), key))
    ]))
    ordered = [key for key in ordered if key != uid and key not in blocked][:356]
    if not ordered:
        return {"people": [], "room_key": "fulton-grace" if fulton_only else "open-focus"}
    profiles = await database.users.find(
        {"user_id": {"$in": ordered}, "is_deleted": {"$ne": True}, "is_active": {"$ne": False},
         "deleted_at": None},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "avatar_url": 1, "profile_picture": 1}
    ).to_list(len(ordered))
    by_id = {p["user_id"]: p for p in profiles}
    peers = await database.partner_memberships.find(
        {"user_id": {"$in": ordered}, "status": "active"},
        {"_id": 0, "user_id": 1, "organization_id": 1}
    ).to_list(4000)
    peer_orgs = {}
    for member in peers:
        if member.get("organization_id"):
            peer_orgs.setdefault(member["user_id"], set()).add(member["organization_id"])
    # A known name is not permission to reveal activity across private orgs.
    selected = [key for key in ordered if key in by_id and
                (bool(org_ids & peer_orgs.get(key, set())) if org_ids
                 else not peer_orgs.get(key))][:8]
    live = set()
    if selected:
        sessions = await database.sprint_day_sessions.find(
            {"user_id": {"$in": selected}, "result": None,
             "started_at": {"$gte": (now - timedelta(days=1)).isoformat()}}, fields
        ).to_list(100)
        live = {s["user_id"] for s in sessions if live_focus(s, now)}
        # Joining a Room also starts its server-owned personal focus clock,
        # without necessarily creating a daily-plan session. A clock alone
        # cannot prove continued presence, so pair it with the current roster.
        clocks = await database.personal_room_clocks.find(
            {"user_id": {"$in": selected},
             "started_at": {"$gte": (now - timedelta(hours=4)).isoformat()}},
            {"_id": 0, "user_id": 1, "room_id": 1, "started_at": 1, "focus_ends_at": 1}
        ).to_list(100)
        clocks = [c for c in clocks if live_focus(c, now)]
        if clocks:
            private = await database.scheduled_rooms.find(
                {"id": {"$in": [c.get("room_id") for c in clocks]}, "status": "active"},
                {"_id": 0, "id": 1, "participants": 1},
            ).to_list(100)
            present = {r["id"]: {p.get("user_id") for p in r.get("participants", []) if isinstance(p, dict)}
                       for r in private}
            from routes.live_rooms import _all_room_occupants
            try:
                occupants = await asyncio.wait_for(_all_room_occupants(), timeout=2)
                present.update({key: {p.get("user_id") for p in people} for key, people in occupants.items()})
            except Exception:
                pass  # An unavailable roster must never invent a green dot.
            try:
                cohorts = await asyncio.wait_for(cohort_occupants(user, {c.get("room_id") for c in clocks}), timeout=2)
                present.update({key: {p.get("user_id") for p in people} for key, people in cohorts.items()})
            except Exception:
                pass  # Keep private presence unavailable, never guess membership.
            live.update(c["user_id"] for c in clocks if c["user_id"] in present.get(c.get("room_id"), set()))
    return {
        "people": [{**_safe_member(by_id[key]), "is_favorite": key in favorite_ids,
                    "is_sprinting": key in live} for key in selected],
        "room_key": "fulton-grace" if fulton_only else "open-focus",
    }

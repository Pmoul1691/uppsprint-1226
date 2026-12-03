"""Fulton Grace-only Room visibility on the existing Room systems."""
from fastapi import HTTPException

from services.brokerage_programs import FULTON_GRACE_ID
from services.partner_hosts import is_fulton_grace_request

ROOM_KEY = "fulton-grace"


async def membership(database, user):
    if not user:
        return None
    from services.fulton_grace_access import allowed_user
    if not await allowed_user(database, user):
        return None
    if not await database.partner_organizations.find_one({
        "organization_id": FULTON_GRACE_ID, "status": "active",
    }):
        return None
    return await database.partner_memberships.find_one({
        "organization_id": FULTON_GRACE_ID, "user_id": user["user_id"], "status": "active",
    })


async def restricted(database, user, request):
    """Dedicated host is isolated; multi-space members keep main-site access."""
    if is_fulton_grace_request(request):
        return True
    if not await membership(database, user):
        return False
    if user.get("is_admin"):
        return False
    from services.fulton_grace_access import OWNER
    if str(user.get("email", "")).lower() == OWNER:
        return False
    return not await database.partner_memberships.find_one({
        "user_id": user["user_id"], "status": "active",
        "organization_id": {"$ne": FULTON_GRACE_ID},
    })


async def require_member(database, user):
    member = await membership(database, user)
    if not member:
        raise HTTPException(404, "Room not found")
    return member


async def authorize_private(room, user):
    if room.get("fulton_room_kind") == "private":
        if not user or (room.get("owner_user_id") != user["user_id"]
                        and user["user_id"] not in room.get("invited_user_ids", [])):
            raise HTTPException(404, "Room not found")


async def visible_scheduled(database, user, request, rooms):
    scoped = await restricted(database, user, request)
    result = []
    for room in rooms:
        if scoped and room.get("organization_id") != FULTON_GRACE_ID:
            continue
        if room.get("organization_id") == FULTON_GRACE_ID:
            if not await membership(database, user):
                continue
            try:
                await authorize_private(room, user)
            except HTTPException:
                continue
        result.append(room)
    return result

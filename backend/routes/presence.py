"""
Presence + partner matchmaking, the in-product replacement for the WhatsApp
"who's available to co-work right now?" group.

Three tiny endpoints, all JWT-auth'd:
  POST /api/presence/heartbeat, "I'm online" ping (called app-wide on a timer)
  POST /api/presence/looking, broadcast / clear "looking for a partner"
  GET  /api/presence/available, who's online now + who's looking for a partner

Presence is global (everyone currently on Upsprint), excluding the caller. A user
counts as "online" if they pinged within the last ONLINE_WINDOW_S seconds.
"""

from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/presence", tags=["presence"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]

ONLINE_WINDOW_S = 120
MAX_LISTED = 24            # cap the available list payload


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


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _online_cutoff_iso() -> str:
    from datetime import timedelta
    return (_now() - timedelta(seconds=ONLINE_WINDOW_S)).isoformat()


async def _expire_stale_looking():
    await db.presence.update_many(
        {"looking_for_partner": True, "last_seen": {"$lt": _online_cutoff_iso()}},
        {"$set": {"looking_for_partner": False, "looking_since": None}})


class HeartbeatBody(BaseModel):
    looking: Optional[bool] = None  # optionally update looking state in the same ping


class LookingBody(BaseModel):
    looking: bool


@router.post("/heartbeat")
async def heartbeat(request: Request, body: HeartbeatBody):
    """Mark the caller online. Called app-wide on a timer so anyone with Upsprint
    open shows up as available. Optionally updates the looking-for-partner flag."""
    user = await _get_user(request)
    await _expire_stale_looking()
    now_iso = _now().isoformat()
    set_doc: Dict[str, Any] = {
        "user_id": user["user_id"],
        "name": user.get("name") or "",
        "picture": user.get("picture") or "",
        "occupation": user.get("occupation") or "",
        "team_id": user.get("team_id"),
        "last_seen": now_iso,
    }
    if body.looking is not None:
        set_doc["looking_for_partner"] = bool(body.looking)
        set_doc["looking_since"] = now_iso if body.looking else None
    await db.presence.update_one(
        {"user_id": user["user_id"]}, {"$set": set_doc}, upsert=True
    )
    return {"ok": True, "last_seen": now_iso}


@router.post("/looking")
async def set_looking(request: Request, body: LookingBody):
    """Broadcast (or clear) a 'looking for a partner' status. Also refreshes
    presence so the caller stays online."""
    user = await _get_user(request)
    now_iso = _now().isoformat()
    await db.presence.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "user_id": user["user_id"],
            "name": user.get("name") or "",
            "picture": user.get("picture") or "",
            "occupation": user.get("occupation") or "",
            "team_id": user.get("team_id"),
            "last_seen": now_iso,
            "looking_for_partner": bool(body.looking),
            "looking_since": now_iso if body.looking else None,
        }},
        upsert=True,
    )
    return {"ok": True, "looking": bool(body.looking)}


@router.get("/available")
async def available(request: Request):
    """Who's online right now (global), and who's broadcasting that they want a
    co-working partner. Excludes the caller. Lookers first, then most recent."""
    user = await _get_user(request)
    me = user["user_id"]
    cutoff = _online_cutoff_iso()
    await _expire_stale_looking()

    from services.fulton_grace_rooms import restricted
    visibility = {}
    if await restricted(db, user, request):
        from services.brokerage_programs import FULTON_GRACE_ID
        members = await db.partner_memberships.find({
            "organization_id": FULTON_GRACE_ID, "status": "active",
        }, {"user_id": 1}).to_list(length=2000)
        visibility["user_id"] = {"$in": [m["user_id"] for m in members], "$ne": me}
    cursor = db.presence.find(
        {"user_id": {"$ne": me}, "last_seen": {"$gte": cutoff}, **visibility},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "occupation": 1,
         "looking_for_partner": 1, "looking_since": 1, "last_seen": 1},
    ).sort("last_seen", -1).limit(MAX_LISTED)
    rows = await cursor.to_list(length=MAX_LISTED)

    def _key(r: Dict[str, Any]):
        # Lookers first (0), then by most recent last_seen (descending).
        return (0 if r.get("looking_for_partner") else 1, r.get("last_seen") or "")
    rows.sort(key=lambda r: (_key(r)[0], ""))
    # stable: lookers block first (already desc by last_seen from query)

    lookers = [r for r in rows if r.get("looking_for_partner")]

    my_presence = await db.presence.find_one({"user_id": me, "last_seen": {"$gte": cutoff}}, {"_id": 0, "looking_for_partner": 1})
    me_looking = bool((my_presence or {}).get("looking_for_partner"))

    return {
        "online": rows,
        "online_count": len(rows),
        "lookers": lookers,
        "lookers_count": len(lookers),
        "me_looking": me_looking,
    }

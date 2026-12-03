"""
Onboarding checklist, Focusmate-style 5-step welcome gamification.

Derives the user's checklist state from existing user/commitment/room records
without introducing a new persistence layer. The frontend renders a card that
shows progress and disappears once all five items are checked off.

Steps (in display order):
  1. profile_complete, user has a name, a title, and a picture
  2. first_sprint, at least one COMPLETED row in db.sprint_logs
  3. first_commitment, at least one commitment exists for the user
  4. first_room, owns or has favorited a scheduled room
  5. joined_room, has joined a live coworking (sprint) room at least once

NOTE on first_sprint: sprint counts are NOT mirrored onto the user document,
they live only in db.sprint_logs (same source as /api/sprints/stats). Reading a
phantom user.total_sprints field (nothing writes it) made this step impossible
to complete, so it is derived from sprint_logs directly.
"""

from __future__ import annotations

import os
import logging
from typing import Any, Dict

import jwt as _pyjwt
from fastapi import APIRouter, HTTPException, Request

logger = logging.getLogger(__name__)
router = APIRouter()

from db import db
JWT_SECRET = os.environ["JWT_SECRET"]


async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = _pyjwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except _pyjwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


@router.get("/api/onboarding/checklist")
async def get_checklist(request: Request):
    user = await _get_user(request)
    user_id = user["user_id"]

    profile_complete = bool(
        (user.get("name") or "").strip()
        and (user.get("title") or "").strip()
        and (user.get("picture") or "").strip()
    )
    # Sprint counts live ONLY in db.sprint_logs (same source as /api/sprints/stats);
    # the user document has no maintained total, derive it directly.
    completed_sprints = await db.sprint_logs.count_documents({"user_id": user_id, "completed": True})
    first_sprint = completed_sprints > 0

    commitments_count = await db.commitments.count_documents({"user_id": user_id})
    first_commitment = commitments_count > 0

    owned_rooms = await db.scheduled_rooms.count_documents({"owner_user_id": user_id, "status": "active"})
    joined_room_favs = await db.room_favorites.count_documents({"user_id": user_id})
    first_room = (owned_rooms + joined_room_favs) > 0

    # joined_room, has actually entered a coworking room at least once. There
    # are THREE distinct join paths, each persisting to a DIFFERENT collection;
    # ANY one of them satisfies this step. Existence checks (find_one) short-
    # circuit, so a user who has joined costs a single indexed lookup:
    #   - Global always-on live rooms (the solo "Join a room" CTA -> /rooms)
    #     record each join in db.live_room_joins (keyed by user_id).
    #   - Team sprint rooms $addToSet the user_id into db.sprint_rooms.joined_user_ids.
    #   - Scheduled/shareable rooms $addToSet the user_id (the authenticated
    #     LiveKit identity; guests get a non-matching guest_* id) into
    #     db.scheduled_room_sessions.identities.
    # Checking only sprint_rooms made this step impossible to complete for the
    # common solo + scheduled-room flows, so all three sources are consulted.
    joined_room = bool(
        await db.live_room_joins.find_one({"user_id": user_id}, {"_id": 1})
        or await db.sprint_rooms.find_one({"joined_user_ids": user_id}, {"_id": 1})
        or await db.scheduled_room_sessions.find_one({"identities": user_id}, {"_id": 1})
    )

    items = [
        {
            "key": "profile_complete",
            "label": "Complete your profile",
            "blurb": "Add a name, title, and avatar so other members recognize you.",
            "done": profile_complete,
            "cta_label": "Edit profile",
            "cta_route": "/app?tab=settings",
        },
        {
            "key": "first_sprint",
            "label": "Run your first sprint",
            "blurb": "Hit start on a focus block and work through one 90-minute cycle.",
            "done": first_sprint,
            "cta_label": "Start a sprint",
            "cta_route": "/app",
        },
        {
            "key": "first_commitment",
            "label": "Set today's intention",
            "blurb": "Write the one thing you're going to ship today.",
            "done": first_commitment,
            "cta_label": "Add commitment",
            "cta_route": "/app",
        },
        {
            "key": "first_room",
            "label": "Schedule a Sprint Room",
            "blurb": "Set a time for a room so you have a session on the calendar to show up for.",
            "done": first_room,
            "cta_label": "Browse rooms",
            "cta_route": "/rooms",
        },
        {
            "key": "joined_room",
            "label": "Join a Sprint Room",
            "blurb": "Drop into a live room and work alongside other members in real time.",
            "done": joined_room,
            "cta_label": "Join a room",
            "cta_route": "/rooms",
        },
    ]
    done_count = sum(1 for i in items if i["done"])
    return {
        "items": items,
        "done": done_count,
        "total": len(items),
        "complete": done_count == len(items),
    }


@router.get("/api/onboarding/next-room")
async def next_room(request: Request):
    """Recommend where to send a user the moment they finish onboarding so they
    never land in an empty room.

    Priority:
      1. A global Live coworking room that currently has at least one person in
         it → send them to the rooms hub (/rooms) and name the busiest room, so
         the very first thing they see is other people already working.
      2. Otherwise fall back to the app's focus view (/app), where their freshly
         loaded Sprint 1 commitments are already waiting, a productive landing
         spot rather than a deserted lounge.

    Only non-team (solo) users ever reach onboarding completion (the modal is
    gated on ``!user.team_id`` in the frontend), so team-private sprint rooms are
    intentionally not consulted here. Read-only and fail-safe: any error in the
    occupancy lookup degrades to the /app fallback.
    """
    await _get_user(request)  # auth gate, 401s anonymous callers

    busiest_key = None
    busiest_name = None
    busiest_occ = 0
    try:
        # Reuse the live-rooms occupancy aggregator + catalogue rather than
        # re-deriving LiveKit room math here. Lazy import avoids any module
        # import-order coupling at startup.
        from routes.live_rooms import _all_live_counts, _ROOMS_BY_KEY

        totals = await _all_live_counts()
        for key, occ in (totals or {}).items():
            occ = int(occ or 0)
            if occ > busiest_occ:
                busiest_occ = occ
                busiest_key = key
                busiest_name = (_ROOMS_BY_KEY.get(key) or {}).get("name") or key
    except Exception as e:  # never block onboarding on an occupancy probe
        logger.info("next-room live occupancy lookup failed: %s", e)

    if busiest_key and busiest_occ >= 1:
        return {
            "target": "live_room",
            "route": "/rooms",
            "room_key": busiest_key,
            "room_name": busiest_name,
            "occupancy": busiest_occ,
            "reason": "populated_live_room",
        }

    return {
        "target": "fallback",
        "route": "/app",
        "room_key": None,
        "room_name": None,
        "occupancy": 0,
        "reason": "no_active_rooms",
    }

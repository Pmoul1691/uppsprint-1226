"""
Unified Sprint + Room data model, "Sprint owns Room".

A Sprint is the atomic unit of focused work. A Sprint may be solo (room_id
null) or coworked (room_id points at a db.scheduled_rooms doc, which is reused
as the Room object). Ending a Sprint ends its Room. Leaving a Room drops the
caller to solo focus (the Sprint survives). Ending a Room for everyone keeps
the owner's Sprint alive solo.

Collections
-----------
* db.sprints, the new Sprint documents (see Sprint doc shape below).
* db.scheduled_rooms, the EXISTING Room docs. We add `sprint_id` +
  `participants` fields onto them rather than introducing a new collection.

Sprint doc shape
----------------
{
  sprint_id: "spr_<12hex>",
  task_name: <non-empty; "(untitled)"/whitespace rejected with 422>,
  focus_duration_min, break_duration_min,
  scheduled_start_at: ISO | null,
  started_at: ISO | null,
  ended_at: ISO | null,
  status: "pending" | "live" | "ended",
  work_type: "generative" | "transactional" | "solo",
  room_id: <scheduled_rooms.id> | null,   # null = solo
  owner_user_id,
  created_at, updated_at,
}
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from db import db

# Reuse the instant-room creation helper + LiveKit primitives from the existing
# scheduled_rooms router so a room created FOR a sprint is identical to any
# other instant room.
#
# NOTE: scheduled_rooms.py imports supersede_active_sprints from THIS module,
# so import the specific names lazily-safe here (module import order is fine
# because scheduled_rooms does not import at module scope from unified_sprints
#, it imports inside persist_sprint_and_link to avoid a cycle).
from routes.scheduled_rooms import (
    _get_user,
    _can_create_rooms,
    create_instant_room_doc,
    delete_livekit_room_best_effort,
    PUBLIC_FRONTEND_URL,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["unified-sprints"])


# ---------------------------------------------------------------------------
# Constants / helpers
# ---------------------------------------------------------------------------
_UNTITLED_SENTINELS = {"", "(untitled)", "untitled"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_task_name(raw: Optional[str]) -> str:
    """Validate a task name. Rejects empty/whitespace/"(untitled)" with 422."""
    name = (raw or "").strip()
    if name.lower() in _UNTITLED_SENTINELS or not name:
        raise HTTPException(status_code=422, detail="A Commitment name is required and cannot be untitled.")
    return name[:200]


def _summarize_room(room: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": room.get("id"),
        "name": room.get("name"),
        "status": room.get("status"),
        "share_token": room.get("share_token"),
        "sprint_id": room.get("sprint_id"),
        "participants": room.get("participants") or [],
        "join_url": f"{PUBLIC_FRONTEND_URL}/join/{room.get('id')}"
        + (f"?t={room['share_token']}" if room.get("share_token") else ""),
    }


def _public_sprint(doc: Dict[str, Any]) -> Dict[str, Any]:
    doc.pop("_id", None)
    return doc


async def supersede_active_sprints(
    owner_user_id: str, *, except_sprint_id: Optional[str] = None
) -> int:
    """Enforce the one-active-sprint invariant: end every existing CURRENT
    pending|live sprint for ``owner_user_id`` (the newest start always wins).

    "Current" excludes FUTURE scheduled bookings. A pending sprint that owns a
    scheduled/recurring room carries a ``scheduled_start_at`` in the future;
    superseding it would silently cancel e.g. next week's booked room. So we
    supersede only sprints that are actually active-now:
      * status "live", OR
      * status "pending" with no ``scheduled_start_at``, or one that is already
        due (``scheduled_start_at`` <= now).

    For each superseded sprint we:
      * mark it status="ended" (ended_at=now, room_id=None) via an atomic
        ``update_many`` (bulk, race-tolerant), then
      * for any room that was linked to a superseded sprint AND is still active,
        end that room too: status="ended", sprint_id=None, best-effort LiveKit
        teardown.

    ``except_sprint_id`` lets a brand-new sprint that was already inserted skip
    superseding itself. Returns the number of sprints ended. Small races are
    acceptable, the goal is that no OLD live sprint survives a new create and
    GET /active stays deterministic.
    """
    now = _now_iso()
    # Only supersede CURRENT sprints: any live sprint, plus pending sprints that
    # are NOT future-scheduled (no scheduled_start_at, or already due).
    query: Dict[str, Any] = {
        "owner_user_id": owner_user_id,
        "$or": [
            {"status": "live"},
            {
                "status": "pending",
                "$or": [
                    {"scheduled_start_at": None},
                    {"scheduled_start_at": {"$exists": False}},
                    {"scheduled_start_at": {"$lte": now}},
                ],
            },
        ],
    }
    if except_sprint_id:
        query["sprint_id"] = {"$ne": except_sprint_id}

    # Snapshot the rooms these sprints pointed at BEFORE we null room_id, so we
    # can end the still-active ones afterwards.
    stale = await db.sprints.find(
        query, {"_id": 0, "sprint_id": 1, "room_id": 1}
    ).to_list(length=1000)
    if not stale:
        return 0

    res = await db.sprints.update_many(
        query,
        {"$set": {"status": "ended", "ended_at": now, "room_id": None, "updated_at": now}},
    )

    room_ids = {s.get("room_id") for s in stale if s.get("room_id")}
    for room_id in room_ids:
        room = await db.scheduled_rooms.find_one({"id": room_id}, {"_id": 0})
        if room and room.get("status") == "active":
            await db.scheduled_rooms.update_one(
                {"id": room_id},
                {"$set": {"status": "ended", "sprint_id": None, "updated_at": now}},
            )
            await delete_livekit_room_best_effort(room_id)

    return int(res.modified_count or 0)


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
from sprint_windows import FOCUS_MINUTES, RECOVERY_MINUTES


class CreateSprintRequest(BaseModel):
    task_name: str
    focus_duration_min: int = Field(default=FOCUS_MINUTES, ge=FOCUS_MINUTES, le=FOCUS_MINUTES)
    break_duration_min: int = Field(default=RECOVERY_MINUTES, ge=RECOVERY_MINUTES, le=RECOVERY_MINUTES)
    work_type: str = Field(default="generative", pattern="^(generative|transactional|solo)$")
    scheduled_start_at: Optional[str] = None
    start_now: bool = False
    # Optional client-supplied idempotency key. If a sprint with this
    # {owner_user_id, client_key} already exists, that sprint is returned
    # (existing=true) instead of creating/superseding again, this makes rapid
    # double-submits from the async client safe.
    client_key: Optional[str] = Field(default=None, max_length=64)


class AttachSprintRequest(BaseModel):
    sprint_id: str


# ---------------------------------------------------------------------------
# Sprint endpoints
# ---------------------------------------------------------------------------
@router.post("/api/sprints")
async def create_sprint(payload: CreateSprintRequest, request: Request):
    """Create a Sprint. Solo by default (room_id null).

    status is "live" when start_now is true (started_at = now), otherwise
    "pending". task_name is required and cannot be untitled-ish (422).
    """
    user = await _get_user(request)
    task_name = _clean_task_name(payload.task_name)
    client_key = (payload.client_key or "").strip() or None

    # Idempotency: a repeat submit carrying the same client_key returns the
    # already-created sprint instead of superseding + creating a duplicate.
    if client_key:
        existing = await db.sprints.find_one(
            {"owner_user_id": user["user_id"], "client_key": client_key},
            {"_id": 0},
        )
        if existing:
            return {"sprint": _public_sprint(existing), "existing": True}

    # One-active invariant: the newest start wins. End any prior pending|live
    # sprint (and its still-active room) BEFORE inserting the new one.
    await supersede_active_sprints(user["user_id"])

    now = _now_iso()
    started_at = now if payload.start_now else None
    status = "live" if payload.start_now else "pending"

    doc = {
        "sprint_id": f"spr_{uuid.uuid4().hex[:12]}",
        "task_name": task_name,
        "focus_duration_min": int(payload.focus_duration_min),
        "break_duration_min": int(payload.break_duration_min),
        "scheduled_start_at": payload.scheduled_start_at,
        "started_at": started_at,
        "ended_at": None,
        "status": status,
        "work_type": payload.work_type,
        "room_id": None,
        "owner_user_id": user["user_id"],
        "created_at": now,
        "updated_at": now,
    }
    if client_key:
        doc["client_key"] = client_key

    try:
        await db.sprints.insert_one(doc)
    except DuplicateKeyError:
        # Lost an idempotency race on the sparse (owner_user_id, client_key)
        # unique index, return the winner rather than erroring.
        doc.pop("_id", None)
        winner = await db.sprints.find_one(
            {"owner_user_id": user["user_id"], "client_key": client_key},
            {"_id": 0},
        )
        if winner:
            return {"sprint": _public_sprint(winner), "existing": True}
        raise
    return {"sprint": _public_sprint(doc)}


@router.get("/api/sprints/active")
async def get_active_sprint(request: Request):
    """The caller's most recent CURRENT pending/live sprint, with its room
    summarized if room_id is set. Returns {sprint: null} when none.

    Excludes FUTURE scheduled bookings (a pending sprint owning a scheduled room
    whose scheduled_start_at is still in the future) so the Focus client never
    adopts next week's booking as today's active sprint."""
    user = await _get_user(request)
    now = _now_iso()
    doc = await db.sprints.find_one(
        {
            "owner_user_id": user["user_id"],
            "$or": [
                {"status": "live"},
                {
                    "status": "pending",
                    "$or": [
                        {"scheduled_start_at": None},
                        {"scheduled_start_at": {"$exists": False}},
                        {"scheduled_start_at": {"$lte": now}},
                    ],
                },
            ],
        },
        {"_id": 0},
        sort=[("created_at", -1)],
    )
    if not doc:
        return {"sprint": None, "room": None}
    room_summary = None
    if doc.get("room_id"):
        room = await db.scheduled_rooms.find_one({"id": doc["room_id"]}, {"_id": 0})
        if room:
            room_summary = _summarize_room(room)
    return {"sprint": doc, "room": room_summary}


@router.post("/api/sprints/{sprint_id}/start")
async def start_sprint(sprint_id: str, request: Request):
    """pending -> live. Owner only."""
    user = await _get_user(request)
    doc = await db.sprints.find_one({"sprint_id": sprint_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Sprint not found")
    if doc["owner_user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your sprint")
    if doc["status"] == "ended":
        raise HTTPException(status_code=409, detail="Sprint already ended")
    now = _now_iso()
    await db.sprints.update_one(
        {"sprint_id": sprint_id},
        {"$set": {"status": "live", "started_at": doc.get("started_at") or now, "updated_at": now}},
    )
    doc.update({"status": "live", "started_at": doc.get("started_at") or now, "updated_at": now})
    return {"sprint": doc}


@router.post("/api/sprints/{sprint_id}/end")
async def end_sprint(sprint_id: str, request: Request):
    """live -> ended. Owner only. Ending the sprint ends its room (if any):
    sets scheduled_rooms.status="ended" and best-effort deletes the LiveKit room.
    """
    user = await _get_user(request)
    doc = await db.sprints.find_one({"sprint_id": sprint_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Sprint not found")
    if doc["owner_user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your sprint")
    now = _now_iso()
    await db.sprints.update_one(
        {"sprint_id": sprint_id},
        {"$set": {"status": "ended", "ended_at": now, "updated_at": now, "room_id": None}},
    )
    prev_room_id = doc.get("room_id")
    doc.update({"status": "ended", "ended_at": now, "updated_at": now, "room_id": None})

    room_ended = False
    if prev_room_id:
        room = await db.scheduled_rooms.find_one({"id": prev_room_id}, {"_id": 0})
        if room and room.get("status") == "active":
            await db.scheduled_rooms.update_one(
                {"id": room["id"]},
                {"$set": {"status": "ended", "sprint_id": None, "updated_at": now}},
            )
            await delete_livekit_room_best_effort(room["id"])
            room_ended = True

    return {"sprint": doc, "room_ended": room_ended}


@router.post("/api/sprints/{sprint_id}/room")
async def create_room_for_sprint(sprint_id: str, request: Request):
    """Create a Room FOR this sprint (reuses the instant-room creation logic).
    Sets scheduled_rooms.sprint_id and sprint.room_id. Returns join_url."""
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        raise HTTPException(403, "Create a private Room in Fulton Grace Rooms.")
    if not await _can_create_rooms(user):
        raise HTTPException(status_code=402, detail={
            "code": "pro_required",
            "message": "This feature is part of Pro. Your Commitments and timer are still available on Free.",
        })
    doc = await db.sprints.find_one({"sprint_id": sprint_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Sprint not found")
    if doc["owner_user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your sprint")
    if doc.get("status") == "ended":
        raise HTTPException(status_code=409, detail="Cannot create a room for an ended sprint.")
    if doc.get("room_id"):
        room = await db.scheduled_rooms.find_one({"id": doc["room_id"]}, {"_id": 0})
        if room and room.get("status") == "active":
            summary = _summarize_room(room)
            return {"room": summary, "join_url": summary["join_url"], "sprint": doc}
        # Stale link (room missing or no longer active): clear it before creating
        # a fresh room so the sprint isn't stuck pointing at a dead room.
        await db.sprints.update_one(
            {"sprint_id": sprint_id},
            {"$set": {"room_id": None, "updated_at": _now_iso()}},
        )
        doc["room_id"] = None

    room_doc, join_url = await create_instant_room_doc(
        user,
        name=doc["task_name"],
        timed=True,
        sprint_id=sprint_id,
    )
    now = _now_iso()
    await db.sprints.update_one(
        {"sprint_id": sprint_id},
        {"$set": {"room_id": room_doc["id"], "updated_at": now}},
    )
    doc["room_id"] = room_doc["id"]
    return {"room": _summarize_room(room_doc), "join_url": join_url, "sprint": doc}


# ---------------------------------------------------------------------------
# Room endpoints
# ---------------------------------------------------------------------------
@router.post("/api/rooms/{room_id}/leave")
async def leave_room(room_id: str, request: Request):
    """Records the caller leaving (pull from participants). Does NOT end the
    room and does NOT end any sprint, leaving drops to solo focus."""
    user = await _get_user(request)
    room = await db.scheduled_rooms.find_one({"id": room_id}, {"_id": 0})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    await db.scheduled_rooms.update_one(
        {"id": room_id},
        {"$pull": {"participants": {"user_id": user["user_id"]}}, "$set": {"updated_at": _now_iso()}},
    )
    return {"ok": True, "room_status": room.get("status")}


@router.post("/api/rooms/{room_id}/end")
async def end_room(room_id: str, request: Request):
    """Owner only. Ends the room for everyone: status="ended", best-effort
    delete the LiveKit room. The owner's sprint (if any) continues solo:
    the sprint survives and its room_id is nulled."""
    user = await _get_user(request)
    room = await db.scheduled_rooms.find_one({"id": room_id}, {"_id": 0})
    if room and room.get("organization_id") == "partner_org_fulton_grace":
        from services.brokerage_programs import authorize_organization_room
        await authorize_organization_room(db, room, user)
        if room.get("fulton_room_kind", "office_hours") == "office_hours":
            from services.fulton_grace_rooms import require_member
            if (await require_member(db, user))["role"] != "admin":
                raise HTTPException(403, "Only Leadership can end Office Hours.")
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    if room.get("owner_user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only the room owner can end the room.")
    now = _now_iso()
    await db.scheduled_rooms.update_one(
        {"id": room_id},
        {"$set": {"status": "ended", "sprint_id": None, "updated_at": now}},
    )
    await delete_livekit_room_best_effort(room_id)
    # The owning sprint continues solo: survive, drop room linkage.
    await db.sprints.update_many(
        {"room_id": room_id},
        {"$set": {"room_id": None, "updated_at": now}},
    )
    return {"ok": True, "room_status": "ended"}


@router.post("/api/rooms/{room_id}/attach-sprint")
async def attach_sprint_to_room(room_id: str, payload: AttachSprintRequest, request: Request):
    """Rooms can span back-to-back sprints. Verify caller owns both the room
    and the new sprint, then set scheduled_rooms.sprint_id + sprint.room_id and
    null out room_id on the previous sprint."""
    user = await _get_user(request)
    room = await db.scheduled_rooms.find_one({"id": room_id}, {"_id": 0})
    if not room:
        raise HTTPException(status_code=404, detail="Room not found")
    if room.get("owner_user_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your room")
    if room.get("status") != "active":
        raise HTTPException(status_code=409, detail="Cannot attach a sprint to a room that is not active.")
    sprint = await db.sprints.find_one({"sprint_id": payload.sprint_id}, {"_id": 0})
    if not sprint:
        raise HTTPException(status_code=404, detail="Sprint not found")
    if sprint["owner_user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your sprint")
    if sprint.get("status") not in ("pending", "live"):
        raise HTTPException(status_code=409, detail="Cannot attach an ended sprint.")

    now = _now_iso()
    prev_sprint_id = room.get("sprint_id")
    prev_room_id = sprint.get("room_id")

    # Clear BOTH sides of every prior association so nothing dangles:
    # 1) the room's previously linked sprint loses its room_id
    if prev_sprint_id and prev_sprint_id != payload.sprint_id:
        await db.sprints.update_one(
            {"sprint_id": prev_sprint_id},
            {"$set": {"room_id": None, "updated_at": now}},
        )
    # 2) if the sprint was already attached to a DIFFERENT room, that other
    #    room loses its sprint_id (so it isn't left pointing at the moved sprint)
    if prev_room_id and prev_room_id != room_id:
        await db.scheduled_rooms.update_one(
            {"id": prev_room_id, "sprint_id": payload.sprint_id},
            {"$set": {"sprint_id": None, "updated_at": now}},
        )

    await db.scheduled_rooms.update_one(
        {"id": room_id},
        {"$set": {"sprint_id": payload.sprint_id, "updated_at": now}},
    )
    await db.sprints.update_one(
        {"sprint_id": payload.sprint_id},
        {"$set": {"room_id": room_id, "updated_at": now}},
    )
    sprint["room_id"] = room_id
    return {
        "ok": True,
        "sprint": sprint,
        "room_id": room_id,
        "previous_sprint_id": prev_sprint_id,
        "previous_room_id": prev_room_id,
    }


# ---------------------------------------------------------------------------
# Migration / backfill, idempotent, fire-and-forget from server startup.
# ---------------------------------------------------------------------------
async def migrate_unified_sprints() -> Dict[str, int]:
    """Backfill sprint docs for ACTIVE instant scheduled_rooms lacking sprint_id.

    Idempotent: only touches rooms with instant=True, status="active", and no
    sprint_id set. Creates a live sprint owned by the room owner and links both
    directions. Safe to run repeatedly (a room that already has a sprint_id is
    skipped)."""
    created = 0
    scanned = 0
    try:
        cursor = db.scheduled_rooms.find(
            {"instant": True, "status": "active", "sprint_id": {"$in": [None, ""]}},
            {"_id": 0},
        )
        rooms = await cursor.to_list(length=1000)
        # Also catch rooms with no sprint_id field at all.
        missing = await db.scheduled_rooms.find(
            {"instant": True, "status": "active", "sprint_id": {"$exists": False}},
            {"_id": 0},
        ).to_list(length=1000)
        seen = {r["id"] for r in rooms}
        rooms += [r for r in missing if r["id"] not in seen]

        for room in rooms:
            scanned += 1
            now = _now_iso()
            sprint_id = f"spr_{uuid.uuid4().hex[:12]}"
            task_name = (room.get("name") or "Focus sprint").strip() or "Focus sprint"
            rec = room.get("recurrence") or {}
            duration = int(rec.get("duration_minutes") or 90)
            sprint_doc = {
                "sprint_id": sprint_id,
                "task_name": task_name,
                "focus_duration_min": min(duration, 240),
                "break_duration_min": 15,
                "scheduled_start_at": None,
                "started_at": room.get("created_at") or now,
                "ended_at": None,
                "status": "live",
                "work_type": "generative",
                "room_id": room["id"],
                "owner_user_id": room.get("owner_user_id"),
                "created_at": now,
                "updated_at": now,
            }
            # Guard against a concurrent run: only insert + link if still missing.
            res = await db.scheduled_rooms.update_one(
                {"id": room["id"], "sprint_id": {"$in": [None, ""]}},
                {"$set": {"sprint_id": sprint_id, "updated_at": now}},
            )
            if res.modified_count == 0:
                # Try the $exists:false variant
                res2 = await db.scheduled_rooms.update_one(
                    {"id": room["id"], "sprint_id": {"$exists": False}},
                    {"$set": {"sprint_id": sprint_id, "updated_at": now}},
                )
                if res2.modified_count == 0:
                    continue
            await db.sprints.insert_one(sprint_doc)
            created += 1
    except Exception as e:
        logger.warning(f"migrate_unified_sprints error: {e}")
    logger.info(f"migrate_unified_sprints: scanned={scanned} created={created}")
    return {"scanned": scanned, "created": created}

"""Organization-private scheduling on the existing scheduled_rooms collection."""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from db import db
from routes.scheduled_rooms import _get_user, next_occurrences
from services.brokerage_programs import FULTON_GRACE_ID, schedule_label
from services.fulton_grace_rooms import require_member, restricted, visible_scheduled

router = APIRouter(prefix="/api/fulton-grace/rooms")
CENTRAL = ZoneInfo("America/Chicago")


class RoomInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    # private: the creator and invitees. team: every Fulton Grace member.
    kind: Literal["office_hours", "private", "team"] = "private"
    start_date: str | None = None
    start_time: str | None = None
    duration_minutes: int = Field(default=90, ge=30, le=180)
    weekly: bool = False
    invited_user_ids: list[str] = Field(default_factory=list, max_length=60)

    @field_validator("name")
    @classmethod
    def named(cls, value):
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Name the Room.")
        return value


async def _schedule(body):
    now = datetime.now(CENTRAL)
    if bool(body.start_date) != bool(body.start_time):
        raise HTTPException(422, "Choose a date and a start time.")
    if body.kind == "office_hours" and not body.start_date:
        raise HTTPException(422, "Choose a date and a start time.")
    try:
        start = (datetime.fromisoformat(f"{body.start_date}T{body.start_time}")
                 .replace(tzinfo=CENTRAL) if body.start_date else now)
        if start.tzinfo != CENTRAL:
            raise ValueError()
    except (ValueError, TypeError):
        raise HTTPException(422, "Choose a valid Central date and time.")
    return {
        "kind": "weekly" if body.weekly else "once",
        "days_of_week": [start.weekday()] if body.weekly else [],
        "start_local_time": start.strftime("%H:%M"), "timezone": "America/Chicago",
        "first_date": start.date().isoformat(),
        "end_date": (start + timedelta(days=365)).date().isoformat() if body.weekly else start.date().isoformat(),
        "duration_minutes": body.duration_minutes,
    }, start


async def _invitees(ids, owner_id):
    result = sorted(set(ids) - {owner_id})
    for user_id in result:
        user = await db.users.find_one({"user_id": user_id})
        await require_member(db, user)
    return result


@router.get("")
async def room_context(request: Request):
    user = await _get_user(request)
    scoped = await restricted(db, user, request)
    from services.fulton_grace_rooms import membership
    member = await membership(db, user)
    if not member:
        return {"restricted": scoped, "is_member": False, "can_manage": False, "rooms": [], "members": []}
    docs = await db.scheduled_rooms.find({
        "organization_id": FULTON_GRACE_ID, "status": "active",
    }, {"_id": 0}).sort("created_at", -1).to_list(length=500)
    docs = await visible_scheduled(db, user, request, docs)
    now = datetime.now(timezone.utc)
    for doc in docs:
        doc["kind"] = doc.get("fulton_room_kind", "office_hours")
        duration = timedelta(minutes=doc["recurrence"]["duration_minutes"])
        upcoming = next_occurrences(doc["recurrence"], n=3, after=now - duration)
        doc["next_occurrences"] = [d.isoformat() for d in upcoming]
        doc["open_now"] = bool(upcoming) and upcoming[0] <= now < upcoming[0] + duration
        doc["schedule_label"] = schedule_label(doc["recurrence"])
        doc["can_edit"] = doc["owner_user_id"] == user["user_id"]
        # No participant attendance or external invite email is exposed.
        for key in ("participants", "invitees", "invitee_google_event_ids", "share_token"):
            doc.pop(key, None)
    memberships = await db.partner_memberships.find({
        "organization_id": FULTON_GRACE_ID, "status": "active",
    }, {"user_id": 1}).to_list(length=2000)
    people = await db.users.find({
        "user_id": {"$in": [m["user_id"] for m in memberships]},
    }, {"_id": 0, "user_id": 1, "name": 1}).to_list(length=2000)
    return {"restricted": scoped, "is_member": True,
            "can_manage": member["role"] == "admin", "rooms": docs, "members": people}


@router.post("")
async def create_room(body: RoomInput, request: Request):
    user = await _get_user(request)
    member = await require_member(db, user)
    if body.kind == "office_hours" and member["role"] != "admin":
        raise HTTPException(403, "Only Leadership can schedule Office Hours.")
    rec, start = await _schedule(body)
    invited = await _invitees(body.invited_user_ids, user["user_id"]) if body.kind == "private" else []
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": f"fg-{uuid.uuid4().hex}", "organization_id": FULTON_GRACE_ID,
        "fulton_room_kind": body.kind, "name": body.name.strip(),
        "owner_user_id": user["user_id"], "privacy": "private",
        "status": "active", "share_token": None, "invitees": [],
        "invited_user_ids": invited, "recurrence": rec,
        "instant": not body.start_date, "timed": True,
        "created_at": now, "updated_at": now,
    }
    if not body.start_date:
        doc["session_start_utc"] = start.astimezone(timezone.utc).isoformat()
    await db.scheduled_rooms.insert_one(dict(doc))
    return {"room": doc}


@router.put("/{room_id}")
async def update_room(room_id: str, body: RoomInput, request: Request):
    user = await _get_user(request)
    member = await require_member(db, user)
    room = await db.scheduled_rooms.find_one({
        "id": room_id, "organization_id": FULTON_GRACE_ID,
        "owner_user_id": user["user_id"], "status": "active",
    })
    if not room:
        raise HTTPException(404, "Room not found")
    kind = room.get("fulton_room_kind", "office_hours")
    if body.kind != kind:
        raise HTTPException(422, "The Room type cannot be changed.")
    if kind == "office_hours" and member["role"] != "admin":
        raise HTTPException(403, "Only Leadership can change Office Hours.")
    rec, start = await _schedule(body)
    fields = {
        "name": body.name.strip(), "recurrence": rec,
        "schedule_user_edited": True,
        "invited_user_ids": await _invitees(body.invited_user_ids, user["user_id"]) if kind == "private" else [],
        "instant": not body.start_date, "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    update = {"$set": fields}
    if not body.start_date:
        fields["session_start_utc"] = room.get("session_start_utc") or start.astimezone(timezone.utc).isoformat()
    else:
        update["$unset"] = {"session_start_utc": ""}
    await db.scheduled_rooms.update_one({"id": room_id}, update)
    return {"ok": True}


@router.delete("/{room_id}")
async def cancel_room(room_id: str, request: Request):
    user = await _get_user(request)
    member = await require_member(db, user)
    room = await db.scheduled_rooms.find_one({
        "id": room_id, "organization_id": FULTON_GRACE_ID,
        "owner_user_id": user["user_id"],
    })
    if not room:
        raise HTTPException(404, "Room not found")
    if room.get("fulton_room_kind", "office_hours") == "office_hours" and member["role"] != "admin":
        raise HTTPException(403, "Only Leadership can cancel Office Hours.")
    from routes.scheduled_rooms import cancel_scheduled_room
    return await cancel_scheduled_room(room_id, request)

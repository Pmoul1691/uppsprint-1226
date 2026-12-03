"""Authenticated, private member-to-member messaging.

Messages are durable at send time.  A message addressed to a member in an
authoritative focus interval is stored as ``queued`` and is deliberately absent
from every recipient-facing read until their sprint enters recovery (or ends).
The client never supplies focus state.
"""
from __future__ import annotations

import hashlib
import os
import re
import uuid
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from db import db

router = APIRouter(tags=["member-messages"])
MAX_PAGE_SIZE = 100
JWT_SECRET = os.environ["JWT_SECRET"]
RELEASE_CLAIM_TIMEOUT = timedelta(seconds=30)
PAIR_LEASE_SECONDS = 5


class MemberMessageHTTPException(HTTPException):
    """Exception rendered as a stable top-level member-messaging envelope."""


async def _member_message_exception_handler(request: Request, exc: MemberMessageHTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"detail": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content=detail, headers=exc.headers or {})


async def _get_user(request: Request) -> Dict[str, Any]:
    """Authenticate both JWT clients and the Google OAuth session cookie."""
    token = None
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        token = auth.split(" ", 1)[1].strip()
    if token:
        try:
            payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
            user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
            if user:
                return user
        except jwt.PyJWTError:
            pass
    session_token = request.cookies.get("session_token") or token
    if not session_token:
        raise HTTPException(status_code=401, detail="Authentication required")
    session = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    expires_at = _parse_time(session.get("expires_at"))
    if expires_at and expires_at < _now():
        raise HTTPException(status_code=401, detail="Session expired")
    user = await db.users.find_one({"user_id": session.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.isoformat()


def _parse_time(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        result = value
    elif isinstance(value, str):
        try:
            result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return result.replace(tzinfo=timezone.utc) if result.tzinfo is None else result.astimezone(timezone.utc)


def _conversation_id(left: str, right: str) -> str:
    """Stable pair id; no caller can select an arbitrary conversation."""
    pair = ":".join(sorted((left, right)))
    return "mm_" + hashlib.sha256(pair.encode()).hexdigest()[:24]


def _safe_member(user: Dict[str, Any]) -> Dict[str, Any]:
    """Directory projection.  In particular, never return email or phone."""
    return {
        "user_id": user["user_id"],
        "name": user.get("name") or "Upsprint member",
        "picture": user.get("picture") or user.get("avatar_url") or user.get("profile_picture"),
    }


BLOCKED_DETAIL = {"detail": "Messaging unavailable", "code": "messaging_unavailable"}


async def _blocked_between(left: str, right: str) -> bool:
    return bool(await db.member_blocks.find_one({"$or": [
        {"blocker_user_id": left, "blocked_user_id": right},
        {"blocker_user_id": right, "blocked_user_id": left},
    ]}, {"_id": 1}))


def _pair_key(left: str, right: str) -> str:
    return hashlib.sha256(":".join(sorted((left, right))).encode()).hexdigest()


@asynccontextmanager
async def _pair_lease(left: str, right: str):
    """Acquire the durable per-pair mutex; fail closed if it cannot be held."""
    pair_key = _pair_key(left, right)
    owner = f"lease_{uuid.uuid4().hex}"
    acquired = False
    for _ in range(4):
        now = _now()
        try:
            doc = await db.member_message_pair_locks.find_one_and_update(
                {"pair_key": pair_key, "$or": [
                    {"locked_until": {"$lte": now}}, {"locked_until": {"$exists": False}},
                ]},
                {"$set": {"pair_key": pair_key, "owner_token": owner,
                          "locked_until": now + timedelta(seconds=PAIR_LEASE_SECONDS),
                          "participant_ids": sorted((left, right))}},
                upsert=True, return_document=ReturnDocument.AFTER,
            )
            if doc and doc.get("owner_token") == owner:
                acquired = True
                break
        except DuplicateKeyError:
            pass
        except Exception:
            break
        await asyncio.sleep(0.01)
    if not acquired:
        raise HTTPException(status_code=503, detail="Messaging temporarily unavailable")
    try:
        yield owner
    finally:
        try:
            await db.member_message_pair_locks.update_one(
                {"pair_key": pair_key, "owner_token": owner},
                {"$set": {"locked_until": _now()}},
            )
        except Exception:
            pass


def _blocked_error() -> HTTPException:
    return MemberMessageHTTPException(status_code=403, detail=BLOCKED_DETAIL)


async def _reserve_limits(keys: list[tuple[str, int, int]]) -> list[dict]:
    """Atomically reserve fixed-window security quota, failing closed."""
    now = _now()
    reservations = []
    try:
        for key, maximum, seconds in keys:
            start = int(now.timestamp()) // seconds * seconds
            expires = datetime.fromtimestamp(start + seconds, timezone.utc)
            doc = await db.member_message_rate_limits.find_one_and_update(
                {"key": key, "window_start": start},
                {"$inc": {"count": 1}, "$setOnInsert": {
                    "expires_at": expires,
                    "owner_user_id": key.split(":")[2] if len(key.split(":")) > 2 else key,
                }},
                upsert=True, return_document=ReturnDocument.AFTER,
            )
            if int(doc.get("count", 0)) > maximum:
                await _rollback_limits(reservations + [{"key": key, "window_start": start}])
                retry = max(1, int((expires - now).total_seconds()))
                raise MemberMessageHTTPException(status_code=429, detail={
                    "detail": "Too many requests. Please try again later.",
                    "code": "rate_limited", "retry_after_seconds": retry,
                }, headers={"Retry-After": str(retry)})
            reservations.append({"key": key, "window_start": start})
    except HTTPException:
        raise
    except Exception:
        await _rollback_limits(reservations)
        raise HTTPException(status_code=503, detail="Messaging temporarily unavailable")
    return reservations


async def _rollback_limits(reservations: list[dict]) -> None:
    for reservation in reservations:
        try:
            await db.member_message_rate_limits.update_one(
                {**reservation, "count": {"$gt": 0}},
                {"$inc": {"count": -1}},
            )
        except Exception:
            pass


def _send_limit_keys(user_id: str, recipient_id: str) -> list[tuple[str, int, int]]:
    pair = ":".join(sorted((user_id, recipient_id)))
    return [
        (f"send:u:{user_id}:10m", 30, 600), (f"send:u:{user_id}:day", 100, 86400),
        (f"send:p:{pair}:10m", 10, 600), (f"send:p:{pair}:day", 30, 86400),
    ]


def _content_fingerprint(content: str) -> str:
    normalized = " ".join(content.strip().split()).casefold()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


async def _favorite_ids(user_id: str) -> set[str]:
    rows = await db.member_favorites.find(
        {"user_id": user_id}, {"_id": 0, "favorite_user_id": 1}
    ).to_list(length=None)
    return {row["favorite_user_id"] for row in rows if row.get("favorite_user_id")}


async def _blocked_ids(user_id: str, database=None) -> set[str]:
    rows = await (database if database is not None else db).member_blocks.find({"$or": [
        {"blocker_user_id": user_id}, {"blocked_user_id": user_id},
    ]}, {"_id": 0, "blocker_user_id": 1, "blocked_user_id": 1}).to_list(length=None)
    return {
        (row.get("blocked_user_id") if row.get("blocker_user_id") == user_id
         else row.get("blocker_user_id"))
        for row in rows
    }


async def _member_or_404(member_id: str) -> Dict[str, Any]:
    member = await db.users.find_one(
        {"user_id": member_id},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1,
         "avatar_url": 1, "profile_picture": 1},
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    return member


async def _recipient_is_focusing(user_id: str, now: Optional[datetime] = None) -> bool:
    """Determine focus from persisted sprint/room facts, never a client flag.

    A live sprint with a reliable ``started_at`` and positive
    ``focus_duration_min`` enters recovery after that duration.  A current
    sprint whose recovery boundary is missing/unparseable is intentionally
    focus-safe: it holds messages until the sprint is explicitly ended.
    Active rooms without a precisely modelled recovery boundary receive the
    same conservative treatment.
    """
    now = now or _now()
    sprint = await db.sprints.find_one(
        {"owner_user_id": user_id, "status": {"$in": ["live", "pending"]}},
        {"_id": 0, "status": 1, "started_at": 1, "scheduled_start_at": 1,
         "focus_duration_min": 1, "ended_at": 1},
        sort=[("created_at", -1)],
    )
    if sprint:
        if sprint.get("status") == "live":
            start = _parse_time(sprint.get("started_at"))
            duration = sprint.get("focus_duration_min")
            if start and isinstance(duration, (int, float)) and duration > 0:
                if now < start + timedelta(minutes=duration):
                    return True
                # This sprint has entered recovery, but another authoritative
                # room source may still show the recipient focusing.
                sprint = None
            else:
                return True  # cannot establish recovery: hold through explicit end
        # A pending/current sprint has not recorded a reliable recovery start.
        # It must not release a message early merely because a client says so.
        if sprint:
            scheduled = _parse_time(sprint.get("scheduled_start_at"))
            if scheduled is None or scheduled <= now:
                return True

    # Room participants can be focusing even when the room was created through
    # a legacy path that lacks a participant sprint.  Those room shapes have no
    # consistent recovery timestamp, so active means hold-until-ended.
    room = await db.scheduled_rooms.find_one(
        {"status": "active", "participants.user_id": user_id}, {"_id": 1}
    )
    if room:
        return True

    # Sprint Rooms keep membership as ids (not a participants subdocument).
    # ``phase`` is the only persisted recovery fact on these documents.  Do
    # not guess from a client clock: a missing/unknown phase is held until the
    # room is explicitly closed.
    member = await db.users.find_one({"user_id": user_id}, {"_id": 0, "timezone": 1})
    try:
        member_tz = (member or {}).get("timezone") or "UTC"
        local_now = now.astimezone(ZoneInfo(member_tz))
    except Exception:
        local_now = now
    local_date = local_now.strftime("%Y-%m-%d")
    # Fetch only today's memberships plus unresolved undated active records.
    # This avoids an arbitrary historical cap allowing old rows to crowd out
    # the current authoritative room.
    sprint_rooms = await db.sprint_rooms.find(
        {
            "joined_user_ids": user_id,
            "$or": [
                {"date": local_date},
                {"date": None, "status": {"$nin": ["ended", "closed"]}},
            ],
        },
        {"_id": 0, "phase": 1, "status": 1, "sprint_slot": 1, "date": 1},
    ).to_list(length=None)
    for room in sprint_rooms:
        if room.get("status") in ("ended", "closed"):
            continue
        # The join-time phase is stale by design.  For a valid current slot,
        # derive phase from the same server schedule used by Sprint Rooms.
        slot = room.get("sprint_slot")
        room_date = room.get("date")
        try:
            from routes.sprint_rooms import _sprint_phase_for_window
            if isinstance(slot, int) and room_date == local_date:
                phase = _sprint_phase_for_window(slot, local_now)
                if phase == "focus":
                    return True
                if phase in ("pre", "break", "closed"):
                    continue
        except Exception:
            # A malformed timezone/slot cannot establish recovery.
            pass
        if room.get("phase") in ("break", "closed"):
            continue
        return True

    # A join ledger is only an outage ambiguity hint, never proof of continued
    # participation. LiveKit is authoritative for who is in a Live Room now.
    join = await db.live_room_joins.find_one(
        {"user_id": user_id}, {"_id": 0, "joined_at": 1},
        sort=[("joined_at", -1)],
    )
    try:
        from routes import live_rooms
        live_rooms._ensure_livekit()
        if not all(
            (live_rooms.LIVEKIT_URL, live_rooms.LIVEKIT_API_KEY, live_rooms.LIVEKIT_API_SECRET)
        ):
            # Without configured provider access no LiveKit room can be active
            # in this deployment; analytics history is not authority.
            return False
        if not live_rooms._LIVEKIT_AVAILABLE:
            return bool(join)
        api = live_rooms.LiveKitAPI(url=live_rooms.LIVEKIT_URL, api_key=live_rooms.LIVEKIT_API_KEY,
                                    api_secret=live_rooms.LIVEKIT_API_SECRET)
        try:
            rooms = await api.room.list_rooms(live_rooms.ListRoomsRequest())
            for live_room in rooms.rooms:
                name = getattr(live_room, "name", "") or ""
                key = next((key for key in live_rooms._ROOMS_BY_KEY if name.startswith(f"live-{key}-")), None)
                if not key:
                    continue
                participants = await api.room.list_participants(
                    live_rooms.ListParticipantsRequest(room=name)
                )
                if any(participant.identity == user_id for participant in participants.participants):
                    phase, _, _ = live_rooms._phase_for_room(live_rooms._ROOMS_BY_KEY[key]["mode"])
                    # An actual participant is focusing unless the canonical
                    # rhythm room is in its explicit recovery break.
                    return phase != "break"
        finally:
            await api.aclose()
        return False
    except Exception:
        # With configured credentials, provider ambiguity must not release a
        # user who has ever joined and may still be active.
        return bool(join)


async def _claim_release_batch(user_id: str) -> tuple[str, str]:
    """Claim queued (or crashed stale claims) without exposing them yet."""
    token = f"rel_{uuid.uuid4().hex}"
    now = _now()
    stale_before = _iso(now - RELEASE_CLAIM_TIMEOUT)
    eligible = await db.member_messages.find(
        {"recipient_user_id": user_id, "$or": [
            {"delivery_state": "queued"},
            {"delivery_state": "releasing", "release_claimed_at": {"$lt": stale_before}},
        ]}, {"_id": 1}
    ).sort("created_at", 1).to_list(length=500)
    ids = [row["_id"] for row in eligible]
    if ids:
        await db.member_messages.update_many(
            {"_id": {"$in": ids}, "recipient_user_id": user_id,
             "$or": [{"delivery_state": "queued"},
                     {"delivery_state": "releasing", "release_claimed_at": {"$lt": stale_before}}]},
            {"$set": {"delivery_state": "releasing", "release_claim_token": token,
                      "release_claimed_at": _iso(now)}},
        )
    return token, _iso(now)


async def _finalize_release_batch(user_id: str, token: str) -> bool:
    """Resolve blocks then finalize only this claim; blocked always wins."""
    rows = await db.member_messages.find(
        {"recipient_user_id": user_id, "delivery_state": "releasing",
         "release_claim_token": token},
        {"_id": 0, "message_id": 1, "sender_user_id": 1},
    ).to_list(length=1000)
    senders = {row["sender_user_id"] for row in rows}
    for sender in senders:
        async with _pair_lease(sender, user_id):
            blocked = await _blocked_between(sender, user_id)
            message_filter = {"recipient_user_id": user_id, "sender_user_id": sender,
                              "delivery_state": "releasing", "release_claim_token": token}
            if blocked:
                await db.member_messages.update_many(
                    message_filter, {"$set": {"delivery_state": "blocked", "released_at": None},
                                     "$unset": {"release_claim_token": "", "release_claimed_at": ""}},
                )
            else:
                await db.member_messages.update_many(
                    message_filter, {"$set": {"delivery_state": "released", "released_at": _iso(_now())},
                                     "$unset": {"release_claim_token": "", "release_claimed_at": ""}},
                )
    return bool(rows)


async def _release_for_recovery(user_id: str) -> bool:
    if await _recipient_is_focusing(user_id):
        return False
    token, _ = await _claim_release_batch(user_id)
    if await _recipient_is_focusing(user_id):
        await db.member_messages.update_many(
            {"recipient_user_id": user_id, "delivery_state": "releasing",
             "release_claim_token": token},
            {"$set": {"delivery_state": "queued", "release_claim_token": None,
                      "release_claimed_at": None}},
        )
        return False
    await _finalize_release_batch(user_id, token)
    # A block can land while finalizing. Compensate only this token and never
    # touch blocked rows.
    if await _recipient_is_focusing(user_id):
        await db.member_messages.update_many(
            {"recipient_user_id": user_id, "delivery_state": "releasing",
             "release_claim_token": token},
            {"$set": {"delivery_state": "queued", "release_claim_token": None,
                      "release_claimed_at": None}},
        )
        return False
    return True


async def _recipient_allows_messages(user_id: str) -> bool:
    recipient = await db.users.find_one(
        {"user_id": user_id}, {"_id": 0, "user_id": 1, "notifications.member_messages": 1}
    )
    return bool(recipient) and recipient.get("notifications", {}).get("member_messages") is not False


def _focus_held_response() -> Dict[str, Any]:
    return {
        "messages": [],
        "next_before": None,
        "focus_held": True,
        "detail": "Messages are held until your Sprint ends.",
    }


async def _conversation_for_member(conversation_id: str, user_id: str,
                                  allow_block: bool = False) -> Dict[str, Any]:
    conversation = await db.member_message_conversations.find_one(
        {"conversation_id": conversation_id, "participant_ids": user_id}, {"_id": 0}
    )
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if not allow_block:
        other_id = next((uid for uid in conversation["participant_ids"] if uid != user_id), None)
        if other_id and await _blocked_between(user_id, other_id):
            raise _blocked_error()
    return conversation


class StartConversationRequest(BaseModel):
    recipient_user_id: str = Field(min_length=1, max_length=128)


class SendMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)


class ReportConversationRequest(BaseModel):
    reason: str = Field(pattern="^(spam|harassment|inappropriate|other)$")
    details: Optional[str] = Field(default=None, max_length=1000)


@router.get("/api/member-messages/directory")
async def search_members(request: Request, q: str = Query(min_length=2, max_length=80),
                         limit: int = Query(20, ge=1, le=50)):
    user = await _get_user(request)
    term = re.escape(q.strip())
    if len(term) < 2:
        raise HTTPException(status_code=422, detail="Search query must contain at least 2 characters")
    favorite_ids = await _favorite_ids(user["user_id"])
    blocked_ids = await _blocked_ids(user["user_id"])
    people = await db.users.find(
        {"user_id": {"$nin": [user["user_id"], *blocked_ids]},
         "$or": [{"name": {"$regex": term, "$options": "i"}},
                 {"user_id": {"$regex": term, "$options": "i"}}]},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "avatar_url": 1, "profile_picture": 1},
    ).to_list(length=500)
    people.sort(key=lambda person: (
        person["user_id"] not in favorite_ids,
        (person.get("name") or "").casefold(),
    ))
    return {"members": [{**_safe_member(person), "is_favorite": person["user_id"] in favorite_ids}
                        for person in people[:limit]]}


@router.post("/api/member-messages/favorites/{member_id}")
async def add_favorite(member_id: str, request: Request):
    user = await _get_user(request)
    if member_id == user["user_id"]:
        raise HTTPException(status_code=422, detail="You cannot favorite yourself")
    member = await _member_or_404(member_id)
    await db.member_favorites.update_one(
        {"user_id": user["user_id"], "favorite_user_id": member_id},
        {"$setOnInsert": {"user_id": user["user_id"], "favorite_user_id": member_id,
                          "created_at": _iso(_now())}},
        upsert=True,
    )
    return {**_safe_member(member), "is_favorite": True}


@router.delete("/api/member-messages/favorites/{member_id}")
async def remove_favorite(member_id: str, request: Request):
    user = await _get_user(request)
    if member_id == user["user_id"]:
        raise HTTPException(status_code=422, detail="You cannot favorite yourself")
    member = await _member_or_404(member_id)
    await db.member_favorites.delete_one(
        {"user_id": user["user_id"], "favorite_user_id": member_id}
    )
    return {**_safe_member(member), "is_favorite": False}


@router.get("/api/member-messages/favorites")
async def list_favorites(request: Request):
    user = await _get_user(request)
    favorites = await db.member_favorites.find(
        {"user_id": user["user_id"]}, {"_id": 0, "favorite_user_id": 1, "created_at": 1}
    ).sort("created_at", -1).to_list(length=500)
    ids = [favorite["favorite_user_id"] for favorite in favorites]
    members = await db.users.find(
        {"user_id": {"$in": ids}},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1,
         "avatar_url": 1, "profile_picture": 1},
    ).to_list(length=len(ids))
    by_id = {member["user_id"]: member for member in members}
    return {"members": [{**_safe_member(by_id[member_id]), "is_favorite": True}
                        for member_id in ids if member_id in by_id]}


@router.get("/api/member-messages/your-people")
async def your_people(request: Request):
    from services.your_people import suggestions
    return await suggestions(db, await _get_user(request), request)


@router.post("/api/member-messages/blocks/{member_id}")
async def add_block(member_id: str, request: Request):
    user = await _get_user(request)
    if member_id == user["user_id"]:
        raise HTTPException(status_code=422, detail="You cannot block yourself")
    member = await _member_or_404(member_id)
    async with _pair_lease(user["user_id"], member_id):
        await db.member_blocks.update_one(
            {"blocker_user_id": user["user_id"], "blocked_user_id": member_id},
            {"$setOnInsert": {"blocker_user_id": user["user_id"], "blocked_user_id": member_id,
                              "created_at": _iso(_now())}}, upsert=True,
        )
        await db.member_messages.update_many(
            {"$or": [{"sender_user_id": user["user_id"], "recipient_user_id": member_id},
                     {"sender_user_id": member_id, "recipient_user_id": user["user_id"]}],
             "delivery_state": {"$in": ["queued", "releasing"]}},
            {"$set": {"delivery_state": "blocked", "released_at": None},
             "$unset": {"release_claim_token": "", "release_claimed_at": ""}},
        )
    return {**_safe_member(member), "is_blocked": True}


@router.delete("/api/member-messages/blocks/{member_id}")
async def remove_block(member_id: str, request: Request):
    user = await _get_user(request)
    if member_id == user["user_id"]:
        raise HTTPException(status_code=422, detail="You cannot block yourself")
    member = await _member_or_404(member_id)
    async with _pair_lease(user["user_id"], member_id):
        await db.member_blocks.delete_one(
            {"blocker_user_id": user["user_id"], "blocked_user_id": member_id}
        )
    return {**_safe_member(member), "is_blocked": False}


@router.get("/api/member-messages/blocks")
async def list_blocks(request: Request):
    user = await _get_user(request)
    rows = await db.member_blocks.find(
        {"blocker_user_id": user["user_id"]}, {"_id": 0, "blocked_user_id": 1}
    ).to_list(length=500)
    ids = [row["blocked_user_id"] for row in rows]
    members = await db.users.find(
        {"user_id": {"$in": ids}},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1,
         "avatar_url": 1, "profile_picture": 1},
    ).to_list(length=len(ids))
    by_id = {member["user_id"]: member for member in members}
    return {"members": [{**_safe_member(by_id[member_id]), "is_blocked": True}
                        for member_id in ids if member_id in by_id]}


@router.post("/api/member-messages/conversations")
async def start_conversation(payload: StartConversationRequest, request: Request):
    user = await _get_user(request)
    recipient_id = payload.recipient_user_id.strip()
    if recipient_id == user["user_id"]:
        raise HTTPException(status_code=422, detail="You cannot message yourself")
    recipient = await db.users.find_one({"user_id": recipient_id}, {"_id": 0, "user_id": 1})
    if not recipient:
        raise HTTPException(status_code=404, detail="Member not found")
    if await _blocked_between(user["user_id"], recipient_id):
        raise _blocked_error()
    if not await _recipient_allows_messages(recipient_id):
        raise HTTPException(status_code=403, detail="This member is not accepting member messages")
    cid = _conversation_id(user["user_id"], recipient_id)
    reservations = []
    if not await db.member_message_conversations.find_one({"conversation_id": cid}, {"_id": 1}):
        reservations = await _reserve_limits([(f"start:u:{user['user_id']}:day", 10, 86400)])
    now = _iso(_now())
    try:
        async with _pair_lease(user["user_id"], recipient_id):
            # The pre-lease check is only a fast path. This check is the
            # authoritative serialization point with add_block.
            if await _blocked_between(user["user_id"], recipient_id):
                raise _blocked_error()
            await db.member_message_conversations.update_one(
                {"conversation_id": cid},
                {"$setOnInsert": {"conversation_id": cid, "participant_ids": sorted([user["user_id"], recipient_id]),
                                  "created_at": now},
                 "$set": {"updated_at": now}},
                upsert=True,
            )
    except Exception:
        await _rollback_limits(reservations)
        raise
    return {"conversation_id": cid, "participant_ids": sorted([user["user_id"], recipient_id])}


@router.get("/api/member-messages/conversations")
async def list_conversations(request: Request, before: Optional[str] = None,
                             limit: int = Query(30, ge=1, le=MAX_PAGE_SIZE)):
    """List conversations without surfacing a queued incoming message.

    ``updated_at`` is based on the newest *visible* message rather than the
    conversation write timestamp, so a queued send cannot reorder the inbox.
    """
    user = await _get_user(request)
    focusing = await _recipient_is_focusing(user["user_id"])
    if not focusing:
        await _release_for_recovery(user["user_id"])
    if before and not _parse_time(before):
        raise HTTPException(status_code=422, detail="before must be an ISO-8601 timestamp")
    conversations = await db.member_message_conversations.find(
        {"participant_ids": user["user_id"]}, {"_id": 0}
    ).to_list(length=500)
    favorite_ids = await _favorite_ids(user["user_id"])
    blocked_ids = await _blocked_ids(user["user_id"])
    visible = []
    for conversation in conversations:
        cid = conversation["conversation_id"]
        incoming_visible = not focusing
        message = await db.member_messages.find_one(
            {"conversation_id": cid,
             "$or": [{"sender_user_id": user["user_id"], "delivery_state": {"$in": ["queued", "released"]}},
                      *([{"recipient_user_id": user["user_id"], "delivery_state": "released"}]
                        if incoming_visible else [])]},
            {"_id": 0, "created_at": 1},
            sort=[("created_at", -1)],
        )
        if not message:
            continue
        updated_at = message["created_at"]
        if before and updated_at >= before:
            continue
        other_id = next(uid for uid in conversation["participant_ids"] if uid != user["user_id"])
        if other_id in blocked_ids:
            continue
        other = await db.users.find_one(
            {"user_id": other_id},
            {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "avatar_url": 1, "profile_picture": 1},
        )
        unread = 0 if focusing or user["user_id"] in conversation.get("muted_by", []) else await db.member_messages.count_documents(
            {"conversation_id": cid, "recipient_user_id": user["user_id"],
             "delivery_state": "released", "read_at": None}
        )
        is_favorite = other_id in favorite_ids
        member_data = _safe_member(other) if other else {
            "user_id": other_id, "name": "Upsprint member", "picture": None,
        }
        visible.append({"conversation_id": cid, "member": {**member_data, "is_favorite": is_favorite},
                        "muted": user["user_id"] in conversation.get("muted_by", []),
                        "is_favorite": is_favorite, "unread_count": unread, "updated_at": updated_at})
    visible.sort(key=lambda row: row["updated_at"], reverse=True)
    # Stable second pass preserves newest-first ordering inside each group.
    visible.sort(key=lambda row: not row["is_favorite"])
    has_more = len(visible) > limit
    visible = visible[:limit]
    # Final read fence for a focus transition while this list was assembled.
    # Returning an empty inbox is intentionally conservative and avoids
    # leaking an incoming timestamp/unread count during that race.
    if await _recipient_is_focusing(user["user_id"]):
        return {"conversations": [], "next_before": None, "focus_held": True}
    return {"conversations": visible, "next_before": visible[-1]["updated_at"] if has_more else None}


@router.post("/api/member-messages/conversations/{conversation_id}/messages")
async def send_message(conversation_id: str, payload: SendMessageRequest, request: Request):
    user = await _get_user(request)
    conversation = await _conversation_for_member(conversation_id, user["user_id"])
    recipient_id = next(uid for uid in conversation["participant_ids"] if uid != user["user_id"])
    if await _blocked_between(user["user_id"], recipient_id):
        raise _blocked_error()
    if not await _recipient_allows_messages(recipient_id):
        raise HTTPException(status_code=403, detail="This member is not accepting member messages")
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=422, detail="Message content cannot be blank")
    fingerprint = _content_fingerprint(content)
    pair_lease = _pair_lease(user["user_id"], recipient_id)
    await pair_lease.__aenter__()
    duplicate_key = f"dup:{user['user_id']}:{recipient_id}:{fingerprint}"
    duplicate = await db.member_messages.find_one(
        {"sender_user_id": user["user_id"], "recipient_user_id": recipient_id,
         "created_at": {"$gte": _iso(_now() - timedelta(minutes=5))},
         "$or": [{"content_fingerprint": fingerprint}, {"content": content}]},
        {"_id": 1},
    )
    if duplicate:
        await pair_lease.__aexit__(None, None, None)
        raise MemberMessageHTTPException(status_code=429, detail={
            "detail": "Message already sent recently.", "code": "rate_limited",
            "retry_after_seconds": 300,
        }, headers={"Retry-After": "300"})
    try:
        reservations = await _reserve_limits(
            [(duplicate_key, 1, 300)] + _send_limit_keys(user["user_id"], recipient_id)
        )
    except Exception:
        await pair_lease.__aexit__(None, None, None)
        raise
    focusing = await _recipient_is_focusing(recipient_id)
    now = _iso(_now())
    message = {
        "message_id": f"msg_{uuid.uuid4().hex}",
        "conversation_id": conversation_id,
        "sender_user_id": user["user_id"],
        "recipient_user_id": recipient_id,
        "content": content,
        "content_fingerprint": fingerprint,
        "created_at": now,
        "delivery_state": "queued" if focusing else "released",
        "released_at": None if focusing else now,
        "read_at": None,
    }
    if await _blocked_between(user["user_id"], recipient_id):
        await _rollback_limits(reservations)
        await pair_lease.__aexit__(None, None, None)
        raise _blocked_error()
    try:
        await db.member_messages.insert_one(message)
    # Re-check after persistence so a focus transition between the initial
    # check and insert cannot create a released-message race.
        if not focusing and await _recipient_is_focusing(recipient_id):
            focusing = True
            await db.member_messages.update_one(
                {"message_id": message["message_id"]},
                {"$set": {"delivery_state": "queued", "released_at": None}},
            )
            message["delivery_state"] = "queued"
            message["released_at"] = None
        await db.member_message_conversations.update_one(
            {"conversation_id": conversation_id}, {"$set": {"updated_at": now, "last_message_at": now}}
        )
    except Exception:
        await _rollback_limits(reservations)
        await pair_lease.__aexit__(None, None, None)
        raise
    if await _blocked_between(user["user_id"], recipient_id):
        await db.member_messages.update_one(
            {"message_id": message["message_id"],
             "delivery_state": {"$in": ["queued", "releasing", "released"]}},
            {"$set": {"delivery_state": "blocked", "released_at": None},
             "$unset": {"release_claim_token": "", "release_claimed_at": ""}},
        )
        await pair_lease.__aexit__(None, None, None)
        raise _blocked_error()
    await pair_lease.__aexit__(None, None, None)
    message.pop("_id", None)
    # State is included so a sender can render "queued"; no notification is
    # created here while focused.
    return {"message": message, "recipient_focusing": focusing, "notification_suppressed": focusing}


@router.post("/api/member-messages/conversations/{conversation_id}/report")
async def report_conversation(conversation_id: str, payload: ReportConversationRequest,
                              request: Request):
    user = await _get_user(request)
    conversation = await _conversation_for_member(conversation_id, user["user_id"], allow_block=True)
    reported_id = next(uid for uid in conversation["participant_ids"] if uid != user["user_id"])
    since = _iso(_now() - timedelta(hours=24))
    bucket = int(_now().timestamp()) // 86400
    dedupe_key = f"{user['user_id']}:{conversation_id}:{payload.reason}:{bucket}"
    existing = await db.member_message_reports.find_one(
        {"$or": [{"dedupe_key": dedupe_key},
                 {"reporter_user_id": user["user_id"], "conversation_id": conversation_id,
                  "reason": payload.reason, "created_at": {"$gte": since}}]},
        {"_id": 0, "report_id": 1},
    )
    if existing:
        return {"report_id": existing["report_id"], "status": "open"}
    reservations = await _reserve_limits([(f"report:u:{user['user_id']}:day", 5, 86400)])
    messages = await db.member_messages.find(
        {"conversation_id": conversation_id}, {"_id": 0, "message_id": 1,
         "sender_user_id": 1, "content": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(length=20)
    report = {
        "report_id": f"mmr_{uuid.uuid4().hex}", "reporter_user_id": user["user_id"],
        "reported_user_id": reported_id, "conversation_id": conversation_id,
        "reason": payload.reason, "details": payload.details, "created_at": _iso(_now()),
        "status": "open", "evidence": messages, "dedupe_key": dedupe_key,
    }
    try:
        await db.member_message_reports.insert_one(report)
    except DuplicateKeyError:
        existing = await db.member_message_reports.find_one(
            {"dedupe_key": dedupe_key}, {"_id": 0, "report_id": 1}
        )
        if existing:
            await _rollback_limits(reservations)
            return {"report_id": existing["report_id"], "status": "open"}
        raise
    except Exception:
        await _rollback_limits(reservations)
        raise
    return {"report_id": report["report_id"], "status": "open"}


@router.get("/api/admin/member-message-reports")
async def admin_member_message_reports(request: Request, status: str = "open",
                                       limit: int = Query(50, ge=1, le=100)):
    user = await _get_user(request)
    admin_emails = {email.strip().lower() for email in os.environ.get(
        "ADMIN_EMAILS", "peter@1691inc.com").split(",") if email.strip()}
    if not (user.get("is_admin") or (user.get("email") or "").lower() in admin_emails):
        raise HTTPException(status_code=403, detail="Admin access required")
    return {"reports": await db.member_message_reports.find(
        {"status": status}, {"_id": 0}
    ).sort("created_at", -1).to_list(length=limit)}


@router.get("/api/member-messages/conversations/{conversation_id}/messages")
async def list_messages(conversation_id: str, request: Request, before: Optional[str] = None,
                        limit: int = Query(50, ge=1, le=MAX_PAGE_SIZE)):
    user = await _get_user(request)
    await _conversation_for_member(conversation_id, user["user_id"])
    if await _recipient_is_focusing(user["user_id"]):
        return _focus_held_response()
    await _release_for_recovery(user["user_id"])
    if await _recipient_is_focusing(user["user_id"]):
        return _focus_held_response()
    query: Dict[str, Any] = {
        "conversation_id": conversation_id,
        "$or": [{"sender_user_id": user["user_id"], "delivery_state": {"$in": ["queued", "released"]}},
                {"recipient_user_id": user["user_id"], "delivery_state": "released"}],
    }
    if before:
        if not _parse_time(before):
            raise HTTPException(status_code=422, detail="before must be an ISO-8601 timestamp")
        query["created_at"] = {"$lt": before}
    rows = await db.member_messages.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=limit + 1)
    has_more = len(rows) > limit
    rows = rows[:limit]
    if await _recipient_is_focusing(user["user_id"]):
        return _focus_held_response()
    return {"messages": rows, "next_before": rows[-1]["created_at"] if has_more else None}


@router.post("/api/member-messages/conversations/{conversation_id}/read")
async def mark_read(conversation_id: str, request: Request):
    user = await _get_user(request)
    await _conversation_for_member(conversation_id, user["user_id"])
    if await _recipient_is_focusing(user["user_id"]):
        return {"marked_read": 0, "focus_held": True}
    await _release_for_recovery(user["user_id"])
    if await _recipient_is_focusing(user["user_id"]):
        return {"marked_read": 0, "focus_held": True}
    # Keep the final check adjacent to the state-changing write.  Reads remain
    # fail closed; this prevents the normal focus-start race from consuming
    # unread state in the first place.
    if await _recipient_is_focusing(user["user_id"]):
        return {"marked_read": 0, "focus_held": True}
    read_at = _iso(_now())
    result = await db.member_messages.update_many(
        {"conversation_id": conversation_id, "recipient_user_id": user["user_id"],
         "delivery_state": "released", "read_at": None},
        {"$set": {"read_at": read_at}},
    )
    if await _recipient_is_focusing(user["user_id"]):
        # Restore only rows changed by this request if focus started in the
        # narrow update window.
        await db.member_messages.update_many(
            {"conversation_id": conversation_id, "recipient_user_id": user["user_id"],
             "read_at": read_at},
            {"$set": {"read_at": None}},
        )
        return {"marked_read": 0, "focus_held": True}
    return {"marked_read": result.modified_count}


@router.post("/api/member-messages/conversations/{conversation_id}/mute")
async def mute_conversation(conversation_id: str, request: Request):
    user = await _get_user(request)
    await _conversation_for_member(conversation_id, user["user_id"])
    await db.member_message_conversations.update_one(
        {"conversation_id": conversation_id}, {"$addToSet": {"muted_by": user["user_id"]}}
    )
    return {"muted": True}


@router.post("/api/member-messages/conversations/{conversation_id}/unmute")
async def unmute_conversation(conversation_id: str, request: Request):
    user = await _get_user(request)
    await _conversation_for_member(conversation_id, user["user_id"])
    await db.member_message_conversations.update_one(
        {"conversation_id": conversation_id}, {"$pull": {"muted_by": user["user_id"]}}
    )
    return {"muted": False}
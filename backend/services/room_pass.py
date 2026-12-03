"""Free weekly Room pass.

Members on the Free plan (trial ended, no subscription) get ONE community
Sprint or live Room join per calendar week. Weeks are UTC and start Monday
00:00. Pro members are never counted.

The claim is a single document per member per week in ``room_passes`` whose
``_id`` is ``"<user_id>:<week_start_iso>"``. Mongo's unique ``_id`` makes the
claim atomic: two concurrent joins cannot both win the week.

Re-entering the SAME room (same ``room_key``) within ``REENTRY_WINDOW`` of the
claim is allowed, so a dropped connection or a page refresh never burns the
member's week.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from db import db as shared_db
from services.freemium import has_pro_access

REENTRY_WINDOW = timedelta(hours=3)
USED_MESSAGE = "Your free Room Sprint this week is used. It renews Monday."


def _now() -> datetime:
    return datetime.now(timezone.utc)


def week_start(now: Optional[datetime] = None) -> datetime:
    """Monday 00:00 UTC of the week containing ``now``."""
    now = (now or _now()).astimezone(timezone.utc)
    monday = now - timedelta(days=now.weekday())
    return monday.replace(hour=0, minute=0, second=0, microsecond=0)


def resets_at(now: Optional[datetime] = None) -> datetime:
    return week_start(now) + timedelta(days=7)


def pass_id(user_id: str, now: Optional[datetime] = None) -> str:
    return f"{user_id}:{week_start(now).isoformat()}"


def _parse(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _reentry_allowed(doc: Optional[dict], room_key: Optional[str], now: datetime) -> bool:
    if not doc or not room_key or doc.get("room_key") != room_key:
        return False
    claimed = _parse(doc.get("claimed_at"))
    return bool(claimed and timedelta(0) <= now - claimed <= REENTRY_WINDOW)


async def status(user: dict, database=None) -> dict:
    """``{"pro", "available", "resets_at"}`` for the member's current week."""
    database = database if database is not None else shared_db
    if await has_pro_access(user, database):
        return {"pro": True, "available": True, "resets_at": None}
    now = _now()
    doc = await database.room_passes.find_one({"_id": pass_id(user["user_id"], now)})
    result = {
        "pro": False,
        "available": doc is None,
        "resets_at": resets_at(now).isoformat(),
    }
    if doc:
        # Lets the client say "rejoin <room>" while the re-entry window is open.
        result["room_key"] = doc.get("room_key")
        claimed = _parse(doc.get("claimed_at"))
        if claimed and now - claimed <= REENTRY_WINDOW:
            result["reentry_until"] = (claimed + REENTRY_WINDOW).isoformat()
    return result


async def ensure_room_access(user: dict, database=None, *, room_key: Optional[str] = None) -> Optional[str]:
    """Allow Pro, or claim this week's free Room pass; else raise 402.

    Returns the pass ``_id`` when THIS call created the claim (so a caller can
    ``release`` it if the join then fails for an unrelated reason), otherwise
    ``None`` (Pro, or an allowed same-room re-entry).
    """
    database = database if database is not None else shared_db
    if await has_pro_access(user, database):
        return None
    now = _now()
    claim_id = pass_id(user["user_id"], now)
    doc = {
        "_id": claim_id,
        "user_id": user["user_id"],
        "week_start": week_start(now).isoformat(),
        "room_key": room_key,
        "claimed_at": now.isoformat(),
    }
    try:
        await database.room_passes.insert_one(doc)
    except DuplicateKeyError:
        existing = await database.room_passes.find_one({"_id": claim_id})
        if _reentry_allowed(existing, room_key, now):
            return None
        raise HTTPException(status_code=402, detail={
            "code": "room_pass_used",
            "message": USED_MESSAGE,
            "resets_at": resets_at(now).isoformat(),
        })
    await _record_use(database, user, room_key, now)
    return claim_id


async def release(claim_id: Optional[str], database=None) -> None:
    """Give the week back when the join failed after the claim was written."""
    if not claim_id:
        return
    database = database if database is not None else shared_db
    try:
        await database.room_passes.delete_one({"_id": claim_id})
    except Exception:
        pass


async def attach_session(claim_id: Optional[str], session_id: Optional[str], database=None) -> None:
    """Record which community Sprint session a claim paid for (best-effort)."""
    if not claim_id or not session_id:
        return
    database = database if database is not None else shared_db
    try:
        await database.room_passes.update_one(
            {"_id": claim_id}, {"$set": {"session_id": session_id}}
        )
    except Exception:
        pass


async def covers_session(user: dict, session_id: str, database=None) -> bool:
    """True when this week's pass was spent on ``session_id``.

    For the community Sprint room join (``/api/scheduled-rooms/join``), which
    must let a Free member into the Sprint their pass already paid for.
    """
    database = database if database is not None else shared_db
    if not session_id:
        return False
    doc = await database.room_passes.find_one({"_id": pass_id(user["user_id"])})
    return bool(doc and doc.get("session_id") == session_id)


async def _record_use(database, user: dict, room_key: Optional[str], now: datetime) -> None:
    try:
        await database.analytics_events.insert_one({
            "user_id": user.get("user_id"),
            "event": "room_pass_used",
            "event_type": "room_pass_used",
            "properties": {"room_key": room_key, "week_start": week_start(now).isoformat()},
            "event_data": {"room_key": room_key, "week_start": week_start(now).isoformat()},
            "session_id": None,
            "timestamp": now.isoformat(),
            "created_at": now.isoformat(),
        })
    except Exception:
        pass

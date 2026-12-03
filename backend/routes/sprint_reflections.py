"""
Post-sprint accountability check-ins ("what did you actually finish?").

After each completed sprint the post-sprint popup offers a small optional text
box. Whatever the user writes is stored here, keyed by the SAME
``completion_event_id`` the sprint completion itself used, so saves are
idempotent (retries / double-clicks upsert the same row, and re-saving edits
the note rather than duplicating it).

Check-ins are PRIVATE to the user, they are never posted to circle feeds or
shown to other room members. They surface only on the user's own Results tab
as a per-sprint ledger.
"""

from __future__ import annotations

import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from pymongo.errors import DuplicateKeyError

from db import db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["sprint-reflections"])

JWT_SECRET = os.environ["JWT_SECRET"]

MAX_TEXT_LEN = 500
MAX_TITLE_LEN = 200
MAX_PER_DAY = 40          # soft cap: nobody honestly completes >40 sprints/day
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# ---- auth (same pattern as routes/live_rooms.py / cowork_history.py) ---------
async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid session")
    user_id = payload.get("user_id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid session")
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")
    return user


class ReflectionSave(BaseModel):
    completion_event_id: str
    text: str
    local_date: Optional[str] = None
    task_title: Optional[str] = None
    sprint_minutes: Optional[int] = None
    commitment_id: Optional[str] = None


def _safe_doc(doc: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Whitelist + coerce one stored reflection for the API response.

    Per-doc hardening: one malformed legacy row must never 500 the whole list.
    """
    try:
        return {
            "reflection_id": str(doc.get("reflection_id") or ""),
            "date": str(doc.get("date") or ""),
            "text": str(doc.get("text") or ""),
            "task_title": str(doc.get("task_title") or "") or None,
            "commitment_id": str(doc.get("commitment_id") or "") or None,
            "sprint_minutes": (
                int(doc["sprint_minutes"])
                if isinstance(doc.get("sprint_minutes"), (int, float))
                else None
            ),
            "created_at": str(doc.get("created_at") or ""),
            "updated_at": str(doc.get("updated_at") or "") or None,
        }
    except Exception as e:  # noqa: BLE001, field names only, never user input
        logger.warning(f"Skipping malformed sprint_reflection row: {type(e).__name__}")
        return None


@router.post("/api/sprints/reflection")
async def save_reflection(data: ReflectionSave, request: Request):
    user = await _get_user(request)

    event_id = (data.completion_event_id or "").strip()
    if not event_id or len(event_id) > 100:
        raise HTTPException(status_code=400, detail="Invalid completion event")

    text = (data.text or "").strip()[:MAX_TEXT_LEN]
    if not text:
        raise HTTPException(status_code=400, detail="Write a line about what you finished")

    local_date = (data.local_date or "").strip()
    if not DATE_RE.match(local_date):
        local_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    task_title = (data.task_title or "").strip()[:MAX_TITLE_LEN] or None

    minutes = None
    if isinstance(data.sprint_minutes, int):
        minutes = max(1, min(180, data.sprint_minutes))

    now_iso = datetime.now(timezone.utc).isoformat()

    existing = await db.sprint_reflections.find_one(
        {"user_id": user["user_id"], "completion_event_id": event_id}, {"_id": 0}
    )
    if not existing:
        # Soft daily cap so a misbehaving client can't grow the collection
        # unboundedly. Edits to existing check-ins are always allowed.
        today_count = await db.sprint_reflections.count_documents(
            {"user_id": user["user_id"], "date": local_date}
        )
        if today_count >= MAX_PER_DAY:
            raise HTTPException(status_code=429, detail="Daily check-in limit reached")

    update = {
        "$set": {
            "text": text,
            "task_title": task_title,
            "sprint_minutes": minutes,
            "updated_at": now_iso,
        },
        "$setOnInsert": {
            "reflection_id": str(uuid.uuid4()),
            "user_id": user["user_id"],
            "completion_event_id": event_id,
            "date": local_date,
            "created_at": now_iso,
        },
    }
    # A missing/stale link never blocks the optional note. Do not attach
    # another member's Commitment, and do not erase a prior link on old clients.
    commitment_id = (data.commitment_id or "").strip()
    if commitment_id and len(commitment_id) <= 100:
        owned = await db.commitments.find_one(
            {"id": commitment_id, "user_id": user["user_id"]}, {"_id": 1}
        )
        if owned:
            update["$set"]["commitment_id"] = commitment_id
    try:
        await db.sprint_reflections.update_one(
            {"user_id": user["user_id"], "completion_event_id": event_id},
            update,
            upsert=True,
        )
    except DuplicateKeyError:
        # Two concurrent first-time saves raced the unique index; the loser
        # simply becomes an edit of the winner's doc.
        await db.sprint_reflections.update_one(
            {"user_id": user["user_id"], "completion_event_id": event_id},
            {"$set": update["$set"]},
        )

    saved = await db.sprint_reflections.find_one(
        {"user_id": user["user_id"], "completion_event_id": event_id}, {"_id": 0}
    )
    return {"status": "saved", "reflection": _safe_doc(saved) if saved else None}


@router.get("/api/sprints/reflections")
async def list_reflections(request: Request, limit: int = 30):
    user = await _get_user(request)
    limit = max(1, min(100, limit))

    docs = await (
        db.sprint_reflections.find({"user_id": user["user_id"]}, {"_id": 0})
        .sort("created_at", -1)
        .limit(limit)
        .to_list(limit)
    )
    out = [d for d in (_safe_doc(doc) for doc in docs) if d and d["text"]]
    return {"reflections": out}

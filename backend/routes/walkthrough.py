"""Account-scoped walkthrough preferences. This never grants workspace access."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db

router = APIRouter(prefix="/api/walkthrough", tags=["walkthrough"])
_get_user = None
_verify_admin = None
VERSION = 1


def init_walkthrough_router(get_user, verify_admin):
    global _get_user, _verify_admin
    _get_user = get_user
    _verify_admin = verify_admin


async def _account(request):
    if _get_user is None:
        raise HTTPException(503, "Walkthrough unavailable")
    return await _get_user(request)


async def _role(user, request):
    # Memberships, not a client-supplied label, select the introduction.
    base = {"user_id": user["user_id"], "status": "active"}
    if await db.partner_memberships.find_one({**base, "role": "mentor"}, {"_id": 1}):
        return "coach"
    if user.get("is_team_admin") or await db.partner_memberships.find_one(
        {**base, "role": "admin"}, {"_id": 1}
    ):
        return "leader"
    if _verify_admin:
        try:
            await _verify_admin(request)
            return "coach"
        except HTTPException as exc:
            if exc.status_code not in (401, 403):
                raise
    return "member"


@router.get("")
async def get_walkthrough(request: Request):
    user = await _account(request)
    stored = await db.users.find_one(
        {"user_id": user["user_id"]}, {"_id": 0, "walkthrough": 1}
    ) or {}
    state = stored.get("walkthrough") or {}
    status = state.get("status") if state.get("version") == VERSION else "new"
    if status not in ("completed", "skipped"):
        status = "new"
    completed = await db.sprint_logs.find_one(
        {"user_id": user["user_id"], "completed": True}, {"_id": 1}
    )
    return {
        "version": VERSION, "status": status,
        "eligible": status == "new" and completed is None and not user.get("is_demo"),
        "role": await _role(user, request),
    }


class WalkthroughAnswer(BaseModel):
    status: Literal["completed", "skipped"]


@router.put("")
async def save_walkthrough(body: WalkthroughAnswer, request: Request):
    user = await _account(request)
    query = {"user_id": user["user_id"]}
    if body.status == "skipped":
        # Replaying or a stale second device cannot downgrade completion.
        query["walkthrough.status"] = {"$ne": "completed"}
    await db.users.update_one(query, {"$set": {"walkthrough": {
        "version": VERSION, "status": body.status,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }}})
    stored = await db.users.find_one(
        {"user_id": user["user_id"]}, {"_id": 0, "walkthrough": 1}
    ) or {}
    return {"version": VERSION, "status": (stored.get("walkthrough") or {}).get("status", body.status)}

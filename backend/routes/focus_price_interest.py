"""One-time first-login question about a potential daily focus price."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db

router = APIRouter(prefix="/api/focus-price-interest", tags=["focus-price-interest"])
_get_user = None
_verify_admin = None

# Existing members should not be interrupted by a newly introduced first-login question.
FIRST_LOGIN_ROLLOUT = datetime(2026, 9, 30, 15, 38, tzinfo=timezone.utc)


def init_focus_price_interest_router(get_user_from_request, verify_admin):
    global _get_user, _verify_admin
    _get_user = get_user_from_request
    _verify_admin = verify_admin


async def _account(request: Request):
    if _get_user is None:
        raise HTTPException(503, "Survey unavailable")
    return await _get_user(request)


def _eligible(user: dict) -> bool:
    created = user.get("created_at")
    try:
        if isinstance(created, str):
            created = datetime.fromisoformat(created.replace("Z", "+00:00"))
        if not isinstance(created, datetime):
            return False
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        return (
            created >= FIRST_LOGIN_ROLLOUT
            and not user.get("is_demo")
            and not user.get("daily_focus_price_interest")
        )
    except ValueError:
        return False


class InterestAnswer(BaseModel):
    answer: Literal["yes", "no", "not_now"]


@router.get("")
async def get_interest(request: Request):
    user = await _account(request)
    return {"eligible": _eligible(user)}


@router.post("")
async def record_interest(body: InterestAnswer, request: Request):
    user = await _account(request)
    if not _eligible(user):
        return {"eligible": False}
    result = await db.users.update_one(
        {
            "user_id": user["user_id"],
            "daily_focus_price_interest": {"$exists": False},
        },
        {"$set": {
            "daily_focus_price_interest": {
                "answer": body.answer,
                "answered_at": datetime.now(timezone.utc).isoformat(),
            },
        }},
    )
    # A concurrent response has already won; never overwrite it.
    return {"eligible": False, "recorded": bool(result.modified_count)}


@router.get("/summary")
async def get_interest_summary(request: Request):
    if _verify_admin is None:
        raise HTTPException(503, "Survey summary unavailable")
    await _verify_admin(request)
    rows = await db.users.aggregate([
        {"$match": {"daily_focus_price_interest.answer": {"$in": ["yes", "no", "not_now"]}}},
        {"$group": {"_id": "$daily_focus_price_interest.answer", "count": {"$sum": 1}}},
    ]).to_list(length=3)
    counts = {"yes": 0, "no": 0, "not_now": 0}
    for row in rows:
        counts[row["_id"]] = row["count"]
    return {"total": sum(counts.values()), "counts": counts}
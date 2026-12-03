"""Explicit, authenticated enrollment in the free OneDay member experience.

Active OneDay members keep complimentary access without changing personal
subscriptions. Rows retain ``source: ONEDAY_OPEN_ACCESS_SOURCE`` for provenance.
"""
from datetime import datetime, timezone

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from db import db
from services.oneday_membership import (
    ONEDAY_OPEN_ACCESS_SOURCE,
    resolve_oneday_membership,
)


async def join_oneday(user: dict) -> None:
    user_id = user["user_id"]
    record = await db.oneday_memberships.find_one({"user_id": user_id})
    if record and record.get("status") != "active":
        raise HTTPException(403, "Your OneDay access is inactive. Please contact support.")
    if await resolve_oneday_membership(user):
        return
    # Stable identity makes concurrent first visits idempotent. Never update an
    # existing record, staff role, or Stripe/personal subscription fields.
    try:
        await db.oneday_memberships.update_one(
            {"_id": f"oneday-open:{user_id}"},
            {"$setOnInsert": {
                "user_id": user_id,
                "role": "student",
                "staff_role": None,
                "status": "active",
                # Preserve enrollment provenance on existing and new rows.
                "source": ONEDAY_OPEN_ACCESS_SOURCE,
                "created_at": datetime.now(timezone.utc),
                "setup_required": True,
            }},
            upsert=True,
        )
    except DuplicateKeyError:
        # An invitation or another tab may have enrolled the same user.
        # Resolve its authoritative status below rather than overwriting it.
        pass
    # A revoked record remains authoritative, including a concurrent revocation.
    if not await resolve_oneday_membership(user):
        raise HTTPException(403, "Your OneDay access is inactive. Please contact support.")

"""
Public aggregate stats, honest, cached, unauthenticated numbers for the
marketing landing "stats band". Aggregate-only: no per-user or identifying data.

Sources of truth (same as the rest of the app):
  - completed_commitments : count of db.commitments {completed: True}
  - sprints_completed : count of db.sprint_logs {completed: True}
  - circles           : count of db.circles

Legacy fields (commitments, focus_hours, and members) remain available for
existing consumers. The authenticated home community card uses completed
commitments and completed sprints from the full history of the app.

Cached in-process for a few minutes so cold homepage traffic never hammers Mongo.
The frontend decides whether each number is credible enough to display (it hides
any metric that is below a believable threshold rather than showing weak proof).
"""

from __future__ import annotations

import time
import logging
from typing import Any, Dict

from fastapi import APIRouter

from db import db

logger = logging.getLogger(__name__)
router = APIRouter()

_CACHE: Dict[str, Any] = {"at": 0.0, "data": None}
_TTL = 300.0  # 5 minutes


@router.get("/api/stats/public")
async def public_stats():
    """PUBLIC, unauthenticated aggregate counters for marketing social proof."""
    now = time.time()
    cached = _CACHE["data"]
    if cached is not None and (now - float(_CACHE["at"])) < _TTL:
        return cached

    sprints_completed = 0
    commitments = 0
    completed_commitments = 0
    circles = 0
    focus_hours = 0
    members = 0

    try:
        commitments = await db.commitments.count_documents({})
    except Exception as e:  # never let a marketing counter take down the route
        logger.info("public_stats: commitment count failed: %s", e)

    try:
        completed_commitments = await db.commitments.count_documents({"completed": True})
    except Exception as e:  # never let a marketing counter take down the route
        logger.info("public_stats: completed commitment count failed: %s", e)

    try:
        sprints_completed = await db.sprint_logs.count_documents({"completed": True})
    except Exception as e:  # never let a marketing counter take down the route
        logger.info("public_stats: sprint count failed: %s", e)

    try:
        cursor = db.sprint_logs.aggregate([
            {"$match": {"completed": True}},
            {"$group": {"_id": None, "minutes": {"$sum": "$duration_minutes"}}},
        ])
        agg = await cursor.to_list(length=1)
        total_minutes = int((agg[0]["minutes"] if agg else 0) or 0)
        focus_hours = total_minutes // 60
    except Exception as e:
        logger.info("public_stats: focus minutes failed: %s", e)

    try:
        members = await db.users.count_documents({})
    except Exception as e:
        logger.info("public_stats: member count failed: %s", e)

    try:
        circles = await db.circles.count_documents({})
    except Exception as e:
        logger.info("public_stats: circle count failed: %s", e)

    data = {
        "commitments": int(commitments),
        "completed_commitments": int(completed_commitments),
        "sprints_completed": int(sprints_completed),
        "circles": int(circles),
        "focus_hours": int(focus_hours),
        "members": int(members),
    }
    _CACHE["at"] = now
    _CACHE["data"] = data
    return data

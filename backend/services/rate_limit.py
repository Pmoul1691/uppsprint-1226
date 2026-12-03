"""Per-user, per-feature rate limiting for paid-LLM endpoints.

Fixed-window counters stored in Mongo (``db.rate_limits``) so limits hold
across multiple uvicorn workers (prod runs ``--workers 4``; in-memory counters
would be per-process and therefore wrong). The counter increment is a single
atomic ``find_one_and_update`` upsert; a unique index on
(user_id, feature, window_start) guarantees one counter doc per window even
when concurrent first-requests race (the loser retries once on
DuplicateKeyError). A TTL index on ``expires_at`` garbage-collects old
windows. Both indexes are registered in ``server.py::_create_db_indexes_impl``.

Fail-open by design: if Mongo itself errors (outage), the request proceeds,
rate limiting is a cost guard, not a security boundary, and blocking all AI
features during a DB blip would be worse than briefly not enforcing caps.
"""
import logging
import time
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from db import db

logger = logging.getLogger(__name__)


async def check_rate_limit(
    user_id: str,
    feature: str,
    max_calls: int,
    window_seconds: int,
) -> None:
    """Raise HTTPException 429 (with Retry-After) once a user exceeds
    ``max_calls`` requests for ``feature`` within the current fixed window."""
    now = time.time()
    window_start = int(now // window_seconds) * window_seconds
    window_end = window_start + window_seconds
    # TTL cleanup an hour after the window closes (no need to be exact).
    expires_at = datetime.fromtimestamp(window_end, tz=timezone.utc) + timedelta(hours=1)

    doc = None
    try:
        for attempt in (0, 1):
            try:
                doc = await db.rate_limits.find_one_and_update(
                    {"user_id": user_id, "feature": feature, "window_start": window_start},
                    {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": expires_at}},
                    upsert=True,
                    return_document=ReturnDocument.AFTER,
                )
                break
            except DuplicateKeyError:
                # Two first-requests raced the upsert; the unique index made one
                # lose. Retry once, the doc now exists so $inc will succeed.
                if attempt:
                    raise
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"rate_limit check failed for feature={feature}: {type(e).__name__}")
        return  # fail open (cost guard, not auth)

    count = int((doc or {}).get("count", 1))
    if count > max_calls:
        retry_after = max(1, int(window_end - now))
        minutes = max(1, retry_after // 60)
        raise HTTPException(
            status_code=429,
            detail=(
                "You've reached the limit for this feature right now. "
                f"Please try again in about {minutes} minute{'s' if minutes != 1 else ''}."
            ),
            headers={"Retry-After": str(retry_after)},
        )

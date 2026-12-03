"""Focus-page AI endpoints.

POST /api/focus/suggest-intention, the sprint intention assistant: picks ONE
open commitment worth the user's next sprint and sharpens it into a concrete
intention. Open commitments only in v1 (Google Tasks deferred).

Honest failure contract: if the model is unavailable or returns garbage the
endpoint 503s, it never fabricates a suggestion. With zero open commitments it
returns {"suggestion": null} so the UI can say "all caught up".
"""

import os
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db
from services.rate_limit import check_rate_limit
from services.rhythm_stats import get_user_rhythm_stats
from services.sprint_intention import generate_sprint_intention, IntentionError
from services.capacity_model import (
    current_slot_for_time,
    slot_bands_for,
    build_day_sequence,
    sequencing_basis,
    normalize_chronotype,
    effective_capacity,
)
from services.cognitive_popup import measured_window_for_slot
from services.user_time import resolve_capacity_timezone

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/focus", tags=["focus-ai"])

JWT_SECRET = os.environ["JWT_SECRET"]


# Auth (mirrors routes/sprint_plans.py::_get_user)
async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def _slot_context_for(
    chronotype: Any,
    local_time: Any,
    measured_window: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """Current sprint slot + its capacity band for this chronotype, or None when
    the local time is in a rest/lunch gap or outside the 6-slot grid.

    Carries the user's measured strength for this window (via effective_capacity)
    so the bias never sequences them into a decline their own data contradicts
    (spec Part 5 honesty guardrail). low_confidence True => defer to the declared
    chronotype band, which anchors the day from day one."""
    slot = current_slot_for_time(local_time)
    if not slot:
        return None
    bands = slot_bands_for(chronotype)
    if slot < 1 or slot > len(bands):
        return None
    eff = effective_capacity(local_time, chronotype, measured_window)
    return {
        "slot": slot,
        "band_level": bands[slot - 1],
        "chronotype": normalize_chronotype(chronotype),
        "measured_strength": eff.get("measured_strength"),
        "low_confidence": eff.get("low_confidence", True),
    }


class SuggestIntentionBody(BaseModel):
    duration_minutes: Optional[int] = 75


class FirstStepBody(BaseModel):
    commitment_id: Optional[str] = None
    intention: Optional[str] = None
    duration_minutes: Optional[int] = 75


@router.post("/suggest-intention")
async def suggest_intention(request: Request, body: SuggestIntentionBody):
    user = await _get_user(request)
    await check_rate_limit(user["user_id"], "focus-suggest-intention", 30, 3600)

    duration = body.duration_minutes or 75
    if duration < 5 or duration > 180:
        duration = 75

    commitments = await db.commitments.find(
        {"user_id": user["user_id"], "completed": {"$ne": True}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(60)
    if not commitments:
        return {"suggestion": None}

    try:
        rhythm = await get_user_rhythm_stats(db, user)
    except Exception as e:
        logger.warning(f"Rhythm stats failed for suggest-intention (continuing without): {e}")
        rhythm = {}

    # Resolve the user's real timezone. No silent Eastern default: with no
    # resolvable timezone we do not assert a local time or bias the pick by slot.
    tz_name, _tz_src = resolve_capacity_timezone(user)
    if tz_name:
        local = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name))
        local_now_str = local.strftime("%A %I:%M %p")
        # Bias the pick toward the current sprint slot's capacity band (peak/high
        # -> hardest work; low/lowest -> lighter work). Deterministic; None in gap
        # time. Reconcile with the user's measured window for THIS slot so we never
        # bias them into a decline their own data contradicts (degrades to
        # population).
        slot = current_slot_for_time(local)
        try:
            measured_window = measured_window_for_slot(rhythm.get("by_hour"), slot)
        except Exception:
            measured_window = None
        slot_context = _slot_context_for(user.get("chronotype"), local, measured_window)
    else:
        local_now_str = "not set"
        slot_context = None

    try:
        suggestion = await generate_sprint_intention(
            commitments=commitments,
            rhythm=rhythm,
            local_now_str=local_now_str,
            duration_minutes=duration,
            slot_context=slot_context,
        )
    except IntentionError as e:
        logger.warning(f"Sprint intention unavailable for {user.get('email')}: {e}")
        raise HTTPException(status_code=503, detail="Coach is unavailable right now. Try again in a moment.")

    # Record the recommendation into the coach history (best-effort) so the
    # Coach tab shows recent recommendations with their reasoning.
    try:
        from routes.coach import record_interaction
        await record_interaction(user["user_id"], {
            "kind": "recommendation",
            "intention": suggestion.get("intention"),
            "reason": suggestion.get("reason"),
            "first_step": suggestion.get("first_step"),
        })
    except Exception as e:
        logger.warning(f"Failed to record coach recommendation: {e}")

    return {"suggestion": suggestion, "slot_context": slot_context}


@router.post("/first-step")
async def first_step(request: Request, body: FirstStepBody):
    """First Step Generator (A3) for a MANUALLY chosen commitment/intention.

    Fail-soft by design: always 200. Returns {"first_step": null} when the model
    is unavailable or has nothing to say, a missing step must never block the
    user from starting their sprint.
    """
    user = await _get_user(request)
    await check_rate_limit(user["user_id"], "focus-first-step", 30, 3600)

    duration = body.duration_minutes or 75
    if duration < 5 or duration > 180:
        duration = 75

    commitment = None
    if body.commitment_id:
        commitment = await db.commitments.find_one(
            {"user_id": user["user_id"], "id": body.commitment_id}, {"_id": 0}
        )
    intention = (body.intention or "").strip()
    if not commitment and not intention:
        return {"first_step": None}

    from services.first_step import generate_first_step

    step = await generate_first_step(
        intention=intention, commitment=commitment, duration_minutes=duration
    )
    return {"first_step": step}


@router.get("/day-plan")
async def day_plan(request: Request):
    """The "here's your day" card: place the day's open commitments into the six
    fixed sprint slots so the hardest, highest-value work lands in the user's
    peak-capacity slot and lighter work routes to the lowest slots.

    Deterministic (services.capacity_model.build_day_sequence), no model call.
    A recommendation the user can override, anchored on the declared chronotype
    from day one. `current_slot` marks the slot happening right now, or null in a
    rest/lunch gap.
    """
    user = await _get_user(request)

    commitments = await db.commitments.find(
        {"user_id": user["user_id"], "completed": {"$ne": True}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(60)

    chronotype = normalize_chronotype(user.get("chronotype"))
    sequence = build_day_sequence(commitments, chronotype)
    basis = sequencing_basis(commitments)

    # No silent Eastern default: without a resolvable timezone we cannot honestly
    # say which slot is happening now, so current_slot is null and the client is
    # told the timezone is required.
    tz_name, _tz_src = resolve_capacity_timezone(user)
    if tz_name:
        local = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_name))
        current_slot = current_slot_for_time(local)
        timezone_required = False
    else:
        current_slot = None
        timezone_required = True

    return {
        "chronotype": chronotype,
        "current_slot": current_slot,
        "sequence": sequence,
        "sequencing_basis": basis,
        "timezone_required": timezone_required,
    }

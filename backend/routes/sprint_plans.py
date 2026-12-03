"""
Sprint Plans provide AI-generated, goal-oriented daily objective plans.

A user states a goal + a target date + how many days/week they will sprint. The
app generates (server-side, one Claude call) a structured plan: a feasibility
verdict, phases, weekly milestones, and ONE concrete objective per chosen sprint
day. Today's objective is surfaced as the committed task inside a Sprint Room;
after the session the user marks it done/skipped and a scoreboard tracks progress.

This module is purely additive. It never touches the existing Sprint Room
mechanics. It reuses:
  - the existing JWT auth (Bearer), using the same decode pattern as routes/sprint_rooms.py
  - the existing "commitments" surface for pre-filling today's objective
  - the existing Google Calendar write tokens (no new scope / re-consent)

Storage is MongoDB (collections: sprint_plans, sprint_plan_objectives,
sprint_plan_events). phases + weekly_milestones are embedded on the plan doc;
daily objectives live in their own collection because they are mutated and
queried individually (by date) and carry per-objective calendar event ids.
Progress is COMPUTED at read time, never stored.

The feature is launched for members. Rollout controls remain available as an
emergency off switch or an explicit cohort restriction:
  - SPRINT_PLANS_ENABLED defaults to enabled; an explicit false value disables it
  - SPRINT_PLANS_COHORT limits access when set
  - admins (is_admin) always have access

CAS / concurrency contract (Task #26)
--------------------------------------
gen_token is a monotonic integer on every sprint_plans doc. Every mutation that
can supersede an in-flight generation MUST bump gen_token atomically as part of
its own write. This turns every generation into a fenced read-modify-write:

  • create_plan:          initialises gen_token = 0 on insert.
  • generate_plan_endpoint:
      – claims the slot with "$or": [{gen_token: prev}, {gen_token: {$exists:false}}]
        so that legacy docs (field absent) are treated as token=0 and claimed.
      – atomically sets gen_token = our_token + 1 on claim.
      – ALL subsequent writes (success/unrealistic/error-recovery/materialize)
        filter on gen_token == our_token, so a superseded worker writes 0 rows.
  • revise_plan:          bumps gen_token unconditionally to invalidate in-flight.
  • _recover_stale_generating: bumps gen_token when forcing status back to draft,
      so the old crashed worker's token is dead even if it somehow wakes up.

The materialization claim step (token-fenced update_one that advances status from
"generating" → "materializing") prevents a second concurrent materializer from
running _materialize_objectives even after the check-then-act window. The
calendar clear happens AFTER the claim and BEFORE the objective delete/insert so
event IDs are always still present when we call clear.
"""

from __future__ import annotations

import os
import uuid
import logging
from datetime import datetime, date, timezone, timedelta
from typing import Any, Dict, List, Literal, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

from db import db
from services.rate_limit import check_rate_limit
from services.sprint_plan_generator import generate_plan, PlanGenerationError
from services.sprint_plan_readiness import (
    migration_error,
    sprint_plan_indexes_ready,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sprint-plans", tags=["sprint-plans"])

JWT_SECRET = os.environ["JWT_SECRET"]

# An objective must be finishable in ONE Sprint Room focus phase. A sprint is a
# 90-min ultradian block = 75 min focus + 15 min recovery (see sprint_windows.py),
# so the working budget per objective is the 75-min focus phase.
OBJECTIVE_DURATION_MIN = 75

VALID_PLAN_STATUSES = {"draft", "generating", "materializing", "needs_confirmation", "active", "archived"}
NON_ARCHIVED = {"draft", "generating", "materializing", "needs_confirmation", "active"}
MAX_NON_ARCHIVED_PLANS_PER_OWNER = 5
CAPACITY_RECORD_TYPE = "sprint_plan_capacity_slot"
CAPACITY_RESERVATION_MINUTES = 5
VALID_URGENCIES = {"High", "Medium", "Low"}
URGENCY_SORT_ORDER = {"High": 0, "Medium": 1, "Low": 2}

# A plan stuck in "generating" or "materializing" is a crashed/killed generation
# run (a healthy run finishes in well under this). Without recovery the frontend
# shows the generating spinner forever with no way out.
STALE_GENERATING_MINUTES = 15
UNPUBLISHED_OBJECTIVE_TTL_HOURS = 24

# Mongo filter helper: match a gen_token field that is either equal to `value`
# OR absent (legacy docs created before the field was added, treated as 0).
def _token_filter(field: str, value: int) -> Any:
    """Return a Mongo filter that matches field==value OR field missing.
    Only use this for value==0 (initial token); for value>0 an absent field
    cannot match, so a plain equality filter is correct and safer."""
    if value == 0:
        return {"$or": [{field: 0}, {field: {"$exists": False}}]}
    return {field: value}


def _active_objective_filter(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Select only the immutable objective set currently published by the plan.

    Legacy plans have no pointer and own only objectives without an
    ``objective_set_id``. An explicit null pointer means no set is published.
    """
    if "active_objective_set_id" in doc:
        set_id = doc.get("active_objective_set_id")
        if set_id:
            return {"objective_set_id": set_id}
        return {"objective_set_id": {"$in": []}}
    return {"objective_set_id": {"$exists": False}}


def _objective_belongs_to_active_set(
    plan_doc: Dict[str, Any],
    objective_doc: Dict[str, Any],
) -> bool:
    if "active_objective_set_id" in plan_doc:
        active_set_id = plan_doc.get("active_objective_set_id")
        return bool(active_set_id) and objective_doc.get("objective_set_id") == active_set_id
    return "objective_set_id" not in objective_doc


async def _claim_user_mutation(
    doc: Dict[str, Any],
    user_id: str,
    *,
    require_active_set: bool = False,
) -> int:
    """Invalidate older generators before a user mutation touches plan data.

    The plan token and active-set pointer are checked atomically. Once this
    update wins, any generator that started earlier can stage an isolated set
    but cannot publish it.
    """
    current_token = doc.get("gen_token") or 0
    new_token = current_token + 1
    claim_filter: Dict[str, Any] = {
        "plan_id": doc["plan_id"],
        "user_id": user_id,
        "status": {"$nin": ["archived", "materializing"]},
        **_token_filter("gen_token", current_token),
    }
    if require_active_set:
        if "active_objective_set_id" in doc:
            claim_filter["active_objective_set_id"] = doc.get("active_objective_set_id")
        else:
            claim_filter["active_objective_set_id"] = {"$exists": False}
    result = await db.sprint_plans.update_one(
        claim_filter,
        {
            "$set": {
                "gen_token": new_token,
                "updated_at": _now_iso(),
            }
        },
    )
    if result.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="The plan is finishing another update. Try again.",
        )
    return new_token


def _objective_mutation_filter(
    plan_id: str,
    objective_id: str,
    user_id: str,
    objective_doc: Dict[str, Any],
    mutation_token: int,
) -> Dict[str, Any]:
    """Fence one objective write so an older paused request cannot write last."""
    objective_filter: Dict[str, Any] = {
        "objective_id": objective_id,
        "plan_id": plan_id,
        "user_id": user_id,
        "$or": [
            {"mutation_token": {"$lt": mutation_token}},
            {"mutation_token": {"$exists": False}},
        ],
    }
    if "objective_set_id" in objective_doc:
        objective_filter["objective_set_id"] = objective_doc.get("objective_set_id")
    else:
        objective_filter["objective_set_id"] = {"$exists": False}
    return objective_filter


def _raise_objective_mutation_conflict() -> None:
    raise HTTPException(
        status_code=409,
        detail="This commitment was changed by a newer update. Reload and retry.",
    )


async def _recover_stale_generating(doc: Dict[str, Any]) -> Dict[str, Any]:
    """If a plan has sat in 'generating' or 'materializing' past the stale
    window, flip it back to 'draft' so the user lands on the intake form (goal
    preserved) instead of an infinite spinner. Freshly-started generations are
    left alone.

    CAS contract (Task #26 fix 2): we bump gen_token when forcing back to draft.
    This ensures the old crashed worker, if it somehow resumes, will find its
    token no longer matches and will discard rather than write over the recovery."""
    if doc.get("status") not in ("generating", "materializing"):
        return doc
    stale = True
    raw = doc.get("updated_at")
    if raw:
        try:
            updated = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            if updated.tzinfo is None:
                updated = updated.replace(tzinfo=timezone.utc)
            stale = (datetime.now(timezone.utc) - updated) > timedelta(
                minutes=STALE_GENERATING_MINUTES
            )
        except (ValueError, TypeError):
            pass  # unparseable timestamp -> treat as stale
    if not stale:
        return doc

    old_token = doc.get("gen_token") or 0
    new_token = old_token + 1  # invalidates the crashed worker's token

    # CAS filter: match the exact status AND the current gen_token (including
    # legacy-absent-field compat) so we never stomp a generation that just
    # finished or was superseded by another recovery.
    cas_filter: Dict[str, Any] = {
        "plan_id": doc["plan_id"],
        "status": {"$in": ["generating", "materializing"]},
    }
    # Merge the token filter (handles missing-field legacy docs).
    token_clause = _token_filter("gen_token", old_token)
    if "$or" in token_clause:
        cas_filter["$or"] = token_clause["$or"]
    else:
        cas_filter["gen_token"] = token_clause["gen_token"]

    res = await db.sprint_plans.update_one(
        cas_filter,
        {"$set": {"status": "draft", "gen_token": new_token, "updated_at": _now_iso()}},
    )
    if res.modified_count:
        await log_event(
            doc["user_id"], doc["plan_id"], "plan_generation_stale_recovered",
            {"old_token": old_token, "new_token": new_token}
        )
    # Refetch either way: if our CAS lost, the generation just reached a
    # terminal state and the fresh doc is the one the client should see.
    # returning the stale 'generating' snapshot would re-create the spinner.
    return await db.sprint_plans.find_one({"plan_id": doc["plan_id"]}) or doc


# --------------------------------------------------------------------------- #
# Feature flag / cohort gating
# --------------------------------------------------------------------------- #
def _flag_enabled() -> bool:
    raw = os.environ.get("SPRINT_PLANS_ENABLED")
    if raw is None or not raw.strip():
        return True
    return raw.strip().lower() in (
        "1", "true", "yes", "on",
    )


def _cohort() -> set:
    raw = os.environ.get("SPRINT_PLANS_COHORT", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _enabled_for(user: Dict[str, Any]) -> bool:
    """Admins always; otherwise the flag must be on AND (no cohort set => all,
    or cohort set => the user's email is in it)."""
    if user.get("is_admin"):
        return True
    if not _flag_enabled():
        return False
    cohort = _cohort()
    if not cohort:
        return True
    return (user.get("email") or "").strip().lower() in cohort


# --------------------------------------------------------------------------- #
# Auth (mirrors routes/sprint_rooms.py::_get_user)
# --------------------------------------------------------------------------- #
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


async def _require_access(request: Request) -> Dict[str, Any]:
    """Authenticated AND in the Sprint Plans cohort. Returns 404 (not 403) for
    users outside the cohort so the feature stays invisible during rollout."""
    user = await _get_user(request)
    if not _enabled_for(user):
        raise HTTPException(status_code=404, detail="Not found")
    return user


def _require_write_ready() -> None:
    if not sprint_plan_indexes_ready():
        detail = "Sprint Plans are temporarily read-only while storage is prepared. Please retry shortly."
        if migration_error():
            logger.error("Sprint Plan write rejected because index migration failed: %s", migration_error())
        raise HTTPException(status_code=503, detail=detail)


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _user_today(user: Dict[str, Any]) -> date:
    tz = user.get("timezone") or "UTC"
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz)).date()
    except Exception:
        return datetime.now(timezone.utc).date()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_date(s: str) -> date:
    return datetime.strptime(s, "%Y-%m-%d").date()


def _plan_public(doc: Dict[str, Any]) -> Dict[str, Any]:
    doc = dict(doc)
    doc.pop("_id", None)
    # Documents created before urgency existed remain fully usable. New generated
    # values are validated in the generator; this is only a legacy read boundary.
    for key in ("phases", "weekly_milestones"):
        if isinstance(doc.get(key), list):
            doc[key] = [
                {**item, "urgency": _normalized_urgency(item.get("urgency"))}
                if isinstance(item, dict) else item
                for item in doc[key]
            ]
    if isinstance(doc.get("pending_objectives"), list):
        doc["pending_objectives"] = [
            {**item, "urgency": _normalized_urgency(item.get("urgency"))}
            if isinstance(item, dict) else item
            for item in doc["pending_objectives"]
        ]
    return doc


def _normalized_urgency(value: Any) -> str:
    return value if value in VALID_URGENCIES else "Medium"


def _capacity_slot_id(user_id: str, slot: int) -> str:
    return f"sprint-plan-capacity:{user_id}:{slot}"


async def _backfill_capacity_slots(user_id: str) -> None:
    """Assign legacy non-archived plans capacity slots before admitting a new one.

    Slot documents live with plans so account erasure already removes them. A
    slot's `_id` is the standalone-Mongo atomic admission primitive.
    """
    now = _now_iso()
    await db.sprint_plans.delete_many({
        "record_type": CAPACITY_RECORD_TYPE,
        "user_id": user_id,
        "state": "reserved",
        "lease_expires_at": {"$lt": now},
    })
    slots = await db.sprint_plans.find({
        "record_type": CAPACITY_RECORD_TYPE,
        "user_id": user_id,
    }).to_list(length=None)
    # Reconcile the archive→release crash window. Occupied slots are reclaimable
    # only when their referenced real plan is no longer non-archived. Reserved
    # slots are deliberately excluded: they protect the create insert window.
    for slot_doc in slots:
        if slot_doc.get("state") != "occupied":
            continue
        plan_exists = await db.sprint_plans.find_one({
            "plan_id": slot_doc.get("reserved_plan_id"),
            "user_id": user_id,
            "record_type": {"$ne": CAPACITY_RECORD_TYPE},
            "status": {"$in": list(NON_ARCHIVED)},
        }, {"_id": 1})
        if not plan_exists:
            await db.sprint_plans.delete_one({
                "_id": slot_doc["_id"],
                "record_type": CAPACITY_RECORD_TYPE,
                "state": "occupied",
                "reserved_plan_id": slot_doc.get("reserved_plan_id"),
            })

    # Refresh after reconciliation/concurrent changes. Both occupied and fresh
    # reserved records cover their plan id, preventing duplicate backfill slots.
    slots = await db.sprint_plans.find({
        "record_type": CAPACITY_RECORD_TYPE,
        "user_id": user_id,
    }).to_list(length=None)
    covered_plan_ids = {
        slot.get("reserved_plan_id") for slot in slots
        if slot.get("reserved_plan_id")
    }
    legacy = await (
        db.sprint_plans.find({
            "user_id": user_id,
            "record_type": {"$ne": CAPACITY_RECORD_TYPE},
            "status": {"$in": list(NON_ARCHIVED)},
        }).sort("created_at", 1).to_list(length=MAX_NON_ARCHIVED_PLANS_PER_OWNER)
    )
    for plan in legacy:
        if plan["plan_id"] in covered_plan_ids:
            continue
        for slot in range(MAX_NON_ARCHIVED_PLANS_PER_OWNER):
            slot_id = _capacity_slot_id(user_id, slot)
            try:
                await db.sprint_plans.insert_one({
                    "_id": slot_id,
                    "record_type": CAPACITY_RECORD_TYPE,
                    "user_id": user_id,
                    "slot": slot,
                    "state": "occupied",
                    "reserved_plan_id": plan["plan_id"],
                    "created_at": now,
                    "updated_at": now,
                })
                covered_plan_ids.add(plan["plan_id"])
                break
            except DuplicateKeyError:
                existing = await db.sprint_plans.find_one(
                    {"_id": slot_id}, {"reserved_plan_id": 1}
                )
                if existing and existing.get("reserved_plan_id") == plan["plan_id"]:
                    covered_plan_ids.add(plan["plan_id"])
                    break


async def _reserve_plan_capacity(user_id: str, plan_id: str) -> Optional[Dict[str, Any]]:
    """Atomically claim one of five deterministic capacity documents."""
    await _backfill_capacity_slots(user_id)
    now = _now_iso()
    expires = (datetime.now(timezone.utc) + timedelta(
        minutes=CAPACITY_RESERVATION_MINUTES
    )).isoformat()
    reservation_id = uuid.uuid4().hex
    for slot in range(MAX_NON_ARCHIVED_PLANS_PER_OWNER):
        slot_id = _capacity_slot_id(user_id, slot)
        try:
            await db.sprint_plans.insert_one({
                "_id": slot_id,
                "record_type": CAPACITY_RECORD_TYPE,
                "user_id": user_id,
                "slot": slot,
                "state": "reserved",
                "reserved_plan_id": plan_id,
                "reservation_id": reservation_id,
                "lease_expires_at": expires,
                "created_at": now,
                "updated_at": now,
            })
            return {"slot_id": slot_id, "reservation_id": reservation_id}
        except DuplicateKeyError:
            continue
    return None


async def _release_plan_capacity(user_id: str, plan_id: str, reservation_id: Optional[str] = None) -> None:
    query: Dict[str, Any] = {
        "record_type": CAPACITY_RECORD_TYPE,
        "user_id": user_id,
        "reserved_plan_id": plan_id,
    }
    if reservation_id:
        query["reservation_id"] = reservation_id
    await db.sprint_plans.delete_one(query)


def _objective_public(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Expose legacy objectives with the default urgency without rewriting history."""
    out = dict(doc)
    out.pop("_id", None)
    out["urgency"] = _normalized_urgency(out.get("urgency"))
    return out


async def _objectives_for(doc: Dict[str, Any]) -> List[Dict[str, Any]]:
    objective_filter = {
        "plan_id": doc["plan_id"],
        **_active_objective_filter(doc),
    }
    objectives = await (
        db.sprint_plan_objectives.find(objective_filter, {"_id": 0})
        .sort("date", 1)
        .to_list(length=None)
    )
    return [_objective_public(objective) for objective in objectives]


async def _materialize_objectives(
    plan_id: str,
    user_id: str,
    objectives: List[Dict[str, Any]],
    version: int,
    objective_set_id: str,
) -> int:
    """Stage an immutable objective set.

    The plan publishes this set later with one conditional pointer update. A
    stale worker can therefore write only unreachable staging rows; it cannot
    delete or expose a newer worker's objectives.
    """
    now = _now_iso()
    docs = []
    for o in objectives:
        docs.append({
            "objective_id": uuid.uuid4().hex[:12],
            "plan_id": plan_id,
            "user_id": user_id,
            "date": o["date"],
            "objective": o["objective"],
            "definition_of_done": o["definition_of_done"],
            "why_today": o.get("why_today", ""),
            "est_minutes": o.get("est_minutes", OBJECTIVE_DURATION_MIN),
            "urgency": _normalized_urgency(o.get("urgency")),
            "status": "pending",
            "completed_at": None,
            "room_session_id": None,
            "google_event_id": None,
            "plan_version": version,
            "objective_set_id": objective_set_id,
            **(
                {"pending_objective_id": o["pending_objective_id"]}
                if o.get("pending_objective_id") else {}
            ),
            "created_at": now,
            "updated_at": now,
        })
    if docs:
        await db.sprint_plan_objectives.insert_many(docs)
    return len(docs)


async def _clear_calendar_if_synced(
    doc: Dict[str, Any],
    user: Dict[str, Any],
    *,
    force: bool = False,
    all_sets: bool = False,
) -> bool:
    """Clear events belonging to the objective set being retired.

    Objective rows are retained until cleanup succeeds, so transient Calendar
    failures keep their event ids available for a later retry.
    """
    if not force and not (doc.get("settings") or {}).get("calendar_sync_enabled"):
        return True
    try:
        from services.sprint_plan_calendar import clear_future_events
        if all_sets:
            result = await clear_future_events(doc["plan_id"], user)
        else:
            set_id = doc.get("active_objective_set_id")
            result = await clear_future_events(
                doc["plan_id"],
                user,
                objective_set_id=set_id,
                legacy_only="active_objective_set_id" not in doc,
            )
        return not result.get("error") and not result.get("skipped")
    except Exception as e:  # pragma: no cover - cleanup is best-effort
        logger.warning(f"calendar cleanup before objective replace failed ({doc.get('plan_id')}): {e}")
        return False


def _cleanup_set_marker(doc: Dict[str, Any]) -> str:
    return doc.get("active_objective_set_id") or "__legacy__"


async def _remember_calendar_cleanup(
    doc: Dict[str, Any],
    marker: Optional[str] = None,
) -> None:
    await db.sprint_plans.update_one(
        {"plan_id": doc["plan_id"], "user_id": doc["user_id"]},
        {"$addToSet": {
            "calendar_cleanup_pending_set_ids": marker or _cleanup_set_marker(doc)
        }},
    )


async def _retire_calendar_set(doc: Dict[str, Any], user: Dict[str, Any]) -> None:
    if not await _clear_calendar_if_synced(doc, user):
        await _remember_calendar_cleanup(doc)


async def _retry_pending_calendar_cleanup(doc: Dict[str, Any], user: Dict[str, Any]) -> None:
    pending = list(doc.get("calendar_cleanup_pending_set_ids") or [])
    for marker in pending:
        if marker == "__all__":
            cleaned = await _clear_calendar_if_synced(
                doc,
                user,
                force=True,
                all_sets=True,
            )
        else:
            retry_doc = dict(doc)
            if marker == "__legacy__":
                retry_doc.pop("active_objective_set_id", None)
            else:
                retry_doc["active_objective_set_id"] = marker
            cleaned = await _clear_calendar_if_synced(
                retry_doc,
                user,
                force=True,
            )
        if cleaned:
            await db.sprint_plans.update_one(
                {"plan_id": doc["plan_id"], "user_id": doc["user_id"]},
                {"$pull": {"calendar_cleanup_pending_set_ids": marker}},
            )


async def _cleanup_unpublished_objective_sets(doc: Dict[str, Any]) -> None:
    """Remove old unreachable staged/retired rows once no event ID needs retry."""
    cutoff = (
        datetime.now(timezone.utc) - timedelta(hours=UNPUBLISHED_OBJECTIVE_TTL_HOURS)
    ).isoformat()
    cleanup_filter: Dict[str, Any] = {
        "plan_id": doc["plan_id"],
        "user_id": doc["user_id"],
        "objective_set_id": {"$exists": True},
        "google_event_id": None,
        "created_at": {"$lt": cutoff},
    }
    active_set_id = doc.get("active_objective_set_id")
    if active_set_id:
        cleanup_filter["objective_set_id"]["$ne"] = active_set_id
    await db.sprint_plan_objectives.delete_many(cleanup_filter)


async def log_event(user_id: str, plan_id: Optional[str], event: str, props: Optional[dict] = None) -> None:
    """Fire-and-forget instrumentation. Never raises into the request path."""
    try:
        await db.sprint_plan_events.insert_one({
            "event_id": uuid.uuid4().hex,
            "user_id": user_id,
            "plan_id": plan_id,
            "event": event,
            "props": props or {},
            "created_at": _now_iso(),
        })
    except Exception as e:  # pragma: no cover
        logger.debug(f"sprint_plan_events insert failed ({event}): {e}")


def _compute_progress(plan: Dict[str, Any], objectives: List[Dict[str, Any]], today: date) -> Dict[str, Any]:
    """Progress is COMPUTED at read time, never stored: completion %, the current
    streak of consecutive completed sprint days, days remaining to target, and an
    'on track' read (no past-due objectives still pending)."""
    total = len(objectives)
    done = sum(1 for o in objectives if o.get("status") == "done")
    skipped = sum(1 for o in objectives if o.get("status") == "skipped")
    pending = total - done - skipped
    pct_complete = round(done / total * 100) if total else 0

    today_s = today.isoformat()
    overdue = sum(
        1 for o in objectives
        if o.get("status") == "pending" and o.get("date") and o["date"] < today_s
    )

    # Current streak: walk completed sprint days backward from the most recent
    # objective dated on/before today; a skipped or past-pending day breaks it,
    # while a still-pending TODAY is simply not counted yet (doesn't break it).
    past_or_today = sorted(
        [o for o in objectives if o.get("date") and o["date"] <= today_s],
        key=lambda o: o["date"],
    )
    streak = 0
    for o in reversed(past_or_today):
        st = o.get("status")
        if st == "done":
            streak += 1
        elif st == "pending" and o.get("date") == today_s:
            continue
        else:
            break

    days_remaining = None
    try:
        days_remaining = max((_parse_date(plan["target_date"]) - today).days, 0)
    except Exception:
        days_remaining = None

    today_obj = next((o["objective_id"] for o in objectives if o.get("date") == today_s), None)
    next_obj = next(
        (o["objective_id"] for o in objectives
         if o.get("status") == "pending" and o.get("date") and o["date"] >= today_s),
        None,
    )
    return {
        "total": total,
        "done": done,
        "skipped": skipped,
        "pending": pending,
        "pct_complete": pct_complete,
        "streak": streak,
        "overdue": overdue,
        "days_remaining": days_remaining,
        "on_track": overdue == 0,
        "complete": total > 0 and (done + skipped) == total,
        "today_objective_id": today_obj,
        "next_objective_id": next_obj,
    }


async def _full_plan(doc: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
    """Public plan doc plus its objectives and read-time progress. This is the standard
    response shape every plan-returning endpoint uses."""
    plan = _plan_public(doc)
    objs = await _objectives_for(doc)
    plan["daily_objectives"] = objs
    plan["progress"] = _compute_progress(plan, objs, _user_today(user))
    return plan


# --------------------------------------------------------------------------- #
# Request models
# --------------------------------------------------------------------------- #
class PlanCreate(BaseModel):
    goal_type: str = "financial"
    goal: str = Field(..., min_length=3, max_length=500)
    target_date: str = Field(..., description="YYYY-MM-DD, must be in the future")
    days_per_week: int = Field(..., ge=1, le=7)

    @field_validator("goal")
    @classmethod
    def _trim_goal(cls, v: str) -> str:
        v = (v or "").strip()
        if len(v) < 3:
            raise ValueError("Goal is too short")
        return v

    @field_validator("goal_type")
    @classmethod
    def _valid_goal_type(cls, v: str) -> str:
        normalized = (v or "").strip().lower()
        if normalized not in {"financial", "educational"}:
            raise ValueError("goal_type must be financial or educational")
        return normalized

    @field_validator("target_date")
    @classmethod
    def _valid_date(cls, v: str) -> str:
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except Exception:
            raise ValueError("target_date must be in YYYY-MM-DD format")
        return v


class ReviseRequest(BaseModel):
    """Change any intake field after a feasibility verdict. All are optional; only
    the provided fields change; the plan resets to draft for re-generation."""
    goal: Optional[str] = Field(None, max_length=500)
    target_date: Optional[str] = None
    days_per_week: Optional[int] = Field(None, ge=1, le=7)
    goal_type: Optional[str] = None

    @field_validator("goal_type")
    @classmethod
    def _valid_goal_type(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        normalized = v.strip().lower()
        if normalized not in {"financial", "educational"}:
            raise ValueError("goal_type must be financial or educational")
        return normalized

    @field_validator("target_date")
    @classmethod
    def _valid_date(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except Exception:
            raise ValueError("target_date must be in YYYY-MM-DD format")
        return v


class ObjectivePatch(BaseModel):
    """Edit a single objective in place (no plan re-flow)."""
    objective: Optional[str] = Field(None, max_length=400)
    definition_of_done: Optional[str] = Field(None, max_length=600)
    why_today: Optional[str] = Field(None, max_length=300)
    est_minutes: Optional[int] = Field(None, ge=1, le=480)
    urgency: Optional[Literal["High", "Medium", "Low"]] = None


class PendingObjectiveUrgencyPatch(BaseModel):
    """Urgency-only edit while an unrealistic plan awaits confirmation."""
    urgency: Literal["High", "Medium", "Low"]


class PlanRename(BaseModel):
    """Rename the displayed goal without resetting an already-generated plan."""
    goal: str = Field(..., min_length=3, max_length=500)

    @field_validator("goal")
    @classmethod
    def _trim_goal(cls, v: str) -> str:
        v = (v or "").strip()
        if len(v) < 3:
            raise ValueError("Goal is too short")
        return v


class ObjectiveStatusUpdate(BaseModel):
    """Write-back for an objective: mark it done/skipped (from the plan page or a
    Sprint Room) or reset it to pending."""
    status: str = Field(..., pattern="^(done|skipped|pending)$")
    room_session_id: Optional[str] = Field(None, max_length=200)


class StartSessionPayload(BaseModel):
    """Link a Sprint Room session to today's objective (fired when the user enters
    a room with the objective as their committed task)."""
    room_session_id: Optional[str] = Field(None, max_length=200)


class CalendarSettingsPayload(BaseModel):
    """Opt-in Google Calendar sync settings for a plan."""
    enabled: bool
    default_sprint_time: Optional[str] = Field(None, max_length=5)

    @field_validator("default_sprint_time")
    @classmethod
    def _valid_time(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        try:
            datetime.strptime(v, "%H:%M")
        except Exception:
            raise ValueError("default_sprint_time must be HH:MM (24h)")
        return v


# --------------------------------------------------------------------------- #
# Endpoints
#   NOTE: fixed paths (/config, /current) are declared BEFORE /{plan_id} so they
#   are matched first.
# --------------------------------------------------------------------------- #
@router.get("/config")
async def sprint_plans_config(request: Request):
    """Lightweight flag check the frontend uses to show/hide the feature."""
    user = await _get_user(request)
    return {
        "enabled": _enabled_for(user),
        "objective_duration_min": OBJECTIVE_DURATION_MIN,
    }


@router.post("")
async def create_plan(request: Request, payload: PlanCreate):
    """Build step 1: persist a DRAFT plan from the three intake answers. NO AI
    generation happens here. Generation is an explicit, separate call so we
    never hit the model on page load."""
    user = await _require_access(request)
    _require_write_ready()
    today = _user_today(user)
    target = _parse_date(payload.target_date)
    if target <= today:
        raise HTTPException(status_code=422, detail="target_date must be in the future")
    now = _now_iso()
    plan_id = uuid.uuid4().hex[:12]
    reservation = await _reserve_plan_capacity(user["user_id"], plan_id)
    if not reservation:
        raise HTTPException(
            status_code=409,
            detail=f"You can have up to {MAX_NON_ARCHIVED_PLANS_PER_OWNER} non-archived sprint plans. Archive one before creating another.",
        )
    doc = {
        "plan_id": plan_id,
        "user_id": user["user_id"],
        "goal": payload.goal,
        "goal_type": payload.goal_type,
        "target_date": payload.target_date,
        "days_per_week": payload.days_per_week,
        "objective_duration_min": OBJECTIVE_DURATION_MIN,
        "status": "draft",
        "feasibility": None,
        "phases": [],
        "weekly_milestones": [],
        "plan_version": 0,
        "gen_token": 0,  # CAS token, bumped on each generation/revise (Task #26)
        "settings": {
            "calendar_sync_enabled": False,
            "default_sprint_time": None,
            "time_zone": user.get("timezone"),
        },
        "created_at": now,
        "updated_at": now,
    }
    try:
        await db.sprint_plans.insert_one(doc)
    except Exception:
        await _release_plan_capacity(
            user["user_id"], plan_id, reservation["reservation_id"]
        )
        raise
    promoted = await db.sprint_plans.update_one(
        {
            "_id": reservation["slot_id"],
            "record_type": CAPACITY_RECORD_TYPE,
            "state": "reserved",
            "reserved_plan_id": plan_id,
            "reservation_id": reservation["reservation_id"],
        },
        {"$set": {
            "state": "occupied",
            "updated_at": _now_iso(),
        }, "$unset": {"lease_expires_at": ""}},
    )
    if promoted.modified_count == 0:
        # A stale reservation was reclaimed before this request could commit.
        # Do not leave an unaccounted active plan behind.
        await db.sprint_plans.delete_one({
            "plan_id": plan_id, "user_id": user["user_id"],
        })
        raise HTTPException(status_code=409, detail="Plan creation was superseded; please retry.")
    await log_event(user["user_id"], plan_id, "plan_created", {
        "days_per_week": payload.days_per_week,
        "target_date": payload.target_date,
    })
    out = _plan_public(doc)
    out["daily_objectives"] = []
    return {"plan": out}


@router.get("")
@router.get("/list")
async def list_plans(request: Request):
    """List this owner's non-archived plans, newest first."""
    user = await _require_access(request)
    docs = await (
        db.sprint_plans.find({
            "user_id": user["user_id"],
            "record_type": {"$ne": CAPACITY_RECORD_TYPE},
            "status": {"$in": list(NON_ARCHIVED)},
        })
        .sort("created_at", -1)
        .to_list(length=None)
    )
    plans = []
    for doc in docs:
        # These maintenance helpers write plan state, telemetry, cleanup
        # markers, objectives, and potentially Calendar data. Keep GET strictly
        # read-only until both Sprint Plan index migrations are ready.
        if sprint_plan_indexes_ready():
            doc = await _recover_stale_generating(doc)
        plans.append(await _full_plan(doc, user))
    return {"plans": plans}


@router.get("/current")
async def get_current_plan(request: Request):
    """The user's newest non-archived plan (the original single-plan contract)."""
    user = await _require_access(request)
    doc = await db.sprint_plans.find_one(
        {
            "user_id": user["user_id"],
            "record_type": {"$ne": CAPACITY_RECORD_TYPE},
            "status": {"$in": list(NON_ARCHIVED)},
        },
        sort=[("created_at", -1)],
    )
    if not doc:
        return {"plan": None}
    if sprint_plan_indexes_ready():
        doc = await _recover_stale_generating(doc)
        if doc.get("calendar_cleanup_pending_set_ids"):
            await _retry_pending_calendar_cleanup(doc, user)
        await _cleanup_unpublished_objective_sets(doc)
    return {"plan": await _full_plan(doc, user)}


@router.get("/today")
async def get_today_objective(request: Request):
    """Pending objectives due today from every confirmed active plan.

    ``objective``, ``plan_id``, and ``goal`` retain the historic single-objective
    contract; ``objectives`` is the urgency-ordered multi-plan representation.
    """
    user = await _require_access(request)
    docs = await (
        db.sprint_plans.find(
            {
                "user_id": user["user_id"],
                "record_type": {"$ne": CAPACITY_RECORD_TYPE},
                "status": "active",
            }, {"_id": 0}
        ).sort("created_at", -1).to_list(length=None)
    )
    today_s = _user_today(user).isoformat()
    objectives = []
    for doc in docs:
        obj = await db.sprint_plan_objectives.find_one({
            "plan_id": doc["plan_id"],
            "user_id": user["user_id"],
            "date": today_s,
            "status": "pending",
            **_active_objective_filter(doc),
        }, {"_id": 0})
        if obj:
            objectives.append({
                **_objective_public(obj),
                "source_plan_id": doc["plan_id"],
                "source_goal": doc.get("goal"),
            })
    objectives.sort(key=lambda obj: (
        URGENCY_SORT_ORDER.get(obj.get("urgency"), URGENCY_SORT_ORDER["Medium"]),
        obj.get("source_plan_id") or "",
        obj.get("objective_id") or "",
    ))
    primary = objectives[0] if objectives else None
    return {
        "objectives": objectives,
        # Original SprintRoomContext shape remains available to existing callers.
        "objective": primary,
        "plan_id": primary.get("source_plan_id") if primary else None,
        "goal": primary.get("source_goal") if primary else None,
    }


@router.patch("/{plan_id}")
async def rename_plan(plan_id: str, request: Request, payload: PlanRename):
    """Rename a goal without discarding its generated plan or objectives."""
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}
    )
    if not doc or doc.get("status") == "archived":
        raise HTTPException(status_code=404, detail="Plan not found")
    # A rename fences generation. Letting it through during generation would
    # strand the plan in generating after the now-fenced worker discards itself.
    if doc.get("status") not in {"draft", "needs_confirmation", "active"}:
        raise HTTPException(status_code=409, detail="Plan is being generated; try again shortly.")
    current_token = doc.get("gen_token") or 0
    mutation_token = current_token + 1
    result = await db.sprint_plans.update_one(
        {
            "plan_id": plan_id,
            "user_id": user["user_id"],
            "status": {"$in": ["draft", "needs_confirmation", "active"]},
            **_token_filter("gen_token", current_token),
        },
        {"$set": {
            "goal": payload.goal,
            "gen_token": mutation_token,
            "updated_at": _now_iso(),
        }},
    )
    if result.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="Rename was superseded by a newer plan update.",
        )
    await log_event(user["user_id"], plan_id, "plan_renamed", {})
    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user)}


@router.get("/{plan_id}")
async def get_plan(plan_id: str, request: Request):
    user = await _require_access(request)
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if sprint_plan_indexes_ready():
        doc = await _recover_stale_generating(doc)
        if doc.get("calendar_cleanup_pending_set_ids"):
            await _retry_pending_calendar_cleanup(doc, user)
        await _cleanup_unpublished_objective_sets(doc)
    return {"plan": await _full_plan(doc, user)}


@router.post("/{plan_id}/generate")
async def generate_plan_endpoint(plan_id: str, request: Request):
    """Build step 2/3: the single server-side Claude call. Validates + persists
    phases, weekly milestones, and (unless the verdict is 'unrealistic') the
    day-by-day objectives. An 'unrealistic' verdict is NOT silently built. The
    objectives are cached and the plan parks in 'needs_confirmation'.

    Concurrency / CAS contract (Task #26):
    ----------------------------------------
    gen_token is claimed atomically when entering "generating". Legacy docs where
    the field is absent are matched with an $or filter (treated as token=0). All
    subsequent writes (success, error-recovery, materialize) filter on our_token,
    so a superseded worker writes 0 rows harmlessly.

    Materialization stages a uniquely identified immutable objective set. A
    single token-gated plan update publishes its pointer. A stale worker may
    finish staging after lease recovery, but it can neither delete nor expose
    another worker's objective set. Retired rows keep Calendar event ids until
    cleanup succeeds.
    """
    user = await _require_access(request)
    _require_write_ready()
    await check_rate_limit(user["user_id"], "sprint-plan-generate", 10, 3600)
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc or doc.get("status") == "archived":
        raise HTTPException(status_code=404, detail="Plan not found")

    prev_status = doc.get("status", "draft")
    prev_token = doc.get("gen_token") or 0   # treat missing as 0 (legacy docs)
    our_token = prev_token + 1

    # --- Step 1: claim the generation slot (atomic) -------------------------
    # Use $or to match token==prev_token OR field absent (backward compat).
    claim_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user["user_id"],
        "status": {"$nin": ["materializing", "archived"]},
        **_token_filter("gen_token", prev_token),
    }

    claim_res = await db.sprint_plans.update_one(
        claim_filter,
        {"$set": {"status": "generating", "gen_token": our_token, "updated_at": _now_iso()}},
    )
    if claim_res.modified_count == 0:
        # Another generation already claimed the slot. Return current state.
        fresh = await db.sprint_plans.find_one({"plan_id": plan_id})
        if fresh:
            return {"plan": await _full_plan(fresh, user)}
        raise HTTPException(status_code=409, detail="Generation already in progress")

    # --- Step 2: run the AI call -------------------------------------------
    try:
        result = await generate_plan(
            goal=doc["goal"],
            goal_type=doc.get("goal_type") or "financial",
            target_date=doc["target_date"],
            today=_user_today(user),
            days_per_week=doc["days_per_week"],
            est_minutes=doc.get("objective_duration_min", OBJECTIVE_DURATION_MIN),
            timezone_name=user.get("timezone"),
        )
    except PlanGenerationError:
        # Error recovery: only flip status back if our token still owns the slot.
        rec_res = await db.sprint_plans.update_one(
            {"plan_id": plan_id, "gen_token": our_token},
            {"$set": {"status": prev_status, "updated_at": _now_iso()}},
        )
        if rec_res.modified_count == 0:
            await log_event(user["user_id"], plan_id, "plan_generation_stale_error_discarded",
                            {"error_code": "generation_failed", "our_token": our_token})
        else:
            await log_event(user["user_id"], plan_id, "plan_generation_failed",
                            {"error_code": "generation_failed"})
        raise HTTPException(
            status_code=502,
            detail="We couldn't build this plan right now. Your goal is safe; please try again.",
        )

    verdict = result["feasibility"]["verdict"]
    now = _now_iso()
    base = {
        "feasibility": result["feasibility"],
        "phases": result["phases"],
        "weekly_milestones": result["weekly_milestones"],
        "updated_at": now,
    }

    if verdict == "unrealistic":
        # Guardrail: do not build an impossible plan silently. Cache the generated
        # objectives so confirming later costs no second model call.
        base["status"] = "needs_confirmation"
        # This is deliberately not an array index: members can edit an item's
        # urgency before confirmation and its identity must survive any ordering.
        base["pending_objectives"] = [
            {**objective, "pending_objective_id": uuid.uuid4().hex[:12]}
            for objective in result["daily_objectives"]
        ]
        write_res = await db.sprint_plans.update_one(
            {"plan_id": plan_id, "gen_token": our_token},
            {"$set": base},
        )
    else:
        # --- Step 3 (realistic path): claim the materializing slot -----------
        # Advance "generating" → "materializing" in a single token-gated write.
        # This is the cross-worker-safe claim that prevents any interleaving
        # mutation (revise/archive/new generate) from racing with the destructive
        # objective replace. If this write finds 0 rows, our token was already
        # superseded. Discard immediately without touching objectives or calendar.
        mat_res = await db.sprint_plans.update_one(
            {
                "plan_id": plan_id,
                "user_id": user["user_id"],
                "gen_token": our_token,
                "status": "generating",
            },
            {"$set": {"status": "materializing", "updated_at": _now_iso()}},
        )
        if mat_res.modified_count == 0:
            await log_event(user["user_id"], plan_id, "plan_generation_stale_discarded", {
                "verdict": verdict, "our_token": our_token, "stage": "pre_materialize",
            })
            updated = await db.sprint_plans.find_one({"plan_id": plan_id})
            if updated:
                return {"plan": await _full_plan(updated, user), "stale": True}
            raise HTTPException(status_code=409, detail="Generation was superseded by a newer edit")

        version = doc.get("plan_version", 0) + 1
        objective_set_id = f"gen-{our_token}-{uuid.uuid4().hex}"
        await _materialize_objectives(
            plan_id,
            user["user_id"],
            result["daily_objectives"],
            version,
            objective_set_id,
        )

        base["status"] = "active"
        base["plan_version"] = version
        base["active_objective_set_id"] = objective_set_id
        write_res = await db.sprint_plans.update_one(
            {
                "plan_id": plan_id,
                "user_id": user["user_id"],
                "gen_token": our_token,
                "status": "materializing",
            },
            {"$set": base, "$unset": {"pending_objectives": ""}},
        )
        if write_res.modified_count:
            await _retire_calendar_set(doc, user)

    if write_res.modified_count == 0:
        if verdict != "unrealistic":
            await db.sprint_plan_objectives.delete_many(
                {"plan_id": plan_id, "objective_set_id": objective_set_id}
            )
        # Token was superseded between the materializing claim and this write.
        # extremely unlikely (another materializing bump would need to happen in
        # the milliseconds between mat_res and write_res) but handled for safety.
        await log_event(user["user_id"], plan_id, "plan_generation_stale_discarded", {
            "verdict": verdict, "our_token": our_token, "stage": "post_materialize",
        })
        updated = await db.sprint_plans.find_one({"plan_id": plan_id})
        if updated:
            return {"plan": await _full_plan(updated, user), "stale": True}
        raise HTTPException(status_code=409, detail="Generation was superseded by a newer edit")

    await log_event(user["user_id"], plan_id, "plan_feasibility_verdict", {
        "verdict": verdict,
        "objective_count": len(result["daily_objectives"]),
    })

    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user)}


@router.patch("/{plan_id}/pending-objectives/{pending_objective_id}")
async def patch_pending_objective_urgency(
    plan_id: str,
    pending_objective_id: str,
    request: Request,
    payload: PendingObjectiveUrgencyPatch,
):
    """Override one generated pending objective before plan confirmation.

    The positional update is guarded by owner, plan, status, current generation
    token, and the server-assigned pending id. This keeps a stale confirmation or
    a request for another plan from changing the wrong item.
    """
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if doc.get("status") != "needs_confirmation":
        raise HTTPException(status_code=409, detail="Plan is not awaiting confirmation")
    current_token = doc.get("gen_token") or 0
    result = await db.sprint_plans.update_one(
        {
            "plan_id": plan_id,
            "user_id": user["user_id"],
            "status": "needs_confirmation",
            **_token_filter("gen_token", current_token),
            "pending_objectives": {
                "$elemMatch": {"pending_objective_id": pending_objective_id}
            },
        },
        {"$set": {
            "pending_objectives.$.urgency": payload.urgency,
            "gen_token": current_token + 1,
            "updated_at": _now_iso(),
        }},
    )
    if result.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="Pending commitment was changed by a newer update. Reload and retry.",
        )
    await log_event(user["user_id"], plan_id, "pending_objective_urgency_overridden", {
        "pending_objective_id": pending_objective_id,
        "urgency": payload.urgency,
    })
    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user)}


@router.post("/{plan_id}/confirm")
async def confirm_plan(plan_id: str, request: Request):
    """User accepted a plan flagged 'unrealistic' as-is: materialize the cached
    objectives and activate (no new model call)."""
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if doc.get("status") != "needs_confirmation":
        raise HTTPException(status_code=409, detail="Plan is not awaiting confirmation")

    current_token = doc.get("gen_token") or 0
    our_token = current_token + 1
    claim_res = await db.sprint_plans.update_one(
        {
            "plan_id": plan_id,
            "user_id": user["user_id"],
            "status": "needs_confirmation",
            **_token_filter("gen_token", current_token),
        },
        {
            "$set": {
                "status": "materializing",
                "gen_token": our_token,
                "updated_at": _now_iso(),
            }
        },
    )
    if claim_res.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="The plan is finishing another update. Try again.",
        )

    pending = doc.get("pending_objectives") or []
    version = doc.get("plan_version", 0) + 1
    objective_set_id = f"confirm-{our_token}-{uuid.uuid4().hex}"
    await _materialize_objectives(
        plan_id,
        user["user_id"],
        pending,
        version,
        objective_set_id,
    )
    write_res = await db.sprint_plans.update_one(
        {
            "plan_id": plan_id,
            "user_id": user["user_id"],
            "status": "materializing",
            "gen_token": our_token,
        },
        {"$set": {
            "status": "active",
            "plan_version": version,
            "active_objective_set_id": objective_set_id,
            "updated_at": _now_iso(),
         },
         "$unset": {"pending_objectives": ""}},
    )
    if write_res.modified_count == 0:
        await db.sprint_plan_objectives.delete_many(
            {"plan_id": plan_id, "objective_set_id": objective_set_id}
        )
        raise HTTPException(
            status_code=409,
            detail="Confirmation was superseded by a newer update.",
        )
    await _retire_calendar_set(doc, user)
    await log_event(user["user_id"], plan_id, "plan_confirmed", {"objective_count": len(pending)})
    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user)}


@router.post("/{plan_id}/revise")
async def revise_plan(plan_id: str, request: Request, payload: ReviseRequest):
    """User chose to change inputs instead of accepting the verdict. Reset to
    draft and clear the prior generation; the client then calls /generate.

    Concurrency (Task #26): bumps gen_token unconditionally to invalidate any
    in-flight generation. An in-flight worker that reaches its final write will
    find gen_token != our_token and discard. The materializing-status claim in
    generate_plan_endpoint further prevents a worker that already entered
    "materializing" from racing with this reset."""
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc or doc.get("status") == "archived":
        raise HTTPException(status_code=404, detail="Plan not found")
    today = _user_today(user)
    updates: Dict[str, Any] = {
        "status": "draft",
        "feasibility": None,
        "phases": [],
        "weekly_milestones": [],
        "updated_at": _now_iso(),
    }
    if payload.goal is not None:
        g = payload.goal.strip()
        if len(g) < 3:
            raise HTTPException(status_code=422, detail="Goal is too short")
        updates["goal"] = g
    if payload.goal_type is not None:
        updates["goal_type"] = payload.goal_type
    if payload.target_date is not None:
        if _parse_date(payload.target_date) <= today:
            raise HTTPException(status_code=422, detail="target_date must be in the future")
        updates["target_date"] = payload.target_date
    if payload.days_per_week is not None:
        updates["days_per_week"] = payload.days_per_week
    current_token = doc.get("gen_token") or 0
    updates["gen_token"] = current_token + 1
    updates["active_objective_set_id"] = None
    revise_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user["user_id"],
        "status": {"$nin": ["archived", "materializing"]},
        **_token_filter("gen_token", current_token),
    }
    if "active_objective_set_id" in doc:
        revise_filter["active_objective_set_id"] = doc.get("active_objective_set_id")
    else:
        revise_filter["active_objective_set_id"] = {"$exists": False}
    write_res = await db.sprint_plans.update_one(
        revise_filter,
        {"$set": updates, "$unset": {"pending_objectives": ""}},
    )
    if write_res.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="Revision was superseded by a newer update.",
        )
    await _retire_calendar_set(doc, user)
    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user)}


@router.patch("/{plan_id}/objectives/{objective_id}")
async def patch_objective(plan_id: str, objective_id: str, request: Request, payload: ObjectivePatch):
    """Edit a SINGLE objective in place with no plan re-flow or model call."""
    user = await _require_access(request)
    _require_write_ready()
    obj = await db.sprint_plan_objectives.find_one(
        {"objective_id": objective_id, "plan_id": plan_id, "user_id": user["user_id"]}, {"_id": 0}
    )
    if not obj:
        raise HTTPException(status_code=404, detail="Objective not found")
    updates: Dict[str, Any] = {}
    if payload.objective is not None:
        o = payload.objective.strip()
        if not o:
            raise HTTPException(status_code=422, detail="Objective cannot be empty")
        updates["objective"] = o[:400]
    if payload.definition_of_done is not None:
        updates["definition_of_done"] = payload.definition_of_done.strip()[:600]
    if payload.why_today is not None:
        updates["why_today"] = payload.why_today.strip()[:300]
    if payload.est_minutes is not None:
        updates["est_minutes"] = payload.est_minutes
    if payload.urgency is not None:
        updates["urgency"] = payload.urgency
    if not updates:
        raise HTTPException(status_code=422, detail="No fields to update")
    updates["updated_at"] = _now_iso()
    plan_doc = await db.sprint_plans.find_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}
    )
    if not plan_doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if not _objective_belongs_to_active_set(plan_doc, obj):
        raise HTTPException(status_code=409, detail="Objective belongs to an older plan version")
    mutation_token = await _claim_user_mutation(
        plan_doc, user["user_id"], require_active_set=True
    )
    updates["mutation_token"] = mutation_token
    result = await db.sprint_plan_objectives.update_one(
        _objective_mutation_filter(
            plan_id, objective_id, user["user_id"], obj, mutation_token
        ),
        {"$set": updates},
    )
    if result.modified_count == 0:
        _raise_objective_mutation_conflict()
    await log_event(user["user_id"], plan_id, "objective_edited", {"objective_id": objective_id})
    updated = await db.sprint_plan_objectives.find_one({"objective_id": objective_id}, {"_id": 0})
    return {"objective": _objective_public(updated)}


@router.post("/{plan_id}/objectives/{objective_id}/status")
async def set_objective_status(plan_id: str, objective_id: str, request: Request, payload: ObjectiveStatusUpdate):
    """Write-back from the plan page or a Sprint Room: mark an objective
    done/skipped (or reset to pending). Emits completion/activation/plan-complete
    instrumentation and returns the updated objective + recomputed progress."""
    user = await _require_access(request)
    _require_write_ready()
    obj = await db.sprint_plan_objectives.find_one(
        {"objective_id": objective_id, "plan_id": plan_id, "user_id": user["user_id"]}, {"_id": 0}
    )
    if not obj:
        raise HTTPException(status_code=404, detail="Objective not found")

    plan_doc = await db.sprint_plans.find_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}
    )
    if not plan_doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if not _objective_belongs_to_active_set(plan_doc, obj):
        raise HTTPException(status_code=409, detail="Objective belongs to an older plan version")
    mutation_token = await _claim_user_mutation(
        plan_doc, user["user_id"], require_active_set=True
    )

    now = _now_iso()
    updates: Dict[str, Any] = {"status": payload.status, "updated_at": now}
    if payload.status == "done":
        updates["completed_at"] = now
        if payload.room_session_id:
            updates["room_session_id"] = payload.room_session_id
    else:
        updates["completed_at"] = None
    updates["mutation_token"] = mutation_token
    result = await db.sprint_plan_objectives.update_one(
        _objective_mutation_filter(
            plan_id, objective_id, user["user_id"], obj, mutation_token
        ),
        {"$set": updates},
    )
    if result.modified_count == 0:
        _raise_objective_mutation_conflict()

    # Instrumentation: completion + activation (first-ever completed objective).
    if payload.status == "done" and obj.get("status") != "done":
        await log_event(user["user_id"], plan_id, "objective_completed", {
            "objective_id": objective_id,
            "in_room": bool(payload.room_session_id),
        })
        done_count = await db.sprint_plan_objectives.count_documents(
            {
                "user_id": user["user_id"],
                "status": "done",
                **_active_objective_filter(plan_doc),
            }
        )
        if done_count == 1:  # the doc we just flipped is the only completed one
            await log_event(user["user_id"], plan_id, "first_objective_completed", {
                "objective_id": objective_id,
            })

    plan_doc = await db.sprint_plans.find_one({"plan_id": plan_id})
    objs = await _objectives_for(plan_doc) if plan_doc else []
    # Plan completion: every objective resolved (done/skipped), logged once.
    if (objs and all(o.get("status") in ("done", "skipped") for o in objs)
            and plan_doc and plan_doc.get("status") == "active"
            and not plan_doc.get("completed_logged")):
        await log_event(user["user_id"], plan_id, "plan_completed", {
            "done": sum(1 for o in objs if o.get("status") == "done"),
            "skipped": sum(1 for o in objs if o.get("status") == "skipped"),
        })
        await db.sprint_plans.update_one({"plan_id": plan_id}, {"$set": {"completed_logged": True}})

    progress = _compute_progress(_plan_public(plan_doc), objs, _user_today(user)) if plan_doc else None
    updated = await db.sprint_plan_objectives.find_one({"objective_id": objective_id}, {"_id": 0})

    # Best-effort: keep this objective's calendar event in step with its status.
    if (plan_doc and ((plan_doc.get("settings") or {}).get("calendar_sync_enabled"))):
        try:
            from services.sprint_plan_calendar import sync_objective_event
            await sync_objective_event(plan_id, objective_id, user)
        except Exception as e:  # pragma: no cover
            logger.debug(f"calendar status sync skipped: {e}")

    return {"objective": _objective_public(updated), "progress": progress}


@router.post("/{plan_id}/objectives/{objective_id}/start-session")
async def start_objective_session(plan_id: str, objective_id: str, request: Request, payload: StartSessionPayload):
    """Fired when the user enters a Sprint Room with this objective as their
    committed task. Links the room session and emits the activation-funnel
    'room_session_started_with_objective' event."""
    user = await _require_access(request)
    _require_write_ready()
    obj = await db.sprint_plan_objectives.find_one(
        {"objective_id": objective_id, "plan_id": plan_id, "user_id": user["user_id"]}, {"_id": 0}
    )
    if not obj:
        raise HTTPException(status_code=404, detail="Objective not found")
    plan_doc = await db.sprint_plans.find_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}
    )
    if not plan_doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    if not _objective_belongs_to_active_set(plan_doc, obj):
        raise HTTPException(status_code=409, detail="Objective belongs to an older plan version")
    mutation_token = await _claim_user_mutation(
        plan_doc, user["user_id"], require_active_set=True
    )
    update: Dict[str, Any] = {
        "updated_at": _now_iso(),
        "mutation_token": mutation_token,
    }
    if payload.room_session_id:
        update["room_session_id"] = payload.room_session_id
    result = await db.sprint_plan_objectives.update_one(
        _objective_mutation_filter(
            plan_id, objective_id, user["user_id"], obj, mutation_token
        ),
        {"$set": update},
    )
    if result.modified_count == 0:
        _raise_objective_mutation_conflict()
    await log_event(user["user_id"], plan_id, "room_session_started_with_objective", {
        "objective_id": objective_id,
        "room_session_id": payload.room_session_id,
    })
    return {"ok": True}


@router.post("/{plan_id}/calendar")
async def configure_calendar(plan_id: str, request: Request, payload: CalendarSettingsPayload):
    """Opt-in Google Calendar sync. Enabling inserts a rolling window of upcoming
    objectives as solo calendar events (reusing existing Google tokens); disabling
    deletes the future ones. Best-effort and never blocks the plan flow."""
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc or doc.get("status") == "archived":
        raise HTTPException(status_code=404, detail="Plan not found")

    from services.sprint_plan_calendar import (
        calendar_connected, sync_plan_window, clear_future_events,
    )
    settings = dict(doc.get("settings") or {})
    result: Dict[str, Any] = {}
    if payload.enabled and not await calendar_connected(user["user_id"]):
        raise HTTPException(
            status_code=400,
            detail="Google Calendar isn't connected. Connect Google first, then enable sync.",
        )

    current_token = doc.get("gen_token") or 0
    settings["calendar_sync_enabled"] = bool(payload.enabled)
    if payload.enabled and payload.default_sprint_time:
        settings["default_sprint_time"] = payload.default_sprint_time
    settings_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user["user_id"],
        "status": {"$nin": ["archived", "materializing"]},
        **_token_filter("gen_token", current_token),
    }
    if "active_objective_set_id" in doc:
        settings_filter["active_objective_set_id"] = doc.get("active_objective_set_id")
    else:
        settings_filter["active_objective_set_id"] = {"$exists": False}
    settings_res = await db.sprint_plans.update_one(
        settings_filter,
        {
            "$set": {
                "settings": settings,
                "gen_token": current_token + 1,
                "updated_at": _now_iso(),
            }
        },
    )
    if settings_res.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="Calendar settings were superseded by a newer plan update.",
        )

    if payload.enabled:
        result = await sync_plan_window(plan_id, user)
        await log_event(user["user_id"], plan_id, "calendar_sync_enabled", {
            "created": result.get("created", 0),
        })
    else:
        result = await clear_future_events(plan_id, user)
        if result.get("error") or result.get("skipped"):
            await _remember_calendar_cleanup(doc, "__all__")
        await log_event(user["user_id"], plan_id, "calendar_sync_disabled", {
            "removed": result.get("removed", 0),
        })

    updated = await db.sprint_plans.find_one({"plan_id": plan_id})
    return {"plan": await _full_plan(updated, user), "calendar": result}


@router.delete("/{plan_id}")
async def archive_plan(plan_id: str, request: Request):
    """Abandon/archive a plan. Objectives are kept for history. If calendar sync
    was on, the plan's FUTURE events are removed first so abandoning a plan never
    leaves orphaned Sprint blocks on the user's Google Calendar (past events kept)."""
    user = await _require_access(request)
    _require_write_ready()
    doc = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user["user_id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Plan not found")
    current_token = doc.get("gen_token") or 0
    claim_res = await db.sprint_plans.update_one(
        {
            "plan_id": plan_id,
            "user_id": user["user_id"],
            "status": {"$ne": "materializing"},
            **_token_filter("gen_token", current_token),
        },
        {
            "$set": {
                "status": "archived",
                "gen_token": current_token + 1,
                "updated_at": _now_iso(),
            }
        },
    )
    if claim_res.modified_count == 0:
        raise HTTPException(
            status_code=409,
            detail="The plan is finishing another update. Try again.",
        )
    await _release_plan_capacity(user["user_id"], plan_id)
    await _retire_calendar_set(doc, user)
    await log_event(user["user_id"], plan_id, "plan_abandoned", {"prev_status": doc.get("status")})
    return {"ok": True}

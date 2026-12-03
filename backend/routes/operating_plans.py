"""
"My Plan" is the in-app reverse-engineering business-plan calculator.

A user states an ANNUAL INCOME GOAL plus their industry/role and working cadence.
ONE Claude call (services/operating_plan_generator.py) scaffolds an industry-
appropriate KPI MODEL (a conversion funnel from a daily ~hour-a-day activity down
to a closed revenue outcome) with editable default ratios. ALL arithmetic is
deterministic and lives in services/operating_plan_math.py, so editing any input
or ratio recomputes instantly WITHOUT another model call.

Purely additive. Mirrors routes/sprint_plans.py for JWT auth, feature gating, and
owner-scoped storage. Storage: MongoDB collection `operating_plans` (one ACTIVE
plan per user; generating a new plan archives the prior one). Targets are
recomputed on every write AND on every read, so they are always consistent with
the stored model + inputs.

The feature is launched for members. Rollout controls remain available as an
emergency off switch or an explicit cohort restriction:
  - OPERATING_PLANS_ENABLED defaults to enabled; an explicit false value disables it
  - OPERATING_PLANS_COHORT limits access when set
  - admins (is_admin via ADMIN_EMAILS) always have access
Every endpoint filters by user_id; the 404-hide is rollout gating, NOT authz.
"""
from __future__ import annotations

import os
import uuid
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from db import db
from services.rate_limit import check_rate_limit
from services.operating_plan_generator import (
    generate_model,
    OperatingPlanGenerationError,
    MODEL as GEN_MODEL,
)
from services.operating_plan_math import (
    validate_model,
    compute_targets,
    ModelValidationError,
)
from services.operating_plan_realestate import (
    default_re_inputs,
    validate_re_inputs,
    compute_re_targets,
)
from services.operating_plan_financialadvisor import (
    default_fa_inputs,
    validate_fa_inputs,
    compute_fa_targets,
)
from services.operating_plan_smallbusiness import (
    default_sb_inputs,
    validate_sb_inputs,
    compute_sb_targets,
)
from services.operating_plan_wealthmanager import (
    default_wm_inputs,
    validate_wm_inputs,
    compute_wm_targets,
)
from services.operating_plan_insurance import (
    default_ins_inputs,
    validate_ins_inputs,
    compute_ins_targets,
)
from services.operating_plan_mortgage import (
    default_mtg_inputs,
    validate_mtg_inputs,
    compute_mtg_targets,
)
from services.operating_plan_commercialre import (
    default_cre_inputs,
    validate_cre_inputs,
    compute_cre_targets,
)

logger = logging.getLogger(__name__)

# Deterministic faithful-template engines, keyed by plan_kind. Each tuple is
# (defaults, validate, compute, default_industry, default_role). Adding a kind
# here makes generate/recompute/read dispatch to it with zero other changes.
FAITHFUL_ENGINES: Dict[str, tuple] = {
    "real_estate": (
        default_re_inputs, validate_re_inputs, compute_re_targets,
        "Real estate", "Agent",
    ),
    "financial_advisor": (
        default_fa_inputs, validate_fa_inputs, compute_fa_targets,
        "Financial advisory", "Financial advisor",
    ),
    "small_business": (
        default_sb_inputs, validate_sb_inputs, compute_sb_targets,
        "Small business", "Owner",
    ),
    "wealth_manager": (
        default_wm_inputs, validate_wm_inputs, compute_wm_targets,
        "Wealth management", "Wealth manager",
    ),
    "insurance_broker": (
        default_ins_inputs, validate_ins_inputs, compute_ins_targets,
        "Insurance", "Insurance broker",
    ),
    "mortgage_broker": (
        default_mtg_inputs, validate_mtg_inputs, compute_mtg_targets,
        "Mortgage lending", "Mortgage broker",
    ),
    "commercial_real_estate": (
        default_cre_inputs, validate_cre_inputs, compute_cre_targets,
        "Commercial real estate", "Commercial broker",
    ),
}

router = APIRouter(prefix="/api/operating-plans", tags=["operating-plans"])

JWT_SECRET = os.environ["JWT_SECRET"]

SCHEMA_VERSION = 1
MAX_ACTIVE_PLANS = 5  # multiple concurrent plans, sanely bounded
STALE_GENERATING_MINUTES = 15
INCOME_GOAL_MAX = 1_000_000_000.0


# --------------------------------------------------------------------------- #
# CAS helper with a backward-compatible token filter (Task #26)
# --------------------------------------------------------------------------- #
def _op_token_filter(plan_id: str, user_id: str, token: int) -> Dict[str, Any]:
    """Return a Mongo filter for an operating_plans doc that matches the given
    edit_token, backward-compatibly matching missing-field docs as token==0.

    When token==0 we use $or so that legacy docs (field absent) are treated
    identically to edit_token:0.  For token>0 a plain equality filter is both
    correct and simpler because an absent field cannot equal a positive integer."""
    base: Dict[str, Any] = {"plan_id": plan_id, "user_id": user_id, "status": "active"}
    if token == 0:
        base["$or"] = [{"edit_token": 0}, {"edit_token": {"$exists": False}}]
    else:
        base["edit_token"] = token
    return base


# --------------------------------------------------------------------------- #
# Feature flag / cohort gating (mirrors routes/sprint_plans.py)
# --------------------------------------------------------------------------- #
def _admin_emails() -> set:
    raw = os.environ.get("ADMIN_EMAILS", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _flag_enabled() -> bool:
    raw = os.environ.get("OPERATING_PLANS_ENABLED")
    if raw is None or not raw.strip():
        return True
    return raw.strip().lower() in (
        "1", "true", "yes", "on",
    )


def _cohort() -> set:
    raw = os.environ.get("OPERATING_PLANS_COHORT", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _enabled_for(user: Dict[str, Any]) -> bool:
    if user.get("is_admin"):
        return True
    if not _flag_enabled():
        return False
    cohort = _cohort()
    if not cohort:
        return True
    return (user.get("email") or "").strip().lower() in cohort


# --------------------------------------------------------------------------- #
# Auth (mirrors routes/sprint_plans.py::_get_user)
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
    # Admin status is driven by ADMIN_EMAILS, not a stored field (matches the
    # legacy auth pattern), so resolve it here so admins get auto-access.
    user["is_admin"] = bool(user.get("is_admin")) or (
        (user.get("email") or "").strip().lower() in _admin_emails()
    )
    return user


async def _require_access(request: Request) -> Dict[str, Any]:
    """Authenticated AND in the operating-plans cohort. Returns 404 (not 403) for
    users outside the cohort so the feature stays invisible during rollout."""
    user = await _get_user(request)
    if not _enabled_for(user):
        raise HTTPException(status_code=404, detail="Not found")
    return user


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# Auto-detect keywords per faithful kind, so a matching profile gets the right
# deterministic template by default even when the frontend passes no template.
# Small business is intentionally NOT auto-detected (too generic, so it would hijack
# the AI-scaffolded path); it is only chosen via an explicit template selection.
# ORDER MATTERS: more-specific compound kinds are listed first, because
# _detect_kind returns the first match and a generic term is a substring of a
# compound one (e.g. "commercial real estate" contains "real estate"; a wealth
# manager must win before "financial advisor"). Insurance/mortgage are distinct
# enough to sit anywhere, but stay grouped with the other broker kinds.
_KIND_KEYWORDS: Dict[str, tuple] = {
    "commercial_real_estate": (
        "commercial real estate", "commercial real-estate", "commercial broker",
        "commercial realtor", "cre broker",
    ),
    "real_estate": ("real estate", "real-estate", "realtor", "realty"),
    "wealth_manager": ("wealth manager", "private wealth", "private banker"),
    "financial_advisor": (
        "financial advisor", "financial adviser", "financial planner",
        "wealth management", "wealth advisor", "financial advisory",
    ),
    "insurance_broker": (
        "insurance broker", "insurance agent", "insurance agency",
        "insurance producer",
    ),
    "mortgage_broker": (
        "mortgage broker", "mortgage loan officer", "loan officer",
        "mortgage lender", "mortgage",
    ),
}


def _detect_kind(industry: str, role: str) -> Optional[str]:
    """Heuristic auto-detect of a faithful plan kind from the user's profile."""
    blob = f"{industry or ''} {role or ''}".lower()
    for kind, keywords in _KIND_KEYWORDS.items():
        if any(k in blob for k in keywords):
            return kind
    return None


def _plan_kind(doc: Dict[str, Any]) -> str:
    """The plan's engine. Missing => 'generic' so every pre-existing plan keeps
    its original behavior (backward compatible)."""
    return doc.get("plan_kind") or (doc.get("source") or {}).get("plan_kind") or "generic"


def _norm_inputs(income_goal: Any, wdpw: Any, wpy: Any, hpd: Any = None):
    goal = max(0.0, min(float(income_goal or 0), INCOME_GOAL_MAX))
    days = min(max(int(wdpw or 5), 1), 7)
    weeks = min(max(int(wpy or 50), 1), 52)
    hours = min(max(float(hpd or 8), 1.0), 16.0)
    return goal, days, weeks, hours


def _with_fresh_targets(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Recompute targets from the stored model + inputs so a read never serves a
    stale rollup (deterministic, no Claude call)."""
    try:
        kind = _plan_kind(doc)
        if kind in FAITHFUL_ENGINES:
            _, _validate, _compute, *_rest = FAITHFUL_ENGINES[kind]
            doc["targets"] = _compute(doc.get("model") or {})
        else:
            src = doc.get("source") or {}
            doc["targets"] = compute_targets(
                doc["model"],
                income_goal=src.get("income_goal", 0),
                working_days_per_week=src.get("working_days_per_week", 5),
                weeks_per_year=src.get("weeks_per_year", 50),
                hours_per_day=src.get("hours_per_day", 8),
                currency=src.get("currency", "USD"),
            )
    except Exception as e:  # pragma: no cover - defensive
        logger.warning(f"operating plan target recompute failed: {e}")
    return doc


async def _recover_stale_generating(
    doc: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    """Recover an abandoned AI generation without clobbering a live one."""
    if doc.get("status") != "generating":
        return doc
    raw = doc.get("updated_at")
    stale = True
    if raw:
        try:
            updated = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            if updated.tzinfo is None:
                updated = updated.replace(tzinfo=timezone.utc)
            stale = datetime.now(timezone.utc) - updated > timedelta(
                minutes=STALE_GENERATING_MINUTES
            )
        except (TypeError, ValueError):
            pass
    if not stale:
        return doc

    result = await db.operating_plans.update_one(
        {
            "plan_id": doc["plan_id"],
            "user_id": doc["user_id"],
            "status": "generating",
            "updated_at": raw,
        },
        {"$set": {"status": "failed", "updated_at": _now_iso()}},
    )
    if result.modified_count:
        logger.info(
            "Recovered stale operating plan generation (plan_id=%s)",
            doc["plan_id"],
        )
    fresh = await db.operating_plans.find_one(
        {"plan_id": doc["plan_id"], "user_id": doc["user_id"]},
        {"_id": 0},
    )
    if fresh and fresh.get("status") in {"active", "generating"}:
        return fresh
    return None


def _public(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not doc:
        return None
    doc.pop("_id", None)
    return doc


def _build_plan_doc(user, *, model, income_goal, industry, role, wdpw, wpy,
                    hpd: float = 8.0,
                    plan_kind: str = "generic",
                    settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    now = _now_iso()
    if plan_kind in FAITHFUL_ENGINES:
        _, _validate, _compute, *_rest = FAITHFUL_ENGINES[plan_kind]
        currency = "USD"
        targets = _compute(model)
        generation = {"model": f"deterministic:{plan_kind}", "generated_at": now}
    else:
        currency = model.get("currency", "USD")
        targets = compute_targets(
            model, income_goal=income_goal, working_days_per_week=wdpw,
            weeks_per_year=wpy, hours_per_day=hpd, currency=currency,
        )
        generation = {"model": GEN_MODEL, "generated_at": now}
    return {
        "plan_id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "schema_version": SCHEMA_VERSION,
        "plan_kind": plan_kind,
        "status": "active",
        # edit_token: a monotonic counter that recompute bumps on every successful
        # write. The generate endpoint reads this before the AI call and checks
        # it on the final archive write. If it changed, a newer edit arrived
        # while AI was running, and we discard the stale result (Task #26).
        "edit_token": 0,
        "source": {
            "industry": industry,
            "role": role,
            "income_goal": income_goal,
            "currency": currency,
            "working_days_per_week": wdpw,
            "weeks_per_year": wpy,
            "hours_per_day": hpd,
            "plan_kind": plan_kind,
        },
        "generation": generation,
        "model": model,
        "targets": targets,
        "settings": settings or {
            "calendar_sync": False,
            "seed_commitments": True,
            "timezone": user.get("timezone") or "UTC",
        },
        "created_at": now,
        "updated_at": now,
    }


# --------------------------------------------------------------------------- #
# Request bodies
# --------------------------------------------------------------------------- #
class GenerateBody(BaseModel):
    income_goal: float = Field(..., gt=0)
    industry: Optional[str] = None
    role: Optional[str] = None
    # "real_estate" => the deterministic faithful template (no Claude);
    # "generic"/"ai" => the Claude-scaffolded funnel; unset => auto-detect.
    template: Optional[str] = None
    working_days_per_week: int = 5
    weeks_per_year: int = 50
    hours_per_day: float = 8
    # Multi-plan: regenerate replaces ONE named plan; omitted => add a new plan.
    replace_plan_id: Optional[str] = None


class RecomputeBody(BaseModel):
    income_goal: float = Field(..., gt=0)
    working_days_per_week: int = 5
    weeks_per_year: int = 50
    hours_per_day: float = 8
    model: Dict[str, Any]
    plan_id: Optional[str] = None  # omitted => newest active (legacy clients)


class SettingsBody(BaseModel):
    calendar_sync: Optional[bool] = None
    seed_commitments: Optional[bool] = None
    plan_id: Optional[str] = None  # omitted => newest active (legacy clients)


class RenameBody(BaseModel):
    # Empty string or None both clear the name back to auto-label.
    name: Optional[str] = None


# --------------------------------------------------------------------------- #
# Endpoints
# --------------------------------------------------------------------------- #
@router.get("/config")
async def get_config(request: Request):
    """Prefill defaults for the form (industry/role from the user's profile)."""
    user = await _require_access(request)
    return {
        "enabled": True,
        "defaults": {
            "industry": user.get("industry") or "",
            "role": user.get("occupation") or "",
            "working_days_per_week": 5,
            "weeks_per_year": 50,
            "hours_per_day": 8,
            "currency": "USD",
        },
    }


@router.get("/current")
async def get_current(request: Request):
    """The user's newest active plan (with freshly recomputed targets), or null.
    Kept for older clients; the multi-plan UI uses GET /list."""
    user = await _require_access(request)
    await _reconcile_prepared_replacements(user["user_id"])
    doc = await db.operating_plans.find_one(
        {"user_id": user["user_id"], "status": {"$in": ["active", "generating"]}},
        sort=[("created_at", -1)],
    )
    if not doc:
        return {"plan": None}
    doc = await _recover_stale_generating(doc)
    if not doc:
        doc = await db.operating_plans.find_one(
            {"user_id": user["user_id"], "status": "active"},
            sort=[("created_at", -1)],
        )
        if not doc:
            return {"plan": None}
    if doc.get("status") == "generating":
        return {"plan": _public(doc)}
    return {"plan": _public(_with_fresh_targets(doc))}


@router.get("/list")
async def list_plans(request: Request):
    """All the user's ACTIVE plans (oldest first for stable tab order), each with
    freshly recomputed targets."""
    user = await _require_access(request)
    await _reconcile_prepared_replacements(user["user_id"])
    docs = await db.operating_plans.find(
        {"user_id": user["user_id"], "status": {"$in": ["active", "generating"]}}
    ).sort("created_at", 1).to_list(length=MAX_ACTIVE_PLANS)
    recovered = [await _recover_stale_generating(doc) for doc in docs]
    plans = []
    for doc in recovered:
        if not doc:
            continue
        plans.append(
            _public(doc)
            if doc.get("status") == "generating"
            else _public(_with_fresh_targets(doc))
        )
    return {"plans": plans}


async def _find_plan(user: Dict[str, Any], plan_id: Optional[str]):
    """The plan the client is acting on: an explicit active plan_id when given
    (404 if it isn't the user's active plan), else the newest active plan
    (legacy single-plan clients)."""
    await _reconcile_prepared_replacements(user["user_id"])
    if plan_id:
        return await db.operating_plans.find_one(
            {"plan_id": plan_id, "user_id": user["user_id"], "status": "active"}
        )
    return await db.operating_plans.find_one(
        {"user_id": user["user_id"], "status": "active"},
        sort=[("created_at", -1)],
    )


async def _reconcile_prepared_replacements(user_id: str) -> None:
    """Finish or roll back replacements interrupted between insert and archive.

    Replacement inserts the new active plan first. A process crash can therefore
    leave two active plans, but never zero. This reconciler either commits the
    replacement against the old plan's snapshotted token or archives the stale
    new plan when the old plan was edited meanwhile.
    """
    prepared = await db.operating_plans.find(
        {
            "user_id": user_id,
            "status": "active",
            "replacement_state": "prepared",
        },
        {"_id": 0},
    ).to_list(length=MAX_ACTIVE_PLANS)
    for new_plan in prepared:
        old_id = new_plan.get("replaces_plan_id")
        pre_token = new_plan.get("replacement_pre_token")
        if not old_id or pre_token is None:
            await db.operating_plans.update_one(
                {"plan_id": new_plan["plan_id"], "replacement_state": "prepared"},
                {"$set": {"status": "archived", "replacement_state": "rolled_back", "updated_at": _now_iso()}},
            )
            continue
        archive_res = await db.operating_plans.update_one(
            _op_token_filter(old_id, user_id, pre_token),
            {"$set": {
                "status": "archived",
                "replaced_by_plan_id": new_plan["plan_id"],
                "updated_at": _now_iso(),
            }},
        )
        if archive_res.modified_count:
            await db.operating_plans.update_one(
                {"plan_id": new_plan["plan_id"], "replacement_state": "prepared"},
                {"$set": {"replacement_state": "committed", "updated_at": _now_iso()}},
            )
            continue
        old_plan = await db.operating_plans.find_one(
            {"plan_id": old_id, "user_id": user_id},
            {"status": 1, "edit_token": 1, "replaced_by_plan_id": 1},
        )
        if (
            old_plan
            and old_plan.get("status") == "archived"
            and old_plan.get("replaced_by_plan_id") == new_plan["plan_id"]
        ):
            await db.operating_plans.update_one(
                {"plan_id": new_plan["plan_id"], "replacement_state": "prepared"},
                {"$set": {"replacement_state": "committed", "updated_at": _now_iso()}},
            )
        else:
            await db.operating_plans.update_one(
                {"plan_id": new_plan["plan_id"], "replacement_state": "prepared"},
                {"$set": {"status": "archived", "replacement_state": "rolled_back", "updated_at": _now_iso()}},
            )


@router.post("/generate")
async def generate(body: GenerateBody, request: Request):
    """Make a fresh active plan (archiving any previous one). Real-estate plans
    use the deterministic faithful template (no Claude); every other industry is
    scaffolded via ONE Claude call.

    Concurrency / CAS contract:
      When replace_plan_id is given (regenerate flow), we snapshot the plan's
      edit_token before the AI call. The new plan is inserted first as a prepared
      replacement, then the old plan is archived only if its token is unchanged.
      A crash can leave two recoverable active plans, never zero. Reads reconcile
      prepared replacements. A changed token archives the stale new plan.
    """
    user = await _require_access(request)
    goal, days, weeks, hours = _norm_inputs(
        body.income_goal, body.working_days_per_week, body.weeks_per_year, body.hours_per_day
    )
    industry = (body.industry or user.get("industry") or "").strip()[:80]
    role = (body.role or user.get("occupation") or "").strip()[:80]

    template = (body.template or "").strip().lower()
    if template in FAITHFUL_ENGINES:
        kind = template
    elif template in ("generic", "ai"):
        kind = None
    else:
        kind = _detect_kind(industry, role)

    # Only the generic (Claude-scaffolded) path costs money; faithful
    # deterministic engines are free to regenerate.
    if kind not in FAITHFUL_ENGINES:
        await check_rate_limit(user["user_id"], "operating-plan-generate", 10, 3600)

    # For regenerate (replace_plan_id set): snapshot the current edit_token
    # before the generation work so we can detect newer edits afterward.
    # We apply CAS to ALL replace paths (AI and faithful engines alike) because
    # even the "synchronous" deterministic engines cross await boundaries and
    # can race with a concurrent recompute.
    pre_token: Optional[int] = None
    inherited_name: Optional[str] = None
    if body.replace_plan_id:
        old_plan = await db.operating_plans.find_one(
            {"plan_id": body.replace_plan_id, "user_id": user["user_id"], "status": "active"},
            {"edit_token": 1, "name": 1}
        )
        if old_plan is not None:
            pre_token = old_plan.get("edit_token") or 0
            inherited_name = old_plan.get("name")
        else:
            raise HTTPException(status_code=404, detail="Plan to replace was not found")

    if kind in FAITHFUL_ENGINES:
        deflt, validate, _compute, def_industry, def_role = FAITHFUL_ENGINES[kind]
        inputs = deflt()
        inputs["income_goal"] = goal  # body.income_goal is authoritative
        model = validate(inputs)
        doc = _build_plan_doc(
            user, model=model, income_goal=model["income_goal"],
            industry=industry or def_industry, role=role or def_role,
            wdpw=days, wpy=weeks, hpd=hours, plan_kind=kind,
        )
    else:
        try:
            model = await generate_model(industry=industry, role=role)
        except OperatingPlanGenerationError as e:
            raise HTTPException(status_code=502, detail=str(e))
        doc = _build_plan_doc(
            user, model=model, income_goal=goal, industry=industry, role=role,
            wdpw=days, wpy=weeks, hpd=hours, plan_kind="generic",
        )

    if body.replace_plan_id:
        if inherited_name:
            doc["name"] = inherited_name
        doc["replaces_plan_id"] = body.replace_plan_id
        doc["replacement_pre_token"] = pre_token
        doc["replacement_state"] = "prepared"
        await db.operating_plans.insert_one(dict(doc))

        # Explicit regenerate of ONE plan: archive just that plan.
        # CAS: only archive if the edit_token hasn't changed since we read it
        # (i.e. no newer recompute/edit happened while generation was running).
        # _op_token_filter handles the missing-field legacy case (token==0).
        if pre_token is not None:
            archive_filter = _op_token_filter(
                body.replace_plan_id, user["user_id"], pre_token
            )
        arc_res = await db.operating_plans.update_one(
            archive_filter,
            {"$set": {
                "status": "archived",
                "replaced_by_plan_id": doc["plan_id"],
                "updated_at": _now_iso(),
            }},
        )
        if pre_token is not None and arc_res.modified_count == 0:
            # A newer edit arrived while generation was running. Archive the
            # prepared replacement and return the current plan.
            await db.operating_plans.update_one(
                {"plan_id": doc["plan_id"], "replacement_state": "prepared"},
                {"$set": {
                    "status": "archived",
                    "replacement_state": "rolled_back",
                    "updated_at": _now_iso(),
                }},
            )
            logger.info(
                "operating_plan generate: stale result discarded (edit_token changed) "
                "plan_id=%s user=%s", body.replace_plan_id, user["user_id"]
            )
            fresh = await db.operating_plans.find_one(
                {"plan_id": body.replace_plan_id, "user_id": user["user_id"]}
            )
            if fresh:
                return {"plan": _public(_with_fresh_targets(fresh)), "stale": True}
            raise HTTPException(status_code=409, detail="Generation was superseded by a newer edit")
        await db.operating_plans.update_one(
            {"plan_id": doc["plan_id"], "replacement_state": "prepared"},
            {"$set": {"replacement_state": "committed", "updated_at": _now_iso()}},
        )
        doc["replacement_state"] = "committed"

    else:
        active_count = await db.operating_plans.count_documents(
            {"user_id": user["user_id"], "status": "active"}
        )
        if active_count >= MAX_ACTIVE_PLANS:
            raise HTTPException(
                status_code=409,
                detail=f"You can run up to {MAX_ACTIVE_PLANS} plans at once. Archive or delete one first.",
            )
        await db.operating_plans.insert_one(dict(doc))
    return {"plan": _public(doc)}


@router.post("/recompute")
async def recompute(body: RecomputeBody, request: Request):
    """Deterministically recompute the active plan from edited inputs/ratios.
    No Claude call. Persists the edited model, inputs, and targets immediately.

    Concurrency / CAS contract (Task #26 fix 5):
      Two concurrent recomputes must not both write edit_token=1 on a doc that
      started at edit_token=0. We gate the write on the token we read at the
      start of this request. If another recompute already bumped it, our write
      finds 0 rows and we return 409 with the fresh plan so the caller retries
      on up-to-date state. This also means the generate endpoint's pre-token
      snapshot will always reflect which recompute actually committed.
    """
    user = await _require_access(request)
    existing = await _find_plan(user, body.plan_id)
    if not existing:
        raise HTTPException(status_code=404, detail="No active plan to recompute")

    goal, days, weeks, hours = _norm_inputs(
        body.income_goal, body.working_days_per_week, body.weeks_per_year, body.hours_per_day
    )
    kind = _plan_kind(existing)
    if kind in FAITHFUL_ENGINES:
        _, validate, _compute, *_rest = FAITHFUL_ENGINES[kind]
        inputs = dict(body.model or {})
        inputs["income_goal"] = goal  # body.income_goal is authoritative
        model = validate(inputs)
        currency = "USD"
        targets = _compute(model)
        goal = model["income_goal"]
    else:
        try:
            model = validate_model(body.model)
        except ModelValidationError as e:
            raise HTTPException(status_code=400, detail=str(e))
        currency = model.get("currency", "USD")
        targets = compute_targets(
            model, income_goal=goal, working_days_per_week=days,
            weeks_per_year=weeks, hours_per_day=hours, currency=currency,
        )
    src = dict(existing.get("source") or {})
    src.update({
        "income_goal": goal,
        "currency": currency,
        "working_days_per_week": days,
        "weeks_per_year": weeks,
        "hours_per_day": hours,
        "plan_kind": kind,
    })

    # CAS write: gate on the token we read above so two concurrent recomputes
    # cannot both succeed (only the first one matches; the second gets 0 rows).
    # _op_token_filter handles legacy docs where the field is absent (≡ token=0).
    cur_token = existing.get("edit_token") or 0
    new_token = cur_token + 1
    cas_filter = _op_token_filter(existing["plan_id"], user["user_id"], cur_token)
    upd_res = await db.operating_plans.update_one(
        cas_filter,
        {"$set": {
            "model": model,
            "targets": targets,
            "source": src,
            "edit_token": new_token,
            "updated_at": _now_iso(),
        }},
    )
    if upd_res.modified_count == 0:
        # A concurrent recompute already committed. Return the winning state.
        fresh = await db.operating_plans.find_one(
            {"plan_id": existing["plan_id"], "user_id": user["user_id"]}
        )
        if fresh:
            raise HTTPException(
                status_code=409,
                detail="Concurrent edit conflict. Reload and retry.",
                headers={"X-Fresh-Plan": "1"},
            )
        raise HTTPException(status_code=409, detail="Concurrent edit conflict")

    existing.update({"model": model, "targets": targets, "source": src, "edit_token": new_token})
    return {"plan": _public(existing)}


@router.put("/settings")
async def update_settings(body: SettingsBody, request: Request):
    """Toggle calendar sync / commitment seeding on the active plan."""
    user = await _require_access(request)
    existing = await _find_plan(user, body.plan_id)
    if not existing:
        raise HTTPException(status_code=404, detail="No active plan")
    settings = dict(existing.get("settings") or {})
    if body.calendar_sync is not None:
        settings["calendar_sync"] = bool(body.calendar_sync)
    if body.seed_commitments is not None:
        settings["seed_commitments"] = bool(body.seed_commitments)
    cur_token = existing.get("edit_token") or 0
    new_token = cur_token + 1
    result = await db.operating_plans.update_one(
        _op_token_filter(existing["plan_id"], user["user_id"], cur_token),
        {"$set": {
            "settings": settings,
            "edit_token": new_token,
            "updated_at": _now_iso(),
        }},
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Concurrent edit conflict. Reload and retry.")
    existing["settings"] = settings
    existing["edit_token"] = new_token
    return {"plan": _public(_with_fresh_targets(existing))}


@router.post("/ensure-today")
async def ensure_today(request: Request):
    """Idempotently seed today's core action (commitment + optional calendar
    block) for the active plan. Safe to call on every page load because the per-day
    log guards against duplicates. Honors the plan's seed/calendar settings and
    only acts on weekdays."""
    user = await _require_access(request)
    from services.operating_plan_daily import ensure_seeded_today
    result = await ensure_seeded_today(user, respect_hour_window=False)
    return result


@router.put("/{plan_id}/name")
async def rename_plan(plan_id: str, body: RenameBody, request: Request):
    """Set or clear the human-readable name on one of the user's active plans.
    An empty or None name clears the name back to the auto-label (role · goal).
    The plan_id is always scoped to the requesting user; 404 when not theirs."""
    user = await _require_access(request)
    # Trim and cap; treat empty as "clear the name".
    raw = (body.name or "").strip()[:80]
    name_value = raw if raw else None  # None stored means "use auto-label"
    existing = await _find_plan(user, plan_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Plan not found")
    cur_token = existing.get("edit_token") or 0
    new_token = cur_token + 1
    result = await db.operating_plans.update_one(
        _op_token_filter(plan_id, user["user_id"], cur_token),
        {"$set": {
            "name": name_value,
            "edit_token": new_token,
            "updated_at": _now_iso(),
        }},
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=409, detail="Concurrent edit conflict. Reload and retry.")
    existing["name"] = name_value
    existing["edit_token"] = new_token
    return {"plan": _public(_with_fresh_targets(existing))}


@router.post("/{plan_id}/archive")
async def archive_plan(plan_id: str, request: Request):
    """Archive one active plan (stops its daily seeding; keeps the record)."""
    user = await _require_access(request)
    res = await db.operating_plans.update_one(
        {"plan_id": plan_id, "user_id": user["user_id"], "status": "active"},
        {"$set": {"status": "archived", "updated_at": _now_iso()}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"archived": True}


@router.delete("/{plan_id}")
async def delete_plan(plan_id: str, request: Request):
    """Hard-delete one of the user's plans (owner-scoped)."""
    user = await _require_access(request)
    res = await db.operating_plans.delete_one(
        {"plan_id": plan_id, "user_id": user["user_id"]}
    )
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"deleted": True}

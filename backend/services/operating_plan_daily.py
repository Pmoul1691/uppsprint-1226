"""
"My Plan" daily automation, push each weekday's core action into the app.

For every user with an ACTIVE operating plan we, once per weekday (Mon–Fri) in
their LOCAL early morning:

  1. seed that day's ~hour-a-day core action as a Commitment (so it shows up on
     Focus for today), gated on settings.seed_commitments (default ON); and
  2. best-effort, add a morning calendar block for it, gated on
     settings.calendar_sync AND the user actually having Google tokens.

Idempotency is owned by ``db.operating_plan_log`` with a unique index on
(user_id, kind, local_date): we RESERVE the day's slot with an insert before
doing any work, so a restart, a second worker, or a page-load trigger racing the
loop can never double-seed (mirrors sms_reminders.send_reminder_to_user).

Runs as an in-process loop under the single background-loop leader
(leader.py + server.py::_start_background_loops) and is ALSO callable on demand
via the /api/operating-plans/ensure-today endpoint (page-load fallback). Calendar
writes reuse the existing Google helpers in services.sprint_plan_calendar, no new
scope, no re-consent. Every Google call is wrapped: calendar is a convenience
layer and must never break commitment seeding.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from db import db
from models.schemas import Commitment
from services.sprint_plan_calendar import (
    _access_token,
    _gcal_request,
    _tz,
    GCAL_BASE,
)

logger = logging.getLogger(__name__)

SEED_KIND = "daily_seed"
SEED_BEFORE_HOUR = 7          # loop only seeds in the local pre-7:00 window
SEED_TIME = (7, 0)            # legacy fallback, real block time = first sprint window


def _daily_calendar_event_id(user_id: str, plan_id: str, local_date: str) -> str:
    """Google-compatible stable ID so a reclaimed seed cannot duplicate."""
    raw = "\x1f".join((user_id, plan_id, local_date))
    return "u" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _first_sprint_window_min(user: Dict[str, Any]) -> tuple[int, int]:
    """(start_min, duration_min) of the member's Sprint 1 window, honoring
    their personal day_start_time shift. Falls back to 08:00/90 on any error
    so seeding can never break."""
    try:
        from routes.sprint_ics import _parse_hhmm, _shifted_window, BASE_DAY_START_MIN
        day_start_min = _parse_hhmm(user.get("day_start_time"), BASE_DAY_START_MIN)
        return _shifted_window(1, day_start_min)
    except Exception:  # noqa: BLE001
        return 8 * 60, 90


def _next_sprint_window_today_min(user: Dict[str, Any], now_min: int, skip: int = 0) -> Optional[int]:
    """Start (minutes since local midnight) of the first sprint window later
    TODAY (after skipping ``skip`` future windows, used to stagger multiple
    plans' calendar blocks across successive windows), or None when the whole
    day's windows have passed. Used so a member whose day starts before the
    seed loop still gets a calendar block on a real sprint window instead of
    silently getting none."""
    try:
        from routes.sprint_ics import _parse_hhmm, _shifted_window, BASE_DAY_START_MIN
        day_start_min = _parse_hhmm(user.get("day_start_time"), BASE_DAY_START_MIN)
        remaining = skip
        for slot in range(1, 7):
            start_min, _dur = _shifted_window(slot, day_start_min)
            if start_min > now_min:
                if remaining > 0:
                    remaining -= 1
                    continue
                return start_min
    except Exception:  # noqa: BLE001
        if skip == 0 and now_min < 8 * 60:
            return 8 * 60
    return None
# A reservation older than this with no successful seed is treated as abandoned
# (crash mid-seed) and reclaimed. Comfortably longer than a healthy seed (which
# is one insert + at most one ~15s Google call), shorter than the hourly loop.
STALE_RESERVATION_SECONDS = 120
from sprint_windows import FOCUS_MINUTES, SPRINT_MODEL
DEFAULT_CAL_MINUTES = FOCUS_MINUTES
MIN_CAL_MINUTES = 30
MAX_MINUTES = FOCUS_MINUTES * SPRINT_MODEL["max_daily_sprints"]
VALID_CATEGORIES = ("revenue", "relationship", "creative", "admin", "personal")


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _plan_tz_name(plan: Dict[str, Any], user: Dict[str, Any]) -> str:
    return (plan.get("settings") or {}).get("timezone") or user.get("timezone") or "UTC"


def _daily_action(plan: Dict[str, Any]) -> Dict[str, Any]:
    return (plan.get("targets") or {}).get("daily_action") or {}


def _est_minutes(da: Dict[str, Any], *, floor: int) -> int:
    raw = da.get("minutes_per_day") or 0
    try:
        m = int(round(float(raw)))
    except (TypeError, ValueError, OverflowError):
        m = 0
    if m <= 0:
        m = DEFAULT_CAL_MINUTES
    return max(floor, min(m, MAX_MINUTES))


def _action_note(plan: Dict[str, Any], da: Dict[str, Any]) -> str:
    plan_name = (plan.get("name") or "").strip()
    if plan_name:
        parts = [f"Your daily core action from My Plan: {plan_name}."]
    else:
        parts = ["Your daily core action from My Plan."]
    upd = da.get("units_per_day")
    mpu = da.get("minutes_per_unit")
    try:
        if upd and mpu:
            import math
            units, minutes = float(upd), float(mpu)
            if not math.isfinite(units) or not math.isfinite(minutes) or units <= 0 or minutes <= 0:
                raise ValueError("invalid target")
            if units > 20 or units * minutes > MAX_MINUTES:
                logging.getLogger(__name__).warning("Daily plan data error: target exceeds the daily time budget")
                # Correct the displayed action count from a bounded time budget.
                # Do not silently rewrite the financial Objective or funnel.
                budget = _est_minutes({**da, "minutes_per_day": da.get("minutes_per_day") or units * minutes}, floor=5)
                units = min(20, budget / minutes)
                parts.append("Plan data error: the original daily target needs review.")
            parts.append(f"Target ~{round(units, 1)} × {round(minutes)} min.")
    except (TypeError, ValueError):
        parts.append("Plan data error: review the daily target.")
    return " ".join(parts)


# --------------------------------------------------------------------------- #
# Seeding primitives
# --------------------------------------------------------------------------- #
async def _seed_commitment(user: Dict[str, Any], plan: Dict[str, Any], da: Dict[str, Any], local_date: str) -> Optional[str]:
    label = (da.get("label") or "").strip()
    if not label:
        return None
    category = (da.get("category") or "revenue").lower()
    if category not in VALID_CATEGORIES:
        category = "revenue"
    commitment = Commitment(
        user_id=user["user_id"],
        title=label[:200],
        description=_action_note(plan, da),
        priority="High",
        category=category,
        due="Today",
        cognitive_load="high",
        sprint_slot=1,
        estimated_minutes=_est_minutes(da, floor=5),
        scheduled_date=local_date,
        scheduled_time=(lambda m: f"{m // 60:02d}:{m % 60:02d}")(_first_sprint_window_min(user)[0]),
        recurrence="none",
    )
    doc = commitment.model_dump()
    doc["created_at"] = doc["created_at"].isoformat()
    doc["updated_at"] = doc["updated_at"].isoformat()
    # Provenance (extra fields; Commitment ignores them on read, Mongo keeps them).
    doc["source"] = "operating_plan"
    doc["operating_plan_id"] = plan["plan_id"]
    try:
        from services.commitment_allowance import create_commitment
        await create_commitment(user, doc, db)
        return doc["id"]
    except DuplicateKeyError:
        # A retry after a partial run: the partial unique index on
        # (user_id, operating_plan_id, scheduled_date) already holds today's
        # seed for this plan, so reuse it instead of creating a duplicate.
        existing = await db.commitments.find_one(
            {"user_id": user["user_id"], "operating_plan_id": plan["plan_id"],
             "scheduled_date": local_date, "source": "operating_plan"},
            {"_id": 0, "id": 1},
        )
        return existing.get("id") if existing else None


async def _retire_stale_seeds(user: Dict[str, Any], plan_id: str, local_date: str) -> int:
    """Delete still-OPEN plan-seeded commitments from PREVIOUS days before
    seeding today's. Each morning's seed is a fresh copy of the same core
    action, so yesterday's unfinished copy is superseded, without this they
    pile up forever in the open commitments list (real incident: 10 open
    copies of one daily action). Completed seeds are never touched (they are
    the user's history). Linked Google Tasks copies get a best-effort
    delete-push; if that push is missed, the sync reconcile finishes the
    deletion via the notes marker. Never raises."""
    try:
        stale = await db.commitments.find(
            {
                "user_id": user["user_id"],
                "source": "operating_plan",
                "operating_plan_id": plan_id,
                "scheduled_date": {"$lt": local_date},
                "completed": {"$ne": True},
            },
            {"_id": 0},
        ).to_list(length=200)
        if not stale:
            return 0
        ids = [c["id"] for c in stale]
        res = await db.commitments.delete_many({"user_id": user["user_id"], "id": {"$in": ids}})
        # Propagate the deletion to Google for linked rows (fire-and-forget).
        try:
            from services.google_tasks_sync import schedule_push_change
            for c in stale:
                if c.get("google_task_id"):
                    schedule_push_change(user["user_id"], c["id"], "delete", commitment_doc=c, user=user)
        except Exception as e:  # noqa: BLE001, Google mirror is best-effort
            logger.info(f"stale-seed google delete push skipped: {e}")
        return res.deleted_count or 0
    except Exception as e:  # noqa: BLE001, retirement must never block seeding
        logger.info(f"retire stale seeds failed for {user.get('user_id')}: {e}")
        return 0


async def _seed_calendar_event(user: Dict[str, Any], plan: Dict[str, Any], da: Dict[str, Any], local_now: datetime, tz_name: str, window_offset: int = 0) -> Optional[str]:
    """Add a morning calendar block for today's core action. Best-effort: any
    failure (no token, Google error) returns None and never raises."""
    label = (da.get("label") or "").strip()
    if not label:
        return None
    user_id = user["user_id"]
    try:
        access = await _access_token(user_id)
        if not access:
            return None
        minutes = _est_minutes(da, floor=MIN_CAL_MINUTES)
        tz = _tz(tz_name)
        # Appointment coincides with a sprint window (day-start-relative): the
        # first window of the day, or, when that's already passed (early day
        # starts, mid-day fallback seeding), the next window later today.
        now_local = local_now.astimezone(tz) if local_now.tzinfo else local_now.replace(tzinfo=tz)
        now_min = now_local.hour * 60 + now_local.minute
        start_min = _next_sprint_window_today_min(user, now_min, skip=window_offset)
        if start_min is None:
            # Every sprint window today is in the past, no honest calendar
            # block is possible; tomorrow's loop owns the next one.
            return None
        start = now_local.replace(hour=start_min // 60, minute=start_min % 60, second=0, microsecond=0)
        end = start + timedelta(minutes=minutes)
        tz_label = tz_name or "UTC"
        plan_name = (plan.get("name") or "").strip()
        summary_prefix = f"UpSprint.io: {plan_name}: " if plan_name else "UpSprint.io: "
        event_id = _daily_calendar_event_id(
            user_id, plan["plan_id"], now_local.date().isoformat()
        )
        body = {
            "id": event_id,
            "summary": f"{summary_prefix}{label[:200]}",
            "description": f"{_action_note(plan, da)}\n\nvia UpSprint.io My Plan",
            "start": {"dateTime": start.isoformat(), "timeZone": tz_label},
            "end": {"dateTime": end.isoformat(), "timeZone": tz_label},
            "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": 10}]},
            "extendedProperties": {"private": {
                "ultradia_operating_plan_id": str(plan["plan_id"]),
                "ultradia_local_date": now_local.date().isoformat(),
            }},
        }
        async with httpx.AsyncClient(timeout=15) as client:
            resp, access = await _gcal_request(client, "POST", GCAL_BASE, user_id, access, body)
            if resp.status_code == 409:
                resp, access = await _gcal_request(
                    client,
                    "PATCH",
                    f"{GCAL_BASE}/{event_id}",
                    user_id,
                    access,
                    {key: value for key, value in body.items() if key != "id"},
                )
            if resp.status_code < 400:
                return event_id
            logger.info(f"operating-plan gcal insert failed {resp.status_code}: {resp.text[:200]}")
    except Exception as e:  # noqa: BLE001, calendar must never break seeding
        logger.info(f"operating-plan calendar seed error: {e}")
    return None


# --------------------------------------------------------------------------- #
# Core: idempotently ensure today is seeded for one user
# --------------------------------------------------------------------------- #
async def _claim_slot(dedupe: Dict[str, Any], plan_id: str, now_utc: datetime) -> str:
    """Reserve today's per-user seed slot. Returns one of:

      - ``"claimed"``, we own the slot and should do the work
      - ``"done"``, it was already seeded successfully; nothing to do
      - ``"contended"``: another worker holds a FRESH reservation; let it finish

    The unique index on (user_id, kind, local_date) is the single source of
    truth. A fresh insert wins the slot outright. If a reservation already
    exists, a ``seeded`` one is final, but a ``pending``/``failed`` one left by a
    crash mid-seed is reclaimed atomically once it is older than
    ``STALE_RESERVATION_SECONDS`` (the timestamp filter is evaluated server-side
    by Mongo, so naive-vs-aware datetime quirks never reach Python).
    """
    # Read first so idempotency still works in isolated test databases or during
    # startup before the compound index migration finishes. New rows also use a
    # deterministic _id, which preserves race safety even without that index.
    existing = await db.operating_plan_log.find_one(dedupe)
    if existing and existing.get("status") == "seeded":
        return "done"

    slot_id = (
        f"operating-plan-seed:{dedupe['user_id']}:"
        f"{dedupe['kind']}:{dedupe['local_date']}"
    )
    try:
        await db.operating_plan_log.insert_one(
            {
                "_id": slot_id,
                **dedupe,
                "plan_id": plan_id,
                "reserved_at": now_utc,
                "status": "pending",
            }
        )
        return "claimed"
    except DuplicateKeyError:
        pass

    existing = await db.operating_plan_log.find_one(dedupe)
    if existing and existing.get("status") == "seeded":
        return "done"

    stale_before = now_utc - timedelta(seconds=STALE_RESERVATION_SECONDS)
    reclaimed = await db.operating_plan_log.find_one_and_update(
        {**dedupe, "status": {"$in": ["pending", "failed"]},
         "reserved_at": {"$lt": stale_before}},
        {"$set": {"status": "pending", "reserved_at": now_utc, "plan_id": plan_id}},
    )
    return "claimed" if reclaimed else "contended"


async def ensure_seeded_today(
    user: Dict[str, Any],
    *,
    respect_hour_window: bool = True,
    _now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Seed today's core action for ``user`` exactly once (commitment + optional
    calendar block). Returns a small status dict.

    ``respect_hour_window``: the background loop passes True so it only acts in
    the local pre-7:00 morning window; the on-demand endpoint passes False so a
    user opening the page mid-day still gets today's commitment. ``_now`` is a
    test seam (injected clock), production callers never pass it.
    """
    user_id = user["user_id"]
    from services.freemium import has_pro_access
    if not await has_pro_access(user, db):
        return {"seeded": False, "reason": "pro_required"}
    plans = await db.operating_plans.find(
        {"user_id": user_id, "status": "active"}, {"_id": 0}
    ).sort("created_at", 1).to_list(length=None)
    if not plans:
        return {"seeded": False, "reason": "no_plan"}

    now_utc = _now or _now_utc()
    seeded_any = False
    already_all = True
    commitment_ids: List[str] = []
    calendar_event_ids: List[str] = []
    last_reason: Optional[str] = None
    local_date_out: Optional[str] = None
    cal_offset = 0  # stagger multiple plans' calendar blocks across windows
    for plan in plans:
        r = await _ensure_plan_seeded_today(
            user, plan, now_utc,
            respect_hour_window=respect_hour_window,
            window_offset=cal_offset,
            legacy_kind_ok=(plan is plans[-1]),  # newest plan owned the old per-user log
        )
        if bool((plan.get("settings") or {}).get("calendar_sync")):
            cal_offset += 1
        if r.get("seeded"):
            seeded_any = True
            local_date_out = r.get("local_date") or local_date_out
        if not r.get("already"):
            already_all = False
        if r.get("reason"):
            last_reason = r["reason"]
        commitment_ids.extend(r.get("commitment_ids") or [])
        calendar_event_ids.extend(r.get("calendar_event_ids") or [])

    if seeded_any:
        return {"seeded": True, "local_date": local_date_out,
                "commitment_ids": commitment_ids, "calendar_event_ids": calendar_event_ids}
    if already_all:
        return {"seeded": False, "already": True}
    return {"seeded": False, "reason": last_reason or "error"}


async def _ensure_plan_seeded_today(
    user: Dict[str, Any],
    plan: Dict[str, Any],
    now_utc: datetime,
    *,
    respect_hour_window: bool,
    window_offset: int = 0,
    legacy_kind_ok: bool = False,
) -> Dict[str, Any]:
    """Seed today's core action for ONE plan exactly once (per-plan dedupe)."""
    user_id = user["user_id"]
    settings = plan.get("settings") or {}
    seed_commitments = settings.get("seed_commitments") is not False  # default ON
    calendar_sync = bool(settings.get("calendar_sync"))
    if not seed_commitments and not calendar_sync:
        return {"seeded": False, "reason": "disabled"}

    da = _daily_action(plan)
    if not (da.get("label") or "").strip():
        return {"seeded": False, "reason": "no_action"}

    tz_name = _plan_tz_name(plan, user)
    tz = _tz(tz_name)
    local_now = now_utc.astimezone(tz)
    local_date = local_now.date().isoformat()

    if local_now.weekday() >= 5:  # Mon=0..Fri=4
        return {"seeded": False, "reason": "weekend"}
    if respect_hour_window and local_now.hour >= SEED_BEFORE_HOUR:
        return {"seeded": False, "reason": "outside_window"}

    # Legacy compat: before per-plan dedupe keys existed, one plan per user
    # owned a per-USER slot under the bare SEED_KIND. If today's legacy slot is
    # already seeded for THIS plan, honor it so the kind migration can't
    # double-post today's calendar block.
    if legacy_kind_ok:
        legacy = await db.operating_plan_log.find_one(
            {"user_id": user_id, "kind": SEED_KIND, "local_date": local_date}
        )
        if legacy and legacy.get("status") == "seeded" and legacy.get("plan_id") == plan["plan_id"]:
            return {"seeded": False, "already": True}

    dedupe = {"user_id": user_id, "kind": f"{SEED_KIND}:{plan['plan_id']}", "local_date": local_date}
    # Reserve today's slot. The unique index makes this the single source of
    # truth against restarts / concurrent workers / page-load races. A slot that
    # is already SEEDED means we're done; a stale pending/failed slot (a crash
    # mid-seed) is reclaimed and retried so one failure can't block the day.
    claim = await _claim_slot(dedupe, plan["plan_id"], now_utc)
    if claim == "done":
        return {"seeded": False, "already": True}
    if claim == "contended":
        return {"seeded": False, "reason": "in_progress"}

    commitment_ids: List[str] = []
    calendar_event_ids: List[str] = []
    try:
        if seed_commitments:
            await _retire_stale_seeds(user, plan["plan_id"], local_date)
            cid = await _seed_commitment(user, plan, da, local_date)
            if cid:
                commitment_ids.append(cid)
        if calendar_sync:
            eid = await _seed_calendar_event(user, plan, da, local_now, tz_name, window_offset=window_offset)
            if eid:
                calendar_event_ids.append(eid)
    except Exception as e:  # noqa: BLE001, leave the slot reclaimable; never falsely "seeded"
        if isinstance(e, HTTPException) and e.status_code == 402:
            # Quota exhaustion is a deferred seed, not a failed plan run. Drop
            # this reservation so the next on-demand/background pass can retry.
            await db.operating_plan_log.delete_one(dedupe)
            return {"seeded": False, "reason": "daily_limit"}
        logger.info(f"operating-plan seed work failed for {user_id}: {e}")
        await db.operating_plan_log.update_one(
            dedupe, {"$set": {"status": "failed", "failed_at": _now_utc()}}
        )
        return {"seeded": False, "reason": "error"}

    # Only NOW, after the work succeeded, mark the slot done. Commitment
    # creation is itself idempotent (partial unique index), so even if this final
    # write is lost and the slot is later reclaimed, no duplicate is produced.
    await db.operating_plan_log.update_one(
        dedupe,
        {"$set": {
            "status": "seeded",
            "seeded_at": _now_utc(),
            "commitment_ids": commitment_ids,
            "calendar_event_ids": calendar_event_ids,
        }},
    )
    return {
        "seeded": True,
        "local_date": local_date,
        "commitment_ids": commitment_ids,
        "calendar_event_ids": calendar_event_ids,
    }


# --------------------------------------------------------------------------- #
# Background loop (leader-gated; registered in server.py)
# --------------------------------------------------------------------------- #
async def seed_all_due(_now: Optional[datetime] = None) -> int:
    """Seed every active plan whose user is currently in their local pre-7:00
    weekday window. Idempotent via the per-day log. Returns users seeded."""
    plans = await db.operating_plans.find({"status": "active"}, {"_id": 0}).to_list(length=None)
    seeded = 0
    for p in plans:
        user = await db.users.find_one({"user_id": p["user_id"]}, {"_id": 0})
        if not user:
            continue
        try:
            r = await ensure_seeded_today(user, respect_hour_window=True, _now=_now)
            if r.get("seeded"):
                seeded += 1
        except Exception as e:  # noqa: BLE001, one user must not stop the loop
            logger.info(f"operating-plan seed failed for {p.get('user_id')}: {e}")
        await asyncio.sleep(0.1)
    return seeded


async def run_operating_plan_daily_loop() -> None:
    """Hourly-aligned loop that seeds weekday core actions in each user's local
    early morning. Calendar writes only happen for users who opted in AND
    connected Google, so this is safe to run in every environment."""
    logger.info("Starting My Plan daily-seed loop (weekday pre-7:00, per-user local timezone)")
    while True:
        try:
            n = await seed_all_due()
            if n:
                logger.info(f"My Plan: seeded today's action for {n} user(s)")
        except Exception as e:  # noqa: BLE001
            logger.info(f"operating-plan daily loop error: {e}")
        # Sleep to the next hour boundary so the morning-window check fires hourly.
        now = datetime.now(timezone.utc)
        next_hour = (now + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        await asyncio.sleep(max(60.0, (next_hour - now).total_seconds()))

"""
Deterministic reverse-engineering math for the in-app "My Plan" calculator.

Given a Claude-scaffolded KPI MODEL (a conversion funnel from a daily activity
down to a closed revenue outcome) plus the user's inputs (annual income goal,
working days/week, working weeks/year), this module computes the EXACT
annual -> quarterly -> monthly -> weekly -> daily targets for every funnel stage
and the headline "~hour-a-day" daily action.

ALL arithmetic lives here and is pure + deterministic, so editing any input or
ratio recomputes instantly WITHOUT another Claude call (this avoids LLM-arithmetic
drift and gives an instant editable UX). The generator scaffolds the model once;
this module owns the numbers.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

CATEGORIES = ("revenue", "relationship", "creative", "admin", "personal")
DEFAULT_WEEKS_PER_YEAR = 50
DEFAULT_WORKING_DAYS_PER_WEEK = 5
DEFAULT_HOURS_PER_DAY = 8.0
MAX_FUNNEL_STAGES = 6


class ModelValidationError(Exception):
    """Raised when a KPI model fails internal-consistency validation."""


def _num(v: Any, default: Optional[float] = None) -> Optional[float]:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    # reject NaN / inf
    if f != f or f in (float("inf"), float("-inf")):
        return default
    return f


def _clean_str(v: Any, limit: int = 120) -> str:
    return str(v or "").strip()[:limit]


def validate_model(model: Dict[str, Any]) -> Dict[str, Any]:
    """Validate + normalize a KPI model (from Claude OR from user edits).

    Returns a clean model dict. Raises ModelValidationError on anything that
    would make the deterministic rollup nonsensical (non-positive outcome value,
    out-of-range conversion rates, too few stages, etc.).
    """
    if not isinstance(model, dict):
        raise ModelValidationError("model must be an object")

    currency = _clean_str(model.get("currency"), 8) or "USD"

    outcome = model.get("outcome")
    if not isinstance(outcome, dict):
        raise ModelValidationError("model.outcome is required")
    outcome_label = _clean_str(outcome.get("label"), 60) or "transaction"
    outcome_value = _num(outcome.get("value"))
    if outcome_value is None or outcome_value <= 0:
        raise ModelValidationError("outcome.value must be a positive number")

    raw_funnel = model.get("funnel")
    if not isinstance(raw_funnel, list) or len(raw_funnel) < 2:
        raise ModelValidationError("funnel must have at least 2 stages")
    raw_funnel = raw_funnel[:MAX_FUNNEL_STAGES]

    funnel: List[Dict[str, Any]] = []
    n = len(raw_funnel)
    for i, st in enumerate(raw_funnel):
        if not isinstance(st, dict):
            raise ModelValidationError("each funnel stage must be an object")
        stage = _clean_str(st.get("stage"), 60)
        if not stage:
            raise ModelValidationError("each funnel stage needs a name")
        is_terminal = i == n - 1
        if is_terminal:
            rate: Optional[float] = None
        else:
            rate = _num(st.get("converts_to_next_rate"))
            if rate is None or not (0 < rate <= 1):
                raise ModelValidationError(
                    f"converts_to_next_rate for '{stage}' must be between 0 and 1"
                )
        funnel.append({"stage": stage, "converts_to_next_rate": rate})

    da = model.get("daily_activity") or {}
    stage_names = [s["stage"] for s in funnel]
    da_label = _clean_str(da.get("label"), 80) or funnel[0]["stage"]
    da_stage = _clean_str(da.get("stage"), 60)
    if da_stage not in stage_names:
        da_stage = funnel[0]["stage"]
    minutes_per_unit = _num(da.get("minutes_per_unit"))
    if minutes_per_unit is None or minutes_per_unit <= 0:
        minutes_per_unit = 6.0
    minutes_per_unit = min(minutes_per_unit, 480.0)
    category = _clean_str(da.get("category"), 20).lower()
    if category not in CATEGORIES:
        category = "revenue"

    cadence: List[Dict[str, Any]] = []
    for c in (model.get("cadence") or []):
        if not isinstance(c, dict):
            continue
        activity = _clean_str(c.get("activity"), 120)
        if not activity:
            continue
        freq = _clean_str(c.get("cadence"), 20).lower()
        if freq not in ("daily", "weekly", "monthly", "quarterly"):
            freq = "weekly"
        cadence.append({
            "activity": activity,
            "cadence": freq,
            "note": _clean_str(c.get("note"), 200),
        })
        if len(cadence) >= 8:
            break

    return {
        "currency": currency,
        "outcome": {"label": outcome_label, "value": outcome_value},
        "funnel": funnel,
        "daily_activity": {
            "label": da_label,
            "stage": da_stage,
            "minutes_per_unit": minutes_per_unit,
            "category": category,
        },
        "assumptions_note": _clean_str(model.get("assumptions_note"), 600),
        "cadence": cadence,
    }


def compute_targets(
    model: Dict[str, Any],
    *,
    income_goal: float,
    working_days_per_week: int,
    weeks_per_year: int,
    hours_per_day: float = DEFAULT_HOURS_PER_DAY,
    currency: Optional[str] = None,
) -> Dict[str, Any]:
    """Pure deterministic rollup. Assumes `model` already passed validate_model."""
    income_goal = max(0.0, _num(income_goal, 0.0) or 0.0)

    wdpw = int(working_days_per_week) if working_days_per_week else DEFAULT_WORKING_DAYS_PER_WEEK
    wdpw = min(max(wdpw, 1), 7)
    wpy = int(weeks_per_year) if weeks_per_year else DEFAULT_WEEKS_PER_YEAR
    wpy = min(max(wpy, 1), 52)
    hpd = _num(hours_per_day, DEFAULT_HOURS_PER_DAY) or DEFAULT_HOURS_PER_DAY
    hpd = min(max(hpd, 1.0), 16.0)
    working_days_year = wdpw * wpy

    outcome_value = model["outcome"]["value"]
    funnel = model["funnel"]
    n = len(funnel)

    outcomes_year = income_goal / outcome_value if outcome_value > 0 else 0.0

    # Walk from the closed outcome (last) UP to the daily activity (first),
    # dividing by each stage's conversion rate.
    units = [0.0] * n
    units[n - 1] = outcomes_year
    for i in range(n - 2, -1, -1):
        rate = funnel[i]["converts_to_next_rate"] or 0.0
        units[i] = units[i + 1] / rate if rate > 0 else 0.0

    def _rollup(annual: float) -> Dict[str, float]:
        # Weekly/daily are per WORKING week/day; monthly/quarterly are calendar
        # averages (annual/12, annual/4). When the working year is shorter than
        # 12 weeks the calendar average falls below the working-week target
        # (e.g. 1 working week/year => weekly 381 but "monthly" 31.7), which
        # reads as impossible. Clamp so the cadence ladder is always monotonic:
        # daily <= weekly <= monthly <= quarterly <= annual. For normal inputs
        # (>= 12 working weeks/year) the clamps are no-ops.
        weekly = annual / wpy if wpy else 0.0
        daily = annual / working_days_year if working_days_year else 0.0
        monthly = max(annual / 12, weekly)
        quarterly = max(annual / 4, monthly)
        return {
            "annual": annual,
            "quarterly": quarterly,
            "monthly": monthly,
            "weekly": weekly,
            "daily": daily,
        }

    stages: List[Dict[str, Any]] = []
    for i, st in enumerate(funnel):
        row = {"stage": st["stage"]}
        row.update(_rollup(units[i]))
        stages.append(row)

    da = model["daily_activity"]
    stage_names = [s["stage"] for s in funnel]
    try:
        a_idx = stage_names.index(da["stage"])
    except ValueError:
        a_idx = 0
    activity_row = stages[a_idx]
    minutes_per_unit = da["minutes_per_unit"]
    units_per_day = activity_row["daily"]
    minutes_per_day = units_per_day * minutes_per_unit
    activity_annual = units[a_idx]
    revenue_per_unit = income_goal / activity_annual if activity_annual > 0 else 0.0

    daily_action = {
        "label": da["label"],
        "stage": da["stage"],
        "category": da["category"],
        "units_per_day": units_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": revenue_per_unit,
    }

    return {
        "income_goal": income_goal,
        "currency": currency or model.get("currency", "USD"),
        "working_days_per_week": wdpw,
        "weeks_per_year": wpy,
        "hours_per_day": hpd,
        "working_days_per_year": working_days_year,
        "outcome": {
            "label": model["outcome"]["label"],
            "value": outcome_value,
            **_rollup(outcomes_year),
        },
        "stages": stages,
        "daily_action": daily_action,
        "cadence": model.get("cadence", []),
    }

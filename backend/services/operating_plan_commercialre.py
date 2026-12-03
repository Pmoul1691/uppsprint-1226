"""
Deterministic COMMERCIAL-REAL-ESTATE "My Plan" model.

A faithful, no-LLM implementation of the authoritative Upsprint Commercial Real
Estate Broker business-plan template. Commercial deals are large and slow, so the
pipeline you build now closes months out: few deals, big tickets, and the work is
the pipeline of active pursuits you keep alive.

Mirrors the contract of services/operating_plan_realestate.py so the rest of the
app treats it as just another plan kind:

  - validate_cre_inputs(inputs) -> clean, clamped inputs (merges over defaults).
  - compute_cre_targets(inputs) -> the deterministic rollups + commitment cadence +
    a ``daily_action`` in the exact shape the weekday seeder + frontend consume.

Whole-number targets use ROUNDUP (= ceil); the template ROUND cell (farm-delivered
calls/day) uses Excel half-away-from-zero rounding.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.operating_plan_common import (
    num as _num,
    clamp as _clamp,
    safe_div as _safe_div,
    ceil_up as _ceil,
    excel_round as _eround,
    metric as _metric,
    row as _row,
    group as _group,
    plural as _plural,
)

# The template's blue-cell defaults (commercial-broker starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 250000.0,
    "tax_rate": 0.32,
    "monthly_personal_expenses": 8000.0,
    # Deal economics
    "avg_sale_commission": 30000.0,
    "avg_lease_commission": 8000.0,
    "share_from_sales": 0.60,
    # Pipeline and conversion
    "win_rate": 0.25,
    "meetings_per_pursuit": 3.0,
    "calls_per_meeting": 8.0,
    # Market relationships
    "farm_size": 250.0,
    "touch_farm_every_days": 40.0,
    "centers_of_influence": 12.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise (not in the sheet).
    "minutes_per_contact": 6.0,
}

# Inputs that are fractions in [0, 1].
_RATE_FIELDS = (
    "tax_rate",
    "share_from_sales",
    "win_rate",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_personal_expenses": 1_000_000_000.0,
    "avg_sale_commission": 1_000_000_000.0,
    "avg_lease_commission": 1_000_000_000.0,
    "meetings_per_pursuit": 100_000.0,
    "calls_per_meeting": 100_000.0,
    "farm_size": 10_000_000.0,
    "centers_of_influence": 100_000.0,
}


def default_cre_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_cre_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
    """Merge the provided inputs over the defaults and clamp every value into a
    safe range. Idempotent, so it is fine to re-run on stored inputs."""
    src = raw if isinstance(raw, dict) else {}
    out: Dict[str, float] = {}
    for k, dv in DEFAULTS.items():
        out[k] = _num(src.get(k, dv), dv)

    for k in _RATE_FIELDS:
        out[k] = _clamp(out[k], 0.0, 1.0)
    for k, hi in _POSITIVE_BOUNDS.items():
        out[k] = _clamp(out[k], 0.0, hi)

    out["touch_farm_every_days"] = _clamp(out["touch_farm_every_days"], 1.0, 365.0)
    out["business_days_year"] = _clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = _clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = _clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_cre_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the commercial-RE template. Normalizes its inputs
    first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_cre_inputs(inputs)

    income_goal = g["income_goal"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - g["tax_rate"])
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    # ---- Deals ----------------------------------------------------------- #
    sale_income_target = income_goal * g["share_from_sales"]
    lease_income_target = income_goal * (1.0 - g["share_from_sales"])
    sale_deals = _ceil(_safe_div(sale_income_target, g["avg_sale_commission"]))
    lease_deals = _ceil(_safe_div(lease_income_target, g["avg_lease_commission"]))
    total_deals = sale_deals + lease_deals

    # ---- Pipeline -------------------------------------------------------- #
    active_pursuits_needed = _ceil(_safe_div(total_deals, g["win_rate"]))
    meetings_needed = active_pursuits_needed * g["meetings_per_pursuit"]
    calls_needed = meetings_needed * g["calls_per_meeting"]
    calls_per_day = _ceil(_safe_div(calls_needed, business_days_year))

    # ---- Reality check --------------------------------------------------- #
    supports = active_pursuits_needed <= g["farm_size"]
    verdict = (
        "Your farm can supply the pipeline" if supports
        else "Expand your farm or sharpen targeting"
    )

    # ---- The daily core action: prospecting calls ----------------------- #
    farm_touch_per_day = _eround(_safe_div(g["farm_size"], g["touch_farm_every_days"]))
    units_per_day = max(calls_per_day, farm_touch_per_day)
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = _safe_div(income_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Prospecting calls (owners, tenants, COIs)",
        "stage": "Prospecting calls",
        "category": "relationship",
        "units_per_day": units_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": implied_goal_value,
        "extra_metrics": [
            _metric("Prospecting calls / year", int(calls_needed), "count"),
            _metric("Implied value / call", implied_goal_value, "money"),
        ],
    }

    # ---- Commitment cadence (mirrors the template's "My Commitments") ----- #
    def _c(label: str, value: Any, kind: str = "count") -> Dict[str, Any]:
        return {"label": label, "value": value, "kind": kind}

    commitments = {
        "daily": [
            _c("Prospecting calls (owners, tenants, COIs)", units_per_day),
            _c("Advance every active pursuit", "every one", "text"),
            _c("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            _c("Tours and meetings", _ceil(_safe_div(meetings_needed, weeks_year))),
            _c("Proposals or BOVs", 2),
            _c("Center of influence touches", _ceil(g["centers_of_influence"] / 4.0)),
        ],
        "monthly": [
            _c("Personal touch to whole farm", int(g["farm_size"])),
            _c("Market research blocks", 4),
            _c("Pursuits to advance", _ceil(active_pursuits_needed / 12.0)),
        ],
        "quarterly": [
            _c("Sale deals (year)", sale_deals),
            _c("Lease deals (year)", lease_deals),
            _c("Active pursuits to build", active_pursuits_needed),
            _c("Client and market events", 2),
        ],
    }

    return {
        "plan_kind": "commercial_real_estate",
        "currency": "USD",
        "income_goal": income_goal,
        "business_days_year": business_days_year,
        "weeks_year": weeks_year,
        "income": {
            "goal": income_goal,
            "net_after_tax": net_after_tax,
            "monthly_net": monthly_net,
            "annual_expenses": annual_expenses,
            "surplus": surplus,
            "sale_income_target": sale_income_target,
            "lease_income_target": lease_income_target,
        },
        "deals": {
            "sale_deals": sale_deals,
            "lease_deals": lease_deals,
            "total_deals": total_deals,
        },
        "pipeline": {
            "active_pursuits_needed": active_pursuits_needed,
            "meetings_needed": int(meetings_needed),
            "calls_needed": int(calls_needed),
            "calls_per_day": calls_per_day,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                _metric("Pursuits needed", active_pursuits_needed, "count"),
                _metric("Farm size", int(g["farm_size"]), "count"),
            ],
        },
        "daily_action": daily_action,
        "headline_stat": _plural(total_deals, "deal"),
        "autopilot_label": "prospecting calls",
        "summary_groups": [
            _group("Income", [
                _row("Goal (commission to me)", income_goal, "money", strong=True),
                _row("Net after tax", net_after_tax, "money"),
                _row("Annual personal expenses", annual_expenses, "money"),
                _row("Surplus after expenses", surplus, "money"),
            ]),
            _group("Deals", [
                _row("Sale income target", sale_income_target, "money", strong=True),
                _row("Lease income target", lease_income_target, "money"),
                _row("Sale deals needed", sale_deals, "count"),
                _row("Lease deals needed", lease_deals, "count"),
                _row("Total deals", total_deals, "count"),
            ]),
            _group("Pipeline", [
                _row("Active pursuits needed", active_pursuits_needed, "count", strong=True),
                _row("Meetings & tours / yr", int(meetings_needed), "count"),
                _row("Prospecting calls / yr", int(calls_needed), "count"),
                _row("Prospecting calls / day", calls_per_day, "count"),
            ]),
        ],
        "commitments": commitments,
        "input_groups": _INPUT_GROUPS,
    }


# Grouping + display hints for the editable inputs, consumed by the frontend.
_INPUT_GROUPS: List[Dict[str, Any]] = [
    {
        "title": "Your goal",
        "fields": [
            {"key": "income_goal", "label": "Annual income goal, commission to me", "type": "money"},
            {"key": "tax_rate", "label": "My tax rate", "type": "percent"},
            {"key": "monthly_personal_expenses", "label": "Monthly personal expenses", "type": "money"},
        ],
    },
    {
        "title": "Deal economics",
        "fields": [
            {"key": "avg_sale_commission", "label": "Average sale commission to me", "type": "money"},
            {"key": "avg_lease_commission", "label": "Average lease commission to me", "type": "money"},
            {"key": "share_from_sales", "label": "Share of income from sales", "type": "percent"},
        ],
    },
    {
        "title": "Pipeline and conversion",
        "fields": [
            {"key": "win_rate", "label": "Active pursuit to closed win rate", "type": "percent"},
            {"key": "meetings_per_pursuit", "label": "Meetings or tours to create 1 pursuit", "type": "number"},
            {"key": "calls_per_meeting", "label": "Prospecting calls to set 1 meeting", "type": "number"},
        ],
    },
    {
        "title": "Market relationships",
        "fields": [
            {"key": "farm_size", "label": "Owners and tenants in my farm", "type": "number"},
            {"key": "touch_farm_every_days", "label": "Touch whole farm every (business days)", "type": "number"},
            {"key": "centers_of_influence", "label": "Centers of influence", "type": "number"},
        ],
    },
    {
        "title": "Calendar and cadence",
        "fields": [
            {"key": "business_days_year", "label": "Business days per year", "type": "number"},
            {"key": "weeks_year", "label": "Weeks per year", "type": "number"},
            {"key": "minutes_per_contact", "label": "Minutes per prospecting call", "type": "number"},
        ],
    },
]

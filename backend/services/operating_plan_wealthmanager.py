"""
Deterministic WEALTH-MANAGER "My Plan" model.

A faithful, no-LLM implementation of the authoritative Upsprint Wealth Manager
business-plan template. It is the SAME funnel math as the Financial Advisor model
(advisory fee on AUM -> new production gap -> households -> appointments ->
prospecting touches), with the wealth-manager template's blue-cell DEFAULTS:
larger accounts, fewer clients, deeper relationships, so the book does most of the
work.

Mirrors the contract of services/operating_plan_realestate.py so the rest of the
app treats it as just another plan kind:

  - validate_wm_inputs(inputs) -> clean, clamped inputs (merges over defaults).
  - compute_wm_targets(inputs) -> the deterministic rollups + commitment cadence +
    a ``daily_action`` in the exact shape the weekday seeder + frontend consume.

Whole-number targets use ROUNDUP (= ceil); the single template ROUND (client
referrals) uses Excel half-away-from-zero rounding so the numbers match the sheet.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.operating_plan_common import (
    num as _num,
    clamp as _clamp,
    safe_div as _safe_div,
    ceil_up as _ceil,
    ceil_up1 as _ceil1,
    excel_round as _eround,
    metric as _metric,
    row as _row,
    group as _group,
    plural as _plural,
)

# The template's blue-cell defaults (wealth-manager starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 400000.0,
    "tax_rate": 0.35,
    "monthly_personal_expenses": 12000.0,
    # Practice economics
    "payout_rate": 0.55,
    "advisory_fee_rate": 0.0085,
    "current_aum": 80000000.0,
    "asset_attrition": 0.02,
    "avg_new_account": 2000000.0,
    # Funnel and conversion
    "conv_prospect_to_appt": 0.40,
    "conv_appt_to_client": 0.35,
    "touches_per_appt": 30.0,
    # Relationships
    "client_households": 90.0,
    "referrals_per_client": 0.6,
    "reviews_per_client": 3.0,
    "centers_of_influence": 15.0,
    "referrals_per_coi": 3.0,
    "email_list": 1000.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise (not in the sheet).
    "minutes_per_contact": 6.0,
}

# Inputs that are fractions in [0, 1].
_RATE_FIELDS = (
    "tax_rate",
    "payout_rate",
    "advisory_fee_rate",
    "asset_attrition",
    "conv_prospect_to_appt",
    "conv_appt_to_client",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_personal_expenses": 1_000_000_000.0,
    "current_aum": 1_000_000_000_000.0,
    "avg_new_account": 1_000_000_000.0,
    "touches_per_appt": 100_000.0,
    "client_households": 1_000_000.0,
    "referrals_per_client": 1_000.0,
    "reviews_per_client": 1_000.0,
    "centers_of_influence": 100_000.0,
    "referrals_per_coi": 1_000.0,
    "email_list": 100_000_000.0,
}


def default_wm_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_wm_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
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

    out["business_days_year"] = _clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = _clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = _clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_wm_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the wealth-manager template. Normalizes its inputs
    first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_wm_inputs(inputs)

    income_goal = g["income_goal"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - g["tax_rate"])
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    # ---- Production and assets ------------------------------------------- #
    target_production = _safe_div(income_goal, g["payout_rate"])
    production_from_book = g["current_aum"] * (1.0 - g["asset_attrition"]) * g["advisory_fee_rate"]
    new_production_needed = max(0.0, target_production - production_from_book)
    new_aum_needed = _safe_div(new_production_needed, g["advisory_fee_rate"])
    new_clients_needed = _ceil(_safe_div(new_aum_needed, g["avg_new_account"]))

    # ---- Activity funnel ------------------------------------------------- #
    first_appts_needed = _ceil(_safe_div(new_clients_needed, g["conv_appt_to_client"]))
    qualified_prospects_needed = _ceil(_safe_div(first_appts_needed, g["conv_prospect_to_appt"]))
    touches_year = first_appts_needed * g["touches_per_appt"]
    touches_per_day = _ceil(_safe_div(touches_year, business_days_year))

    # ---- Relationships and referrals ------------------------------------ #
    referrals_from_clients = _eround(g["client_households"] * g["referrals_per_client"])
    referrals_from_coi = int(g["centers_of_influence"] * g["referrals_per_coi"])
    total_referrals = referrals_from_clients + referrals_from_coi
    reviews_year = g["client_households"] * g["reviews_per_client"]
    reviews_per_week = _ceil(_safe_div(reviews_year, weeks_year))

    # ---- Reality check --------------------------------------------------- #
    supports = total_referrals >= qualified_prospects_needed
    verdict = (
        "Your referral engine can cover the goal" if supports
        else "Add centers of influence or marketing to fill the gap"
    )

    # ---- The daily core action: prospecting touches ---------------------- #
    units_per_day = touches_per_day
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = _safe_div(income_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Prospecting and relationship touches",
        "stage": "Prospecting touches",
        "category": "relationship",
        "units_per_day": units_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": implied_goal_value,
        "extra_metrics": [
            _metric("Touches / year", int(touches_year), "count"),
            _metric("Implied value / touch", implied_goal_value, "money"),
        ],
    }

    # ---- Commitment cadence (mirrors the template's "My Commitments") ----- #
    def _c(label: str, value: Any, kind: str = "count") -> Dict[str, Any]:
        return {"label": label, "value": value, "kind": kind}

    commitments = {
        "daily": [
            _c("Prospecting and relationship touches", units_per_day),
            _c("Advance every active prospect and plan", "every one", "text"),
            _c("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            _c("Client reviews to conduct", reviews_per_week),
            _c("First appointments", _ceil1(_safe_div(first_appts_needed, weeks_year))),
            _c("Center of influence touches", _ceil(g["centers_of_influence"] / 4.0)),
        ],
        "monthly": [
            _c("Referral conversations with clients", _ceil(referrals_from_clients / 12.0)),
            _c("Emails to the list", 2),
            _c("New client onboardings", _ceil1(new_clients_needed / 12.0)),
        ],
        "quarterly": [
            _c("New client households (year)", new_clients_needed),
            _c("New AUM to gather (year)", new_aum_needed, "money"),
            _c("Referrals to earn (year)", total_referrals),
            _c("Client reviews completed (year)", int(reviews_year)),
            _c("Educational or estate seminars", 4),
            _c("Client appreciation event", 1),
        ],
    }

    return {
        "plan_kind": "wealth_manager",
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
        },
        "production": {
            "target_production": target_production,
            "production_from_book": production_from_book,
            "new_production_needed": new_production_needed,
            "new_aum_needed": new_aum_needed,
            "new_clients_needed": new_clients_needed,
        },
        "relationships": {
            "first_appts_needed": first_appts_needed,
            "qualified_prospects_needed": qualified_prospects_needed,
            "touches_year": int(touches_year),
            "touches_per_day": touches_per_day,
            "referrals_from_clients": referrals_from_clients,
            "referrals_from_coi": referrals_from_coi,
            "total_referrals": total_referrals,
            "reviews_year": int(reviews_year),
            "reviews_per_week": reviews_per_week,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                _metric("Referrals available", total_referrals, "count"),
                _metric("Prospects needed", qualified_prospects_needed, "count"),
            ],
        },
        "daily_action": daily_action,
        "headline_stat": _plural(new_clients_needed, "new client"),
        "autopilot_label": "prospecting touches",
        "summary_groups": [
            _group("Income", [
                _row("Goal (production to me)", income_goal, "money", strong=True),
                _row("Net after tax", net_after_tax, "money"),
                _row("Annual personal expenses", annual_expenses, "money"),
                _row("Surplus after expenses", surplus, "money"),
            ]),
            _group("Production & assets", [
                _row("Target production", target_production, "money", strong=True),
                _row("Production from existing book", production_from_book, "money"),
                _row("New production needed", new_production_needed, "money"),
                _row("New AUM to gather", new_aum_needed, "money"),
                _row("New client households", new_clients_needed, "count"),
            ]),
            _group("Activity & relationships", [
                _row("First appointments needed", first_appts_needed, "count", strong=True),
                _row("Qualified prospects needed", qualified_prospects_needed, "count"),
                _row("Prospecting touches / yr", int(touches_year), "count"),
                _row("Total referrals available", total_referrals, "count"),
                _row("Client reviews / yr", int(reviews_year), "count"),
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
            {"key": "income_goal", "label": "Annual income goal, production to me (pre-tax)", "type": "money"},
            {"key": "tax_rate", "label": "My tax rate", "type": "percent"},
            {"key": "monthly_personal_expenses", "label": "Monthly personal expenses", "type": "money"},
        ],
    },
    {
        "title": "Practice economics",
        "fields": [
            {"key": "payout_rate", "label": "My payout rate (my share of production)", "type": "percent"},
            {"key": "advisory_fee_rate", "label": "Advisory fee rate on AUM", "type": "percent"},
            {"key": "current_aum", "label": "Current AUM (my book)", "type": "money"},
            {"key": "asset_attrition", "label": "Annual asset attrition", "type": "percent"},
            {"key": "avg_new_account", "label": "Average new account size", "type": "money"},
        ],
    },
    {
        "title": "Funnel and conversion",
        "fields": [
            {"key": "conv_prospect_to_appt", "label": "Qualified prospect to first appointment", "type": "percent"},
            {"key": "conv_appt_to_client", "label": "First appointment to new client", "type": "percent"},
            {"key": "touches_per_appt", "label": "Touches to earn 1 first appointment", "type": "number"},
        ],
    },
    {
        "title": "Relationships",
        "fields": [
            {"key": "client_households", "label": "Current client households", "type": "number"},
            {"key": "referrals_per_client", "label": "Referrals per client per year", "type": "number"},
            {"key": "reviews_per_client", "label": "Reviews per client per year", "type": "number"},
            {"key": "centers_of_influence", "label": "Centers of influence (CPAs, attorneys)", "type": "number"},
            {"key": "referrals_per_coi", "label": "Referrals per center of influence per year", "type": "number"},
            {"key": "email_list", "label": "People on my email list", "type": "number"},
        ],
    },
    {
        "title": "Calendar and cadence",
        "fields": [
            {"key": "business_days_year", "label": "Business days per year", "type": "number"},
            {"key": "weeks_year", "label": "Weeks per year", "type": "number"},
            {"key": "minutes_per_contact", "label": "Minutes per prospecting touch", "type": "number"},
        ],
    },
]

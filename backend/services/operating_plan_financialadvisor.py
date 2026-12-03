"""
Deterministic FINANCIAL ADVISOR "My Plan" model.

A faithful, no-LLM implementation of the authoritative Upsprint Financial Advisor
business-plan template. The DEFAULTS *are* the model, so a fresh advisor plan needs
no Claude call; every number reverse-engineers an annual income goal (production to
me) down to the one daily action that gets you there ("Prospecting touches").

A big share of next year is already locked in by the current book (existing AUM,
minus attrition, at the advisory fee). The gap is the NEW production to add, which
fans out into new accounts -> first appointments -> qualified prospects ->
prospecting touches/day, with a referral-engine reality check.

Contract mirrors operating_plan_realestate.py (default_/validate_/compute_) and
emits the SAME generic payload (daily_action, reality_check, summary_groups,
commitments, input_groups) the shared frontend view + weekday seeder consume.

The universal goal key is ``income_goal`` so the route stays plan-kind agnostic.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.operating_plan_common import (
    num, clamp, safe_div, ceil_up, ceil_up1, excel_round,
    metric, row, group, commit, plural,
)

# The template's blue-cell defaults (sensible advisor starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 250000.0,          # annual income goal, production to me (pre-tax)
    "tax_rate": 0.30,
    "monthly_personal_expenses": 7000.0,
    # Practice economics
    "payout_rate": 0.50,              # my share of production
    "advisory_fee_rate": 0.01,        # advisory fee on AUM
    "current_aum": 40_000_000.0,      # my book
    "asset_attrition": 0.03,          # annual attrition
    "avg_new_account": 750_000.0,
    # Funnel and conversion
    "conv_prospect_to_appt": 0.50,    # qualified prospect -> first appointment
    "conv_appt_to_client": 0.40,      # first appointment -> new client
    "touches_per_appt": 25.0,         # prospecting touches to earn 1 first appointment
    # Relationships
    "client_households": 150.0,
    "referrals_per_client": 0.5,
    "reviews_per_client": 2.0,
    "centers_of_influence": 10.0,
    "referrals_per_coi": 2.0,
    "email_list": 1000.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise: minutes per prospecting touch.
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
    "client_households": 10_000_000.0,
    "referrals_per_client": 1_000.0,
    "reviews_per_client": 1_000.0,
    "centers_of_influence": 1_000_000.0,
    "referrals_per_coi": 1_000.0,
    "email_list": 100_000_000.0,
}


def default_fa_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_fa_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
    """Merge provided inputs over the defaults and clamp every value into a safe
    range. Idempotent, so it is fine to re-run on stored inputs."""
    src = raw if isinstance(raw, dict) else {}
    out: Dict[str, float] = {}
    for k, dv in DEFAULTS.items():
        out[k] = num(src.get(k, dv), dv)

    for k in _RATE_FIELDS:
        out[k] = clamp(out[k], 0.0, 1.0)
    for k, hi in _POSITIVE_BOUNDS.items():
        out[k] = clamp(out[k], 0.0, hi)

    out["business_days_year"] = clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_fa_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the financial-advisor template. Normalizes its
    inputs first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_fa_inputs(inputs)

    income_goal = g["income_goal"]
    tax_rate = g["tax_rate"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - tax_rate)
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    # ---- Production and assets ------------------------------------------- #
    target_production = safe_div(income_goal, g["payout_rate"])
    production_from_book = g["current_aum"] * (1.0 - g["asset_attrition"]) * g["advisory_fee_rate"]
    new_production_needed = max(0.0, target_production - production_from_book)
    new_aum_needed = safe_div(new_production_needed, g["advisory_fee_rate"])
    new_clients_needed = ceil_up(safe_div(new_aum_needed, g["avg_new_account"]))

    # ---- Activity funnel ------------------------------------------------- #
    first_appts_needed = ceil_up(safe_div(new_clients_needed, g["conv_appt_to_client"]))
    qualified_prospects_needed = ceil_up(safe_div(first_appts_needed, g["conv_prospect_to_appt"]))
    touches_year = first_appts_needed * g["touches_per_appt"]
    touches_per_day = ceil_up(safe_div(touches_year, business_days_year))

    # ---- Relationships and referrals ------------------------------------ #
    referrals_from_clients = excel_round(g["client_households"] * g["referrals_per_client"])
    referrals_from_coi = g["centers_of_influence"] * g["referrals_per_coi"]
    total_referrals = referrals_from_clients + referrals_from_coi
    reviews_year = g["client_households"] * g["reviews_per_client"]
    reviews_per_week = ceil_up(safe_div(reviews_year, weeks_year))

    # ---- Reality check (referral engine vs prospects needed) ------------- #
    supports = total_referrals >= qualified_prospects_needed
    verdict = (
        "Your referral engine can cover the goal" if supports
        else "Add centers of influence or marketing to fill the gap"
    )

    # ---- The daily core action: Prospecting touches ---------------------- #
    units_per_day = touches_per_day
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = safe_div(income_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Prospecting touches (calls, emails, intros)",
        "stage": "Prospecting touches",
        "category": "relationship",
        "units_per_day": units_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": implied_goal_value,
        "extra_metrics": [
            metric("Touches / year", int(touches_year), "count"),
            metric("Implied value / touch", implied_goal_value, "money"),
        ],
    }

    # ---- Commitment cadence (mirrors the template's "My Commitments") ----- #
    weekly_first_appts = ceil_up1(safe_div(first_appts_needed, weeks_year))
    weekly_coi_touches = ceil_up(g["centers_of_influence"] / 4.0)
    monthly_referral_convos = ceil_up(referrals_from_clients / 12.0)
    monthly_onboardings = ceil_up1(new_clients_needed / 12.0)

    commitments = {
        "daily": [
            commit("Prospecting touches (calls, emails, intros)", units_per_day),
            commit("Advance every active prospect and plan in progress", "every one", "text"),
            commit("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            commit("Client reviews to conduct", reviews_per_week),
            commit("First appointments", weekly_first_appts),
            commit("Center of influence touches", weekly_coi_touches),
        ],
        "monthly": [
            commit("Referral conversations with clients", monthly_referral_convos),
            commit("Emails to the list", 2),
            commit("New client onboardings", monthly_onboardings),
        ],
        "quarterly": [
            commit("New client households (year)", new_clients_needed),
            commit("New AUM to gather (year)", new_aum_needed, "money"),
            commit("Referrals to earn (year)", total_referrals),
            commit("Client reviews completed (year)", int(reviews_year)),
            commit("Educational seminars or webinars", 4),
            commit("Client appreciation event", 1),
        ],
    }

    return {
        "plan_kind": "financial_advisor",
        "currency": "USD",
        "income_goal": income_goal,
        "business_days_year": business_days_year,
        "weeks_year": weeks_year,
        "headline_stat": plural(new_clients_needed, "new client"),
        "autopilot_label": "prospecting touches",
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
            "touches_year": touches_year,
            "touches_per_day": touches_per_day,
            "referrals_from_clients": referrals_from_clients,
            "referrals_from_coi": referrals_from_coi,
            "total_referrals": total_referrals,
            "reviews_year": reviews_year,
            "reviews_per_week": reviews_per_week,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                metric("Referrals available / yr", total_referrals, "count"),
                metric("Prospects needed / yr", qualified_prospects_needed, "count"),
            ],
        },
        "daily_action": daily_action,
        "summary_groups": [
            group("Income", [
                row("Goal (production to me)", income_goal, "money", strong=True),
                row("Net after tax", net_after_tax, "money"),
                row("Annual personal expenses", annual_expenses, "money"),
                row("Surplus after expenses", surplus, "money"),
            ]),
            group("Production & assets", [
                row("Target production", target_production, "money", strong=True),
                row("From existing book", production_from_book, "money"),
                row("New production needed", new_production_needed, "money"),
                row("New AUM to gather", new_aum_needed, "money"),
                row("New client households", new_clients_needed, "count"),
            ]),
            group("Activity & relationships", [
                row("First appointments", first_appts_needed, "count", strong=True),
                row("Qualified prospects", qualified_prospects_needed, "count"),
                row("Prospecting touches / yr", int(touches_year), "count"),
                row("Referrals available / yr", total_referrals, "count"),
                row("Client reviews / yr", int(reviews_year), "count"),
            ]),
        ],
        "commitments": commitments,
        "input_groups": _INPUT_GROUPS,
    }


# Grouping + display hints for the editable inputs, consumed by the frontend so
# the field order/labels stay faithful to the template tabs.
_INPUT_GROUPS: List[Dict[str, Any]] = [
    {
        "title": "Your goal",
        "fields": [
            {"key": "income_goal", "label": "Annual income goal (production to me)", "type": "money"},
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
        "title": "Funnel & conversion",
        "fields": [
            {"key": "conv_prospect_to_appt", "label": "Qualified prospect to first appointment", "type": "percent"},
            {"key": "conv_appt_to_client", "label": "First appointment to new client", "type": "percent"},
            {"key": "touches_per_appt", "label": "Prospecting touches to earn 1 first appointment", "type": "number"},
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
        "title": "Calendar & cadence",
        "fields": [
            {"key": "business_days_year", "label": "Business days per year", "type": "number"},
            {"key": "weeks_year", "label": "Weeks per year", "type": "number"},
            {"key": "minutes_per_contact", "label": "Minutes per prospecting touch", "type": "number"},
        ],
    },
]

"""
Deterministic MORTGAGE-BROKER "My Plan" model.

A faithful, no-LLM implementation of the authoritative Upsprint Mortgage Broker
business-plan template. Loans are one-time, so each year starts fresh; real estate
agents are the top referral source, so agent-partner cultivation is built into the
funnel that turns the income goal into loans funded.

Mirrors the contract of services/operating_plan_realestate.py so the rest of the
app treats it as just another plan kind:

  - validate_mtg_inputs(inputs) -> clean, clamped inputs (merges over defaults).
  - compute_mtg_targets(inputs) -> the deterministic rollups + commitment cadence +
    a ``daily_action`` in the exact shape the weekday seeder + frontend consume.

Whole-number targets use ROUNDUP (= ceil); the template ROUND cell
(database-delivered touches/day) uses Excel half-away-from-zero rounding.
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

# The template's blue-cell defaults (mortgage-broker starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 150000.0,
    "tax_rate": 0.28,
    "monthly_personal_expenses": 5000.0,
    # Loan economics
    "avg_loan_amount": 350000.0,
    "commission_rate": 0.0125,
    "my_split": 0.80,
    # Pipeline and conversion
    "pull_through": 0.70,
    "lead_to_application": 0.40,
    "contacts_per_lead": 12.0,
    # Referral sources
    "share_loans_from_partners": 0.60,
    "loans_per_partner": 4.0,
    "current_partners": 10.0,
    # Database
    "past_clients": 400.0,
    "touch_db_every_days": 30.0,
    "email_list": 1500.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise (not in the sheet).
    "minutes_per_contact": 6.0,
}

# Inputs that are fractions in [0, 1].
_RATE_FIELDS = (
    "tax_rate",
    "commission_rate",
    "my_split",
    "pull_through",
    "lead_to_application",
    "share_loans_from_partners",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_personal_expenses": 1_000_000_000.0,
    "avg_loan_amount": 1_000_000_000.0,
    "contacts_per_lead": 100_000.0,
    "loans_per_partner": 10_000.0,
    "current_partners": 1_000_000.0,
    "past_clients": 10_000_000.0,
    "email_list": 100_000_000.0,
}


def default_mtg_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_mtg_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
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

    out["touch_db_every_days"] = _clamp(out["touch_db_every_days"], 1.0, 365.0)
    out["business_days_year"] = _clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = _clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = _clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_mtg_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the mortgage-broker template. Normalizes its inputs
    first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_mtg_inputs(inputs)

    income_goal = g["income_goal"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - g["tax_rate"])
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    # ---- Loans and volume ------------------------------------------------ #
    income_per_loan = g["avg_loan_amount"] * g["commission_rate"] * g["my_split"]
    loans_to_fund = _ceil(_safe_div(income_goal, income_per_loan))
    loan_volume = loans_to_fund * g["avg_loan_amount"]

    # ---- Pipeline -------------------------------------------------------- #
    applications_needed = _ceil(_safe_div(loans_to_fund, g["pull_through"]))
    leads_needed = _ceil(_safe_div(applications_needed, g["lead_to_application"]))
    touches_year = leads_needed * g["contacts_per_lead"]
    touches_per_day = _ceil(_safe_div(touches_year, business_days_year))

    # ---- Referral sources ------------------------------------------------ #
    loans_from_partners = _ceil(loans_to_fund * g["share_loans_from_partners"])
    partners_needed = _ceil(_safe_div(loans_from_partners, g["loans_per_partner"]))

    # ---- Reality check --------------------------------------------------- #
    supports = g["current_partners"] >= partners_needed
    verdict = (
        "Your partner base supports the goal" if supports
        else "Recruit more agent partners"
    )

    # ---- The daily core action: prospecting touches --------------------- #
    db_touch_per_day = _eround(_safe_div(g["past_clients"], g["touch_db_every_days"]))
    units_per_day = max(touches_per_day, db_touch_per_day)
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = _safe_div(income_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Prospecting touches (agents, past clients, partners)",
        "stage": "Prospecting touches",
        "category": "relationship",
        "units_per_day": units_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": implied_goal_value,
        "extra_metrics": [
            _metric("Prospecting touches / year", int(touches_year), "count"),
            _metric("Implied value / touch", implied_goal_value, "money"),
        ],
    }

    # ---- Commitment cadence (mirrors the template's "My Commitments") ----- #
    def _c(label: str, value: Any, kind: str = "count") -> Dict[str, Any]:
        return {"label": label, "value": value, "kind": kind}

    commitments = {
        "daily": [
            _c("Prospecting touches (agents, past clients, partners)", units_per_day),
            _c("Advance every loan in the pipeline", "every one", "text"),
            _c("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            _c("Agent partner touches", _ceil(g["current_partners"] / 4.0)),
            _c("New applications to take", _ceil1(_safe_div(applications_needed, weeks_year))),
            _c("Social or content posts", 2),
        ],
        "monthly": [
            _c("Personal touch to past-client database", int(g["past_clients"])),
            _c("Emails to the list", 2),
            _c("Loans to fund", _ceil(loans_to_fund / 12.0)),
        ],
        "quarterly": [
            _c("Loans funded (year)", loans_to_fund),
            _c("Loan volume (year)", loan_volume, "money"),
            _c("Agent partners to add", max(0, partners_needed - int(g["current_partners"]))),
            _c("Partner appreciation event", 1),
        ],
    }

    return {
        "plan_kind": "mortgage_broker",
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
        "loans": {
            "income_per_loan": income_per_loan,
            "loans_to_fund": loans_to_fund,
            "loan_volume": loan_volume,
        },
        "pipeline": {
            "applications_needed": applications_needed,
            "leads_needed": leads_needed,
            "touches_year": int(touches_year),
            "touches_per_day": touches_per_day,
            "loans_from_partners": loans_from_partners,
            "partners_needed": partners_needed,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                _metric("Partners you have", int(g["current_partners"]), "count"),
                _metric("Partners needed", partners_needed, "count"),
            ],
        },
        "daily_action": daily_action,
        "headline_stat": _plural(loans_to_fund, "loan"),
        "autopilot_label": "prospecting touches",
        "summary_groups": [
            _group("Income", [
                _row("Goal (commission to me)", income_goal, "money", strong=True),
                _row("Net after tax", net_after_tax, "money"),
                _row("Annual personal expenses", annual_expenses, "money"),
                _row("Surplus after expenses", surplus, "money"),
            ]),
            _group("Loans & volume", [
                _row("Income per loan to me", income_per_loan, "money", strong=True),
                _row("Loans to fund (year)", loans_to_fund, "count"),
                _row("Loan volume needed", loan_volume, "money"),
            ]),
            _group("Pipeline & partners", [
                _row("Applications needed", applications_needed, "count", strong=True),
                _row("Leads needed", leads_needed, "count"),
                _row("Prospecting touches / yr", int(touches_year), "count"),
                _row("Loans from partners", loans_from_partners, "count"),
                _row("Agent partners needed", partners_needed, "count"),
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
        "title": "Loan economics",
        "fields": [
            {"key": "avg_loan_amount", "label": "Average loan amount", "type": "money"},
            {"key": "commission_rate", "label": "My commission rate on loan amount", "type": "percent"},
            {"key": "my_split", "label": "My split (my share)", "type": "percent"},
        ],
    },
    {
        "title": "Pipeline and conversion",
        "fields": [
            {"key": "pull_through", "label": "Application to funded (pull-through)", "type": "percent"},
            {"key": "lead_to_application", "label": "Lead to application", "type": "percent"},
            {"key": "contacts_per_lead", "label": "Contacts to generate 1 lead", "type": "number"},
        ],
    },
    {
        "title": "Referral sources",
        "fields": [
            {"key": "share_loans_from_partners", "label": "Share of loans from agent partners", "type": "percent"},
            {"key": "loans_per_partner", "label": "Loans per agent partner per year", "type": "number"},
            {"key": "current_partners", "label": "Current agent partners", "type": "number"},
        ],
    },
    {
        "title": "Database",
        "fields": [
            {"key": "past_clients", "label": "Past clients in my database", "type": "number"},
            {"key": "touch_db_every_days", "label": "Touch whole database every (business days)", "type": "number"},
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

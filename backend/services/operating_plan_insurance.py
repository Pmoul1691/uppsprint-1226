"""
Deterministic INSURANCE-BROKER "My Plan" model.

A faithful, no-LLM implementation of the authoritative Upsprint Insurance Broker
business-plan template. The in-force book renews every year, so retention is the
quiet engine: the renewal income you keep covers part of the goal, and the gap is
new business written through a quote funnel.

Mirrors the contract of services/operating_plan_realestate.py so the rest of the
app treats it as just another plan kind:

  - validate_ins_inputs(inputs) -> clean, clamped inputs (merges over defaults).
  - compute_ins_targets(inputs) -> the deterministic rollups + commitment cadence +
    a ``daily_action`` in the exact shape the weekday seeder + frontend consume.

Whole-number targets use ROUNDUP (= ceil); the template ROUND cells (client
referrals, database-delivered touches/day) use Excel half-away-from-zero rounding.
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
)

# The template's blue-cell defaults (insurance-broker starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 150000.0,
    "tax_rate": 0.28,
    "monthly_personal_expenses": 5000.0,
    # Book economics
    "in_force_premium": 1200000.0,
    "renewal_commission_rate": 0.10,
    "retention_rate": 0.88,
    "new_business_commission_rate": 0.15,
    "avg_premium_per_policy": 3000.0,
    # Funnel and conversion
    "quote_to_close": 0.30,
    "lead_to_quote": 0.50,
    "contacts_per_quote": 8.0,
    # Relationships
    "client_households": 400.0,
    "referrals_per_client": 0.3,
    "touch_db_every_days": 45.0,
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
    "renewal_commission_rate",
    "retention_rate",
    "new_business_commission_rate",
    "quote_to_close",
    "lead_to_quote",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_personal_expenses": 1_000_000_000.0,
    "in_force_premium": 1_000_000_000.0,
    "avg_premium_per_policy": 1_000_000.0,
    "contacts_per_quote": 100_000.0,
    "client_households": 10_000_000.0,
    "referrals_per_client": 1_000.0,
    "email_list": 100_000_000.0,
}


def default_ins_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_ins_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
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


def compute_ins_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the insurance-broker template. Normalizes its
    inputs first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_ins_inputs(inputs)

    income_goal = g["income_goal"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - g["tax_rate"])
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    # ---- Book and new business ------------------------------------------ #
    renewal_income = g["in_force_premium"] * g["retention_rate"] * g["renewal_commission_rate"]
    share_covered = min(1.0, _safe_div(renewal_income, income_goal))
    new_commission_needed = max(0.0, income_goal - renewal_income)
    new_premium_needed = _safe_div(new_commission_needed, g["new_business_commission_rate"])
    new_policies_needed = _ceil(_safe_div(new_premium_needed, g["avg_premium_per_policy"]))

    # ---- Funnel ---------------------------------------------------------- #
    quotes_needed = _ceil(_safe_div(new_policies_needed, g["quote_to_close"]))
    leads_needed = _ceil(_safe_div(quotes_needed, g["lead_to_quote"]))
    touches_year = quotes_needed * g["contacts_per_quote"]
    touches_per_day = _ceil(_safe_div(touches_year, business_days_year))

    # ---- Relationships and referrals ------------------------------------ #
    referrals_from_clients = _eround(g["client_households"] * g["referrals_per_client"])

    # ---- Reality check (retention carries the book at >= 90%) ------------ #
    supports = g["retention_rate"] >= 0.90
    verdict = (
        "Strong retention, the book carries you" if supports
        else "Lift retention to cut the new business you need"
    )

    # ---- The daily core action: prospecting touches --------------------- #
    db_touch_per_day = _eround(_safe_div(g["client_households"], g["touch_db_every_days"]))
    units_per_day = max(touches_per_day, db_touch_per_day)
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = _safe_div(income_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Prospecting touches (quotes, referrals, cross-sell)",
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
            _c("Prospecting touches (quotes, referrals, cross-sell)", units_per_day),
            _c("Advance every quote in progress", "every one", "text"),
            _c("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            _c("Quotes to deliver", _ceil(_safe_div(quotes_needed, weeks_year))),
            _c("Client check-ins (retention)", _ceil(_safe_div(g["client_households"], weeks_year))),
            _c("Referral asks", _ceil(_safe_div(referrals_from_clients, weeks_year))),
        ],
        "monthly": [
            _c("Personal touch to whole database", int(g["client_households"])),
            _c("Emails to the list", 2),
            _c("Policies to bind", _ceil(new_policies_needed / 12.0)),
            _c("Cross-sell reviews", 5),
        ],
        "quarterly": [
            _c("New policies (year)", new_policies_needed),
            _c("Retention target", f"{_eround(g['retention_rate'] * 100)}%", "text"),
            _c("Referrals to earn (year)", referrals_from_clients),
            _c("Client appreciation event", 1),
        ],
    }

    return {
        "plan_kind": "insurance_broker",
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
        "book": {
            "renewal_income": renewal_income,
            "share_covered": share_covered,
            "new_commission_needed": new_commission_needed,
            "new_premium_needed": new_premium_needed,
            "new_policies_needed": new_policies_needed,
        },
        "relationships": {
            "quotes_needed": quotes_needed,
            "leads_needed": leads_needed,
            "touches_year": int(touches_year),
            "touches_per_day": touches_per_day,
            "referrals_from_clients": referrals_from_clients,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                _metric("Your retention (%)", _eround(g["retention_rate"] * 100), "count"),
                _metric("Carry threshold (%)", 90, "count"),
            ],
        },
        "daily_action": daily_action,
        "headline_stat": f"{new_policies_needed:,} new policies/yr",
        "autopilot_label": "prospecting touches",
        "summary_groups": [
            _group("Income", [
                _row("Goal (commission to me)", income_goal, "money", strong=True),
                _row("Net after tax", net_after_tax, "money"),
                _row("Annual personal expenses", annual_expenses, "money"),
                _row("Surplus after expenses", surplus, "money"),
            ]),
            _group("Book & new business", [
                _row("Renewal income from book", renewal_income, "money", strong=True),
                _row("Share of goal from book (%)", _eround(share_covered * 100), "count"),
                _row("New commission needed", new_commission_needed, "money"),
                _row("New premium needed", new_premium_needed, "money"),
                _row("New policies needed", new_policies_needed, "count"),
            ]),
            _group("Funnel & relationships", [
                _row("Quotes needed", quotes_needed, "count", strong=True),
                _row("Leads needed", leads_needed, "count"),
                _row("Prospecting touches / yr", int(touches_year), "count"),
                _row("Referrals from clients / yr", referrals_from_clients, "count"),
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
        "title": "Book economics",
        "fields": [
            {"key": "in_force_premium", "label": "In-force annual premium (my book)", "type": "money"},
            {"key": "renewal_commission_rate", "label": "Renewal commission rate", "type": "percent"},
            {"key": "retention_rate", "label": "Client retention rate", "type": "percent"},
            {"key": "new_business_commission_rate", "label": "New-business commission rate", "type": "percent"},
            {"key": "avg_premium_per_policy", "label": "Average annual premium per policy", "type": "money"},
        ],
    },
    {
        "title": "Funnel and conversion",
        "fields": [
            {"key": "quote_to_close", "label": "Quote to policy close rate", "type": "percent"},
            {"key": "lead_to_quote", "label": "Lead to quote", "type": "percent"},
            {"key": "contacts_per_quote", "label": "Contacts to generate 1 quote", "type": "number"},
        ],
    },
    {
        "title": "Relationships",
        "fields": [
            {"key": "client_households", "label": "Current clients/households", "type": "number"},
            {"key": "referrals_per_client", "label": "Referrals per client per year", "type": "number"},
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

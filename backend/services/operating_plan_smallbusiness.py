"""
Deterministic SMALL BUSINESS OWNER "My Plan" model (The 8-Hour Business Plan).

A faithful, no-LLM implementation of the authoritative Upsprint Small Business
template. The DEFAULTS *are* the model, so a fresh plan needs no Claude call; every
number reverse-engineers an annual REVENUE goal down to the one daily action that
gets you there ("Outreach touches").

Existing and repeat customers cover part of the goal; the gap is the NEW business to
win this year, which fans out into new customers -> leads -> outreach touches/day.
The daily action is MAX(outreach needed/day, what the database already delivers/day)
so you never under-work a warm database. A referrals-vs-leads reality check tells
you whether referrals alone can cover the funnel.

Contract mirrors operating_plan_realestate.py (default_/validate_/compute_) and
emits the SAME generic payload the shared frontend view + weekday seeder consume.

The universal goal key is ``income_goal`` (the route stays plan-kind agnostic); for
a small business it is the ANNUAL REVENUE goal (the input label says so).
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.operating_plan_common import (
    num, clamp, safe_div, ceil_up, excel_round,
    metric, row, group, commit, plural,
)

# The template's blue-cell defaults (sensible small-business starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal (income_goal == annual REVENUE goal here)
    "income_goal": 250000.0,
    "gross_margin": 0.60,
    "tax_rate": 0.25,
    "monthly_owner_pay": 6000.0,
    # Customer economics
    "avg_sale_value": 1500.0,
    "purchases_per_customer": 2.0,
    "share_existing": 0.50,            # share of revenue from existing/repeat
    # Funnel and conversion
    "conv_lead_to_customer": 0.25,
    "touches_per_lead": 15.0,          # outreach touches to generate 1 lead
    # Relationships
    "db_size": 300.0,                  # customers & contacts in my database
    "referrals_per_customer": 0.4,
    "touch_cycle_business_days": 30.0,
    "email_list": 1500.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise: minutes per outreach touch.
    "minutes_per_contact": 6.0,
}

# Inputs that are fractions in [0, 1].
_RATE_FIELDS = (
    "gross_margin",
    "tax_rate",
    "share_existing",
    "conv_lead_to_customer",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_owner_pay": 1_000_000_000.0,
    "avg_sale_value": 1_000_000_000.0,
    "purchases_per_customer": 100_000.0,
    "touches_per_lead": 100_000.0,
    "db_size": 100_000_000.0,
    "referrals_per_customer": 1_000.0,
    "email_list": 100_000_000.0,
}


def default_sb_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_sb_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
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

    out["touch_cycle_business_days"] = clamp(out["touch_cycle_business_days"], 1.0, 365.0)
    out["business_days_year"] = clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_sb_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the small-business template. Normalizes its inputs
    first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_sb_inputs(inputs)

    revenue_goal = g["income_goal"]   # annual revenue goal
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income and profit ---------------------------------------------- #
    gross_profit = revenue_goal * g["gross_margin"]
    owner_pay_year = g["monthly_owner_pay"] * 12.0
    after_tax_owner_pay = owner_pay_year * (1.0 - g["tax_rate"])
    buffer_after_owner_pay = gross_profit - owner_pay_year

    # ---- Revenue and customers ------------------------------------------ #
    revenue_per_customer = g["avg_sale_value"] * g["purchases_per_customer"]
    revenue_from_existing = revenue_goal * g["share_existing"]
    new_revenue_needed = max(0.0, revenue_goal - revenue_from_existing)
    new_customers_needed = ceil_up(safe_div(new_revenue_needed, revenue_per_customer))

    # ---- Funnel ---------------------------------------------------------- #
    leads_needed = ceil_up(safe_div(new_customers_needed, g["conv_lead_to_customer"]))
    touches_year = leads_needed * g["touches_per_lead"]
    touches_per_day = ceil_up(safe_div(touches_year, business_days_year))

    # ---- Relationships and referrals ------------------------------------ #
    referrals_from_customers = excel_round(g["db_size"] * g["referrals_per_customer"])
    delivers_per_day = excel_round(safe_div(g["db_size"], g["touch_cycle_business_days"]))

    # ---- Reality check (referrals vs leads needed) ----------------------- #
    supports = referrals_from_customers >= leads_needed
    verdict = (
        "Referrals can cover your leads" if supports
        else "Supplement referrals with outreach and marketing"
    )

    # ---- The daily core action: Outreach touches ------------------------- #
    units_per_day = max(touches_per_day, delivers_per_day)
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = units_per_day * minutes_per_unit
    implied_goal_value = safe_div(revenue_goal, units_per_day * business_days_year)

    daily_action = {
        "label": "Outreach touches (calls, emails, follow-ups)",
        "stage": "Outreach touches",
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
    weekly_sales_convos = ceil_up(safe_div(leads_needed, weeks_year))
    weekly_referral_asks = ceil_up(safe_div(referrals_from_customers, weeks_year))
    monthly_new_customers = ceil_up(new_customers_needed / 12.0)

    commitments = {
        "daily": [
            commit("Outreach touches (calls, emails, follow-ups)", units_per_day),
            commit("Advance every active deal or quote", "every one", "text"),
            commit("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            commit("New sales conversations", weekly_sales_convos),
            commit("Social or content posts", 3),
            commit("Referral asks", weekly_referral_asks),
        ],
        "monthly": [
            commit("Personal touch to whole database", ceil_up(g["db_size"])),
            commit("Emails to the list", 2),
            commit("New customers to land", monthly_new_customers),
        ],
        "quarterly": [
            commit("New customers (year)", new_customers_needed),
            commit("New revenue (year)", new_revenue_needed, "money"),
            commit("Referrals to earn (year)", referrals_from_customers),
            commit("Customer appreciation event", 1),
            commit("Value update to database (quarterly)", 4),
        ],
    }

    return {
        "plan_kind": "small_business",
        "currency": "USD",
        "income_goal": revenue_goal,
        "business_days_year": business_days_year,
        "weeks_year": weeks_year,
        "headline_stat": plural(new_customers_needed, "new customer"),
        "autopilot_label": "outreach touches",
        "income": {
            "gross_profit": gross_profit,
            "owner_pay_year": owner_pay_year,
            "after_tax_owner_pay": after_tax_owner_pay,
            "buffer_after_owner_pay": buffer_after_owner_pay,
        },
        "revenue": {
            "revenue_per_customer": revenue_per_customer,
            "revenue_from_existing": revenue_from_existing,
            "new_revenue_needed": new_revenue_needed,
            "new_customers_needed": new_customers_needed,
        },
        "relationships": {
            "leads_needed": leads_needed,
            "touches_year": touches_year,
            "touches_per_day": touches_per_day,
            "referrals_from_customers": referrals_from_customers,
            "delivers_per_day": delivers_per_day,
        },
        "reality_check": {
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                metric("Referrals / yr", referrals_from_customers, "count"),
                metric("Leads needed / yr", leads_needed, "count"),
            ],
        },
        "daily_action": daily_action,
        "summary_groups": [
            group("Income & profit", [
                row("Gross profit", gross_profit, "money", strong=True),
                row("Owner pay (year)", owner_pay_year, "money"),
                row("After-tax owner pay", after_tax_owner_pay, "money"),
                row("Buffer after owner pay", buffer_after_owner_pay, "money"),
            ]),
            group("Revenue & customers", [
                row("Revenue / customer / yr", revenue_per_customer, "money", strong=True),
                row("From existing customers", revenue_from_existing, "money"),
                row("New revenue needed", new_revenue_needed, "money"),
                row("New customers needed", new_customers_needed, "count"),
            ]),
            group("Funnel & relationships", [
                row("Leads needed", leads_needed, "count", strong=True),
                row("Outreach touches / yr", int(touches_year), "count"),
                row("Referrals / yr", referrals_from_customers, "count"),
                row("DB delivers / day", delivers_per_day, "count"),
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
            {"key": "income_goal", "label": "Annual revenue goal", "type": "money"},
            {"key": "gross_margin", "label": "Gross margin", "type": "percent"},
            {"key": "tax_rate", "label": "My tax rate", "type": "percent"},
            {"key": "monthly_owner_pay", "label": "Monthly owner pay needed (take-home)", "type": "money"},
        ],
    },
    {
        "title": "Customer economics",
        "fields": [
            {"key": "avg_sale_value", "label": "Average sale value", "type": "money"},
            {"key": "purchases_per_customer", "label": "Purchases per customer per year", "type": "number"},
            {"key": "share_existing", "label": "Share of revenue from existing & repeat customers", "type": "percent"},
        ],
    },
    {
        "title": "Funnel & conversion",
        "fields": [
            {"key": "conv_lead_to_customer", "label": "Lead to customer conversion", "type": "percent"},
            {"key": "touches_per_lead", "label": "Outreach touches to generate 1 lead", "type": "number"},
        ],
    },
    {
        "title": "Relationships",
        "fields": [
            {"key": "db_size", "label": "Customers & contacts in my database", "type": "number"},
            {"key": "referrals_per_customer", "label": "Referrals per customer per year", "type": "number"},
            {"key": "touch_cycle_business_days", "label": "Touch my whole database every (business days)", "type": "number"},
            {"key": "email_list", "label": "People on my email list", "type": "number"},
        ],
    },
    {
        "title": "Calendar & cadence",
        "fields": [
            {"key": "business_days_year", "label": "Business days per year", "type": "number"},
            {"key": "weeks_year", "label": "Weeks per year", "type": "number"},
            {"key": "minutes_per_contact", "label": "Minutes per outreach touch", "type": "number"},
        ],
    },
]

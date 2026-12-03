"""
Deterministic REAL-ESTATE "My Plan" model.

This is a faithful, no-LLM implementation of the authoritative Upsprint Real
Estate business-plan template (the spreadsheet a real-estate agent fills in). The
DEFAULTS *are* the model, so a fresh real-estate plan needs no Claude call; every
number reverse-engineers an annual income goal down to the one daily action that
gets you there ("Live Flow contacts").

It mirrors the contract of services/operating_plan_math.py so the rest of the app
treats it as just another plan kind:

  - validate_re_inputs(inputs)  -> a clean, clamped inputs dict (the editable
    "blue cells"); merges over defaults so partial/legacy docs are safe.
  - compute_re_targets(inputs)  -> the deterministic rollups (income, volume,
    relationships, reality check), the grouped commitment cadence, AND a
    ``daily_action`` in the EXACT shape services/operating_plan_daily.py (the
    weekday seeder) and the frontend daily-core-action card consume, so the
    calendar/commitment automation works with zero changes.

All arithmetic is pure + deterministic, so editing any input recomputes instantly
WITHOUT a model call (matches the generic calculator's editable UX). Whole-number
targets use ROUNDUP (= ceil, because you cannot close half a deal); the single
template ROUND (database-delivered contacts/day) uses Excel half-away-from-zero
rounding so the numbers match the spreadsheet exactly.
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

# The template's blue-cell defaults (sensible real-estate starting points).
DEFAULTS: Dict[str, float] = {
    # Your goal
    "income_goal": 100000.0,
    "tax_rate": 0.24,
    "monthly_personal_expenses": 4000.0,
    # Deal economics
    "avg_sales_price": 300000.0,
    "commission_rate_per_side": 0.025,
    "my_commission_split": 0.70,
    "avg_rental_commission": 750.0,
    "my_rental_split": 0.70,
    # Business mix (the complements, rentals / buyers / leads, are derived)
    "share_income_sales": 0.60,
    "share_sales_listings": 0.50,
    "share_deals_network": 0.60,
    # Conversion
    "conv_listing_appt_to_listing": 0.75,
    "conv_buyer_worked_to_closing": 0.65,
    "network_contacts_per_referral": 50.0,
    "referrals_per_closing": 3.0,
    # Database and cadence
    "crm_size": 200.0,
    "email_list": 1000.0,
    "touch_cycle_business_days": 21.0,
    # Calendar constants
    "business_days_year": 250.0,
    "weeks_year": 52.0,
    # Upsprint bridge to the "~hour-a-day" promise (not in the sheet): average
    # minutes per Live Flow contact, used to size the daily block.
    "minutes_per_contact": 6.0,
}

# Inputs that are fractions in [0, 1].
_RATE_FIELDS = (
    "tax_rate",
    "commission_rate_per_side",
    "my_commission_split",
    "my_rental_split",
    "share_income_sales",
    "share_sales_listings",
    "share_deals_network",
    "conv_listing_appt_to_listing",
    "conv_buyer_worked_to_closing",
)

# Inputs that must be non-negative, with a per-field sane upper bound.
_POSITIVE_BOUNDS: Dict[str, float] = {
    "income_goal": 1_000_000_000.0,
    "monthly_personal_expenses": 1_000_000_000.0,
    "avg_sales_price": 1_000_000_000.0,
    "avg_rental_commission": 1_000_000.0,
    "network_contacts_per_referral": 100_000.0,
    "referrals_per_closing": 1_000.0,
    "crm_size": 10_000_000.0,
    "email_list": 100_000_000.0,
}


def default_re_inputs() -> Dict[str, float]:
    """A fresh copy of the template defaults."""
    return dict(DEFAULTS)


def validate_re_inputs(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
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

    # Calendar/cadence constants with their own sane bounds.
    out["touch_cycle_business_days"] = _clamp(out["touch_cycle_business_days"], 1.0, 365.0)
    out["business_days_year"] = _clamp(out["business_days_year"], 1.0, 366.0)
    out["weeks_year"] = _clamp(out["weeks_year"], 1.0, 53.0)
    out["minutes_per_contact"] = _clamp(out["minutes_per_contact"], 1.0, 120.0)
    return out


def compute_re_targets(inputs: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Deterministic rollup of the real-estate template. Normalizes its inputs
    first, so it is safe to call on raw/stored/partial dicts."""
    g = validate_re_inputs(inputs)

    income_goal = g["income_goal"]
    tax_rate = g["tax_rate"]
    business_days_year = g["business_days_year"]
    weeks_year = g["weeks_year"]

    # ---- Income ---------------------------------------------------------- #
    net_after_tax = income_goal * (1.0 - tax_rate)
    monthly_net = net_after_tax / 12.0
    annual_expenses = g["monthly_personal_expenses"] * 12.0
    surplus = net_after_tax - annual_expenses

    sales_income = income_goal * g["share_income_sales"]
    rental_income = income_goal * (1.0 - g["share_income_sales"])

    # ---- Volume and transactions ---------------------------------------- #
    sales_volume = _safe_div(sales_income, g["commission_rate_per_side"] * g["my_commission_split"])
    sales_transactions_raw = _safe_div(sales_volume, g["avg_sales_price"])
    sales_transactions = _ceil(sales_transactions_raw)
    listings_to_close = _ceil(sales_transactions * g["share_sales_listings"])
    buyers_to_close = max(0, sales_transactions - listings_to_close)
    listing_appts_needed = _ceil(_safe_div(listings_to_close, g["conv_listing_appt_to_listing"]))
    buyers_to_work = _ceil(_safe_div(buyers_to_close, g["conv_buyer_worked_to_closing"]))

    rentals_needed = _ceil(_safe_div(rental_income, g["avg_rental_commission"] * g["my_rental_split"]))
    rentals_per_month = _ceil(rentals_needed / 12.0)

    # ---- Relationships and referrals ------------------------------------ #
    network_contacts_per_closing = g["network_contacts_per_referral"] * g["referrals_per_closing"]
    closings_from_network = _ceil(sales_transactions * g["share_deals_network"])
    referrals_needed = _ceil(closings_from_network * g["referrals_per_closing"])
    network_contacts_year = closings_from_network * network_contacts_per_closing
    contacts_per_day_required = _ceil(_safe_div(network_contacts_year, business_days_year))

    # ---- Reality check --------------------------------------------------- #
    contacts_per_day_delivers = _eround(_safe_div(g["crm_size"], g["touch_cycle_business_days"]))
    daily_gap = contacts_per_day_required - contacts_per_day_delivers
    supports = daily_gap <= 0
    verdict = (
        "Your database supports the goal" if supports
        else "Grow the database or touch more often"
    )

    # ---- The daily core action: Live Flow contacts ----------------------- #
    live_flow_per_day = max(contacts_per_day_required, contacts_per_day_delivers)
    minutes_per_unit = g["minutes_per_contact"]
    minutes_per_day = live_flow_per_day * minutes_per_unit
    implied_goal_value = _safe_div(income_goal, live_flow_per_day * business_days_year)

    daily_action = {
        "label": "Live Flow contacts (calls, texts, notes)",
        "stage": "Live Flow contacts",
        "category": "relationship",
        "units_per_day": live_flow_per_day,
        "minutes_per_unit": minutes_per_unit,
        "minutes_per_day": minutes_per_day,
        "revenue_per_unit": implied_goal_value,
        "extra_metrics": [
            _metric("Contacts / year", network_contacts_year, "count"),
            _metric("Implied value / contact", implied_goal_value, "money"),
        ],
    }

    # ---- Commitment cadence (mirrors the template's "My Commitments") ----- #
    weekly_appts_to_set = _ceil1(_safe_div(listing_appts_needed + buyers_to_work, weeks_year))
    listing_appts_per_month = _ceil(listing_appts_needed / 12.0)
    buyer_consults_per_month = _ceil(buyers_to_work / 12.0)

    def _c(label: str, value: Any, kind: str = "count") -> Dict[str, Any]:
        return {"label": label, "value": value, "kind": kind}

    commitments = {
        "daily": [
            _c("Live Flow contacts (calls, texts, notes)", live_flow_per_day),
            _c("Advance every active buyer and seller", "every one", "text"),
            _c("One focused 90-minute sprint", 1),
        ],
        "weekly": [
            _c("Live relationship meetings (coffee, calls, pop-bys)", 2),
            _c("Social or content posts", 3),
            _c("New appointments to set", weekly_appts_to_set),
        ],
        "monthly": [
            _c("Personal marketing touch to whole database", _ceil(g["crm_size"])),
            _c("Emails to the list", 2),
            _c("Listing appointments", listing_appts_per_month),
            _c("Buyer consultations", buyer_consults_per_month),
            _c("Rentals to close", rentals_per_month),
        ],
        "quarterly": [
            _c("Listings to close (year)", listings_to_close),
            _c("Buyers to close (year)", buyers_to_close),
            _c("Rentals to close (year)", rentals_needed),
            _c("Referrals to earn (year)", referrals_needed),
            _c("Client appreciation event", 1),
            _c("Market update / CMA to database", 1),
            _c("Personal handwritten letters", 2),
        ],
    }

    return {
        "plan_kind": "real_estate",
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
            "sales_income": sales_income,
            "rental_income": rental_income,
        },
        "volume": {
            "sales_volume": sales_volume,
            "sales_transactions": sales_transactions,
            "sales_transactions_raw": sales_transactions_raw,
            "listings_to_close": listings_to_close,
            "buyers_to_close": buyers_to_close,
            "listing_appts_needed": listing_appts_needed,
            "buyers_to_work": buyers_to_work,
            "rentals_needed": rentals_needed,
            "rentals_per_month": rentals_per_month,
        },
        "relationships": {
            "closings_from_network": closings_from_network,
            "referrals_needed": referrals_needed,
            "network_contacts_per_closing": network_contacts_per_closing,
            "network_contacts_year": network_contacts_year,
            "contacts_per_day_required": contacts_per_day_required,
        },
        "reality_check": {
            "required_per_day": contacts_per_day_required,
            "delivers_per_day": contacts_per_day_delivers,
            "gap": daily_gap,
            "supports": supports,
            "verdict": verdict,
            "metrics": [
                _metric("Needs / day", contacts_per_day_required, "count"),
                _metric("DB delivers / day", contacts_per_day_delivers, "count"),
            ],
        },
        "daily_action": daily_action,
        "headline_stat": _plural(sales_transactions, "transaction"),
        "autopilot_label": "Live Flow contacts",
        "summary_groups": [
            _group("Income", [
                _row("Goal (commissions to me)", income_goal, "money", strong=True),
                _row("Net after tax", net_after_tax, "money"),
                _row("From sales", sales_income, "money"),
                _row("From rentals", rental_income, "money"),
                _row("Surplus after expenses", surplus, "money"),
            ]),
            _group("Volume", [
                _row("Sales transactions", sales_transactions, "count", strong=True),
                _row("Listings to close", listings_to_close, "count"),
                _row("Buyers to close", buyers_to_close, "count"),
                _row("Listing appointments", listing_appts_needed, "count"),
                _row("Buyers to work", buyers_to_work, "count"),
                _row("Rentals to close", rentals_needed, "count"),
            ]),
            _group("Relationships", [
                _row("Closings from network", closings_from_network, "count", strong=True),
                _row("Referrals to earn", referrals_needed, "count"),
                _row("Network contacts / closing", network_contacts_per_closing, "count"),
                _row("Contacts needed / day", contacts_per_day_required, "count"),
            ]),
        ],
        "commitments": commitments,
        # Editable-field grouping for the UI (labels live in the frontend).
        "input_groups": _INPUT_GROUPS,
    }


# Grouping + display hints for the editable inputs, consumed by the frontend so
# the field order/labels stay faithful to the template tabs.
_INPUT_GROUPS: List[Dict[str, Any]] = [
    {
        "title": "Your goal",
        "fields": [
            {"key": "income_goal", "label": "Annual income goal (commissions to me)", "type": "money"},
            {"key": "tax_rate", "label": "My tax rate", "type": "percent"},
            {"key": "monthly_personal_expenses", "label": "Monthly personal expenses", "type": "money"},
        ],
    },
    {
        "title": "Deal economics",
        "fields": [
            {"key": "avg_sales_price", "label": "Average sales price", "type": "money"},
            {"key": "commission_rate_per_side", "label": "Commission rate per side", "type": "percent"},
            {"key": "my_commission_split", "label": "My commission split", "type": "percent"},
            {"key": "avg_rental_commission", "label": "Average rental commission to me", "type": "money"},
            {"key": "my_rental_split", "label": "My rental split", "type": "percent"},
        ],
    },
    {
        "title": "Business mix",
        "fields": [
            {"key": "share_income_sales", "label": "Share of income from sales", "type": "percent"},
            {"key": "share_sales_listings", "label": "Share of sales that are listings", "type": "percent"},
            {"key": "share_deals_network", "label": "Share of deals from my network", "type": "percent"},
        ],
    },
    {
        "title": "Conversion",
        "fields": [
            {"key": "conv_listing_appt_to_listing", "label": "Listing appointments that become listings", "type": "percent"},
            {"key": "conv_buyer_worked_to_closing", "label": "Buyers worked that become closings", "type": "percent"},
            {"key": "network_contacts_per_referral", "label": "Network contacts to earn 1 referral", "type": "number"},
            {"key": "referrals_per_closing", "label": "Referrals to win 1 closing", "type": "number"},
        ],
    },
    {
        "title": "Database and cadence",
        "fields": [
            {"key": "crm_size", "label": "People in my CRM / database", "type": "number"},
            {"key": "email_list", "label": "People on my email list", "type": "number"},
            {"key": "touch_cycle_business_days", "label": "Touch my whole database every (business days)", "type": "number"},
            {"key": "minutes_per_contact", "label": "Minutes per Live Flow contact", "type": "number"},
        ],
    },
]

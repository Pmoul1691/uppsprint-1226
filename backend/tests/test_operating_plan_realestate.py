"""
Faithfulness tests for the deterministic Real Estate "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
daily_action contract the weekday seeder consumes and that recompute is
deterministic (editing an input changes the rollup with no model call).
"""
from services.operating_plan_realestate import (
    default_re_inputs,
    validate_re_inputs,
    compute_re_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_re_targets(default_re_inputs())

    # Income
    assert t["income"]["net_after_tax"] == 76000.0
    assert t["income"]["sales_income"] == 60000.0
    assert t["income"]["rental_income"] == 40000.0

    # Volume / transactions
    v = t["volume"]
    assert v["sales_transactions"] == 12
    assert v["listings_to_close"] == 6
    assert v["buyers_to_close"] == 6
    assert v["listing_appts_needed"] == 8
    assert v["buyers_to_work"] == 10
    assert v["rentals_needed"] == 77
    assert v["rentals_per_month"] == 7

    # Relationships
    r = t["relationships"]
    assert r["closings_from_network"] == 8
    assert r["referrals_needed"] == 24
    assert r["network_contacts_per_closing"] == 150
    assert r["network_contacts_year"] == 1200
    assert r["contacts_per_day_required"] == 5

    # Reality check
    rc = t["reality_check"]
    assert rc["required_per_day"] == 5
    assert rc["delivers_per_day"] == 10
    assert rc["gap"] == -5
    assert rc["supports"] is True
    assert rc["verdict"] == "Your database supports the goal"


def test_daily_action_contract_for_seeder():
    da = compute_re_targets(default_re_inputs())["daily_action"]
    # Live Flow = MAX(required 5, delivers 10) = 10
    assert da["units_per_day"] == 10
    assert da["category"] == "relationship"
    assert da["label"].startswith("Live Flow contacts")
    # ~hour-a-day: 10 contacts * 6 min = 60 min
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 60.0
    # implied goal value, not revenue per contact: 100000 / (10 * 250)
    assert da["revenue_per_unit"] == 40.0
    # every field the seeder reads is present
    for k in ("label", "category", "minutes_per_day", "units_per_day", "minutes_per_unit"):
        assert k in da


def test_commitments_cadence():
    c = compute_re_targets(default_re_inputs())["commitments"]
    assert {x["label"]: x["value"] for x in c["daily"]}["One focused 90-minute sprint"] == 1
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    assert monthly["Personal marketing touch to whole database"] == 200
    assert monthly["Rentals to close"] == 7
    quarterly = {x["label"]: x["value"] for x in c["quarterly"]}
    assert quarterly["Listings to close (year)"] == 6
    assert quarterly["Referrals to earn (year)"] == 24
    # weekly appts to set = ROUNDUP((8+10)/52, 1) = 0.4
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    assert weekly["New appointments to set"] == 0.4


def test_recompute_is_deterministic_on_edit():
    base = compute_re_targets(default_re_inputs())
    # Halving the average sales price roughly doubles transactions needed.
    edited = dict(default_re_inputs())
    edited["avg_sales_price"] = 150000.0
    t2 = compute_re_targets(edited)
    assert t2["volume"]["sales_transactions"] > base["volume"]["sales_transactions"]
    # Same inputs -> identical output (pure function).
    assert compute_re_targets(edited) == t2


def test_low_database_flips_verdict():
    edited = dict(default_re_inputs())
    edited["crm_size"] = 20.0          # delivers ~ round(20/21) = 1/day
    t = compute_re_targets(edited)
    rc = t["reality_check"]
    assert rc["delivers_per_day"] == 1
    assert rc["gap"] > 0
    assert rc["supports"] is False
    assert rc["verdict"] == "Grow the database or touch more often"
    # Live Flow still meets the goal requirement (the MAX of the two).
    assert t["daily_action"]["units_per_day"] == rc["required_per_day"]


def test_validate_clamps_and_merges():
    cleaned = validate_re_inputs({"tax_rate": 5.0, "share_income_sales": -1.0, "junk": 9})
    assert cleaned["tax_rate"] == 1.0            # clamped to [0,1]
    assert cleaned["share_income_sales"] == 0.0  # clamped to [0,1]
    assert cleaned["avg_sales_price"] == 300000.0  # default merged in
    assert "junk" not in cleaned                 # unknown keys dropped


def test_zero_rates_do_not_crash():
    edited = dict(default_re_inputs())
    edited["commission_rate_per_side"] = 0.0
    edited["conv_buyer_worked_to_closing"] = 0.0
    t = compute_re_targets(edited)  # must not raise
    assert t["volume"]["sales_transactions"] == 0

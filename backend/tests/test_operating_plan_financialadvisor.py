"""
Faithfulness tests for the deterministic Financial Advisor "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
generic payload contract the shared frontend view + weekday seeder consume, and
that recompute is deterministic (editing an input changes the rollup, no model).
"""
from services.operating_plan_financialadvisor import (
    default_fa_inputs,
    validate_fa_inputs,
    compute_fa_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_fa_targets(default_fa_inputs())

    # Income
    assert t["income"]["net_after_tax"] == 175000.0
    assert t["income"]["annual_expenses"] == 84000.0
    assert t["income"]["surplus"] == 91000.0

    # Production & assets
    p = t["production"]
    assert p["target_production"] == 500000.0
    assert p["production_from_book"] == 388000.0
    assert p["new_production_needed"] == 112000.0
    assert p["new_aum_needed"] == 11200000.0
    assert p["new_clients_needed"] == 15

    # Activity funnel + relationships
    r = t["relationships"]
    assert r["first_appts_needed"] == 38
    assert r["qualified_prospects_needed"] == 76
    assert r["touches_year"] == 950
    assert r["touches_per_day"] == 4
    assert r["referrals_from_clients"] == 75
    assert r["referrals_from_coi"] == 20
    assert r["total_referrals"] == 95
    assert r["reviews_year"] == 300
    assert r["reviews_per_week"] == 6

    # Reality check — referral engine covers the goal (95 >= 76)
    rc = t["reality_check"]
    assert rc["supports"] is True
    assert rc["verdict"] == "Your referral engine can cover the goal"
    assert [m["value"] for m in rc["metrics"]] == [95, 76]


def test_daily_action_contract():
    t = compute_fa_targets(default_fa_inputs())
    da = t["daily_action"]
    assert da["category"] == "relationship"
    assert da["units_per_day"] == 4
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 24.0
    # implied value/touch = goal / (units/day * business days) = 250000 / (4*250)
    assert round(da["revenue_per_unit"], 6) == 250.0
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_fa_targets(default_fa_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    assert daily["Prospecting touches (calls, emails, intros)"] == 4
    assert weekly["Client reviews to conduct"] == 6
    assert weekly["First appointments"] == 0.8
    assert weekly["Center of influence touches"] == 3
    assert monthly["Referral conversations with clients"] == 7
    assert monthly["New client onboardings"] == 1.3


def test_generic_payload_shape():
    t = compute_fa_targets(default_fa_inputs())
    assert t["plan_kind"] == "financial_advisor"
    assert t["headline_stat"] == "15 new clients/yr"
    assert t["autopilot_label"] == "prospecting touches"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_fa_inputs(default_fa_inputs())
    b = validate_fa_inputs(a)
    assert a == b
    # rates clamp into [0,1]
    bad = validate_fa_inputs({"payout_rate": 5, "tax_rate": -1})
    assert bad["payout_rate"] == 1.0
    assert bad["tax_rate"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_fa_targets(default_fa_inputs())
    bumped = compute_fa_targets({**default_fa_inputs(), "income_goal": 400000.0})
    assert bumped["production"]["target_production"] > base["production"]["target_production"]
    assert bumped["production"]["new_clients_needed"] >= base["production"]["new_clients_needed"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_fa_targets({**default_fa_inputs(), "conv_appt_to_client": 0})
    # safe_div => 0 first appointments instead of a ZeroDivisionError
    assert t["relationships"]["first_appts_needed"] == 0

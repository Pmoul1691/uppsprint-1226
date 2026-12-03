"""
Faithfulness tests for the deterministic Wealth Manager "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the template's exact whole-number targets (same funnel math as the
financial advisor, with the wealth-manager defaults). We also assert the generic
payload contract the shared frontend view + weekday seeder consume, and that
recompute is deterministic (editing an input changes the rollup, no model call).
"""
from services.operating_plan_wealthmanager import (
    default_wm_inputs,
    validate_wm_inputs,
    compute_wm_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_wm_targets(default_wm_inputs())

    # Income
    assert t["income"]["net_after_tax"] == 260000.0
    assert t["income"]["annual_expenses"] == 144000.0
    assert t["income"]["surplus"] == 116000.0

    # Production & assets
    p = t["production"]
    assert round(p["target_production"], 2) == 727272.73
    assert p["production_from_book"] == 666400.0
    assert round(p["new_production_needed"], 2) == 60872.73
    assert round(p["new_aum_needed"], 2) == 7161497.33
    assert p["new_clients_needed"] == 4

    # Activity funnel + relationships
    r = t["relationships"]
    assert r["first_appts_needed"] == 12
    assert r["qualified_prospects_needed"] == 30
    assert r["touches_year"] == 360
    assert r["touches_per_day"] == 2
    assert r["referrals_from_clients"] == 54
    assert r["referrals_from_coi"] == 45
    assert r["total_referrals"] == 99
    assert r["reviews_year"] == 270
    assert r["reviews_per_week"] == 6

    # Reality check — referral engine covers the goal (99 >= 30)
    rc = t["reality_check"]
    assert rc["supports"] is True
    assert rc["verdict"] == "Your referral engine can cover the goal"
    assert [m["value"] for m in rc["metrics"]] == [99, 30]


def test_daily_action_contract():
    t = compute_wm_targets(default_wm_inputs())
    da = t["daily_action"]
    assert da["category"] == "relationship"
    assert da["units_per_day"] == 2
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 12.0
    # implied value/touch = goal / (units/day * business days) = 400000 / (2*250)
    assert round(da["revenue_per_unit"], 6) == 800.0
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_wm_targets(default_wm_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    assert daily["Prospecting and relationship touches"] == 2
    assert weekly["Client reviews to conduct"] == 6
    assert weekly["First appointments"] == 0.3
    assert weekly["Center of influence touches"] == 4
    assert monthly["Referral conversations with clients"] == 5
    assert monthly["New client onboardings"] == 0.4


def test_generic_payload_shape():
    t = compute_wm_targets(default_wm_inputs())
    assert t["plan_kind"] == "wealth_manager"
    assert t["headline_stat"] == "4 new clients/yr"
    assert t["autopilot_label"] == "prospecting touches"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_wm_inputs(default_wm_inputs())
    b = validate_wm_inputs(a)
    assert a == b
    # rates clamp into [0,1]
    bad = validate_wm_inputs({"payout_rate": 5, "tax_rate": -1})
    assert bad["payout_rate"] == 1.0
    assert bad["tax_rate"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_wm_targets(default_wm_inputs())
    bumped = compute_wm_targets({**default_wm_inputs(), "income_goal": 600000.0})
    assert bumped["production"]["target_production"] > base["production"]["target_production"]
    assert bumped["production"]["new_clients_needed"] >= base["production"]["new_clients_needed"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_wm_targets({**default_wm_inputs(), "conv_appt_to_client": 0})
    assert t["relationships"]["first_appts_needed"] == 0

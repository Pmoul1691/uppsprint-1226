"""
Faithfulness tests for the deterministic Commercial Real Estate "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
generic payload contract the shared frontend view + weekday seeder consume, and
that recompute is deterministic (editing an input changes the rollup, no model).
"""
from services.operating_plan_commercialre import (
    default_cre_inputs,
    validate_cre_inputs,
    compute_cre_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_cre_targets(default_cre_inputs())

    # Income
    assert round(t["income"]["net_after_tax"], 2) == 170000.0
    assert t["income"]["annual_expenses"] == 96000.0
    assert round(t["income"]["surplus"], 2) == 74000.0
    assert t["income"]["sale_income_target"] == 150000.0
    assert t["income"]["lease_income_target"] == 100000.0

    # Deals
    d = t["deals"]
    assert d["sale_deals"] == 5
    assert d["lease_deals"] == 13
    assert d["total_deals"] == 18

    # Pipeline
    p = t["pipeline"]
    assert p["active_pursuits_needed"] == 72
    assert p["meetings_needed"] == 216
    assert p["calls_needed"] == 1728
    assert p["calls_per_day"] == 7

    # Reality check — 72 pursuits <= 250 farm
    rc = t["reality_check"]
    assert rc["supports"] is True
    assert rc["verdict"] == "Your farm can supply the pipeline"
    assert [m["value"] for m in rc["metrics"]] == [72, 250]


def test_daily_action_contract():
    t = compute_cre_targets(default_cre_inputs())
    da = t["daily_action"]
    assert da["category"] == "relationship"
    # max(calls/day 7, farm touch/day round(250/40)=6) = 7
    assert da["units_per_day"] == 7
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 42.0
    # implied value/call = goal / (units/day * business days) = 250000 / (7*250)
    assert round(da["revenue_per_unit"], 4) == 142.8571
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_cre_targets(default_cre_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    quarterly = {x["label"]: x["value"] for x in c["quarterly"]}
    assert daily["Prospecting calls (owners, tenants, COIs)"] == 7
    assert weekly["Tours and meetings"] == 5
    assert weekly["Center of influence touches"] == 3
    assert monthly["Pursuits to advance"] == 6
    assert quarterly["Sale deals (year)"] == 5
    assert quarterly["Lease deals (year)"] == 13


def test_generic_payload_shape():
    t = compute_cre_targets(default_cre_inputs())
    assert t["plan_kind"] == "commercial_real_estate"
    assert t["headline_stat"] == "18 deals/yr"
    assert t["autopilot_label"] == "prospecting calls"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_cre_inputs(default_cre_inputs())
    b = validate_cre_inputs(a)
    assert a == b
    bad = validate_cre_inputs({"win_rate": 5, "tax_rate": -1})
    assert bad["win_rate"] == 1.0
    assert bad["tax_rate"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_cre_targets(default_cre_inputs())
    bumped = compute_cre_targets({**default_cre_inputs(), "income_goal": 500000.0})
    assert bumped["deals"]["total_deals"] > base["deals"]["total_deals"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_cre_targets({**default_cre_inputs(), "win_rate": 0})
    # safe_div => 0 active pursuits instead of a ZeroDivisionError
    assert t["pipeline"]["active_pursuits_needed"] == 0

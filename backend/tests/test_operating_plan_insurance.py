"""
Faithfulness tests for the deterministic Insurance Broker "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
generic payload contract the shared frontend view + weekday seeder consume, and
that recompute is deterministic (editing an input changes the rollup, no model).
"""
from services.operating_plan_insurance import (
    default_ins_inputs,
    validate_ins_inputs,
    compute_ins_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_ins_targets(default_ins_inputs())

    # Income
    assert t["income"]["net_after_tax"] == 108000.0
    assert t["income"]["annual_expenses"] == 60000.0
    assert t["income"]["surplus"] == 48000.0

    # Book & new business
    b = t["book"]
    assert b["renewal_income"] == 105600.0
    assert round(b["share_covered"], 3) == 0.704
    assert b["new_commission_needed"] == 44400.0
    assert b["new_premium_needed"] == 296000.0
    assert b["new_policies_needed"] == 99

    # Funnel + relationships
    r = t["relationships"]
    assert r["quotes_needed"] == 330
    assert r["leads_needed"] == 660
    assert r["touches_year"] == 2640
    assert r["touches_per_day"] == 11
    assert r["referrals_from_clients"] == 120

    # Reality check — retention 0.88 < 0.90, so the book does NOT carry it
    rc = t["reality_check"]
    assert rc["supports"] is False
    assert rc["verdict"] == "Lift retention to cut the new business you need"
    assert [m["value"] for m in rc["metrics"]] == [88, 90]


def test_daily_action_contract():
    t = compute_ins_targets(default_ins_inputs())
    da = t["daily_action"]
    assert da["category"] == "relationship"
    # max(touches/day 11, db touch/day round(400/45)=9) = 11
    assert da["units_per_day"] == 11
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 66.0
    # implied value/touch = goal / (units/day * business days) = 150000 / (11*250)
    assert round(da["revenue_per_unit"], 4) == 54.5455
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_ins_targets(default_ins_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    quarterly = {x["label"]: x["value"] for x in c["quarterly"]}
    assert daily["Prospecting touches (quotes, referrals, cross-sell)"] == 11
    assert weekly["Quotes to deliver"] == 7
    assert weekly["Client check-ins (retention)"] == 8
    assert weekly["Referral asks"] == 3
    assert monthly["Policies to bind"] == 9
    # retention is a rate, rendered verbatim as text
    assert quarterly["Retention target"] == "88%"


def test_generic_payload_shape():
    t = compute_ins_targets(default_ins_inputs())
    assert t["plan_kind"] == "insurance_broker"
    assert t["headline_stat"] == "99 new policies/yr"
    assert t["autopilot_label"] == "prospecting touches"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_ins_inputs(default_ins_inputs())
    b = validate_ins_inputs(a)
    assert a == b
    bad = validate_ins_inputs({"retention_rate": 5, "tax_rate": -1})
    assert bad["retention_rate"] == 1.0
    assert bad["tax_rate"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_ins_targets(default_ins_inputs())
    bumped = compute_ins_targets({**default_ins_inputs(), "income_goal": 300000.0})
    assert bumped["book"]["new_policies_needed"] > base["book"]["new_policies_needed"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_ins_targets({**default_ins_inputs(), "quote_to_close": 0})
    # safe_div => 0 quotes instead of a ZeroDivisionError
    assert t["relationships"]["quotes_needed"] == 0

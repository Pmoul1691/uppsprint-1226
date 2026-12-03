"""
Faithfulness tests for the deterministic Mortgage Broker "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
generic payload contract the shared frontend view + weekday seeder consume, and
that recompute is deterministic (editing an input changes the rollup, no model).
"""
from services.operating_plan_mortgage import (
    default_mtg_inputs,
    validate_mtg_inputs,
    compute_mtg_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_mtg_targets(default_mtg_inputs())

    # Income
    assert t["income"]["net_after_tax"] == 108000.0
    assert t["income"]["annual_expenses"] == 60000.0
    assert t["income"]["surplus"] == 48000.0

    # Loans & volume
    ln = t["loans"]
    assert ln["income_per_loan"] == 3500.0
    assert ln["loans_to_fund"] == 43
    assert ln["loan_volume"] == 15050000.0

    # Pipeline
    p = t["pipeline"]
    assert p["applications_needed"] == 62
    assert p["leads_needed"] == 155
    assert p["touches_year"] == 1860
    assert p["touches_per_day"] == 8
    assert p["loans_from_partners"] == 26
    assert p["partners_needed"] == 7

    # Reality check — 10 current partners >= 7 needed
    rc = t["reality_check"]
    assert rc["supports"] is True
    assert rc["verdict"] == "Your partner base supports the goal"
    assert [m["value"] for m in rc["metrics"]] == [10, 7]


def test_daily_action_contract():
    t = compute_mtg_targets(default_mtg_inputs())
    da = t["daily_action"]
    assert da["category"] == "relationship"
    # max(touches/day 8, db touch/day round(400/30)=13) = 13
    assert da["units_per_day"] == 13
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 78.0
    # implied value/touch = goal / (units/day * business days) = 150000 / (13*250)
    assert round(da["revenue_per_unit"], 4) == 46.1538
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_mtg_targets(default_mtg_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    quarterly = {x["label"]: x["value"] for x in c["quarterly"]}
    assert daily["Prospecting touches (agents, past clients, partners)"] == 13
    assert weekly["Agent partner touches"] == 3
    assert weekly["New applications to take"] == 1.2
    assert monthly["Loans to fund"] == 4
    # 10 partners already >= 7 needed, so none to add
    assert quarterly["Agent partners to add"] == 0


def test_generic_payload_shape():
    t = compute_mtg_targets(default_mtg_inputs())
    assert t["plan_kind"] == "mortgage_broker"
    assert t["headline_stat"] == "43 loans/yr"
    assert t["autopilot_label"] == "prospecting touches"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_mtg_inputs(default_mtg_inputs())
    b = validate_mtg_inputs(a)
    assert a == b
    bad = validate_mtg_inputs({"pull_through": 5, "tax_rate": -1})
    assert bad["pull_through"] == 1.0
    assert bad["tax_rate"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_mtg_targets(default_mtg_inputs())
    bumped = compute_mtg_targets({**default_mtg_inputs(), "income_goal": 300000.0})
    assert bumped["loans"]["loans_to_fund"] > base["loans"]["loans_to_fund"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_mtg_targets({**default_mtg_inputs(), "pull_through": 0})
    # safe_div => 0 applications instead of a ZeroDivisionError
    assert t["pipeline"]["applications_needed"] == 0

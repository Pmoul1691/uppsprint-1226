"""
Faithfulness tests for the deterministic Small Business "My Plan" engine.

The default inputs are the authoritative template's blue cells, so computing them
must reproduce the spreadsheet's exact whole-number targets. We also assert the
generic payload contract the shared frontend view + weekday seeder consume, and
that recompute is deterministic (editing an input changes the rollup, no model).
"""
from services.operating_plan_smallbusiness import (
    default_sb_inputs,
    validate_sb_inputs,
    compute_sb_targets,
)


def test_template_defaults_match_spreadsheet():
    t = compute_sb_targets(default_sb_inputs())

    # Income & profit
    inc = t["income"]
    assert inc["gross_profit"] == 150000.0
    assert inc["owner_pay_year"] == 72000.0
    assert inc["after_tax_owner_pay"] == 54000.0
    assert inc["buffer_after_owner_pay"] == 78000.0

    # Revenue & customers
    rev = t["revenue"]
    assert rev["revenue_per_customer"] == 3000.0
    assert rev["revenue_from_existing"] == 125000.0
    assert rev["new_revenue_needed"] == 125000.0
    assert rev["new_customers_needed"] == 42

    # Funnel + relationships
    r = t["relationships"]
    assert r["leads_needed"] == 168
    assert r["touches_year"] == 2520
    assert r["touches_per_day"] == 11
    assert r["referrals_from_customers"] == 120
    assert r["delivers_per_day"] == 10

    # Reality check — referrals do NOT cover leads (120 < 168)
    rc = t["reality_check"]
    assert rc["supports"] is False
    assert rc["verdict"] == "Supplement referrals with outreach and marketing"
    assert [m["value"] for m in rc["metrics"]] == [120, 168]


def test_daily_action_is_max_of_required_and_delivers():
    t = compute_sb_targets(default_sb_inputs())
    da = t["daily_action"]
    # MAX(outreach needed/day=11, db delivers/day=10) = 11
    assert da["units_per_day"] == 11
    assert da["category"] == "relationship"
    assert da["minutes_per_unit"] == 6.0
    assert da["minutes_per_day"] == 66.0
    assert len(da["extra_metrics"]) == 2


def test_commitments_match_spreadsheet():
    t = compute_sb_targets(default_sb_inputs())
    c = t["commitments"]
    daily = {x["label"]: x["value"] for x in c["daily"]}
    weekly = {x["label"]: x["value"] for x in c["weekly"]}
    monthly = {x["label"]: x["value"] for x in c["monthly"]}
    assert daily["Outreach touches (calls, emails, follow-ups)"] == 11
    assert weekly["New sales conversations"] == 4
    assert weekly["Referral asks"] == 3
    assert monthly["Personal touch to whole database"] == 300
    assert monthly["New customers to land"] == 4


def test_generic_payload_shape():
    t = compute_sb_targets(default_sb_inputs())
    assert t["plan_kind"] == "small_business"
    assert t["income_goal"] == 250000.0
    assert t["headline_stat"] == "42 new customers/yr"
    assert t["autopilot_label"] == "outreach touches"
    assert len(t["summary_groups"]) == 3
    for grp in t["summary_groups"]:
        assert grp["title"] and isinstance(grp["rows"], list) and grp["rows"]


def test_validate_is_idempotent_and_clamped():
    a = validate_sb_inputs(default_sb_inputs())
    b = validate_sb_inputs(a)
    assert a == b
    bad = validate_sb_inputs({"gross_margin": 9, "share_existing": -2})
    assert bad["gross_margin"] == 1.0
    assert bad["share_existing"] == 0.0


def test_recompute_responds_to_edits():
    base = compute_sb_targets(default_sb_inputs())
    bumped = compute_sb_targets({**default_sb_inputs(), "income_goal": 500000.0})
    assert bumped["revenue"]["new_revenue_needed"] > base["revenue"]["new_revenue_needed"]
    assert bumped["revenue"]["new_customers_needed"] >= base["revenue"]["new_customers_needed"]


def test_zeroed_rate_does_not_blow_up():
    t = compute_sb_targets({**default_sb_inputs(), "conv_lead_to_customer": 0})
    assert t["relationships"]["leads_needed"] == 0

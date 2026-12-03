"""Tests for the generic "My Plan" deterministic rollup (operating_plan_math).

Pins the cadence-ladder invariant: for every stage and for the outcome row,
daily <= weekly <= monthly <= quarterly <= annual — even for degenerate inputs
like 1 working day/week and 1 working week/year (the "190h/day" screenshot bug,
where monthly (annual/12) rendered BELOW the weekly working target).
"""
import pytest

from services.operating_plan_math import compute_targets, validate_model

MODEL = {
    "currency": "USD",
    "outcome": {"label": "signed client", "value": 15000},
    "funnel": [
        {"stage": "Discovery conversations", "converts_to_next_rate": 0.4},
        {"stage": "Qualified prospects", "converts_to_next_rate": 0.5},
        {"stage": "Proposals sent", "converts_to_next_rate": 0.35},
        {"stage": "Signed clients", "converts_to_next_rate": None},
    ],
    "daily_activity": {
        "label": "Have discovery conversations",
        "stage": "Discovery conversations",
        "minutes_per_unit": 30,
        "category": "revenue",
    },
    "cadence": [],
}


def _targets(wdpw, wpy, goal=400_000):
    model = validate_model(MODEL)
    return compute_targets(
        model,
        income_goal=goal,
        working_days_per_week=wdpw,
        weeks_per_year=wpy,
    )


def _assert_monotonic(row, label=""):
    assert row["daily"] <= row["weekly"] + 1e-9, label
    assert row["weekly"] <= row["monthly"] + 1e-9, label
    assert row["monthly"] <= row["quarterly"] + 1e-9, label
    assert row["quarterly"] <= row["annual"] + 1e-9, label


@pytest.mark.parametrize("wdpw,wpy", [(1, 1), (1, 5), (3, 8), (5, 11), (5, 50), (7, 52)])
def test_cadence_ladder_monotonic_for_all_inputs(wdpw, wpy):
    t = _targets(wdpw, wpy)
    for row in t["stages"]:
        _assert_monotonic(row, row["stage"])
    _assert_monotonic(t["outcome"], "outcome")


def test_normal_inputs_unchanged():
    """With >=12 working weeks/year the clamps are no-ops: monthly stays the
    calendar average annual/12, quarterly stays annual/4."""
    t = _targets(5, 50)
    top = t["stages"][0]
    assert top["monthly"] == pytest.approx(top["annual"] / 12)
    assert top["quarterly"] == pytest.approx(top["annual"] / 4)
    assert top["weekly"] == pytest.approx(top["annual"] / 50)
    assert top["daily"] == pytest.approx(top["annual"] / 250)


def test_degenerate_one_day_one_week():
    """1 day/week x 1 week/year: the whole year happens in one working day, so
    every cadence bucket equals the annual number (no bucket may show LESS work
    than a shorter one)."""
    t = _targets(1, 1)
    top = t["stages"][0]
    annual = top["annual"]
    # 400k / 15k = 26.67 clients; / .35 / .5 / .4 => ~381 conversations
    assert annual == pytest.approx(400_000 / 15_000 / 0.35 / 0.5 / 0.4)
    for k in ("daily", "weekly", "monthly", "quarterly"):
        assert top[k] == pytest.approx(annual)


def test_short_year_monthly_clamped_to_weekly():
    """8 working weeks/year: a working week outpaces the calendar-average
    month, so monthly is lifted to the weekly target; quarterly (annual/4)
    still exceeds it and stays put."""
    t = _targets(5, 8)
    top = t["stages"][0]
    assert top["weekly"] == pytest.approx(top["annual"] / 8)
    assert top["monthly"] == pytest.approx(top["weekly"])
    assert top["quarterly"] == pytest.approx(top["annual"] / 4)


def test_daily_action_math_still_exact():
    t = _targets(1, 1)
    da = t["daily_action"]
    top = t["stages"][0]
    assert da["units_per_day"] == pytest.approx(top["daily"])
    assert da["minutes_per_day"] == pytest.approx(top["daily"] * 30)


def test_hours_per_day_defaults_and_clamps():
    """hours_per_day defaults to 8, is echoed in targets, and clamps to 1-16.
    It does not change the funnel arithmetic (it is the workday-capacity
    denominator the UI warns against)."""
    model = validate_model(MODEL)

    t_default = compute_targets(
        model, income_goal=400_000, working_days_per_week=5, weeks_per_year=50
    )
    assert t_default["hours_per_day"] == 8.0

    t_explicit = compute_targets(
        model, income_goal=400_000, working_days_per_week=5, weeks_per_year=50,
        hours_per_day=10,
    )
    assert t_explicit["hours_per_day"] == 10.0
    assert t_explicit["stages"][0]["daily"] == pytest.approx(t_default["stages"][0]["daily"])

    t_low = compute_targets(
        model, income_goal=400_000, working_days_per_week=5, weeks_per_year=50,
        hours_per_day=0,
    )
    assert t_low["hours_per_day"] == 8.0  # falsy => default

    t_high = compute_targets(
        model, income_goal=400_000, working_days_per_week=5, weeks_per_year=50,
        hours_per_day=99,
    )
    assert t_high["hours_per_day"] == 16.0

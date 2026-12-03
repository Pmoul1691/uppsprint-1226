from services.operating_plan_daily import _action_note, _est_minutes


def test_normal_target_is_unchanged():
    assert "Target ~2.0 × 30 min." in _action_note({}, {"units_per_day": 2, "minutes_per_unit": 30})


def test_implausible_target_is_flagged_and_recomputed_from_bounded_minutes(caplog):
    note = _action_note({}, {"units_per_day": 1000, "minutes_per_unit": 30, "minutes_per_day": 30000})
    assert "Plan data error" in note
    assert "Target ~15.0 × 30 min." in note
    assert "data error" in caplog.text
    assert _est_minutes({"minutes_per_day": 30000}, floor=5) == 450


def test_nonfinite_target_never_becomes_a_numeric_claim():
    assert "Target ~" not in _action_note({}, {"units_per_day": float("inf"), "minutes_per_unit": 30})

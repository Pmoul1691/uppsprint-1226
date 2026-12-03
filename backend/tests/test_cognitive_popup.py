"""
Unit tests for the HONEST post-sprint popup logic (services/cognitive_popup.py).

These lock in the fixes for the bugs that motivated the overhaul:
  * circadian must be read from the user's LOCAL hour, not the server's UTC hour;
  * a single sprint must never read as "depleted"/wrap-up;
  * the pending break right after a sprint is NOT debt (debt only accrues on the
    SECOND un-broken sprint);
  * fallback insight is grounded in the real numbers.
All functions here are pure, so no DB / clock / network is needed.
"""

from services.cognitive_popup import (
    resolve_local_now,
    body_clock_band,
    compute_break_status,
    compute_readiness,
    clamp_duration,
    recommend_break_duration,
    grounded_fallback_insight,
    build_post_sprint_status,
    measured_window_for_slot,
    next_sprint_line,
)


# --- local time resolution --------------------------------------------------

def test_resolve_local_now_prefers_valid_timezone():
    hour, date, source = resolve_local_now("America/Chicago", browser_hour=3, browser_date="1999-01-01")
    assert source == "timezone"
    assert 0 <= hour <= 23
    # The timezone path ignores the (stale) browser values entirely.
    assert date != "1999-01-01"


def test_resolve_local_now_falls_back_to_browser_when_tz_invalid():
    hour, date, source = resolve_local_now("Not/AZone", browser_hour=21, browser_date="2026-06-19")
    assert source == "browser"
    assert hour == 21
    assert date == "2026-06-19"


def test_resolve_local_now_final_fallback_is_utc():
    hour, date, source = resolve_local_now(None, browser_hour=None, browser_date=None)
    assert source == "utc"
    assert 0 <= hour <= 23


def test_resolve_local_now_rejects_out_of_range_browser_hour():
    # Bad browser hour -> skip browser, fall to UTC rather than trust 99.
    _, _, source = resolve_local_now(None, browser_hour=99, browser_date="2026-06-19")
    assert source == "utc"


# --- body clock band (LOCAL hour) ------------------------------------------

def test_body_clock_band_peak_morning():
    assert body_clock_band(10)["band"] == "peak"


def test_body_clock_band_rest_overnight():
    band = body_clock_band(2)
    assert band["band"] == "rest"
    # Honest framing: the overnight window is not alarmist.
    assert "normal" in band["description"].lower()


def test_body_clock_band_evening_is_not_overnight_low():
    # 9pm local should be "winding_down", NOT the 2-3am "rest" band. This is the
    # exact UTC-vs-local bug: a US 9pm user must not be scored as 2-3am.
    assert body_clock_band(21)["band"] == "winding_down"


# --- break status: pending vs genuine debt ---------------------------------

def test_first_sprint_has_pending_break_but_no_debt():
    bs = compute_break_status(sprints_today=1, breaks_taken_today=0)
    assert bs["break_is_due"] is True
    assert bs["break_debt"] == 0


def test_second_unbroken_sprint_creates_debt():
    bs = compute_break_status(sprints_today=2, breaks_taken_today=0)
    assert bs["break_is_due"] is True
    assert bs["break_debt"] == 1


def test_breaks_caught_up_clears_everything():
    bs = compute_break_status(sprints_today=2, breaks_taken_today=2)
    assert bs["break_is_due"] is False
    assert bs["break_debt"] == 0


# --- readiness: honest, never "depleted" after one sprint ------------------

def test_single_sprint_is_ready_even_late_evening():
    r = compute_readiness(sprints_today=1, focus_minutes_today=75, break_debt=0, local_hour=21)
    assert r["state"] == "ready"
    assert r["score"] >= 70


def test_heavy_day_winds_down():
    r = compute_readiness(sprints_today=5, focus_minutes_today=300, break_debt=2, local_hour=23)
    assert r["state"] == "wrap_up"


def test_skipped_breaks_reduce_readiness():
    base = compute_readiness(sprints_today=2, focus_minutes_today=120, break_debt=0, local_hour=14)
    penalized = compute_readiness(sprints_today=2, focus_minutes_today=120, break_debt=2, local_hour=14)
    assert penalized["score"] < base["score"]


# --- duration clamp + break duration ---------------------------------------

def test_clamp_duration_bounds():
    assert clamp_duration(0) == 1
    assert clamp_duration(9999) == 180
    assert clamp_duration(75) == 75
    assert clamp_duration("not a number") == 1


def test_recommend_break_duration_scales_with_effort():
    assert recommend_break_duration(1, 60) == 15
    assert recommend_break_duration(3, 200) == 20


# --- grounded fallback insight ---------------------------------------------

def test_fallback_insight_references_real_numbers():
    tip = grounded_fallback_insight(
        sprints_today=2, focus_minutes_today=90, break_debt=0, local_hour=10, band="peak"
    )
    assert "2 sprints" in tip
    assert "90 minutes" in tip


def test_fallback_insight_calls_out_break_debt():
    tip = grounded_fallback_insight(
        sprints_today=3, focus_minutes_today=150, break_debt=2, local_hour=15, band="peak"
    )
    assert "skipped" in tip.lower()


def test_fallback_insight_single_sprint_is_not_depletion_language():
    tip = grounded_fallback_insight(
        sprints_today=1, focus_minutes_today=45, break_debt=0, local_hour=9, band="peak"
    ).lower()
    assert "1 sprint" in tip
    for bad in ("depleted", "drained", "exhausted"):
        assert bad not in tip


# --- full payload assembly --------------------------------------------------

def test_build_post_sprint_status_shape_and_honesty():
    status = build_post_sprint_status(
        sprints_today=1,
        focus_minutes_today=75,
        breaks_taken_today=0,
        local_hour=21,
        local_date="2026-06-19",
    )
    assert status["sprints_today"] == 1
    assert status["total_focus_minutes"] == 75
    assert status["break_is_due"] is True
    assert status["break_debt"] == 0
    assert status["body_clock"]["band"] == "winding_down"
    assert status["readiness"]["state"] == "ready"
    assert status["recommendation"]["break_mandatory"] is True
    assert isinstance(status["recovery_tip"], str) and status["recovery_tip"]


def test_build_post_sprint_status_clamps_negatives():
    status = build_post_sprint_status(
        sprints_today=-3,
        focus_minutes_today=-10,
        breaks_taken_today=-1,
        local_hour=10,
        local_date="2026-06-19",
    )
    assert status["sprints_today"] == 0
    assert status["total_focus_minutes"] == 0
    assert status["breaks_taken"] == 0


# --- time-of-day capacity model integration --------------------------------

def test_status_exposes_capacity_band_regardless_of_outcome():
    # No chronotype -> afternoon (middle) curve. 10am snaps to slot 2's midpoint
    # (9:37), which the afternoon curve calls "warming up" (level Moderate). Thin
    # data -> population prior, and a guessed chronotype forces low_confidence.
    status = build_post_sprint_status(
        sprints_today=1,
        focus_minutes_today=75,
        breaks_taken_today=0,
        local_hour=10,
        local_date="2026-06-19",
        this_sprint_minutes=75,
    )
    cap = status["capacity"]
    assert cap["band"] == "warming_up"
    assert cap["level"] == "Moderate"
    # The popup shows the band WORD (the level), never a "score" or an arc name.
    assert cap["label"] == "Moderate"
    assert cap["slot"] == 2
    assert cap["source"] == "population"
    assert cap["low_confidence"] is True
    assert cap["timezone_required"] is False
    # A band word is shown, never a numeric score.
    assert "score" not in cap
    # No em dashes in any generated capacity copy.
    assert "\u2014" not in cap["description"]


def test_status_capacity_level_matches_slot_table():
    # Item 1 acceptance at the API boundary: the popup's capacity level equals the
    # slot table's band for the slot the local time falls into.
    from services import capacity_model as cap

    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=75, breaks_taken_today=0,
        local_hour=13, local_date="2026-06-19", this_sprint_minutes=75,
        chronotype="afternoon",
    )
    slot = status["capacity"]["slot"]
    assert slot == 4
    assert status["capacity"]["level"] == cap.slot_bands_for("afternoon")[slot - 1] == "Peak"


def test_status_timezone_required_is_neutral_and_low_confidence():
    # No resolvable timezone: never state a confident band computed against a
    # guessed zone. Return a neutral message, hide the band word, low_confidence.
    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=75, breaks_taken_today=0,
        local_hour=10, local_date="2026-06-19", this_sprint_minutes=75,
        chronotype="early", timezone_known=False,
    )
    cap = status["capacity"]
    assert cap["timezone_required"] is True
    assert cap["low_confidence"] is True
    assert cap["level"] is None
    assert cap["label"] is None
    assert "score" not in cap
    assert "\u2014" not in cap["description"]


def test_recovery_stays_fifteen_minutes_for_legacy_lengths_and_late_hours():
    for minutes, hour in ((75, 10), (90, 10), (75, 22)):
        status = build_post_sprint_status(
            sprints_today=1, focus_minutes_today=minutes, breaks_taken_today=0,
            local_hour=hour, local_date="2026-06-19", this_sprint_minutes=minutes,
        )
        assert status["recovery"]["minutes"] == 15
        assert status["recovery"]["low_capacity_bonus_applied"] is False
        assert status["recovery"]["trigger"] == "sprint_timer_elapsed"


def test_status_recovery_defaults_to_75_when_length_unknown():
    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=0, breaks_taken_today=0,
        local_hour=10, local_date="2026-06-19",
    )
    # Default basis is the canonical 75-minute block -> 15 minutes.
    assert status["recovery"]["basis_minutes"] == 75
    assert status["recovery"]["minutes"] == 15


def test_status_next_sprint_demanding_in_peak_low_load():
    # Early bird at 10am snaps to slot 2, which is Peak on the early curve.
    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=75, breaks_taken_today=0,
        local_hour=10, local_date="2026-06-19", this_sprint_minutes=75,
        chronotype="early",
    )
    assert status["capacity"]["level"] == "Peak"
    assert status["next_sprint"]["category"] == "demanding_ok"
    assert "demanding" in status["next_sprint"]["headline"].lower()


def test_status_next_sprint_protect_when_low_band():
    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=75, breaks_taken_today=0,
        local_hour=22, local_date="2026-06-19", this_sprint_minutes=75,
    )
    assert status["next_sprint"]["category"] == "protect_or_stop"


def test_night_owl_strong_measured_evening_is_not_a_decline():
    # The critical honesty test: a night owl with strong measured completion in
    # their late window must defer to the data and NOT be told to protect/stop.
    measured = {"sample_size": 12, "completion_rate": 0.9}
    status = build_post_sprint_status(
        sprints_today=1, focus_minutes_today=75, breaks_taken_today=0,
        local_hour=21, local_date="2026-06-19", this_sprint_minutes=75,
        chronotype="evening", measured_window=measured,
    )
    cap = status["capacity"]
    assert cap["source"] == "measured"
    assert cap["measured_strength"] == "strong"
    assert cap["contradicts_population"] is True
    assert cap["low_confidence"] is False
    # Never sequence this user into a decline their own data contradicts.
    assert status["next_sprint"]["category"] != "protect_or_stop"


def test_measured_window_for_slot_sums_slot_hours():
    # Slot 2's focus block is 9:30 to 10:45, touching local hours 9 and 10.
    # Hour 8 sits outside the slot and must be ignored (the window is the SLOT,
    # not a rolling band around an hour).
    by_hour = {
        8: {"started": 5, "completed": 5},
        9: {"started": 4, "completed": 3},
        10: {"started": 2, "completed": 1},
    }
    mw = measured_window_for_slot(by_hour, 2)
    assert mw["sample_size"] == 4          # completed across hours 9, 10
    assert abs(mw["completion_rate"] - (4 / 6)) < 1e-9
    assert mw["slot"] == 2


def test_measured_window_for_slot_tolerates_stringified_hour_keys():
    mw = measured_window_for_slot({"11": {"started": 2, "completed": 2}}, 3)
    assert mw["sample_size"] == 2


def test_measured_window_for_slot_none_without_data():
    assert measured_window_for_slot(None, 3) is None
    assert measured_window_for_slot({}, 3) is None
    assert measured_window_for_slot({10: {"started": 0, "completed": 0}}, 3) is None
    # No slot (rest gap) or an out-of-range slot -> nothing to reconcile.
    assert measured_window_for_slot({10: {"started": 2, "completed": 2}}, None) is None
    assert measured_window_for_slot({10: {"started": 2, "completed": 2}}, 99) is None


def test_next_sprint_line_cites_real_minutes_no_em_dash():
    line = next_sprint_line("protect_or_stop", 200)
    assert "200 minutes" in line
    assert "\u2014" not in line
    assert "\u2014" not in next_sprint_line("demanding_ok", 0)
    assert "\u2014" not in next_sprint_line("steady", 0)

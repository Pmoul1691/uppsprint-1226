"""Unit tests for the deterministic time-of-day capacity model.

These lock the hardened model: three chronotype curves (no phantom
"intermediate"), afternoon as the middle default, ONE score->band mapping
(band_for_score) shared by the popup path and the slot table, and the slot
table derived from the continuous curve so the popup band and the slot band for
the slot containing a time are always identical.
"""
from datetime import time as dtime

from services import capacity_model as cm


# ---------------------------------------------------------------------------
# Proportional recovery
# ---------------------------------------------------------------------------
def test_recovery_base_examples():
    # No modifier band -> pure proportional, floor 3.
    assert cm.recovery_minutes(90, cm.BAND_PEAK) == 18
    assert cm.recovery_minutes(75, cm.BAND_PEAK) == 15
    assert cm.recovery_minutes(50, cm.BAND_PEAK) == 10
    assert cm.recovery_minutes(25, cm.BAND_PEAK) == 5


def test_recovery_floor():
    assert cm.recovery_minutes(10, cm.BAND_PEAK) == 3
    assert cm.recovery_minutes(5, cm.BAND_PEAK) == 3
    assert cm.recovery_minutes(1, cm.BAND_PEAK) == 3


def test_recovery_low_capacity_modifier_on():
    assert cm.recovery_minutes(90, cm.BAND_EVENING_DECLINE) == 18 + cm.LOW_CAPACITY_RECOVERY_BONUS
    assert cm.recovery_minutes(75, cm.BAND_NIGHT) == 15 + cm.LOW_CAPACITY_RECOVERY_BONUS


def test_recovery_low_capacity_bonus_is_a_fixed_constant():
    # Minors: the bonus must be a single fixed value, not a range.
    assert cm.LOW_CAPACITY_RECOVERY_BONUS == 3
    assert isinstance(cm.LOW_CAPACITY_RECOVERY_BONUS, int)


def test_recovery_low_capacity_modifier_not_applied_in_high_bands():
    assert cm.recovery_minutes(75, cm.BAND_PEAK) == 15
    assert cm.recovery_minutes(75, cm.BAND_POST_LUNCH_DIP) == 15  # low tier but not evening/night


def test_recovery_modifier_flag_off():
    assert cm.recovery_minutes(75, cm.BAND_NIGHT, apply_low_capacity_modifier=False) == 15


# ---------------------------------------------------------------------------
# band_for_score: the single source of the score -> band-word cutoffs
# ---------------------------------------------------------------------------
def test_band_for_score_cutoffs():
    assert cm.band_for_score(0.95) == cm.LEVEL_PEAK
    assert cm.band_for_score(0.85) == cm.LEVEL_PEAK      # boundary is inclusive
    assert cm.band_for_score(0.84) == cm.LEVEL_HIGH
    assert cm.band_for_score(0.65) == cm.LEVEL_HIGH
    assert cm.band_for_score(0.64) == cm.LEVEL_MODERATE
    assert cm.band_for_score(0.50) == cm.LEVEL_MODERATE
    assert cm.band_for_score(0.49) == cm.LEVEL_LOW
    assert cm.band_for_score(0.30) == cm.LEVEL_LOW
    assert cm.band_for_score(0.29) == cm.LEVEL_LOWEST


def test_band_for_score_handles_garbage():
    assert cm.band_for_score(None) == cm.LEVEL_LOWEST
    assert cm.band_for_score("not a number") == cm.LEVEL_LOWEST


# ---------------------------------------------------------------------------
# Chronotype normalization: only three curves, afternoon is the default
# ---------------------------------------------------------------------------
def test_normalize_chronotype_defaults_to_afternoon():
    assert cm.normalize_chronotype(None) == "afternoon"
    assert cm.normalize_chronotype("") == "afternoon"
    # The phantom "intermediate" is gone; it normalizes to the middle curve.
    assert cm.normalize_chronotype("intermediate") == "afternoon"
    assert cm.normalize_chronotype("EARLY") == "early"
    assert cm.normalize_chronotype("evening") == "evening"


def test_only_three_curves_and_no_static_slot_table():
    assert set(cm._BAND_WINDOWS) == {"early", "afternoon", "evening"}
    assert "intermediate" not in cm._BAND_WINDOWS
    assert cm.CHRONOTYPES == ("early", "afternoon", "evening")
    # The hand-maintained slot table is deleted; the slot bands are derived.
    assert not hasattr(cm, "SLOT_BANDS")
    assert not hasattr(cm, "_INTERMEDIATE")


# ---------------------------------------------------------------------------
# capacity_for_time: population band from the three curves + display level
# ---------------------------------------------------------------------------
def test_default_curve_is_afternoon():
    # No chronotype uses the afternoon (middle) curve, whose peak is early-to-mid
    # afternoon. So 10am is still WARMING UP, not peak.
    assert cm.capacity_for_time(dtime(10, 0))["band"] == cm.BAND_WARMING_UP
    assert cm.capacity_for_time(dtime(13, 0))["band"] == cm.BAND_PEAK
    assert cm.capacity_for_time(dtime(13, 0)) == cm.capacity_for_time(dtime(13, 0), "afternoon")


def test_capacity_for_time_exposes_display_level():
    out = cm.capacity_for_time(dtime(13, 0), "afternoon")
    assert out["band"] == cm.BAND_PEAK
    assert out["level"] == cm.LEVEL_PEAK
    assert out["level"] == cm.band_for_score(out["score"])


def test_early_bird_curve():
    assert cm.capacity_for_time(dtime(8, 0), "early")["band"] == cm.BAND_PEAK
    # Post-lunch dip and a brief afternoon rebound only exist on the early curve.
    assert cm.capacity_for_time(dtime(12, 30), "early")["band"] == cm.BAND_POST_LUNCH_DIP
    assert cm.capacity_for_time(dtime(14, 0), "early")["band"] == cm.BAND_AFTERNOON_REBOUND
    # Early bird's late day is winding down / night, not peak.
    assert cm.capacity_for_time(dtime(20, 0), "early")["band"] == cm.BAND_NIGHT


def test_afternoon_type_midday_peak():
    assert cm.capacity_for_time(dtime(13, 0), "afternoon")["band"] == cm.BAND_PEAK


def test_night_owl_evening_peak_and_no_afternoon_decline():
    # Peak lands in the late afternoon / evening for a night owl.
    assert cm.capacity_for_time(dtime(17, 0), "evening")["band"] == cm.BAND_PEAK
    # The night owl's early afternoon is a rising rebound, never a dip/decline.
    afternoon = cm.capacity_for_time(dtime(13, 30), "evening")["band"]
    assert afternoon == cm.BAND_AFTERNOON_REBOUND
    assert afternoon not in (cm.BAND_POST_LUNCH_DIP, cm.BAND_EVENING_DECLINE, cm.BAND_NIGHT)
    # And the late morning is a plain warm-up (still rising).
    assert cm.capacity_for_time(dtime(12, 0), "evening")["band"] == cm.BAND_WARMING_UP


def test_score_never_missing_but_is_internal():
    out = cm.capacity_for_time(dtime(10, 0))
    assert 0.0 <= out["score"] <= 1.0
    assert out["level"] in (
        cm.LEVEL_PEAK, cm.LEVEL_HIGH, cm.LEVEL_MODERATE, cm.LEVEL_LOW, cm.LEVEL_LOWEST
    )
    assert out["description"] and "\u2014" not in out["description"]


# ---------------------------------------------------------------------------
# Slot table derived from the curve (single source of truth)
# ---------------------------------------------------------------------------
def test_slot_focus_midpoint_from_grid():
    assert cm.slot_focus_midpoint(cm.SLOT_SCHEDULE[0]) == 8.625
    assert cm.slot_focus_midpoint(cm.SLOT_SCHEDULE[3]) == 13.625


def test_capacity_grid_matches_timer_focus_and_recovery():
    from sprint_windows import RECOVERY_MINUTES, SPRINT_FOCUS_MINUTES, SPRINT_WINDOWS

    assert len(cm.SLOT_SCHEDULE) == len(SPRINT_WINDOWS)
    for slot in cm.SLOT_SCHEDULE:
        index = slot["slot"]
        start, end = SPRINT_WINDOWS[index]
        start_h, start_m = map(int, start.split(":"))
        end_h, end_m = map(int, end.split(":"))
        assert slot["focus_start"] == start_h + start_m / 60
        assert (slot["focus_end"] - slot["focus_start"]) * 60 == SPRINT_FOCUS_MINUTES[index]
        assert slot["focus_end"] + RECOVERY_MINUTES / 60 == end_h + end_m / 60
        assert cm.current_slot_for_time(slot["focus_end"]) is None


def test_slot_bands_derived_per_chronotype():
    assert cm.slot_bands_for("early") == ["Peak", "Peak", "Peak", "Low", "Low", "Low"]
    assert cm.slot_bands_for("afternoon") == [
        "Moderate", "Moderate", "Moderate", "Peak", "Low", "Low"
    ]
    assert cm.slot_bands_for("evening") == [
        "Moderate", "Moderate", "Moderate", "High", "Peak", "Peak"
    ]
    # Missing chronotype falls back to the afternoon table.
    assert cm.slot_bands_for(None) == cm.slot_bands_for("afternoon")


def test_popup_band_and_slot_band_are_identical_everywhere():
    # Item 1 acceptance: at any clock time + chronotype, the popup band and the
    # band of the slot containing that time are the same word, because both come
    # from capacity_for_time -> band_for_score.
    for chrono in ("early", "afternoon", "evening"):
        bands = cm.slot_bands_for(chrono)
        for i, slot in enumerate(cm.SLOT_SCHEDULE):
            midpoint = cm.slot_focus_midpoint(slot)
            assert cm.capacity_for_time(midpoint, chrono)["level"] == bands[i]


# ---------------------------------------------------------------------------
# effective_capacity reconciliation
# ---------------------------------------------------------------------------
def test_insufficient_sample_uses_population_low_confidence():
    out = cm.effective_capacity(dtime(10, 0), "early", measured_window={"sample_size": 2, "completion_rate": 0.9})
    assert out["source"] == "population"
    assert out["low_confidence"] is True
    assert out["contradicts_population"] is False


def test_sufficient_sample_measured_overrides():
    out = cm.effective_capacity(dtime(10, 0), "early", measured_window={"sample_size": 12, "completion_rate": 0.9})
    assert out["source"] == "measured"
    assert out["low_confidence"] is False
    assert out["measured_strength"] == "strong"


def test_effective_capacity_propagates_display_level():
    out = cm.effective_capacity(dtime(13, 0), "afternoon")
    assert out["level"] == cm.LEVEL_PEAK


def test_measured_contradicts_population_in_low_band():
    # Afternoon (default) 8pm is evening_decline (low tier). Strong measured
    # completion there must flag a contradiction so messaging does not assert a
    # decline the user's own data contradicts.
    out = cm.effective_capacity(dtime(20, 0), None, measured_window={"sample_size": 10, "completion_rate": 0.95})
    assert out["tier"] == "low"
    assert out["source"] == "measured"
    assert out["contradicts_population"] is True


def test_no_measured_window_is_population():
    out = cm.effective_capacity(dtime(10, 0), "early")
    assert out["source"] == "population"
    assert out["low_confidence"] is True
    assert out["sample_size"] == 0


def test_reconciliation_threshold_is_eight():
    assert cm.DEFAULT_MIN_WINDOW_SAMPLE == 8
    seven = cm.effective_capacity(dtime(8, 0), "early", measured_window={"sample_size": 7, "completion_rate": 0.9})
    eight = cm.effective_capacity(dtime(8, 0), "early", measured_window={"sample_size": 8, "completion_rate": 0.9})
    assert seven["source"] == "population"
    assert eight["source"] == "measured"


# ---------------------------------------------------------------------------
# next_sprint_recommendation
# ---------------------------------------------------------------------------
def test_recommendation_peak_low_load_demanding_ok():
    rec = cm.next_sprint_recommendation(cm.BAND_PEAK, sprint_count_today=1, cumulative_focus_minutes_today=75)
    assert rec["category"] == "demanding_ok"
    assert rec["high_load"] is False


def test_recommendation_night_protect():
    rec = cm.next_sprint_recommendation(cm.BAND_NIGHT, sprint_count_today=1, cumulative_focus_minutes_today=75)
    assert rec["category"] == "protect_or_stop"


def test_recommendation_high_load_overrides_good_band():
    rec = cm.next_sprint_recommendation(cm.BAND_PEAK, sprint_count_today=5, cumulative_focus_minutes_today=400)
    assert rec["high_load"] is True
    assert rec["category"] == "protect_or_stop"


def test_recommendation_moderate_band_steady():
    rec = cm.next_sprint_recommendation(cm.BAND_WARMING_UP, sprint_count_today=1, cumulative_focus_minutes_today=75)
    assert rec["category"] == "steady"


# ---------------------------------------------------------------------------
# Sequencing
# ---------------------------------------------------------------------------
def _full_day():
    # Six distinctly-ranked commitments so ordering is unambiguous: the hardest
    # is HIGH + NON_NEGOTIABLE, the lightest is LOW + FLEXIBLE.
    return [
        {"id": "hard", "cognitive_capacity": "HIGH", "priority": "NON_NEGOTIABLE"},
        {"id": "c2", "cognitive_capacity": "HIGH", "priority": "FLEXIBLE"},
        {"id": "c3", "cognitive_capacity": "MEDIUM", "priority": "NON_NEGOTIABLE"},
        {"id": "c4", "cognitive_capacity": "MEDIUM", "priority": "FLEXIBLE"},
        {"id": "c5", "cognitive_capacity": "LOW", "priority": "NON_NEGOTIABLE"},
        {"id": "light", "cognitive_capacity": "LOW", "priority": "FLEXIBLE"},
    ]


def _slot_with_commitment(seq, commitment_id):
    for s in seq:
        if s["commitment"] and s["commitment"].get("id") == commitment_id:
            return s["slot"]
    return None


def test_sequence_early_bird_hardest_in_first_peak_slot():
    # Early bird slots 1-3 are all Peak; the hardest work lands in the earliest
    # peak slot and the lightest in the last (Low) slot.
    seq = cm.build_day_sequence(_full_day(), "early")
    assert _slot_with_commitment(seq, "hard") == 1
    assert _slot_with_commitment(seq, "light") == 6


def test_sequence_afternoon_hardest_in_slot4_light_last():
    seq = cm.build_day_sequence(_full_day(), "afternoon")
    assert _slot_with_commitment(seq, "hard") == 4   # afternoon peak slot
    assert _slot_with_commitment(seq, "light") == 6   # afternoon lowest slot


def test_sequence_night_owl_hardest_in_first_peak_slot():
    seq = cm.build_day_sequence(_full_day(), "evening")
    assert _slot_with_commitment(seq, "hard") == 5   # first of two evening peak slots
    # The lightest lands in the last of the (equal) Moderate morning slots.
    assert _slot_with_commitment(seq, "light") == 3


def test_sequence_partial_day_hardest_still_in_peak():
    # Fewer commitments than slots: the hardest still lands in the peak slot and
    # nothing crashes; lighter items fill the next-best slots.
    three = [
        {"id": "hard", "cognitive_capacity": "HIGH", "priority": "NON_NEGOTIABLE"},
        {"id": "mid", "cognitive_capacity": "MEDIUM", "priority": "FLEXIBLE"},
        {"id": "light", "cognitive_capacity": "LOW", "priority": "FLEXIBLE"},
    ]
    assert _slot_with_commitment(cm.build_day_sequence(three, "early"), "hard") == 1
    assert _slot_with_commitment(cm.build_day_sequence(three, "afternoon"), "hard") == 4
    assert _slot_with_commitment(cm.build_day_sequence(three, "evening"), "hard") == 5


def test_sequence_handles_empty():
    seq = cm.build_day_sequence([], "early")
    assert len(seq) == 6
    assert all(s["commitment"] is None for s in seq)


# ---------------------------------------------------------------------------
# Sequencing degradation ladder basis
# ---------------------------------------------------------------------------
def test_sequencing_basis_ladder():
    assert cm.sequencing_basis([]) == "empty"
    assert cm.sequencing_basis(None) == "empty"
    # Cognitive load classified -> the day is actually capacity-matched.
    assert cm.sequencing_basis([{"cognitive_capacity": "HIGH"}, {"title": "x"}]) == "capacity"
    # No cognitive load, but a priority -> priority basis.
    assert cm.sequencing_basis([{"priority": "NON_NEGOTIABLE"}]) == "priority"
    # Legacy High/Medium/Low priority also counts as priority.
    assert cm.sequencing_basis([{"priority": "High"}]) == "priority"
    # Nothing classified -> pure insertion order; copy must not promise matching.
    assert cm.sequencing_basis([{"title": "quick add"}]) == "order"


def test_current_slot_lookup():
    assert cm.current_slot_for_time(dtime(7, 45)) is None
    assert cm.current_slot_for_time(dtime(8, 0)) == 1
    assert cm.current_slot_for_time(dtime(8, 50)) == 1
    assert cm.current_slot_for_time(dtime(16, 0)) == 6
    # Inside a rest gap -> no slot.
    assert cm.current_slot_for_time(dtime(9, 15)) is None
    assert cm.current_slot_for_time(dtime(9, 29)) is None
    assert cm.current_slot_for_time(dtime(9, 30)) == 2
    # Outside the grid.
    assert cm.current_slot_for_time(dtime(22, 0)) is None

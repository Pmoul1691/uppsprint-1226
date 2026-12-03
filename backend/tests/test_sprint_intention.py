"""Tests for services/sprint_intention.py (pure parsing/validation + shapes)."""

import json

import pytest

from services.sprint_intention import (
    parse_and_validate,
    normalize_commitment,
    IntentionError,
    MAX_INTENTION_CHARS,
    MAX_REASON_CHARS,
    MAX_FIRST_STEP_CHARS,
)

OPEN_IDS = ["c1", "c2", "c3"]


def _raw(cid="c1", intention="Draft the first three slides", reason="Deadline is Friday."):
    return json.dumps({"commitment_id": cid, "intention": intention, "reason": reason})


class TestParseAndValidate:
    def test_happy_path(self):
        out = parse_and_validate(_raw(), OPEN_IDS)
        assert out == {
            "commitment_id": "c1",
            "intention": "Draft the first three slides",
            "reason": "Deadline is Friday.",
            "first_step": None,
        }

    def test_first_step_missing_is_none(self):
        # _raw() omits first_step -> optional field defaults to None, never raises.
        assert parse_and_validate(_raw(), OPEN_IDS)["first_step"] is None

    def test_first_step_included_and_capped(self):
        raw = json.dumps({
            "commitment_id": "c1", "intention": "Do it", "reason": "Because.",
            "first_step": "s" * 500,
        })
        out = parse_and_validate(raw, OPEN_IDS)
        assert len(out["first_step"]) == MAX_FIRST_STEP_CHARS

    def test_markdown_fences_stripped(self):
        out = parse_and_validate("```json\n" + _raw("c2") + "\n```", OPEN_IDS)
        assert out["commitment_id"] == "c2"

    def test_invented_id_rejected(self):
        with pytest.raises(IntentionError):
            parse_and_validate(_raw(cid="made-up"), OPEN_IDS)

    def test_null_id_rejected(self):
        with pytest.raises(IntentionError):
            parse_and_validate(_raw(cid=None), OPEN_IDS)

    def test_not_json_rejected(self):
        with pytest.raises(IntentionError):
            parse_and_validate("Sure! You should work on c1 first.", OPEN_IDS)

    def test_json_array_rejected(self):
        with pytest.raises(IntentionError):
            parse_and_validate("[1, 2]", OPEN_IDS)

    def test_empty_intention_rejected(self):
        with pytest.raises(IntentionError):
            parse_and_validate(_raw(intention="   "), OPEN_IDS)

    def test_caps_enforced(self):
        out = parse_and_validate(
            _raw(intention="x" * 500, reason="y" * 500), OPEN_IDS
        )
        assert len(out["intention"]) == MAX_INTENTION_CHARS
        assert len(out["reason"]) == MAX_REASON_CHARS

    def test_whitespace_collapsed(self):
        out = parse_and_validate(_raw(intention="do\n  the   thing"), OPEN_IDS)
        assert out["intention"] == "do the thing"


class TestNormalizeCommitment:
    def test_legacy_shape(self):
        row = normalize_commitment({
            "id": "c1", "title": "Call Smith", "priority": "High", "due": "This Week",
            "category": "revenue", "estimated_minutes": 30,
        })
        assert row["id"] == "c1"
        assert row["priority"] == "High"
        assert row["due"] == "This Week"
        assert row["deadline"] is None

    def test_focus_shape_deadline_wins_over_due(self):
        row = normalize_commitment({
            "id": "c2", "title": "Ship report", "priority": "high",
            "due": "This Week", "deadline": "2026-07-10T12:00:00+00:00",
        })
        assert row["deadline"] == "2026-07-10T12:00:00+00:00"
        assert row["due"] is None  # fuzzy text suppressed when ISO deadline exists

    def test_missing_id_or_title_dropped(self):
        assert normalize_commitment({"title": "no id"}) is None
        assert normalize_commitment({"id": "x", "title": "  "}) is None

    def test_title_truncated(self):
        row = normalize_commitment({"id": "c", "title": "t" * 500})
        assert len(row["title"]) == 200


class TestFmtSlot:
    """Deterministic slot-band bias line (Part 5 sequencing) — no model call."""

    def test_none_or_empty_no_line(self):
        from services.sprint_intention import _fmt_slot
        assert _fmt_slot(None) == ""
        assert _fmt_slot({}) == ""
        assert _fmt_slot({"slot": None, "band_level": "Peak"}) == ""
        assert _fmt_slot({"slot": 2, "band_level": ""}) == ""

    def test_peak_and_high_prefer_hardest(self):
        from services.sprint_intention import _fmt_slot
        for level in ("Peak", "High"):
            line = _fmt_slot({"slot": 2, "band_level": level})
            assert f"a {level}-capacity window" in line
            assert "hardest" in line

    def test_low_and_lowest_prefer_lighter(self):
        from services.sprint_intention import _fmt_slot
        for level in ("Low", "Lowest"):
            line = _fmt_slot({"slot": 6, "band_level": level})
            assert "lighter" in line
            assert "hardest" not in line

    def test_moderate_is_midload(self):
        from services.sprint_intention import _fmt_slot
        line = _fmt_slot({"slot": 3, "band_level": "Moderate"})
        assert "moderate window" in line.lower()

    def test_no_em_dash(self):
        from services.sprint_intention import _fmt_slot
        for level in ("Peak", "High", "Moderate", "Low", "Lowest"):
            assert "\u2014" not in _fmt_slot({"slot": 1, "band_level": level})


class TestSlotContextFor:
    """_slot_context_for maps chronotype + local time to the current slot band."""

    def _ctx(self, chronotype, hour, minute=0):
        from datetime import datetime
        from routes.focus_ai import _slot_context_for
        return _slot_context_for(chronotype, datetime(2026, 7, 4, hour, minute))

    def test_early_bird_peak_slot2(self):
        # Slot 2 is 9:30 to 10:45am; early bird's peak band.
        ctx = self._ctx("early", 9, 45)
        assert ctx["slot"] == 2
        assert ctx["band_level"] == "Peak"
        assert ctx["chronotype"] == "early"

    def test_night_owl_final_slot_is_peak_not_decline(self):
        # The shared 75/15 grid puts slot 6 at 4:00 to 5:15pm.
        ctx = self._ctx("evening", 16, 30)
        assert ctx["slot"] == 6
        assert ctx["band_level"] == "Peak"

    def test_afternoon_peak_slot4(self):
        ctx = self._ctx("afternoon", 13, 0)
        assert ctx["slot"] == 4
        assert ctx["band_level"] == "Peak"

    def test_gap_time_returns_none(self):
        # 9:20am falls in the recovery gap between slot 1 (ends 9:15) and slot 2.
        assert self._ctx("early", 9, 20) is None
        # Late evening is outside the grid entirely.
        assert self._ctx("evening", 22, 0) is None

    def test_unknown_chronotype_defaults_to_afternoon_curve(self):
        # No declared chronotype normalizes to the afternoon (middle) curve, the
        # safest guess: it never reads 9:30am as a confident morning peak.
        ctx = self._ctx(None, 9, 30)
        assert ctx["band_level"] == "Moderate"  # afternoon curve, slot 2 warming up
        assert ctx["chronotype"] == "afternoon"


class TestFmtSlotHonestyGuardrail:
    """Spec Part 5: never bias a user toward lighter work in a population-low slot
    when their own measured focus there is strong."""

    def test_low_slot_with_strong_measured_defers_to_data(self):
        from services.sprint_intention import _fmt_slot
        line = _fmt_slot({
            "slot": 6, "band_level": "Lowest",
            "measured_strength": "strong", "low_confidence": False,
        })
        assert "trust their data" in line
        assert "lighter" not in line  # no decline bias against their own data

    def test_low_slot_low_confidence_still_biases_lighter(self):
        # Not enough measured data yet -> declared curve anchors the day.
        from services.sprint_intention import _fmt_slot
        line = _fmt_slot({
            "slot": 6, "band_level": "Lowest",
            "measured_strength": None, "low_confidence": True,
        })
        assert "lighter" in line

    def test_high_slot_unaffected_by_strong_measured(self):
        from services.sprint_intention import _fmt_slot
        line = _fmt_slot({
            "slot": 2, "band_level": "Peak",
            "measured_strength": "strong", "low_confidence": False,
        })
        assert "hardest" in line

    def test_guardrail_line_has_no_em_dash(self):
        from services.sprint_intention import _fmt_slot
        line = _fmt_slot({
            "slot": 6, "band_level": "Low",
            "measured_strength": "strong", "low_confidence": False,
        })
        assert "\u2014" not in line


class TestSlotContextMeasuredReconcile:
    """_slot_context_for carries measured strength for the honesty guardrail."""

    def _ctx(self, chronotype, hour, measured):
        from datetime import datetime
        from routes.focus_ai import _slot_context_for
        return _slot_context_for(chronotype, datetime(2026, 7, 4, hour, 0), measured)

    def test_strong_measured_marks_slot(self):
        # Early bird slot 6 (3:00-3:45pm) is population Low; strong measured data
        # flips confidence on without rewriting the population band word.
        ctx = self._ctx("early", 15, {"sample_size": 12, "completion_rate": 0.9})
        assert ctx["band_level"] == "Low"
        assert ctx["measured_strength"] == "strong"
        assert ctx["low_confidence"] is False

    def test_insufficient_sample_stays_low_confidence(self):
        ctx = self._ctx("early", 15, {"sample_size": 2, "completion_rate": 0.9})
        assert ctx["low_confidence"] is True
        assert ctx["measured_strength"] is None

    def test_no_measured_window_defaults_population(self):
        ctx = self._ctx("early", 15, None)
        assert ctx["low_confidence"] is True
        assert ctx["measured_strength"] is None

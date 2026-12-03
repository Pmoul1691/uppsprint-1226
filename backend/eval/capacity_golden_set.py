#!/usr/bin/env python3
"""Golden-set eval for the time-of-day capacity model (MANUAL, not CI).

This lives in backend/eval/ (not backend/tests/) on purpose: the change order
requires deterministic CI only, and this harness is a hand-run sanity check on
the honest end-to-end behaviour, printed as a readable report. It exercises the
real functions in services.capacity_model / services.cognitive_popup, so it is a
faithful check of what the popup and day-plan actually produce.

Run it by hand:

    cd backend && python eval/capacity_golden_set.py

Exit code is 0 when every case matches its expectation, 1 otherwise, so it can
be run manually before a release without ever being picked up by pytest.

The five cases cover the situations most likely to embarrass us if the model
lies or crashes:

  1. Morning peak, thin data     -> honest population Peak, low confidence.
  2. Post-lunch dip, thin data   -> honest population Low (we do not hide the dip).
  3. Evening, high prior load    -> capacity may be Peak, but next-sprint guidance
                                    protects quality once the day is already long.
  4. Night owl, sufficient data  -> personal measured data takes over, confident.
  5. Model failure / bad inputs  -> fail soft: still a valid band, never raises,
                                    unresolved timezone reads as a setup message.
"""

import os
import sys
import traceback

# Allow `python eval/capacity_golden_set.py` from the backend/ directory.
_HERE = os.path.dirname(os.path.abspath(__file__))
_BACKEND = os.path.dirname(_HERE)
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from services import capacity_model as cap  # noqa: E402
from services import cognitive_popup as cp  # noqa: E402


def _slot_midpoint(slot_number):
    """Focus-block midpoint for a 1-based slot (the popup snaps to this)."""
    return cap.slot_focus_midpoint(cap.SLOT_SCHEDULE[slot_number - 1])


def _check(name, expectations, got):
    """Compare a dict of expected key -> value against `got`; print a report."""
    ok = True
    lines = []
    for key, want in expectations.items():
        have = got.get(key)
        passed = have == want
        ok = ok and passed
        flag = "ok " if passed else "XX "
        lines.append(f"    {flag}{key}: expected {want!r}, got {have!r}")
    header = ("PASS" if ok else "FAIL") + f"  {name}"
    print(header)
    for line in lines:
        print(line)
    print()
    return ok


def case_morning_peak_thin():
    """Early bird, first morning slot, no personal data yet."""
    got = cap.effective_capacity(_slot_midpoint(1), "early", None)
    return _check(
        "1. Morning peak, thin data (early bird, slot 1)",
        {
            "level": "Peak",
            "tier": "high",
            "source": "population",
            "low_confidence": True,
            "contradicts_population": False,
        },
        got,
    )


def case_post_lunch_dip_thin():
    """Early bird, the post-lunch slot, no personal data. We do NOT hide the dip."""
    got = cap.effective_capacity(_slot_midpoint(4), "early", None)
    return _check(
        "2. Post-lunch dip, thin data (early bird, slot 4)",
        {
            "level": "Low",
            "tier": "low",
            "source": "population",
            "low_confidence": True,
        },
        got,
    )


def case_evening_high_load():
    """Evening person in their peak evening slot, but the day is already long.

    Capacity is honestly Peak, yet the next-sprint recommendation must protect
    quality (do not egg on a sixth demanding sprint just because the clock is
    in a peak window).
    """
    status = cp.build_post_sprint_status(
        sprints_today=5,
        focus_minutes_today=375,
        breaks_taken_today=1,
        local_hour=16,
        local_date="2026-07-04",
        this_sprint_minutes=75,
        chronotype="evening",
        measured_window=None,
        timezone_known=True,
    )
    cap_block = status.get("capacity", {})
    nxt = status.get("next_sprint", {})
    ok_cap = _check(
        "3a. Evening high load: capacity is still honestly Peak (evening, slot 6)",
        {"label": "Peak", "tier": "high", "timezone_required": False},
        cap_block,
    )
    ok_next = _check(
        "3b. Evening high load: next-sprint guidance protects quality",
        {"category": "protect_or_stop"},
        nxt,
    )
    return ok_cap and ok_next


def case_night_owl_sufficient_data():
    """Evening person, late peak slot, with enough completed sprints IN that slot
    to let personal data take over from the population prior (confident)."""
    measured = {"sample_size": 12, "completion_rate": 0.90}
    got = cap.effective_capacity(_slot_midpoint(6), "evening", measured)
    return _check(
        "4. Night owl, sufficient late data (evening, slot 6, strong measured)",
        {
            "source": "measured",
            "low_confidence": False,
            "measured_strength": "strong",
        },
        got,
    )


def case_model_failure_fail_soft():
    """Two degradation paths that must never crash or lie.

    (a) Garbage chronotype + malformed measured_window -> still a valid band from
        the population curve, low confidence, no exception.
    (b) Unresolved timezone in the full popup payload -> neutral setup message,
        no band word asserted, flagged low confidence.
    """
    ok = True
    try:
        got = cap.effective_capacity(
            _slot_midpoint(2),
            "totally-not-a-chronotype",
            {"sample_size": "oops", "completion_rate": "nope"},
        )
        ok = ok and _check(
            "5a. Bad inputs fail soft (garbage chronotype + measured_window)",
            {"source": "population", "low_confidence": True},
            got,
        )
        # A valid band word must still be present so the UI never renders blank.
        has_level = got.get("level") in cap.BANDS_ORDER if hasattr(cap, "BANDS_ORDER") else bool(got.get("level"))
        print(("PASS" if has_level else "FAIL") + "  5a. ...and a non-empty band word is present")
        print(f"    level: {got.get('level')!r}\n")
        ok = ok and has_level
    except Exception:  # pragma: no cover - the whole point is this must not happen
        print("FAIL  5a. Bad inputs raised instead of failing soft")
        traceback.print_exc()
        ok = False

    try:
        status = cp.build_post_sprint_status(
            sprints_today=1,
            focus_minutes_today=75,
            breaks_taken_today=0,
            local_hour=9,
            local_date="2026-07-04",
            this_sprint_minutes=75,
            chronotype="early",
            measured_window=None,
            timezone_known=False,  # <- the failure we are modelling
        )
        cap_block = status.get("capacity", {})
        ok_tz = _check(
            "5b. Unresolved timezone fails soft (neutral setup message, no band)",
            {
                "timezone_required": True,
                "label": None,
                "level": None,
                "low_confidence": True,
                "description": cp.NEUTRAL_TZ_MESSAGE,
            },
            cap_block,
        )
        ok = ok and ok_tz
    except Exception:  # pragma: no cover
        print("FAIL  5b. Unresolved timezone raised instead of failing soft")
        traceback.print_exc()
        ok = False

    return ok


CASES = [
    case_morning_peak_thin,
    case_post_lunch_dip_thin,
    case_evening_high_load,
    case_night_owl_sufficient_data,
    case_model_failure_fail_soft,
]


def main():
    print("=" * 68)
    print("Time-of-day capacity model: golden set (manual eval)")
    print("=" * 68)
    print()
    results = [fn() for fn in CASES]
    passed = sum(1 for r in results if r)
    total = len(results)
    print("-" * 68)
    print(f"{passed}/{total} cases passed")
    return 0 if passed == total else 1


if __name__ == "__main__":
    raise SystemExit(main())

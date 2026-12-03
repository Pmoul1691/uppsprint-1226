"""
Time-of-day cognitive capacity model (pure / deterministic).

This module is the honest core of the post-sprint popup rebuild. It answers
"where is the user in the day's capacity arc" from time of day + declared
chronotype, reconciles that population expectation with the user's own measured
focus windows, computes proportional recovery, and sequences the fixed daily
sprint grid so the hardest work lands in the user's peak window.

Design rules (do not violate):
  * Pure functions only. No I/O, no clock reads, no DB. Callers pass local time
    (already resolved to the user's local wall-clock) and any measured data.
  * The internal 0-1 `score` drives framing + the recovery modifier only. It is
    NEVER meant to be displayed to the user. Callers that build API responses
    must expose the band word, not the score.
  * The population curve is a typical-pattern expectation, never a measurement of
    the user. Where the user's measured window has a sufficient sample, the
    measured data overrides and the model must not assert a decline the data
    contradicts.
"""
from __future__ import annotations

from datetime import datetime, time as dtime, timedelta
from typing import Any, Dict, List, Optional

from sprint_windows import SPRINT_FOCUS_MINUTES, SPRINT_WINDOWS

# ---------------------------------------------------------------------------
# Bands (named, for display) and slot capacity levels (for sequencing)
# ---------------------------------------------------------------------------
BAND_WARMING_UP = "warming_up"
BAND_PEAK = "peak"
BAND_POST_LUNCH_DIP = "post_lunch_dip"
BAND_AFTERNOON_REBOUND = "afternoon_rebound"
BAND_EVENING_DECLINE = "evening_decline"
BAND_NIGHT = "night"

# One-line, plain-language arc-position descriptions. No em dashes.
BAND_DESCRIPTIONS = {
    BAND_WARMING_UP: "You are warming up. Capacity is moderate and rising toward your peak.",
    BAND_PEAK: "This is your peak window. Capacity is at its highest for the day.",
    BAND_POST_LUNCH_DIP: "You are in the post-lunch dip. Capacity is naturally lower right now.",
    BAND_AFTERNOON_REBOUND: "You are in the afternoon rebound. Capacity has partly recovered but sits below your peak window.",
    BAND_EVENING_DECLINE: "Capacity is winding down for the day.",
    BAND_NIGHT: "It is late. Capacity is low and sleep pressure is high.",
}

# Internal 0-1 score per band (never displayed). Overall arc trends down.
BAND_SCORE = {
    BAND_WARMING_UP: 0.60,
    BAND_PEAK: 0.95,
    BAND_POST_LUNCH_DIP: 0.45,
    BAND_AFTERNOON_REBOUND: 0.70,
    BAND_EVENING_DECLINE: 0.35,
    BAND_NIGHT: 0.20,
}

# Coarse tier used by messaging / next-sprint thresholds.
BAND_TIER = {
    BAND_WARMING_UP: "moderate",
    BAND_PEAK: "high",
    BAND_POST_LUNCH_DIP: "low",
    BAND_AFTERNOON_REBOUND: "moderate",
    BAND_EVENING_DECLINE: "low",
    BAND_NIGHT: "low",
}

CHRONOTYPES = ("early", "afternoon", "evening")

# ---------------------------------------------------------------------------
# Chronotype-shifted band windows: ordered (start_hour, band) breakpoints that
# tile the 24h clock. Each list must start at 0.0 and be strictly increasing.
# The band applies from its start_hour until the next entry's start_hour.
# ---------------------------------------------------------------------------
_BAND_WINDOWS: Dict[str, List[tuple]] = {
    # Early bird: sharp all morning, a post-lunch dip after noon, a brief
    # afternoon rebound, then an evening decline. Derived slot table:
    # [Peak, Peak, Peak, Low, High, Low].
    "early": [
        (0.0, BAND_NIGHT),
        (4.5, BAND_WARMING_UP),
        (7.0, BAND_PEAK),
        (12.0, BAND_POST_LUNCH_DIP),
        (13.75, BAND_AFTERNOON_REBOUND),
        (14.75, BAND_EVENING_DECLINE),
        (18.5, BAND_NIGHT),
    ],
    # Afternoon (the middle curve): morning warming up and rising, peak in the
    # early to mid afternoon, then an evening decline. Derived slot table:
    # [Moderate, Moderate, Moderate, Peak, Peak, Low].
    "afternoon": [
        (0.0, BAND_NIGHT),
        (6.0, BAND_WARMING_UP),
        (12.5, BAND_PEAK),
        (14.75, BAND_EVENING_DECLINE),
        (21.0, BAND_NIGHT),
    ],
    # Night owl: a long morning-to-afternoon rise (never a dip, never a decline),
    # a High afternoon shoulder, then the peak in the late afternoon / evening.
    # Decline lands late at night. Derived slot table:
    # [Moderate, Moderate, Moderate, High, High, Peak].
    "evening": [
        (0.0, BAND_NIGHT),
        (3.0, BAND_WARMING_UP),
        (13.0, BAND_AFTERNOON_REBOUND),
        (15.0, BAND_PEAK),
        (20.0, BAND_EVENING_DECLINE),
        (23.0, BAND_NIGHT),
    ],
}

# ---------------------------------------------------------------------------
# Use the same daily windows and focus duration as the timer. This model must
# not retain the retired mixed 45/75-minute grid. Times are local wall-clock;
# focus_end excludes recovery and the lunch gap remains between slots 3 and 4.
# ---------------------------------------------------------------------------
def _focus_slot(slot: int, start_clock: str) -> Dict[str, Any]:
    start = datetime.strptime(start_clock, "%H:%M")
    end = start + timedelta(minutes=SPRINT_FOCUS_MINUTES[slot])
    return {
        "slot": slot,
        "focus_start": start.hour + start.minute / 60,
        "focus_end": end.hour + end.minute / 60,
        "label": f"{start.strftime('%-I:%M')} to {end.strftime('%-I:%M%p').lower()}",
    }


SLOT_SCHEDULE: List[Dict[str, Any]] = [
    _focus_slot(slot, window[0]) for slot, window in SPRINT_WINDOWS.items()
]

# Per-chronotype slot capacity bands (spec section 1 table). Index 0 == slot 1.
LEVEL_PEAK = "Peak"
LEVEL_HIGH = "High"
LEVEL_MODERATE = "Moderate"
LEVEL_LOW = "Low"
LEVEL_LOWEST = "Lowest"

_LEVEL_RANK = {
    LEVEL_PEAK: 5,
    LEVEL_HIGH: 4,
    LEVEL_MODERATE: 3,
    LEVEL_LOW: 2,
    LEVEL_LOWEST: 1,
}

# The ONE place capacity band cutoffs live. Maps the internal 0-1 score to a
# display band word. Both the popup path (capacity_for_time) and the slot table
# (slot_bands_for) go through this, so a given score can never map to two
# different band words. Ordered high -> low; the first cutoff met wins.
_SCORE_BAND_CUTOFFS = (
    (0.85, LEVEL_PEAK),
    (0.65, LEVEL_HIGH),
    (0.50, LEVEL_MODERATE),
    (0.30, LEVEL_LOW),
)


def band_for_score(score: Any) -> str:
    """Map a 0-1 capacity score to a band word in {Lowest, Low, Moderate, High,
    Peak}. The single source of the band cutoffs."""
    try:
        s = float(score)
    except (TypeError, ValueError):
        return LEVEL_LOWEST
    for cutoff, level in _SCORE_BAND_CUTOFFS:
        if s >= cutoff:
            return level
    return LEVEL_LOWEST

# ---------------------------------------------------------------------------
# Recovery config
# ---------------------------------------------------------------------------
RECOVERY_RATIO = 0.20
RECOVERY_FLOOR_MINUTES = 3
LOW_CAPACITY_RECOVERY_BONUS = 3  # fixed single value (not a range); low-capacity bands only
RECOVERY_LOW_CAPACITY_MODIFIER_ENABLED = True  # config flag, default on
_LOW_CAPACITY_BANDS = {BAND_EVENING_DECLINE, BAND_NIGHT}

# ---------------------------------------------------------------------------
# Reconciliation config
# ---------------------------------------------------------------------------
# Minimum completed sprints in the comparable window before measured data
# overrides the population prior. Distinct from rhythm_stats.MIN_SAMPLE (=10),
# which gates overall claims rather than a single window.
DEFAULT_MIN_WINDOW_SAMPLE = 8
_MEASURED_STRONG = 0.80
_MEASURED_WEAK = 0.50

# Diminishing-returns thresholds.
HIGH_LOAD_MINUTES = 300  # ~4 full 75-minute sprints
HIGH_LOAD_SPRINTS = 4


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def normalize_chronotype(chronotype: Optional[str]) -> str:
    """Map a stored value to a curve key. Unknown/None -> afternoon (middle)."""
    if isinstance(chronotype, str):
        c = chronotype.strip().lower()
        if c in CHRONOTYPES:
            return c
    # Unknown / missing -> the middle curve. Callers flag low_confidence so a
    # guessed chronotype never reads as a confident claim.
    return "afternoon"


def _to_hour(local_time: Any) -> float:
    """Accept a datetime, a time, or a numeric hour and return hour-of-day float."""
    if isinstance(local_time, datetime):
        return local_time.hour + local_time.minute / 60.0 + local_time.second / 3600.0
    if isinstance(local_time, dtime):
        return local_time.hour + local_time.minute / 60.0 + local_time.second / 3600.0
    try:
        h = float(local_time)
    except (TypeError, ValueError):
        raise ValueError(f"Unsupported local_time: {local_time!r}")
    return h % 24.0


def _band_for_hour(hour: float, curve_key: str) -> str:
    windows = _BAND_WINDOWS.get(curve_key, _BAND_WINDOWS["afternoon"])
    band = windows[0][1]
    for start_hour, b in windows:
        if hour >= start_hour:
            band = b
        else:
            break
    return band


# ---------------------------------------------------------------------------
# 1. Population capacity from time of day + chronotype
# ---------------------------------------------------------------------------
def capacity_for_time(local_time: Any, chronotype: Optional[str] = None) -> Dict[str, Any]:
    """Return the population-expectation band for a local time + chronotype.

    Output: {band, score, level, tier, description}. `score` is internal only;
    `band` is the internal named arc position; `level` is the display band word.
    """
    curve = normalize_chronotype(chronotype)
    hour = _to_hour(local_time)
    band = _band_for_hour(hour, curve)
    score = BAND_SCORE[band]
    return {
        "band": band,
        "score": score,
        "level": band_for_score(score),
        "tier": BAND_TIER[band],
        "description": BAND_DESCRIPTIONS[band],
    }


# ---------------------------------------------------------------------------
# 2. Reconciliation with the user's own measured windows (honesty core)
# ---------------------------------------------------------------------------
def effective_capacity(
    local_time: Any,
    chronotype: Optional[str] = None,
    measured_window: Optional[Dict[str, Any]] = None,
    min_sample: int = DEFAULT_MIN_WINDOW_SAMPLE,
) -> Dict[str, Any]:
    """Reconcile the population curve with the user's measured performance.

    measured_window (optional), computed by the caller from the rhythm engine for
    the CURRENT window: {"sample_size": int, "completion_rate": float 0-1}.

    When the sample is sufficient the measured data is the source of truth and
    low_confidence is False. When it contradicts the population prior (strong in
    a low-population band, or weak in a high-population band) we flag it so the
    messaging defers to the data and never asserts a decline the data contradicts.
    Insufficient sample -> population band anchored to chronotype, low_confidence.
    """
    base = capacity_for_time(local_time, chronotype)
    band = base["band"]
    tier = base["tier"]

    sample_size = 0
    completion_rate: Optional[float] = None
    if measured_window:
        try:
            sample_size = int(measured_window.get("sample_size") or 0)
        except (TypeError, ValueError):
            sample_size = 0
        cr = measured_window.get("completion_rate")
        if cr is not None:
            try:
                completion_rate = max(0.0, min(1.0, float(cr)))
            except (TypeError, ValueError):
                completion_rate = None

    result = {
        "band": band,
        "score": base["score"],
        "level": base["level"],
        "tier": tier,
        "description": base["description"],
        "source": "population",
        "low_confidence": True,
        "measured_strength": None,
        "contradicts_population": False,
        "sample_size": sample_size,
    }

    if sample_size >= min_sample and completion_rate is not None:
        if completion_rate >= _MEASURED_STRONG:
            strength = "strong"
        elif completion_rate < _MEASURED_WEAK:
            strength = "weak"
        else:
            strength = "typical"
        contradicts = (strength == "strong" and tier == "low") or (
            strength == "weak" and tier == "high"
        )
        result.update(
            {
                "source": "measured",
                "low_confidence": False,
                "measured_strength": strength,
                "contradicts_population": contradicts,
            }
        )
    return result


# ---------------------------------------------------------------------------
# 3. Proportional recovery
# ---------------------------------------------------------------------------
def recovery_minutes(
    sprint_minutes: Any,
    capacity_band: Optional[str] = None,
    apply_low_capacity_modifier: bool = RECOVERY_LOW_CAPACITY_MODIFIER_ENABLED,
) -> int:
    """Proportional recovery: round(sprint_minutes * 0.20), floor 3, plus a small
    bonus in low-capacity (evening/night) bands when the modifier flag is on."""
    try:
        mins = float(sprint_minutes)
    except (TypeError, ValueError):
        mins = 0.0
    base = int(round(mins * RECOVERY_RATIO))
    if base < RECOVERY_FLOOR_MINUTES:
        base = RECOVERY_FLOOR_MINUTES
    if apply_low_capacity_modifier and capacity_band in _LOW_CAPACITY_BANDS:
        base += LOW_CAPACITY_RECOVERY_BONUS
    return base


# ---------------------------------------------------------------------------
# 4. Diminishing-returns next-sprint recommendation
# ---------------------------------------------------------------------------
def next_sprint_recommendation(
    band: str,
    sprint_count_today: int = 0,
    cumulative_focus_minutes_today: int = 0,
    *,
    tier_override: Optional[str] = None,
) -> Dict[str, Any]:
    """Deterministic category for the next sprint. AI writes the wording; this
    picks the category from the reconciled band + the user's real daily load.

    `tier_override` lets a caller substitute the effective (measured-reconciled)
    tier for the population band's tier, so we never advise "protect or stop" in
    a window the user's own strong data contradicts (spec honesty guardrail)."""
    try:
        count = int(sprint_count_today or 0)
    except (TypeError, ValueError):
        count = 0
    try:
        minutes = int(cumulative_focus_minutes_today or 0)
    except (TypeError, ValueError):
        minutes = 0

    tier = tier_override if tier_override in ("high", "moderate", "low") else BAND_TIER.get(band, "low")
    high_load = minutes >= HIGH_LOAD_MINUTES or count >= HIGH_LOAD_SPRINTS

    if tier == "high" and not high_load:
        category = "demanding_ok"
    elif tier == "low" or high_load:
        category = "protect_or_stop"
    else:
        category = "steady"

    return {
        "category": category,
        "high_load": high_load,
        "sprint_count_today": count,
        "cumulative_focus_minutes_today": minutes,
    }


# ---------------------------------------------------------------------------
# 5. Sprint sequencing from chronotype
# ---------------------------------------------------------------------------
_CAPACITY_WEIGHT = {"HIGH": 3, "MEDIUM": 2, "LOW": 1}
_PRIORITY_WEIGHT = {"NON_NEGOTIABLE": 2, "FLEXIBLE": 1}


def slot_focus_midpoint(slot: Dict[str, Any]) -> float:
    """Local focus-block midpoint (float hour) for a slot in SLOT_SCHEDULE."""
    return (float(slot["focus_start"]) + float(slot["focus_end"])) / 2.0


def slot_bands_for(chronotype: Optional[str]) -> List[str]:
    """Slot capacity band words, DERIVED from the single source of truth: each
    slot's focus midpoint scored by capacity_for_time and bucketed by
    band_for_score. There is no hand-maintained table. Midpoints come from
    SLOT_SCHEDULE at runtime, so the slot bands stay correct if the grid changes."""
    return [
        capacity_for_time(slot_focus_midpoint(slot), chronotype)["level"]
        for slot in SLOT_SCHEDULE
    ]


def _commitment_rank(commitment: Dict[str, Any]) -> tuple:
    """Higher tuple sorts as harder / higher-value work."""
    cap = str(commitment.get("cognitive_capacity") or "").upper()
    pri = str(commitment.get("priority") or "").upper()
    cap_w = _CAPACITY_WEIGHT.get(cap, 0)
    pri_w = _PRIORITY_WEIGHT.get(pri, 0)
    # Fallback for un-classified commitments: legacy High/Medium/Low priority.
    if cap_w == 0:
        legacy = str(commitment.get("priority") or commitment.get("importance") or "").capitalize()
        cap_w = {"High": 3, "Medium": 2, "Low": 1}.get(legacy, 0)
    return (cap_w, pri_w)


def build_day_sequence(
    commitments: Optional[List[Dict[str, Any]]],
    chronotype: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Place the day's commitments into the six fixed slots so the hardest,
    highest-value work lands in the user's peak-capacity slot and lighter work
    routes to the lowest slots. Recommendation only; the user can override."""
    bands = slot_bands_for(chronotype)
    slots = [
        {
            "slot": SLOT_SCHEDULE[i]["slot"],
            "time_label": SLOT_SCHEDULE[i]["label"],
            "band_level": bands[i],
            "commitment": None,
        }
        for i in range(len(SLOT_SCHEDULE))
    ]

    # Degradation ladder: cognitive_load (if classified) -> priority -> insertion
    # order. The -index term makes insertion order the deterministic final
    # tiebreak (earliest first) even though the sort is reversed.
    ranked = [
        c
        for _, c in sorted(
            enumerate(commitments or []),
            key=lambda t: (*_commitment_rank(t[1]), -t[0]),
            reverse=True,
        )
    ]
    # Assign hardest commitment to the highest-capacity slot, and so on. Ties in
    # band level keep earlier slots first (stable) so the day fills front to back.
    slot_order = sorted(
        range(len(slots)),
        key=lambda i: (_LEVEL_RANK.get(bands[i], 0), -i),
        reverse=True,
    )
    for commitment, slot_idx in zip(ranked, slot_order):
        slots[slot_idx]["commitment"] = commitment
    return slots


def sequencing_basis(commitments: Optional[List[Dict[str, Any]]]) -> str:
    """Which rung of the degradation ladder actually ordered the day.

    "capacity" when at least one commitment carries a cognitive_load
    classification; else "priority" when at least one has a priority/importance;
    else "order" (pure insertion order); "empty" when there is nothing to place.
    The day-plan copy must not promise peak-slot matching unless this is
    "capacity"."""
    items = list(commitments or [])
    if not items:
        return "empty"
    for c in items:
        if str(c.get("cognitive_capacity") or "").upper() in _CAPACITY_WEIGHT:
            return "capacity"
    for c in items:
        pri = str(c.get("priority") or "").upper()
        legacy = str(c.get("priority") or c.get("importance") or "").capitalize()
        if pri in _PRIORITY_WEIGHT or legacy in {"High", "Medium", "Low"}:
            return "priority"
    return "order"


def current_slot_for_time(local_time: Any) -> Optional[int]:
    """Return the 1-based sprint slot whose focus block contains local_time, or
    None if the time is in a rest/lunch gap or outside the grid."""
    hour = _to_hour(local_time)
    for s in SLOT_SCHEDULE:
        if s["focus_start"] <= hour < s["focus_end"]:
            return s["slot"]
    return None

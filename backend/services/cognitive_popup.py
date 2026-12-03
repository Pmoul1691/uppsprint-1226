"""
Post-sprint popup logic, the HONEST data layer behind the "Sprint Complete!"
popup (frontend BrainHealthPopup.jsx).

This module deliberately replaces the old "brain energy %" model, which conflated
two unrelated things into one misleading number:

  1. The circadian curve was indexed by the SERVER's UTC hour, not the user's
     LOCAL hour, so a US user finishing a sprint at ~9pm local was scored against
     ~2-3am UTC and told their brain was "depleted" purely because of a timezone
     mismatch.
  2. The work counters (sprints / focus minutes / breaks) were read from a
     collection the live timer never wrote to, so they were almost always 0.

The new model keeps the two ideas SEPARATE and grounded in real data:

  * body_clock, where the user is in their natural daily rhythm (local hour).
                  Informational only; a low window is normal, not a red flag.
  * effort, real sprints + focus minutes completed today.
  * readiness, an honest "how ready are you for another deep-work sprint"
                  signal derived from effort + genuinely-skipped breaks + how
                  late it is. Expressed as a discrete state (plus a score for a
                  labelled gauge), never as fake "brain capacity".

Everything here is pure/deterministic so it can be unit-tested without a DB or a
running clock, and so the AI coaching layer (recovery_coaching_generator.py) can
be fed the exact same grounded numbers the UI shows.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

# Circadian energy by LOCAL hour of day (0-23). Peak mid-morning, post-lunch dip,
# an afternoon rebound, then a long evening/overnight decline. Used only to label
# the user's natural rhythm, NOT to claim a brain-capacity percentage.
CIRCADIAN_ENERGY: Dict[int, int] = {
    6: 60, 7: 70, 8: 80, 9: 90, 10: 95, 11: 90,
    12: 75, 13: 65, 14: 60,
    15: 80, 16: 85, 17: 80,
    18: 70, 19: 60, 20: 50, 21: 40, 22: 30, 23: 25,
    0: 20, 1: 15, 2: 10, 3: 10, 4: 15, 5: 30,
}

# Clamp bounds for a single sprint's logged duration (active-focus minutes). Keep
# in lockstep with the duration clamp used elsewhere for sprint logging.
MIN_SPRINT_MINUTES = 1
MAX_SPRINT_MINUTES = 180

# Canonical focus block (the fixed grid's 75-minute sprint). Used as the recovery
# basis when the client did not report this sprint's actual length.
DEFAULT_SPRINT_MINUTES = 75


def clamp_duration(minutes: Any) -> int:
    """Clamp a client-supplied sprint duration into a sane [1, 180] range."""
    try:
        m = int(round(float(minutes)))
    except (TypeError, ValueError):
        return MIN_SPRINT_MINUTES
    return max(MIN_SPRINT_MINUTES, min(MAX_SPRINT_MINUTES, m))


def resolve_local_now(
    timezone_str: Optional[str],
    browser_hour: Optional[int] = None,
    browser_date: Optional[str] = None,
) -> Tuple[int, str, str]:
    """Resolve the user's local (hour, date, source) as honestly as possible.

    Priority:
      1. A valid IANA timezone string -> recompute hour/date from the server clock
         (authoritative, can't be spoofed, immune to a stale browser tab).
      2. Browser-sent local_hour + local_date (validated) -> trust the device.
      3. UTC (last resort).

    Returns (local_hour [0-23], local_date "YYYY-MM-DD", source).
    The local_date is for UX stats only and must never gate entitlements.
    """
    if timezone_str:
        try:
            import pytz

            tz = pytz.timezone(timezone_str)
            now_local = datetime.now(tz)
            return now_local.hour, now_local.strftime("%Y-%m-%d"), "timezone"
        except Exception:
            pass

    if browser_hour is not None and browser_date:
        try:
            h = int(browser_hour)
            if 0 <= h <= 23 and _looks_like_date(browser_date):
                return h, browser_date, "browser"
        except (TypeError, ValueError):
            pass

    now = datetime.now(timezone.utc)
    return now.hour, now.strftime("%Y-%m-%d"), "utc"


def _looks_like_date(s: str) -> bool:
    try:
        datetime.strptime(s, "%Y-%m-%d")
        return True
    except (TypeError, ValueError):
        return False


def body_clock_band(local_hour: int) -> Dict[str, Any]:
    """Describe the user's natural rhythm for the given local hour.

    Honest framing: a low window is a normal part of the day, never a failure.
    """
    val = CIRCADIAN_ENERGY.get(local_hour % 24, 50)
    if val >= 80:
        return {
            "band": "peak",
            "label": "Peak focus window",
            "description": "Your body clock is near its daily peak, a strong window for deep work.",
            "color": "#34A853",
            "circadian": val,
        }
    if val >= 60:
        return {
            "band": "steady",
            "label": "Steady energy",
            "description": "Solid, steady energy on your body clock for focused work.",
            "color": "#4285F4",
            "circadian": val,
        }
    if val >= 35:
        return {
            "band": "winding_down",
            "label": "Winding down",
            "description": "Your natural energy is tapering off for the day.",
            "color": "#F9AB00",
            "circadian": val,
        }
    return {
        "band": "rest",
        "label": "Natural rest window",
        "description": "This is a low-energy window on your body clock, so resting here is normal, not a red flag.",
        "color": "#80868B",
        "circadian": val,
    }


def compute_break_status(sprints_today: int, breaks_taken_today: int) -> Dict[str, int]:
    """Split the pending break from genuinely-skipped breaks.

    Finishing a sprint always leaves ONE break pending, that's normal and must
    not be framed as "debt". Debt is breaks skipped BEFORE the current pending
    one (i.e. you finished a sprint, skipped the break, and finished another).
    """
    pending = max(0, sprints_today - breaks_taken_today)
    debt = max(0, pending - 1)
    return {
        "break_is_due": pending > 0,
        "break_pending": pending,
        "break_debt": debt,
    }


def compute_readiness(
    *,
    sprints_today: int,
    focus_minutes_today: int,
    break_debt: int,
    local_hour: int,
) -> Dict[str, Any]:
    """Honest 'ready for another deep-work sprint?' signal.

    A discrete state is the primary output; the score (5-100) only drives a
    labelled gauge. Crucially: ONE sprint never reads as 'depleted', and a low
    score late at night reflects effort + the hour, not invented brain damage.
    """
    score = 100.0

    # Effort: each sprint beyond the first, and focus minutes beyond ~90.
    if sprints_today > 1:
        score -= (sprints_today - 1) * 12
    if focus_minutes_today > 90:
        score -= ((focus_minutes_today - 90) / 60.0) * 10

    # Genuinely-skipped breaks (not the normal pending one) cost real readiness.
    score -= break_debt * 20

    # Time of day: a modest nudge so late-night work reads as lower readiness
    # without double-punishing on top of the separate body-clock signal.
    if local_hour >= 23 or local_hour < 6:
        score -= 22
    elif local_hour >= 21:
        score -= 12
    elif local_hour == 20:
        score -= 6

    score = max(5, min(100, round(score)))

    if score >= 70:
        state, label, color = "ready", "Ready for more", "#34A853"
        headline = "You're in good shape for another sprint after a short break."
    elif score >= 45:
        state, label, color = "lighter", "Ease into lighter work", "#F9AB00"
        headline = "A solid stretch of work, so a break or a lighter task would serve you best now."
    else:
        state, label, color = "wrap_up", "Good point to wrap up", "#EA4335"
        headline = "You've done real depth today. This is a smart time to wind down deep work."

    return {
        "state": state,
        "label": label,
        "score": score,
        "color": color,
        "headline": headline,
    }


def recommend_break_duration(sprints_today: int, focus_minutes_today: int) -> int:
    """Suggested break length, longer after heavier effort."""
    if sprints_today >= 3 or focus_minutes_today >= 150:
        return 20
    return 15


def grounded_fallback_insight(
    *,
    sprints_today: int,
    focus_minutes_today: int,
    break_debt: int,
    local_hour: int,
    band: str,
    this_sprint_minutes: Optional[int] = None,
) -> str:
    """A deterministic, data-grounded recovery line for when AI is unavailable.

    Still 'informed, not performative': every clause references the real numbers,
    no hype, no fabricated claims.
    """
    s_word = "sprint" if sprints_today == 1 else "sprints"
    lead = f"That's {sprints_today} {s_word} and about {focus_minutes_today} minutes of focused work today."

    if break_debt > 0:
        d_word = "break" if break_debt == 1 else "breaks"
        tail = f" You've skipped {break_debt} {d_word}, so a short reset now will protect your next sprint."
    elif band == "rest":
        tail = " It's a natural low-energy window, so a proper break, or calling it a day, is the smart move."
    elif sprints_today >= 3 or focus_minutes_today >= 150:
        tail = " You've put in real depth, so a longer break or lighter tasks will keep tomorrow sharp."
    else:
        tail = " A 15-minute break will reset your attention before the next one."

    return (lead + tail).strip()


def measured_window_for_slot(
    by_hour: Optional[Dict[Any, Dict[str, int]]],
    slot_number: Optional[int],
) -> Optional[Dict[str, Any]]:
    """Build the reconciliation input for a SLOT. The comparable window is the
    slot itself (not a rolling hour band): personal data only overrides the
    population prior for a slot after enough completed sprints IN THAT SLOT
    (capacity_model.DEFAULT_MIN_WINDOW_SAMPLE = 8).

    Sums the integer local hours the slot's focus block touches. Returns
    {sample_size, completion_rate, ...} or None when there is no comparable data,
    so the caller falls back to the population curve for that slot.
    """
    if not by_hour or not slot_number:
        return None
    import math
    from services import capacity_model as cap

    if slot_number < 1 or slot_number > len(cap.SLOT_SCHEDULE):
        return None
    slot = cap.SLOT_SCHEDULE[slot_number - 1]
    start_h = int(math.floor(float(slot["focus_start"])))
    end_h = int(math.ceil(float(slot["focus_end"])))
    started = completed = 0
    for h in range(start_h, end_h):
        bucket = by_hour.get(h)
        if bucket is None:
            bucket = by_hour.get(str(h))  # tolerate JSON-stringified keys
        if bucket:
            started += int(bucket.get("started", 0) or 0)
            completed += int(bucket.get("completed", 0) or 0)
    if started <= 0:
        return None
    return {
        "sample_size": completed,
        "completion_rate": completed / started,
        "window_started": started,
        "window_completed": completed,
        "slot": slot_number,
    }


def next_sprint_line(category: str, cumulative_focus_minutes_today: Any) -> str:
    """Deterministic next-sprint guidance line (AI may replace the wording).

    Grounded, plain, no em dashes. `protect_or_stop` cites the real minutes done.
    """
    try:
        minutes = max(0, int(cumulative_focus_minutes_today or 0))
    except (TypeError, ValueError):
        minutes = 0
    if category == "demanding_ok":
        return "This is a strong window for demanding work. Line up your hardest task for the next sprint."
    if category == "protect_or_stop":
        return (
            f"You have focused about {minutes} minutes today. Protect your quality "
            "with a lighter task, or consider wrapping up."
        )
    return "A steady window. A focused, moderate task fits well for your next sprint."


# Shown (with low_confidence + timezone_required) when we cannot resolve the
# user's timezone. No em dashes; must read honestly on its own.
NEUTRAL_TZ_MESSAGE = (
    "Set your timezone so this reflects your real time of day. "
    "We cannot place you on your energy curve until then."
)


def build_post_sprint_status(
    *,
    sprints_today: int,
    focus_minutes_today: int,
    breaks_taken_today: int,
    local_hour: int,
    local_date: str,
    this_sprint_minutes: Optional[int] = None,
    chronotype: Optional[str] = None,
    measured_window: Optional[Dict[str, Any]] = None,
    timezone_known: bool = True,
) -> Dict[str, Any]:
    """Assemble the full deterministic payload the popup renders instantly.

    No AI here, this must be fast and never fail. The AI coaching line is fetched
    separately by the popup and falls back to `recovery_tip` below.
    """
    sprints_today = max(0, int(sprints_today))
    focus_minutes_today = max(0, int(round(focus_minutes_today)))
    breaks_taken_today = max(0, int(breaks_taken_today))

    breaks = compute_break_status(sprints_today, breaks_taken_today)
    band = body_clock_band(local_hour)
    readiness = compute_readiness(
        sprints_today=sprints_today,
        focus_minutes_today=focus_minutes_today,
        break_debt=breaks["break_debt"],
        local_hour=local_hour,
    )
    from sprint_windows import RECOVERY_MINUTES
    break_minutes = RECOVERY_MINUTES
    recovery_tip = grounded_fallback_insight(
        sprints_today=sprints_today,
        focus_minutes_today=focus_minutes_today,
        break_debt=breaks["break_debt"],
        local_hour=local_hour,
        band=band["band"],
        this_sprint_minutes=this_sprint_minutes,
    )

    # --- Time-of-day cognitive capacity model (chronotype + measured override) --
    from services import capacity_model as cap

    # Snap to the containing slot's focus midpoint so the popup band is IDENTICAL
    # to that slot's band (single source of truth). In a rest/lunch gap or outside
    # the grid there is no slot, so evaluate the exact local hour. We still honor
    # any measured_window passed here (do-not-change #1: never assert a decline the
    # user's own data contradicts); the route simply passes None when out of a
    # slot because a per-slot sample is undefined there.
    slot = cap.current_slot_for_time(local_hour)
    if slot is not None:
        cap_time: Any = cap.slot_focus_midpoint(cap.SLOT_SCHEDULE[slot - 1])
    else:
        cap_time = local_hour

    eff = cap.effective_capacity(cap_time, chronotype, measured_window)

    # A guessed chronotype or an unresolved timezone must never read as confident:
    # force low_confidence (item 4 / item 2). An unresolved timezone is treated as
    # a required setup item, so it shows a neutral message instead of a band.
    chronotype_known = bool(
        isinstance(chronotype, str) and chronotype.strip().lower() in cap.CHRONOTYPES
    )
    timezone_required = not timezone_known
    low_confidence = (
        bool(eff["low_confidence"]) or not chronotype_known or timezone_required
    )

    # Effective (measured-reconciled) tier: strong personal data in a low-population
    # window must never be sequenced as a decline, and weak data in a high window
    # must not over-promise. Typical data keeps the population tier.
    tier_override = None
    if eff.get("source") == "measured":
        if eff.get("measured_strength") == "strong":
            tier_override = "high"
        elif eff.get("measured_strength") == "weak":
            tier_override = "low"

    next_sprint = cap.next_sprint_recommendation(
        eff["band"],
        sprints_today,
        focus_minutes_today,
        tier_override=tier_override,
    )
    next_sprint_headline = next_sprint_line(next_sprint["category"], focus_minutes_today)

    # Proportional recovery from the sprint's real length (default: the 75m block).
    recovery_basis = this_sprint_minutes if this_sprint_minutes else DEFAULT_SPRINT_MINUTES
    recovery_basis = clamp_duration(recovery_basis)
    recovery_base = RECOVERY_MINUTES
    recovery_final = RECOVERY_MINUTES

    capacity = {
        "band": eff["band"],                                    # internal named arc position
        "level": None if timezone_required else eff["level"],   # display band word (matches slot)
        "label": None if timezone_required else eff["level"],   # popup shows the level word only
        "description": NEUTRAL_TZ_MESSAGE if timezone_required else eff["description"],
        "tier": eff["tier"],
        "source": eff["source"],
        "low_confidence": low_confidence,
        "timezone_required": timezone_required,
        "measured_strength": eff["measured_strength"],
        "contradicts_population": eff["contradicts_population"],
        "sample_size": eff["sample_size"],
        "chronotype": cap.normalize_chronotype(chronotype),
        "slot": slot,
    }

    return {
        "sprints_today": sprints_today,
        "total_focus_minutes": focus_minutes_today,
        "breaks_taken": breaks_taken_today,
        "break_is_due": breaks["break_is_due"],
        "break_debt": breaks["break_debt"],
        "this_sprint_minutes": this_sprint_minutes,
        "local_hour": local_hour,
        "local_date": local_date,
        "body_clock": band,
        "readiness": readiness,
        "capacity": capacity,
        "recovery": {
            "minutes": recovery_final,
            "basis_minutes": recovery_basis,
            "low_capacity_bonus_applied": recovery_final > recovery_base,
            # Recovery is earned by time under focus, not by finishing the task.
            "trigger": "sprint_timer_elapsed",
        },
        "next_sprint": {
            "category": next_sprint["category"],
            "high_load": next_sprint["high_load"],
            "headline": next_sprint_headline,
            "sprint_count_today": next_sprint["sprint_count_today"],
            "cumulative_focus_minutes_today": next_sprint["cumulative_focus_minutes_today"],
        },
        "recommendation": {
            "break_mandatory": True,
            "break_duration_recommended": break_minutes,
            "can_continue": not breaks["break_is_due"],
        },
        "recovery_tip": recovery_tip,
    }

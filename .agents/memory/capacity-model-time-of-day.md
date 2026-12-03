---
name: Time-of-day cognitive capacity model
description: Post-sprint popup + sprint sequencing built on a chronotype capacity curve; honesty guardrail and band-level lockstep.
---

# Time-of-day cognitive capacity model (post-sprint popup rebuild + sequencing)

Deterministic core in `backend/services/capacity_model.py` drives: the post-sprint
"Sprint Complete" popup (cognitive_popup.py / recovery_coaching), the sprint
intention coach (sprint_intention.py `_fmt_slot` + `slot_context`), and the
"Here's your day" sequencing card (routes/focus_ai.py GET /api/focus/day-plan ->
`build_day_sequence`). User field: `chronotype` (early/intermediate/evening;
`normalize_chronotype(None)=="intermediate"` but reads the EARLY band curve).

## Honesty guardrail (the durable design rule)
Never advise "protect/stop" or "prefer lighter work" in a window the user's OWN
measured data contradicts. `effective_capacity` reconciles the population band
against a measured window (per-hour completion rate); callers pass the measured
tier as `tier_override` / `measured_strength` so a Low/Lowest population slot with
strong, confident personal data does NOT get downgraded copy.
**Why:** the whole feature's credibility rests on not fighting the user's real
rhythm; a fabricated "you're tired now" when they're demonstrably productive
destroys trust. Same spirit as post-sprint-popup-honest-model.md.
**How to apply:** thresholds live as module constants (measured strong ~0.80,
weak ~0.50, min sample ~8). When you touch any capacity-derived copy, check the
measured branch, not just the population band.

## Band-level lockstep (fan-out drift risk)
`SLOT_BANDS` emits band_level strings **Peak / High / Moderate / Low / Lowest**
(exactly these five). The frontend day-plan card (`DayPlanCard.jsx` LEVEL_STYLES)
keys on those exact strings with a Moderate fallback. If you rename a band level
in the backend, update the frontend style map in lockstep or slots silently fall
back to the Moderate style.

## Day-plan card wiring
`DayPlanCard.jsx` is on-demand (button, mirrors the coach-suggestion pattern),
rendered in FocusPage only when `!activeTask`, fed API_URL/token from
useFocusState. `current_slot` is 1-based (so `|| null` is safe, no falsy-zero).
Known minor: plan is cached for the component lifetime, so the "Now" highlight can
go stale after ~75-90 min without a refetch-on-open (accepted, not a bug).

## Copy rule
No em dashes in generated/user-facing strings (comments/docstrings may keep them).

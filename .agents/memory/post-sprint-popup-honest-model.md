---
name: Post-sprint popup honest model
description: The "Sprint Complete!" popup data model — why fake brain-energy% was removed, where daily-focus stats live, and the two-path completion idempotency.
---

The post-sprint popup (frontend `BrainHealthPopup.jsx`) was rebuilt to be honest.

**Why the old "brain energy %" was removed (durable history — not visible in current code):**
it indexed a LOCAL-hour circadian table against the SERVER's UTC hour, so US-evening
users were told their brain was "depleted" purely from the tz offset; AND it read work
counters from a collection the live timer never wrote to, so sprints/focus/breaks were
~always 0. It fused circadian rhythm and effort into one fabricated number. Don't
reintroduce a single "capacity %".

**New model (`backend/services/cognitive_popup.py`, pure/deterministic, unit-tested):**
`body_clock` band (natural rhythm by LOCAL hour — informational; a low window is normal,
NOT a red flag) is kept SEPARATE from `readiness` (effort-based discrete state
ready/lighter/wrap_up + a 5-100 gauge score; ONE sprint must never read "depleted").
One pending break is normal; genuine debt = pending-1. Local time resolved
tz→browser→UTC; **local time/date is UX-stats only and must never gate entitlements**
(it's client-influenced, so "can't be spoofed" claims are overstated).

**Where daily-focus stats live (NEW, distinct from `sprint_logs`):**
`db.daily_focus_stats` keyed `{user_id, local_date}` (`$inc` sprints_completed /
total_focus_minutes / breaks_taken). Fed idempotently: insert `db.daily_focus_events`
`{user_id, completion_event_id}` (unique index) FIRST; DuplicateKey ⇒ skip the `$inc`
(at-most-once per completion). This is a SECOND counting system — sprint counts for other
features still live in `db.sprint_logs` (see sprint-count-roomjoin-source). Missing id
falls through to count-every-time (no null inserted), so it's NOT an adversarial
at-most-once contract — fine only because the client always generates an id.

**Completion fan-out + idempotency (footgun):** there are TWO live completion paths in
`useFocusState.js` — `completeTask` AND `completeAndContinue` — both POST
`/sprints/quick-complete`. Any "on sprint completion" change must touch BOTH. Each sends
`completion_event_id` + tz/local_hour/local_date. A synchronous re-entrancy guard
(`useRef`, set before `buildSprintMeta`, reset in `finally`) is REQUIRED so a double-click
can't generate/send two different ids and double-count one sprint.
**Why:** the id is generated per-call, so without the guard a rapid re-fire defeats the
unique index.

**AI coaching is two-phase:** deterministic GET `/cognitive/post-sprint-status` renders
instantly; POST `/cognitive/recovery-coaching` is optional/best-effort (Claude via
`recovery_coaching_generator.py`), fail-soft to the deterministic grounded tip, and never
logs model output.

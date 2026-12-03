---
name: Personal sprint-schedule fan-out (day-start shift)
description: Which surfaces render the PERSONAL six-sprint clock vs the community/coworking clock, and why personal ones must be day-start-relative (wraparound-safe).
---

# Personal sprint schedule vs community clock

Ultradia has a canonical six-sprint day (SPRINT_SCHEDULE in utils/constants).
Since 2026-08-06 it anchors at 08:00 with variable sprint lengths — S1/S2/S4
75+15=90, S3/S5/S6 45+15=60, LUNCH 30 (12:00–12:30), day 8am–4pm = 480 min;
recovery is the last 15 min INSIDE each contiguous window (no inter-sprint
gaps except lunch). Names: S5 "Field & Development", S6 "Close Loops".
Sources of truth: frontend utils/constants (also LUNCH_BREAK, RECOVERY_COPY,
SPRINT_COACHING, formatSprintRhythm), backend sprint_windows.py, and
extension/schedule.js — three hand-synced copies, keep in lockstep.
A user preference "what time do you start your day?" (day_start_time) shifts
the user's PERSONAL plan/timers to begin at that time. Shared coworking rooms
stay on the community clock (still the old 07:30 90-min grid — intentionally
NOT migrated with the 2026-08 rhythm change) and must NOT shift.

**Rule:** the personal schedule is derived at read-time via `getSprintSchedule()`
(shifts each canonical offset by the day-start). Any personal surface that shows
clock times or detects "current/next/past" sprint must go through the day-start
helpers in utils/constants — never slice the static `SPRINT_SCHEDULE` and never
compare wall-clock minutes to shifted times directly.

**Why:** a late day-start (roughly after 14:15) pushes the last sprints past
midnight, so shifted windows wrap. Naive `now >= start && now < end` never
matches a wrapped window, and naive `now >= end` / `now - start` progress go
wrong (dimming future sprints, negative bar width). This feature's whole point
is flexible starts (incl. night-shift), so wraparound is a real case, not
theoretical.

**How to apply:** the single source of truth for detection/progress lives in
utils/constants and is day-start-RELATIVE (normalize `(now - dayStart) mod 1440`
and compare against canonical offsets from 07:30). Use those helpers; don't
re-derive time math in components.

## The fan-out (easy to miss a surface)

Personal (MUST shift + be wraparound-safe):
- Focus timer/page, the sprint rhythm strip, the "today's commitments" per-sprint
  groups, the dashboard sprint progress bar, and all three current-sprint
  detectors (timer context, focus-state hook, sprintUtils).
- Live re-render on a day-start change comes from a small subscription hook
  (listens for the day-start-changed custom event + cross-tab `storage`).
  Components that render personal clock times should subscribe so a settings
  change updates them without a remount.

Community/coworking + marketing (intentionally UNCHANGED, stay on 07:30):
- Sprint-room focus card, the room objectives sidebar, the dashboard's
  community/live-now proof, and marketing showcases.

Not time-display (safe to leave on the static schedule): lookups by sprint id
for duration or a name label, and per-id progress-bar segment rendering that is
already driven by the (shifted) current-sprint object.

Backend persists day_start_time on the user-preferences update route (strict
HH:MM validation, malformed dropped) and returns it on the prefs GET so it
hydrates; local edits win over server hydration.

## Chrome extension copy (2026-07-16)

`extension/schedule.js` is ANOTHER hand-synced copy of the canonical schedule
(slim: id/name/start/end/focus minutes) with its own day-start-relative,
wraparound-safe `phaseNow()`. It personalizes from the prefs GET
(day_start_time > site localStorage day-start > 07:30; sprints_per_day
defaults to 2 like the app). Any schedule-architecture change must update it
in lockstep with frontend constants + backend sprint_windows.

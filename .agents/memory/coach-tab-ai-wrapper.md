---
name: Coach tab + shared AI-call wrapper
description: Durable decisions from making the AI Coach a top-level pillar and standardizing AI-call reliability.
---

# Coach tab + shared AI-call wrapper

- **Nav renames are LABEL-only; internal tab keys are frozen.** Many call sites and theme scoping key off the old key strings — rename what users see, never the key. **Why:** rekeying broke-prone across warm-theme scoping and programmatic tab switches.
- **The coach is labeled "Your Productivity Coach", never as the real Pete.** **Why:** The owner approved a benefit-led descriptive name while preserving the rule that AI must not impersonate the founder. **How to apply:** Use this label for the Coach page identity; keep internal tab keys unchanged.
- **Every AI surface must use the shared reliability wrapper** (progressive loading, honest 15s slow-state with retry, last-known-good retention) instead of a bespoke spinner. **Why:** users abandoned stuck spinners; the contract makes failure honest.
- **Any client-side "last known good" cache must be scoped by user id.** A global localStorage cache leaked one member's plan to another on shared browsers (caught in review).
- **StrictMode gotcha:** a mounted-guard ref cleared in effect cleanup MUST be re-armed in effect setup — StrictMode's setup→cleanup→setup otherwise makes every async result resolve into the void.
- Route-file JWT fallback strings differ from server.py's — a PRE-EXISTING codebase-wide quirk (JWT_SECRET always set); don't "fix" it in a single route.

## Coach → sprint execution + calendar scheduling (2026-08-07)
- "Execute this sprint" reuses the first-run localStorage handoff `ultradia-autostart-sprint` {title,duration,ts} + setActiveTab('Focus'); works because AppShell swaps pages per tab so FocusPage remounts and useFocusState consumes the key on mount.
- POST /api/coach/schedule-sprint puts an action item on Google Calendar at the NEXT sprint window. **Why:** appointments must coincide with the sprint structure, not arbitrary times. **How to apply:** window math must apply the day-start shift WITHOUT the 24h modulo (late day starts spill past midnight onto the next date — scan anchors -1..+8 days, pick min future weekday start). Endpoint is rate-limited + idempotent via db.coach_scheduled_sprints (user+title+start reserve-before-Google, rollback on failure — same pattern as transactional-email-send-status).
- My Plan daily calendar seed now lands on the first sprint window still ahead TODAY (not fixed 07:00); if the whole day passed, no block (honest). Watch: the seed loop runs pre-7am but Sprint 1 can start before 7 for early day_start_time users — helper _next_sprint_window_today_min covers that by falling to later windows.

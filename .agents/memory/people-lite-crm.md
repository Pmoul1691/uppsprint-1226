---
name: People (lite CRM) feature
description: Feature gate, data model lockstep, and query-lib gotcha for the People contacts feature.
---

# People (lite CRM)

- **Gate:** per-user `enable_people` flag on db.users; frontend nav visibility via `GET /api/people/config` (fetched in AppShell, passed to Header as `peopleEnabled`). Deep link `/people` renders an honest "not enabled" notice on 403 rather than broken UI.
- **Data lockstep:** contact create/update/delete MUST keep `db.contact_emails` (the Google-sync email→contact match table) in sync — use `_set_contact_email` in routes/people_google.py. Delete also purges `db.contact_activities`.
- **Query-lib trap:** the Google-sync merge shipped components importing `react-query` (v3 API) but the app only has `@tanstack/react-query` v5 — compile-breaks the whole SPA. Any People/Google component must use v5 object-form (`useQuery({queryKey,queryFn})`, `isPending`) and user-scoped keys (`['people-contacts', uid]`).
- **Why:** a task once showed "Merged" while its core-loop work never landed in main — verify shipped scope by grepping the codebase, not by trusting task state. The remaining core loop (commitment attach, auto-activity, touch widget, CSV import) was re-proposed as its own task.
- **Google Tasks push on next_touch_date changes is NOT wired yet** — deliberate defer to the core-loop task.

## Core loop landed (2026-08-06)
Contact attachment (commitment_contacts join, unique commitment_id+contact_id), completion auto-log into contact_activities (idempotent external_id=commitment_{cid}_{contact_id}), scoped next_touch_date clearing, due-today widget, CSV import (2-step preview/confirm, 1MB/2000-row caps).
- Completion hook is SERVER-side in update_commitment (asyncio.create_task, fail-open) — covers all 3 frontend completion paths automatically.
- FastAPI trap: static sub-paths like /contacts/due-today must be declared BEFORE /contacts/{contact_id} or the param route swallows them.
- Frontend gate = /api/people/config result threaded as peopleEnabled prop (user profile does NOT carry enable_people).
- commitment_contacts + contacts/contact_emails/contact_activities are now in the account-deletion purge manifest.

## Contact display-name contract (2026-08-07)
Rule: the UI renders a single `name` field; Google import stores first_name/last_name AND must persist `name` too. Legacy imported rows lacked `name` → blank rows with email-only sublines.
**Why:** two contact shapes (manual `name` vs Google first/last) with no chokepoint; sort("name") also misorders name-less rows.
**How to apply:** any endpoint returning contact docs must run `_fill_display_name` (routes/people_google.py) — name ← first+last ← email, whitespace-trimmed — and list sorts post-normalization in Python. Import backfills `name` on matched contacts only when blank (never clobbers user edits).

## Logged actions → 10-min calendar block (2026-08-07)
- POST /contacts/{id}/activities fire-and-forgets a 10-min Google Calendar event at occurred_at ("Ultradia: {Kind} — {Name}", no reminders). Best-effort via sprint_plan_calendar helpers (_access_token dual-store fallthrough); no token / bad ISO / API error = silent no-op. Server-side completion AUTO-log deliberately does NOT create events (calendar noise).

---
name: Sprint Plans calendar token split
description: calendar_connected/sync used db.google_tokens but main OAuth login writes to db.users — always returned False for OAuth users.
---

**The bug:** `services/sprint_plan_calendar.py` has three token-access functions (`calendar_connected`, `_access_token`, `_force_refresh`). All three read exclusively from `db.google_tokens` collection. But the main Google OAuth login flow (`/api/auth/google/callback`) stores tokens on `db.users` (`google_access_token`, `google_refresh_token`, `google_token_expires_at`). The `db.google_tokens` collection is only written by the Google Tasks two-way sync flow. So for every user who signed in via Google OAuth (all normal users), `calendar_connected` always returned False → "Google Calendar isn't connected" error on toggle.

**Why:** Two separate systems were built at different times — the legacy OAuth callback wrote to `db.users`; the newer Tasks sync service used a dedicated `db.google_tokens` collection — and the calendar sync service was written against the newer pattern without handling the legacy store.

**Fix:** Updated all three functions to check `db.google_tokens` first (preserves Tasks-flow users), then fall through to `db.users` when empty. Added `_access_token_from_users` helper that reads `google_access_token`/`google_refresh_token` from `db.users` and refreshes via httpx + writes refreshed token back to `db.users`.

**How to apply:** Any new Google-service-touching feature must check BOTH stores or use a unified accessor. The two stores are:
- `db.google_tokens`: `{access_token, refresh_token, expires_at}` (Tasks sync + google_tokens flow)
- `db.users`: `{google_access_token, google_refresh_token, google_token_expires_at}` (main OAuth login)

**Frontend companion:** Added `needsConnect` state to `CalendarSync` in `SprintPlansPage.jsx` — when the backend returns 400 with "isn't connected", shows an in-card "Connect Google" button that routes through `/api/auth/google/login?final_destination=<current_url>`.

**2026-08-07 — People sync bit the SAME trap:** `services/people_google_sync.py::_get_tokens` read only `db.google_tokens`, so the "Reconnect Google" banner on the People page never cleared even after a successful re-consent (the reconnect goes through the main OAuth callback, which writes db.users). Fixed with the same fall-through (prefer whichever source has a refresh_token; refresh now upserts into db.google_tokens). **Rule: ANY new Google-API service must read both token stores or reuse an existing helper — grep for this before writing a new `_get_tokens`.**

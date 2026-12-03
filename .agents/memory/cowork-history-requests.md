---
name: Cowork history + cowork-again requests
description: Rooms-history sessions from live_room_joins + consent-first cowork-again requests; fan-out points and gotchas for touching either.
---

# Cowork history + cowork-again requests

Feature: Coworking-tab "People you've worked alongside" (last 30 days) + consent-first "Request to cowork again"; on accept both parties get emailed a link back to the room where they met; declines silent.

## Data model
- Sessions are VIRTUAL: derived from `db.live_room_joins`, grouped by `(room_key, floor(epoch/5400))` — same 90-min global cycle as live rooms. `session_id = "<room_key>:<bucket>"`; bucket is clamped to 0..1_000_000 at parse (wild ints made `fromtimestamp` raise → 500).
- Requests live in `db.cowork_requests` (request_id unique index; pair-side + status indexes in `server.py::create_db_indexes`; `live_room_joins` got room_key+joined_at for the overlap scan).

## Gotchas
- **`live_room_joins.room_name` is the LiveKit INSTANCE name** (`live-<key>-<N>`), not a display name. Anything user-facing must resolve via `_room_display_name()` (maps room_key through `routes/live_rooms.LIVE_ROOMS`). Old request docs may still store instance names — respond/match paths re-resolve at send time.
- Co-presence is the consent boundary: POST /requests fail-closed 403s unless BOTH users have a join in the same room+bucket window. Rate limit 10/day via `services/rate_limit.check_rate_limit`.
- Reverse-pending auto-match: if B requests A while A→B is pending, the create endpoint flips the existing doc to accepted (CAS on status=pending) instead of inserting.
- Email builders `html.escape()` every user-derived string (names, room) — profile names are attacker-controlled HTML otherwise (phishing vector). Sends are wrapped in `asyncio.to_thread` (sync Resend SDK; blocking-loop pattern per emails/service.py docs).
- Privacy: `_public_profile` = user_id/name/picture/occupation only; deleted accounts silently omitted from history and request lists.

## Fan-out when touching this
- New user-keyed collection `cowork_requests` IS in the account-deletion purge manifest (`routes/account.py`, `$or` from/to) — keep it there.
- Frontend: `CoworkHistorySection.jsx` mounted in BOTH CoworkingPage branches (team + non-team upsell); `#cowork-history` hash deep-link scrolls with retries up to 5s because the live-rooms grid above loads late and pushes the section down.
- Known accepted gaps: declined requesters can re-request daily (no cooldown); history "others" query has an unsorted 5000-doc cap.

## Partner match: in-app display + cancel flow (2026-08-08)
- Match display is DERIVED in /api/cowork/schedule (`mine.partner`): prefers the persisted `partner_user_id` on the `cowork_match_notified` sent row, falls back to the shared `pick_counterpart` rule (same module as the email path — keep in lockstep). Self-healing: cancelled partners drop out of attendees.
- Cancel flow: the canceler's dedupe row is deleted SYNCHRONOUSLY in the DELETE route (rebook race); the background `notify_partner_cancel` scopes every row mutation to `status:"sent" + partner_user_id=canceler` so fresh claims for other counterparts are never touched; aborts entirely if the canceler already rebooked; DELETES the recipient row after a delivered/skipped cancel notice so future new counterparts can re-match. Tests: backend/tests/test_cowork_partner_cancel.py (needs local mongod; shares ONE asyncio loop because Motor pins its pool to the first loop).
- Run `test_cowork_partner_cancel.py` in its own pytest process: its private Motor event loop cannot share a process with pytest-asyncio calendar suites. The delivery lock itself is loop-lazy so independent async test modules do not inherit a lock bound to a closed loop.

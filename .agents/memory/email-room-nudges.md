---
name: Email room nudges + sprint calendar ICS
description: Opt-in email nudges (room-live / familiar-faces) and the sprint ICS calendar-email endpoint — consent, cap, and prefs-PUT gotchas.
---

# Email room nudges (email_nudges.py) + sprint calendar ICS (routes/sprint_ics.py)

## Consent & privacy rules (contracts with UI copy)
- Both nudge triggers are strictly **opt-in** (`room_live_alerts`, `familiar_faces_alerts` default False).
- Familiar-faces emails may only name someone whose `announce_presence` is not False, and must use **FIRST NAME ONLY** — the settings toggle explicitly promises "by first name only". Full stored name in the email is a broken consent promise.
- **Why:** consent-sensitive feature; implementation must match the disclosed promise verbatim.
- **How to apply:** any new surface that names a co-worker (email, SMS, in-app) must re-check `announce_presence` and truncate to first name.

## Cap / dedupe design
- Both triggers share ONE kind (`email_nudge`) in `db.email_nudge_log`: unique (user_id, kind, local_date) = 1/day combined; 3/week window query on `reserved_at`. Reserve-before-send, DELETE the reservation on any non-"sent" status (emails.service.send_email never raises — check `status`).
- Quiet hours 9pm–8am **user-local**, DnD respected, users currently in a room skipped.
- Co-presence = shared (room_key, 90-min epoch bucket `ts//5400`) in `live_room_joins`; naive ISO joined_at treated as UTC.

## Prefs PUT trap — permanently fixed
- `PUT /api/notifications/preferences` now `$set`s **per-key dotted paths** (`notifications.<k>`), NOT a whole-subdoc replace. Keys owned by other endpoints in the same subdoc (`daily_briefing`, `briefing_time`, `sprint_sync`) are no longer wiped.
- **Why:** the old subdoc replace silently wiped any `notifications.*` key missing from NotificationPreferences (killed daily briefings; re-enabled sprint-sync emails for opted-out users).
- **How to apply:** new notification toggles the settings page saves must be added to NotificationPreferences; flags owned by OTHER endpoints should stay OUT of the model (dotted $set leaves them alone).

## Sprint ICS endpoint
- POST /api/sprints/calendar-email emails a multi-VEVENT ICS: **floating local times** (no TZID/Z) by design so events land at wall-clock time in any calendar; weekday RRULE; times shifted by `user.day_start_time` from the 07:30-anchored windows. 10-min cooldown (read-then-set; frontend button also guards).
- Calendar UI lives in SprintSettings.jsx — NEVER add it to SprintScheduleDay.jsx (static marketing/email-PNG lockstep component).

## SMS nudge trigger (fixed alongside)
- Old sms_nudges filter required mode=="rhythm" + focus phase → matched ZERO rooms (entire LIVE_ROOMS catalogue is freeform; nudge could never fire). Now: occupancy≥2 for all rooms; rhythm rooms additionally require focus phase.
- **How to apply:** any "is a room live?" trigger must work for freeform rooms; never assume rhythm rooms exist in the catalogue.

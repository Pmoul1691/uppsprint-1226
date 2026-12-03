---
name: Cowork calendar bookings
description: Bookable Focusmate-style day schedule on the global 90-min live-room cycle — invariants and gotchas.
---

# Cowork calendar (bookable sessions)

Bookings live in `db.cowork_bookings`, ONE doc per (user_id, slot_start) — unique index; room choice + `looking_for_partner` are fields on that doc, changed via upsert. Slots are the GLOBAL Unix-epoch 90-min cycle from routes/live_rooms.py (`CYCLE_S`); a valid `slot_start` must be microsecond-0 and an exact multiple of CYCLE_S.

**Why:** the always-on rooms share one clock, so the "session grid" is derived, never stored; storing per-room slot docs would drift from the live clock.

**How to apply:**
- Day windows are the USER'S local day: frontend sends `tz_offset` computed for the SELECTED day at noon (not today's offset — DST shifts the grid otherwise); backend clamps ±14 h and builds the UTC window from it.
- Booking a currently-running session is INTENTIONAL (join late); only fully-ended slots are rejected.
- Endpoints are authenticated-only; attendees expose name+picture only (public marketing stays aggregate-only per privacy rule).
- Partner-match/reminder emails: booking re-upserts (room change) must never re-email — dedupe is per (user, slot), reserve-before-send with rollback PLUS stale-pending reclaim (crash after provider accept would otherwise suppress forever; rare duplicate preferred). Blocking email sends must go off the event loop. Content stays first-name + local time + room only.
- UI: `cowork/CoworkCalendar.jsx` with a `compact` prop (embedded on Focus idle view + CoworkingPage); full page = "Schedule" tab + `/schedule` deep-link route. Mobile bottom nav grid-cols must equal mainTabs count (now 5).
- VIEW horizon is 366 days but BOOKING stays capped at 14 — don't re-tighten the view guard, the DST tests and day navigation depend on it.
- A raw `+00:00` in a slot_start query param URL-decodes to a space; `_parse_slot` repairs it, but clients should still encodeURIComponent.

## Notifications (cowork_notifications.py)
- Session reminders: leader+prod-gated loop, 15-min lead; reserve-before-send in `cowork_reminder_log` unique (user_id, slot_start, kind); rollback the row unless send status=="sent". Consent: `notifications.cowork_session_reminders != False` (booking = implicit opt-in), skip do_not_disturb.
- Partner-match delivery is a single concurrency contract across booking, cancellation, provider handoff, finalization, and rebooking. A cancellation must either prevent a match email or produce a corrective update; ambiguous handoff state must be retained rather than silently discarded, and a rebook must trigger matching against the current pairing. **Why:** a simple dedupe row and final recheck still lose notifications or send false cancellation notices in cancel/rebook and provider/DB failure interleavings. Emails carry first names + room + recipient-local time only.
- Sends go through asyncio.to_thread (Resend SDK is sync). Test-harness note: ASGITransport skips lifespan, so tests must create the unique dedupe indexes themselves.

## Rooms-list faces (routes/live_rooms.py)
- Authenticated /api/live-rooms now returns per-room `occupants` (LiveKit list_participants, 15s module cache) + `scheduled` (current-slot bookings, minus people already present) — name+picture only. Public /peek MUST stay aggregate-only.

## Calendar invitations
Public Sprint bookings should reserve time in members' external calendars without
requiring a separate Google connection. UpSprint remains the booking authority;
calendar acceptance is not evidence of attendance.

**Why:** The user approved emailed calendar invitations in response to members
asking to book work sessions ahead and have that time blocked in their calendars.

**How to apply:** Include the selected Room's join link and the exact shared-clock
instants. Correct calendar entries when a booking changes or is cancelled. Never
promise automatic calendar insertion: some calendar apps require acceptance or
import, even when email delivery succeeds.

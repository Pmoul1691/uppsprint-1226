---
name: Adding a new User profile field — fan-out surfaces
description: Every place a new field on the User must be wired into; several do NOT auto-propagate and one combo causes a silent wipe-on-edit bug.
---

Adding a field to the User (e.g. `occupation`) is not a one-file change. These surfaces do **not** spread the raw user doc, so a new field is silently dropped unless added explicitly:

- `models/schemas.py` — add to `User`, `UserResponse` (else `/api/auth/me`, which uses `response_model=UserResponse`, strips it), and `UserProfileUpdate` (else `PUT /api/profile/me` can't persist it).
- `get_user_profile_with_stats` in `server_legacy_routes.py` — returns a **hand-built dict**, not `{**user}`. Easy to miss. Backs both GET and PUT `/profile/me` and `/profile/{user_id}`.
- LiveKit token metadata builders, one per room type: `routes/sprint_rooms.py`, `routes/live_rooms.py`, `routes/scheduled_rooms.py` (scheduled is guest-focused: `{name,is_guest}`). The frontend `parseMeta` in `sprintRoom/roomShared.jsx` then passes it through to `ParticipantGrid` automatically.
- `routes/presence.py` — the presence doc `$set` (heartbeat **and** looking handlers) plus the `/api/presence/available` projection.

**Why:** A profile field once shipped only on `UserResponse` but not on `get_user_profile_with_stats`, so the profile page never showed it.

**Silent wipe-on-edit trap:** the profile editor sends the *whole* `editForm` (incl. empty strings) to `PUT /profile/me`. The handler filters with `if v is not None`, which does **not** filter `""`. So if GET `/profile/me` omits the field, `editForm` inits to `""` and any save (even bio-only) writes `""` over the real value. Fix is to ensure the GET returns the field (so editForm loads it); optionally also treat `""` as no-change server-side.

**How to apply:** when adding any user field that should appear on profiles or in rooms, grep all the surfaces above before assuming it propagates. Restart `Backend API` after schema/route changes (uvicorn runs without `--reload`).

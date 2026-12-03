---
name: Sprint count + live-room-join source of truth
description: Where sprint counts and coworking-room joins actually live; the phantom user.total_sprints trap.
---

# Sprint count + live-room-join source of truth

**Rule:** A user's sprint count lives ONLY in `db.sprint_logs` (count rows with
`{user_id, completed: True}` — same source as `GET /api/sprints/stats`). The
`user` document has **no maintained sprint total** — `user.total_sprints` /
`total_sprints_completed` are phantom fields that *nothing* in the codebase ever
writes. Any feature that gates on "has run a sprint" must count `sprint_logs`,
never read a field off the user doc.

**Rule:** "Joined a coworking room" has THREE distinct writers in THREE
collections — you must check ALL THREE (OR) or you silently miss the common
cases. Each stores the authenticated `user_id`:
  1. **Global always-on live rooms** (the solo "Join a room" CTA → `/rooms`) →
     `POST /api/live-rooms/{key}/join` inserts a row into `db.live_room_joins`
     `{user_id, room_key, room_name, ...}` (best-effort try/except). *Primary*
     solo flow; does NOT touch `sprint_rooms`.
  2. **Team sprint rooms** → `POST /api/sprint-rooms/.../join` `$addToSet`s the
     `user_id` into `joined_user_ids` on the `db.sprint_rooms` doc
     (`routes/sprint_rooms.py`).
  3. **Scheduled / shareable rooms** → `POST /api/scheduled-rooms/join`
     (`routes/scheduled_rooms.py`, used by `RoomJoinPage`) `$addToSet`s the
     LiveKit identity into `db.scheduled_room_sessions.identities`. For signed-in
     users identity == `user_id`; guests get a `guest_*` id that never matches.
Existence check = OR of `live_room_joins{user_id}`,
`sprint_rooms{joined_user_ids:uid}`, `scheduled_room_sessions{identities:uid}`
(use `find_one`, not `count_documents` — short-circuits; all three are indexed in
`server.py::_create_db_indexes_impl`). This is distinct from "scheduled/favorited
a room" (`scheduled_rooms.owner_user_id` + `room_favorites`).

**Why (recurring):** The onboarding "Welcome Checklist" `joined_room` step first
counted ONLY `sprint_rooms.joined_user_ids`, so solo users (live_room_joins) and
scheduled-room joiners (scheduled_room_sessions) could never complete the final
step. The fix had to be made TWICE — the first pass still missed the
scheduled-room collection — so enumerate every join endpoint before trusting one.

**Why:** The onboarding "Welcome Checklist" `first_sprint` step read
`user.total_sprints` and so could NEVER complete even after real sprints — the
field is always absent/0. The dashboard, stats, and milestone code all already
count `sprint_logs`; the user doc was the odd one out.

**How to apply:** When wiring any "did the user do X sprints / join a room"
gate, grep for the WRITER first (`$inc`/`$set`/`$addToSet`). If no writer exists
for a user-doc counter, it's phantom — count the underlying collection instead.
`sprint_logs` has a `(user_id, completed[, date])` index; `joined_user_ids` is
unindexed (fine for onboarding traffic; add a multikey index if it gets hot).

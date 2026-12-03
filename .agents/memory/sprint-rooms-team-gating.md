---
name: Sprint Rooms / Team-feature gating
description: Which "Team feature" paywalls can be ungated and which are inherently team-relative; where the sprint-room paywall lives.
---

# Team-feature gating across the coworking stack

Three separate "Team feature" gates exist, each with its own `_require_team`/`_get_team` helper:

- **Sprint room ENTRY** (`backend/routes/sprint_rooms.py` `_require_team`) — the one users hit as
  "COULD NOT OPEN THE ROOM / Sprint Rooms are a Team feature". This is the ONLY one that can be
  meaningfully ungated: a teamless user can join a shared room by substituting a synthetic team with a
  fixed `team_id` (e.g. `"public"`), since room name is `sprint-<team_id>-<slot>-<date>` and everyone on
  the same slot/day then lands together.
- **Sprint Sync** (`backend/routes/sprint_syncs.py`) — inherently team-RELATIVE. `create_sprint_sync`
  hard-requires `member_user_ids` (real teammates) and emails them; a teamless user just gets
  "You have no teammates to sync with yet." Ungating it is pointless.
- **Reactions** (`backend/routes/coworking.py` react endpoint) — also team-relative: you may only react to
  a teammate's completed work (`doc.user_id` must be in `team.member_user_ids`). Ungating it does nothing
  useful for a teamless user.

**Why:** A "make coworking free / remove the paywall" request should touch ONLY sprint-room entry. The
other two need a real team to function, so lifting their gate produces empty/error states, not value.

**How to apply:** For time-boxed promos, gate the bypass behind a date constant in `sprint_rooms.py`
(returns a synthetic public team when no active team and promo is live); the original paywall resumes
automatically when the date passes — no rollback edit needed. Live Rooms (`live_rooms.py`) are already
ungated by design and are the free alternative path.

## Off-hours dead-end fallback + creation-vs-entry paywall asymmetry

Scheduled sprint rooms are TIME-GATED: `POST /api/sprint-rooms/join` returns 409 "This sprint room is
closed right now" outside the daily window (07:30–18:15 local, per `backend/sprint_windows.py`). The
frontend now catches a sprint 409 and offers a one-tap "Start an instant room now" fallback that reuses
`POST /api/scheduled-rooms/instant`, then routes to `/join/:room_id?t=:share_token`.

**Asymmetry to remember:** room CREATION (`/instant`, scheduled) is paywalled via
the room-creation entitlement with NO promo bypass — even while sprint-room ENTRY is free under
`_promo_free_active()`. So a free/promo user who can JOIN daytime sprint rooms still gets 402 from the
off-hours instant fallback. This is intentional (creating rooms is paid; joining sprint rooms is the
promo). Active OneDay membership is the deliberate exception: OneDay members can create instant and
scheduled rooms and invite others without a separate paid subscription. The client degrades 402 (and
any other instant failure) to the real error message in the same panel. Paid access still includes
pro/team/brokerage/coaching/student tier OR team_id OR stripe_subscription_id with active/trial status;
admins get NO automatic pass here.

**Why:** OneDay is a partner entitlement intended to work without mentor/admin participation. A general
promo remains entry-only; widening creation beyond paid or OneDay users is still a deliberate
monetization change and must not happen accidentally.

**Active sprint-entry path = SprintRoomContext ONLY.** The default-export `<SprintRoomModal>` still
rendered in `FocusPage.jsx` is DEAD: its `openSprintRoom` state (`focus/useFocusState.js`, "legacy local
fallback") is never set non-null. Sprint cards call `openRoom()` (context), which renders the
provider-mounted modal. Don't mirror sprint-entry changes into the legacy modal — wire them in
`SprintRoomContext`.

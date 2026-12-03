---
name: Marketing social-proof privacy boundary
description: What anonymous landing-page traffic may/may not see for live social proof + the sanitized live-rooms peek.
---

Public/marketing social proof must stay AGGREGATE and non-identifying.

**Why:** `/api/coworking/live-counter` already returns real member `name`+`picture`
(pre-existing, used on /coworking and /rooms heroes), but amplifying
activity-linked faces/names to anonymous homepage traffic is a privacy exposure
(flagged twice in review). Showing WHO is working / WHAT they're working on to
the public is the line not to cross.

**How to apply:**
- Hero social proof: show only aggregate counts (live/sprinted/completed). Do
  NOT render the live-counter `avatars` faces on the public landing page.
- Honest copy: `live_now` is "active rooms today" derived from
  `joined_user_ids`, NOT LiveKit-verified presence — don't claim "right now";
  only show a pulsing "live" indicator when the count > 0.
- For a real "watch a sprint" peek use the sanitized public
  `GET /api/live-rooms/peek` (always-on rooms): name/theme/description, phase
  (open|focus|break), phase-end ISO timestamps, aggregate occupancy, capacity.
  NEVER video, LiveKit tokens/instance names, user ids, names, photos,
  commitments, or roster.
- The always-on rhythm rooms run a GLOBAL Ultradian clock (`_rolling_phase`),
  so `/peek` shows a real ticking phase/timer even at 0 occupancy — honest
  without needing anyone present.
- "Focusing now" headcount ≠ presence. `/peek` `total_live` (and
  `/api/onboarding/next-room` `occupancy`) count EVERYONE in live rooms
  regardless of phase — open/freeform rooms and rooms on break included. To say
  "N focusing right now" you MUST sum only `occupancy` of rooms where
  `phase === "focus"`; otherwise say "N in live rooms right now" / "N there now".
  Conflating the two overstates focus and is a review-flagged honesty bug.

**Hero live peek is currently REMOVED (not deleted) — founder call, pending real concurrency.**
The always-on `HeroLivePeek` strip ("N people working right now" / "N rooms
running right now" fallback) was pulled OUT of the landing hero. `HeroLivePeek.jsx`
is kept in the tree (unmounted, import removed) so it can be re-enabled later.
**Why:** at a small user base `totalLive` is ~always 0, so the strip read "rooms
running right now" (truthful, gray dot) but a visitor clicking through hits empty
rooms — that letdown costs more trust than showing nothing. Re-enable when there's
genuine concurrent occupancy. The "Watch a sprint" CTA + `WatchSprintPeek` modal
were kept (independent trigger); the marketing SSG home reuses CRA `LandingPage`
(`home.tsx` → `<LandingPage user={null} />`), so this change auto-propagates to the
prerender — no separate edit.

**Landing Live-Rooms room-card GRID also REMOVED (same rule).** The 4-up grid of
fake room cards (named rooms with invented "N in room" counts + mini Meet preview +
"See live rooms →") was deleted; the Virtual Coworking section is now just its header
("Never work alone again") + the static room mockup (now `RoomMidSprint`). The durable rule, same
as the hero peek: don't render fabricated public live-activity/occupancy proof
(counts, faces, "running now") on the landing until there's real concurrent usage —
an empty-room letdown after the click costs more trust than showing nothing.

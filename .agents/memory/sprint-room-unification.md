---
name: Sprint owns Room (unified model)
description: Lifecycle contract between sprints and rooms, and traps future room/sprint surfaces must honor.
---

# Sprint owns Room — durable decisions

- Lifecycle contract: ending a SPRINT ends its room; ending a ROOM (owner-only) keeps the sprint alive solo; leaving a room never ends anything; rooms can be reattached to a newer sprint (back-to-back), and reattachment must clear BOTH sides of every prior link. Ended sprints/rooms may never gain new links (409).
  **Why:** rooms used to be orphaned independents; the product rule is one conceptual object, sprint-first, and stale-client calls must not create contradictory linkage.
  **How to apply:** any new endpoint or UI that links a sprint and a room must enforce these transitions server-side, not just in the client.
- One CURRENT sprint per owner: new sprint creation supersedes prior live/pending-now sprints (and their rooms) — but a FUTURE-scheduled booking's pending owning sprint is exempt from supersede and from "active" retrieval, or starting today's focus work would silently cancel next week's booked room.
- Every room-create path must mint/link an owning sprint atomically (rollback the room and error on sprint-persist failure — never return a joinable orphan room); scheduled bookings get a PENDING owning sprint that is ENDED (not orphaned) when the booking is cancelled.
- Never fabricate an "end room" call client-side: only offer End-for-everyone when a real scheduled-room id is known and the caller is the owner; otherwise offer Leave only.
- Stale instant rooms stay status:active forever; any "your rooms" list must filter instant rooms >24h old with nothing upcoming or it fills with months of dead rooms (they belong in past-rooms history instead).
- Room participants tracking counts only AUTHENTICATED members (guests have no stable identity); joins must register idempotently or leave-tracking silently no-ops.
- Legacy rooms may still be named "Instant room"; owner-facing and public surfaces must map that to the "<First>'s sprint room" style display name themselves.
- The /join page keeps its own LiveKit tree; cross-route persistence is bridged by registering the session with the global room context, and the after-navigation dock is deliberately info-only (timer/Expand/End-Leave) — LiveKit can't stream after its tree unmounts, so no fake video tiles.

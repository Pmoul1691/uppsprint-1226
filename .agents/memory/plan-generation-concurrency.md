---
name: Plan generation concurrency
description: Safety invariants for Sprint Plan and Operating Plan regeneration under crashes and concurrent edits.
---

Sprint Plan generation must stage an immutable objective set and publish only its set pointer with a generation-token compare-and-swap. A stale worker may delete only its own unpublished set. Operating Plan replacement must insert a prepared plan first, stamp the winning replacement on the old plan during token CAS, and commit only that winner. Every user-visible Operating Plan mutation must advance the same edit token.

Sprint objective mutations also need an objective-level monotonic write fence. Advancing the plan token before an objective write invalidates generators, but it does not by itself stop an older paused objective request from writing after a newer request.

**Why:** Destructive objective swaps and unversioned settings/name writes allowed interrupted or slow generation to erase newer member work. Calendar event creation also has an external-call crash window; deterministic Google event IDs make retries and retirement idempotent even before the response ID is stored.

**How to apply:** New plan mutations must participate in the relevant token contract. Objective writes must atomically set and compare their mutation token so older requests fail with a conflict. Reads must filter to the published objective set. Calendar inserts must keep deterministic IDs derived from durable plan/set/objective identity, and cleanup must derive that ID when no stored Google ID exists.
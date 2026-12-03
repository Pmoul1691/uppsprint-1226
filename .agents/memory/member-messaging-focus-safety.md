---
name: Member messaging focus safety
description: Durable rules for keeping member messages unavailable throughout active focus across every Sprint and room path.
---

Store member messages immediately, but treat focus protection as a server-enforced read policy rather than only a delivery-state flag. Every message-body read, conversation preview, unread count, badge, and read receipt must fail closed while the recipient is focusing.

**Why:** Focus can start between a send, release, or database query and its response. Client timers can be stale or absent in another tab, and room families do not share one persistence model. A queued flag or client-only hidden screen cannot prevent direct API or in-flight-request disclosure.

**How to apply:** Aggregate all authoritative focus sources before returning false; never short-circuit after one source enters recovery. Derive scheduled Sprint Room phase from persisted date/slot timing, use current LiveKit participation plus server room phase for Live Rooms, and never treat the historical join ledger as presence. Recheck focus after queries and releases, cancel stale client requests, and keep server-held unread probes one-shot until a non-held response explicitly restores polling.

Block, unblock, conversation start, send, and queued-message release must serialize per member pair. Incoming messages are recipient-visible only after reaching the finalized released state; transitional release claims are never readable.

**Why:** Separate collection checks can race across workers. A block can otherwise land between a check and message persistence or release, allowing a queued message to appear after a later unblock.

**How to apply:** Use the shared durable pair lease for every communication-state transition, repeat block checks inside that lease, fail closed when it cannot be acquired, and keep release claims bounded, token-scoped, and crash-reclaimable.

Use an idle account or confirmed server recovery when testing a normal Message
entry after Room interactions. Leaving a Room alone is not proof of recovery.

**Why:** Room departure and Sprint completion intentionally have separate
lifecycles. A test that expects the inbox to reveal messages immediately after
leaving can incorrectly treat valid focus protection as a broken recipient link.

**How to apply:** Keep the held-in-focus test and verify normal recipient targeting
with a separate never-focused actor. Do not weaken the server hold to satisfy a
browser fixture.
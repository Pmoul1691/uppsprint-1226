---
name: Sprint recovery policy
description: Browser-local recovery boundaries and retention decisions for interrupted Sprints.
---

Recovery is limited to a member's own browser checkpoint. A running timer with a saved deadline continues across navigation and reload; reconcile elapsed execution and recovery on return. Explicitly paused timers, legacy checkpoints without deadlines, and pending saves stay paused and require Resume or Retry. Never reconstruct focus from server live records.

**Why:** The user explicitly wants the countdown to continue when navigating away. A browser running deadline preserves that intent; a server record that remains live does not prove it. Neither implies the Commitment was finished.

**How to apply:** preserve the original completion request and event identity when delivery is ambiguous. A confirmed Sprint write and a pending Commitment update are separate steps. Returning members must not automatically resume a continuation after retry.

Phase cues are quiet, distinct sounds for recovery and the end of the cycle.
They are part of the timer, not general notifications, so Do Not Disturb does not
suppress them. Do not replay old alarms after a long absence or on initial restore.

**Why:** The user requested light transition sounds alongside background counting.
Browsers may suspend background audio, particularly on locked phones or closed tabs.

**How to apply:** Unlock audio from a user gesture, keep the countdown correct
without audio support, and avoid promising an alarm while the browser is closed.

Unfinished timer checkpoints expire after seven days. Pending completion checkpoints have a longer, bounded thirty-day window.

**Why:** a timer left over from an old workweek should not become the member's default action indefinitely, while an uncertain save needs more time for safe reconciliation.

**How to apply:** expiry discards only the local checkpoint. It must not complete, repair, or delete historical server records. Changing this retention policy should consider both member expectations and ambiguous saves.

Completion identity belongs to a focus segment, not an individual Finish click.

**Why:** browser recovery can create two copies of the same unfinished work in different tabs. Generating a new identity at Finish defeats server retry protection and counts that work twice.

**How to apply:** assign identity before focused work starts, retain it in recovery, and use the same identity when either copy finishes. Starting a new segment uses a new identity. Pending retries keep their original frozen request.

Cross-tab recovery stays browser-local and member-scoped. Adopt newer state
before accepting another action; do not replay a stale command automatically.

**Why:** replaying an old Resume or Finish after synchronization can undo an
intentional pause or act on a different Commitment. Completion idempotency alone
does not protect timer state, frozen retry choices, or phase sounds.

**How to apply:** serialize shared changes with a real browser lock, not a
read-then-write storage lease. Keep confirmed saves monotonic and terminal
cleanup atomic. Never extend this coordination into server-record reconstruction
or automatic Start.

Treat command freshness separately from save-response validity. A passive tab
flush must not invalidate a response for the same owner and frozen completion
identity. Shared mutations must not appear successful if their storage write
fails.

**Why:** otherwise an unrelated visibility flush discards a real confirmation,
or a storage-quota failure shows Pause in one tab while others keep running.

After combining onboarding and timer changes, check authenticated browser behavior before recommending publication.

**Why:** a combined merge passed the application build and unit checks while its browser tests had invalid declarations and existing-member fixtures in new-member cases. Generic post-merge checks did not catch either problem.

**How to apply:** cover both first-member creation/allowance behavior and restored-session finish/retry behavior on the combined release. A passing build alone is not evidence that those interactions work together.

Keep partial-save feedback on the timer until the member's chosen action is confirmed. A saved Sprint does not prove the Commitment is done.

**Why:** a completion popup shown between the Sprint write and a failed Commitment update can hide the retry control and imply that the whole action succeeded.

**How to apply:** distinguish saved focused time from confirmed action completion in all finish feedback. Optional recovery advice must not determine whether the confirmed save can be explained.

## Personal Room timers

Each member's 75-minute timer starts when they join the Room, not when they sign
into the site and not when another member starts. Returning during focus or
recovery resumes the same deadline.

**Why:** The user explicitly chose “When they join the Room” for the individual
timer. Asynchronous arrivals must each receive a full focus block.

**How to apply:** Keep the personal countdown separate from the Room's shared
schedule. Store deadlines server-side, preserve camera-off consent and Room
authorization, and align Done/Not done eligibility with the personal deadline.
The existing preview-only short-Sprint setting remains a rehearsal exception.
## Unanswered "How did that go?"
Starting a new Sprint saves any earlier unanswered Sprint as result `skipped` (auto_resolved), never a guessed done/not_done, and Start is never blocked by the card. `skipped` counts toward the day's Sprint count; Circle shows it as "No answer".
**Why:** user asked (Fulton Grace demo, Nov 2026) that Start always works and the answer is never inferred.
**How to apply:** any new reader of sprint_day_sessions.result must handle `skipped`.

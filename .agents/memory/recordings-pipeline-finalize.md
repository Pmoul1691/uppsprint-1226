---
name: Meeting-recording and private-report pipeline invariants
description: Durable rules for one finalizer, verified recipients, 90-day report transcripts, current authorization, and privacy-safe recap/report delivery.
---

# Meeting-recording pipeline — finalize invariants

Pipeline: any signed-in participant records → client mixes room audio → chunked webm/opus
upload (no S3; chunks dodge OpenAI's 25MB/file limit) → per-chunk transcription (OpenAI
`gpt-4o-mini-transcribe`) → Claude meeting summary → Resend recap email to **every signed-in
attendee** (host first; guests excluded). Backend lives in `backend/routes/recordings.py`
(state machine) + `backend/services/transcription.py` +
`backend/services/meeting_summary_generator.py`. The `recordings` Mongo doc holds **transient**
transcript text (`chunk_texts`) only until finalize.

This is the most privacy-sensitive surface in the app. The rules below are the load-bearing
invariants — preserve them on any future edit.

## 1. Never write terminal state yourself — always go through `_maybe_finalize`
Finalization is driven by **multiple** triggers: the stop request, each chunk upload, the
detail-GET, **and** a leader-gated server-side sweeper loop.
**Why:** the no-request failure mode — host closes the tab right after stop while a chunk was
permanently lost — leaves nothing to wake the recording, so it would sit in `processing`
forever and retain transcript text indefinitely. The sweeper (`run_recordings_sweeper_loop`,
registered in `server.py::_start_background_loops`, runs on exactly one worker via the flock
leader) is the recovery driver for that path.
**How to apply:** any code that can leave a recording stopped-but-incomplete must call
`_maybe_finalize(rid)`; it re-validates state, enforces the grace window, reclaims stale
claims, and atomically claims. Do not invent a second terminal-write path.

## 2. Transcript text is transient — `$unset chunk_texts` on EVERY terminal write
Ready, failed, and exception-path writes all `$unset chunk_texts`. Late chunk uploads are
status-guarded (`{"$in":["recording","processing"]}`) so a slow chunk can never re-introduce
transcript text onto a doc that already reached a terminal state.

For an explicitly reportable meeting, the same finalizer may copy the completed transcript into
the private report-transcript store with a fixed 90-day expiry. The expiry sweeper unsets the text
but keeps the durable report history and summaries. Ordinary recap recordings never retain a
transcript after finalization.
**Why:** retention of meeting transcript text is the core privacy risk; bounded, not indefinite.

## 3. Idempotent finalize via a claim token
A finalize claims `finalize_claimed_at = <token>` and all its writes are guarded by that token.
A stale-claim reclaim window lets a crashed/hung finalizer be retried, so retention stays
bounded rather than wedged.

## 4. At-most-once email via `email_claimed` — now a MULTI-recipient batch
The recap is sent only after atomically claiming `email_claimed` once under the active finalize
token. **Accepted tradeoff:** if the process dies after claim+send, the email(s) may be lost, but
the batch is **never** re-sent. Don't "fix" this into at-least-once without a dedup key.
The recap now goes to **every signed-in attendee**, not just the host (both user-confirmed):
- `_resolve_recap_recipients(doc)` builds the list = host (always first, even if absent from the
  captured roster) + `db.users` lookup of the verified attendee `user_id`s → `{email,name}`,
  deduped case-insensitively. Guests have no account so they're excluded by construction.
- Render the summary email **once**, then loop and `send_email` to **each recipient
  individually** (one address per send). **Why:** a shared `To:`/`Cc:` would leak every
  attendee's address to all the others — the privacy regression to never reintroduce.
- `$push` a per-recipient `email_sends` entry; log aggregate counts only (never the recipient
  list). `_public` STRIPS `recipient` from each `email_sends` entry and exposes only
  `recap_recipient_count` + per-send status/timing — no attendee email/user_id ever leaves the API.

## 4b. Recap recipients MUST be LiveKit-verified — fail CLOSED to host-only
The `/stop` body is attacker-controllable and `user_id`s are harvestable (e.g.
`/api/presence/available` exposes them), so client-claimed `participant_user_ids` can NOT be
trusted to decide who gets emailed — that would let a recorder mail the recap to people who were
never in the room.
**How to apply:** at `/stop`, sanitize the claimed ids (≤50, ≤64 chars, skip `guest_`/empty),
then pass them through `_verify_attendee_ids(room_name, ids)` which intersects against LiveKit
`list_participants` (the **authoritative** roster) BEFORE persisting `participant_user_ids`.
Verify at **stop** (room still populated); finalize runs later when the room may be empty. The
helper **fails closed** — returns `[]` on missing SDK/creds/lookup error — so the recap then
goes to the **host only**, never to unverified ids. The host is added unconditionally in
`_resolve_recap_recipients`, so host-only degradation is correct even on the unmount path where
the leaving host may already be gone from the LiveKit roster.

## 4c. One active recording per room = ATOMIC reservation via `active_room_name`
The recap reaching every attendee makes a duplicate concurrent recording dangerous: it would
double-email the whole room. Enforce one active recording per room **atomically**, not with a
find-then-insert (that races).
**How to apply:** docs carry `active_room_name` (= `room_name`) set ONLY while active; a
**unique+sparse** index `active_room_name_1` (created in `server.py::create_db_indexes`) makes
concurrent `/start` inserts for the same room mutually exclusive. `/start` keeps a friendly
`find_one` pre-check (fast path / nice 409) but the real guard is `insert_one` wrapped in
`try/except DuplicateKeyError → 409`. **Critically**, `$unset active_room_name` on EVERY terminal
finalize write (alongside `chunk_texts` — see §2; both share the same 5 terminal writes) so a
finalized session frees the room. Sparse semantics let unlimited finalized docs omit the field,
so the same room can host a new session after finalize. Non-terminal states (`recording`,
`processing`) intentionally KEEP `active_room_name` — that IS the live reservation.

## 4d. Private reports require snapshot AND current authorization
Report authorization has two independent gates: the immutable meeting-time hierarchy snapshot and
the recipient's current active organization/group entitlement. Every archive read, transcript
read, immediate report send, retry, and digest applies their intersection.
**Why:** snapshots prevent a later promotion from exposing old meetings, while the current check
prevents departed, reassigned, or demoted members from retaining access or receiving queued mail.
**How to apply:** never query or send from `authorized_user_ids` alone. Re-resolve current
entitlement and the shared report-email opt-out immediately before disclosure. Individual, group,
and organization packages remain separate records; email each recipient separately using stable
provider idempotency keys and recoverable leases.

Eligible facilitator-led recordings expose an affirmative primary action, “Start & create
reports,” plus a separate “Record recap only” action. Never use a preselected report checkbox.
**Why:** the standard report path should be easy, but 90-day transcript retention and expanded
hierarchy access require report-specific affirmative consent rather than an opt-out.

## 5. Chunk timeout MUST stay below the grace window
`CHUNK_TIMEOUT_SECONDS` (transcription.py, 120s, via `asyncio.wait_for`) < `STOPPED_GRACE_MINUTES`
(recordings.py, 3min/180s). A hung chunk must time out (→ "failed chunk") *before* the
grace-timeout finalize fires. Keep this ordering if either value changes; the sweeper interval
(60s) should also stay ≤ the grace window so recovery is timely.

## 6. Finalize with whatever arrived — surface `partial`
`partial = {missing_chunks, failed_chunks}` is computed at finalize, persisted on ready AND both
exception terminal writes, surfaced in the API and as a yellow banner in the summary email.
Never block finalize waiting for chunks that may never come.

## 7. Minimum-conversation rule = "not transcribed", so it must gate at the CHUNK level
A "must be ≥ N seconds to be transcribed" rule is NOT satisfied by a finalize-only duration
gate: by the time finalize runs, chunks have already been sent to OpenAI. Enforce it where the
OpenAI call actually happens — skip `transcribe_chunk` in the chunk-upload handler — and ALSO
keep the finalize gate (defense in depth: blocks summary/email even if a chunk slipped through).
**Why:** the privacy guarantee is "sub-threshold audio never reaches the transcriber," and there
are paths that bypass the client check (leave-the-room/unmount, malformed clients).
**How to apply:**
- Anchor BOTH the chunk guard and the finalize gate on the SAME measure: start (`created_at`) →
  stop (`stopped_at`). The chunk guard must prefer the frozen stop duration when `stopped_at`
  exists, falling back to live age only while still recording — otherwise a client can `/stop`
  early (locking a <N duration) then delay the final chunk upload until `created_at` age passes
  N and defeat a naive `now - created_at` check.
- Relies on the invariant that first-party rotated chunks never occur before `SEGMENT_TARGET_MS`
  (5min ≫ N), so the only chunk that can arrive below the threshold is the sole/final segment of
  a too-short session — skipping it can't drop a legitimate segment.
- Fail OPEN when duration is unknown (legacy docs / no `stopped_at` on an active recording past
  N wall-clock) so a real session is never silently dropped.
- This is **wall-clock** (start→stop), not speech/VAD time; no VAD exists. A malicious client can
  only get transcription by actually holding a session open ≥ N wall-clock, which satisfies the
  rule. If true speech-duration is ever required, defer transcription until after stop-duration
  validation or add media-duration/VAD — wall-clock can't prove audio length against a bad client.
- Client mirrors the rule for instant UX (discard + DELETE the doc, no upload) but is NEVER the
  enforcement point; the server chunk guard + finalize gate are authoritative.

## Integration / env notes
- Transcription uses the **Replit-managed OpenAI integration** (`python_openai_ai_integrations`)
  at runtime — no API key handled in code. Summary mirrors the existing Claude integration path
  (see `sprint-plans-ai-generation.md` for the dated-model-suffix + integration gotchas).
- Backend API has **no --reload**: restart the workflow after backend edits or the sweeper/route
  changes won't take effect. Verify the sweeper started via the log line
  "Started meeting-recordings recovery sweeper loop" (leader worker only).

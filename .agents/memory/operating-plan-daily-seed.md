---
name: My Plan daily-seed idempotency & recovery
description: Why reserve-before-create alone isn't crash-safe for the My Plan weekday seeder, and the claim/reclaim/idempotent-insert design that is.
---

# My Plan daily-seed idempotency & recovery

The weekday seeder (services/operating_plan_daily.py) writes each user's daily
core action as a Commitment (+ best-effort 07:00 Google Calendar block), driven by
a leader-gated hourly loop AND an on-demand page-load endpoint. Both race against
each other and against restarts, so correctness lives entirely in the
`operating_plan_log` reservation keyed by the unique index (user_id, kind, local_date).

## The trap (cost a code-review FAIL)
Plain reserve-before-create + a `finally` that marks the log "seeded" is NOT
crash-safe. Two failure modes permanently block a day with ZERO commitments:
- a `finally` runs even when the work raised, so it marks "seeded" with empty ids;
- a later duplicate reservation that returns "already" WITHOUT checking status
  treats a crashed/partial slot as done.

**Why:** "reserved" must not be conflated with "succeeded". A reservation only
means *someone started*; only an explicit post-success write means *done*.

## The rule (how to apply, for any similar once-per-day seeder)
1. Status-aware claim, not blind insert. `_claim_slot` returns claimed/done/
   contended: fresh insert wins; an existing **seeded** slot ⇒ done; an existing
   **pending/failed** slot is reclaimed atomically via `find_one_and_update` ONLY
   if `reserved_at < now - STALE_RESERVATION_SECONDS` (else contended — leave a
   fresh in-flight reservation by another worker alone).
   Pre-read the logical slot and give new log rows a deterministic `_id` derived
   from user, plan-kind, and local date. This keeps idempotency intact in isolated
   databases and during startup before the compound index migration completes,
   while the compound index remains the normal query contract.
2. Do the staleness comparison **server-side in the Mongo query**, never in
   Python — Motor returns naive datetimes, the query handles tz-aware `now`.
3. Mark "seeded" only AFTER the work succeeds; on exception mark "failed"
   (reclaimable) and return a dict, don't raise. "seeded" must strictly == success.
4. Make the seeded write itself idempotent so a reclaim+retry can't duplicate:
   partial unique index on commitments (user_id, operating_plan_id, scheduled_date)
   with partialFilterExpression {source:"operating_plan"} (added in
   server.py create_db_indexes); `_seed_commitment` catches DuplicateKeyError and
   returns the existing id. Partial filter keeps it from constraining the user's
   own commitments.
5. Calendar is best-effort, NOT crash-exact-once: a worker that creates the Google
   event then dies before the final log write can produce a second event on
   reclaim (no external idempotency key). Accepted as best-effort. The page-load
   path also skips any 07:00 block whose start is already in the past so it never
   backdates an event; the morning loop (always pre-7:00) owns the real push.

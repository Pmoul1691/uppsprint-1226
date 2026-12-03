---
name: Recurring commitments dedup + open-list semantics
description: Why recurring "Today's Commitments" bred duplicates and the at-most-one-open invariant that must hold across both spawn paths.
---

The Focus page "Today's Commitments" list intentionally shows ALL open (incomplete)
commitments with NO date filter (`todayCommitments = commitments.filter(c => !c.completed)`
in `focus/useFocusState.js`). This is a deliberate user decision — do not date-scope it.

**Consequence / invariant:** because the list has no date gate, any backend path that
mints a recurring instance surfaces it immediately. So recurring spawning MUST enforce
**at most one OPEN instance per series**.

**Two spawn paths (fan-out — keep in lockstep):** both in `server_legacy_routes.py`.
1. `update_commitment` (PUT) — on completion, creates the NEXT-period instance, dated a
   period AHEAD.
2. `populate_recurring_tasks_for_user` (POST populate-recurring, runs on every Focus load)
   — creates the instance for today.

**The bug:** neither guarded against an existing open instance, and because path #1 dates
its copy in the future, path #2's per-day dedup never saw it → a daily commitment bred
dozens of identical copies. Fix: both paths now query an `existing_open` row
(`user_id + title + recurrence`, `completed != true` AND `status != "completed"`) and skip
creation if one exists.

**Why:** consistent with the pre-existing title-based dedup populate already used. Known
limitations (acceptable for this fix, NOT yet done): the key is title+recurrence not a
stable series id (`parent_commitment_id or id`), so two distinct same-title same-recurrence
series would collapse to one; and find-then-insert has a benign race under concurrency
(durable fix = partial unique index / reservation insert).

**Completion persistence:** the live Commitments-tab checkbox
(`CommitmentLedger.toggleComplete` in `AppShell.jsx`) must PUT to `/api/commitments/{id}`;
it used to mutate local state only, so completions reverted on refresh. `CommitmentUpdate`
accepts `completed/status/completed_at`, and `update_commitment` drops None values
(`{k:v ... if v is not None}`) — so on un-complete, `completed_at:null` is dropped; the
endpoint now `$unset`s `completed_at` when `completed is False`.

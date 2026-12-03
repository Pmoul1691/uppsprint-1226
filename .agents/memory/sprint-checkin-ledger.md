---
name: Sprint check-in ledger (accountability reflections)
description: Post-sprint "what did you actually finish?" check-ins — storage model, idempotency, and Results-tab ledger wiring gotchas.
---

# Sprint check-in ledger

Post-sprint accountability check-ins live in their OWN collection `db.sprint_reflections`,
keyed by `user_id + completion_event_id` (unique index), NOT in `db.sprint_logs`.

**Why:** the Focus flow always logs `sprint_number: 1`, so sprint_logs docs collide
per day and cannot key a per-sprint note; `completion_event_id` (minted in
`buildSprintMeta` in useFocusState.js and carried via `sprintMeta` into
BrainHealthPopup) is the only stable per-completion identity. Re-saving the same
event id is an EDIT (upsert), which is what makes popup retries safe.

**How to apply:**
- Backend: `routes/sprint_reflections.py` (optional-routes tuple in server.py; indexes in
  `_create_db_indexes_impl`). POST clamps text 500 / title 200 / minutes 1–180, regex-validates
  `local_date` w/ UTC fallback, soft-caps 40 NEW per day (429; edits at cap allowed), and catches
  DuplicateKeyError on the upsert race (loser becomes an edit).
- Check-ins are PRIVATE by design — never surface them in circle feeds or aggregates without
  an explicit product decision.
- GET whitelists fields per-doc (`_safe_doc`) — do not add `user_id`/`completion_event_id`
  to the response; the list endpoint must skip malformed rows, not 500.
- Frontend ledger = `SprintCheckinsSection` (Results tab, DashboardPage), cached under
  React Query key `['sprint-reflections']` with staleTime 60s and no focus refetch — any
  surface that WRITES a reflection must `queryClient.invalidateQueries({queryKey:['sprint-reflections']})`
  or the ledger shows stale data (popup save does this).

Verification trick that worked: no route deep-links to the Results tab (client state only);
screenshot it via a temp public bridge HTML that sets the auth token, loads `/home` in a
same-origin iframe, clicks `[data-testid="nav-results"]`, then scrollIntoView on the target
section. A zero-sprint member first sees the FirstRunFlow after choosing to start a sprint;
use a member with completed `sprint_logs` for an unobstructed dashboard capture.

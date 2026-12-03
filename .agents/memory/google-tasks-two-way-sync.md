---
name: Google Tasks two-way sync
description: Opt-in automatic two-way sync (commitments <-> Google Tasks); concurrency/data-loss invariants + the one-tap Focus reconnect for tokens that predate the Tasks scope.
---

Opt-in automatic two-way sync between Ultradia commitments and Google Tasks. Engine
lives in `backend/services/google_tasks_sync.py`; endpoints + write-hooks in
`server_legacy_routes.py`; frontend trigger in `FocusPage.jsx`. User-approved shape:
pull = on-app-open + light interval while Focus is open (NO 24/7 poller); deletions
propagate both ways; sync the default list (pickable); first-enable pushes current
open commitments once.

## Hard invariants (each one is a bug that bit us)

- **Two create-push paths must be serialized by an atomic single-doc reservation.**
  The inline fire-and-forget create-push AND the reconcile step-3 backfill can both
  POST a Google task for the same commitment → duplicate orphan task. The reservation
  (`google_push_inflight` = epoch+TTL, claimed via `update_one` filtered on
  unlinked + no-live-reservation) lives INSIDE `push_commitment`'s no-gid branch so
  BOTH callers funnel through ONE mutual-exclusion point. MongoDB single-document
  update atomicity is the lock; loser no-ops. TTL (60s) frees a crashed push.
  **Why:** fire-and-forget widened a pre-existing race into a reliable duplicate.

- **Push hooks must be fire-and-forget, never awaited inline.** `schedule_push_change`
  uses `loop.create_task` + a module-level strong-ref set (asyncio only weak-refs bare
  tasks → mid-flight GC). **Why:** awaiting Google on the commitment write hot-path lets
  Google latency / 429-backoff / timeouts block the user's create/update/delete request.

- **Reconcile per-user lock release must be owner-token-gated, not just TTL.**
  `_claim_lock` writes a uuid owner token; `_release_lock` unsets only on token match.
  **Why:** a worker whose TTL lapsed must not free a newer worker's freshly-claimed lock.

- **List-switch: the reconcile "linked" query MUST be scoped to the active `list_id`.**
  **Why:** otherwise commitments linked to a previously-synced list are judged
  missing/deleted and hard-deleted → data loss when the user changes the synced list.

- **Delete propagation: a marked Google task whose commitment is gone locally must be
  DELETED, never recreated.** Finishes a failed delete-push. **Why:** recreating it
  resurrects commitments the user deleted.

- **Duplicate cleanup (defense in depth):** reconcile step-2 deletes a marked Google
  task whose commitment EXISTS but is linked to a DIFFERENT task id (a dup that slipped
  through). A matching-id or no-google_task_id case is left alone / relinked.

## Other durable facts

- Token store = USER-DOC `google_access_token`/`google_refresh_token` (same store the
  read-only import uses); async `httpx`, NOT blocking `googleapiclient` (stalls loop).
- Link by Google task id ONLY, never by title (title-matching caused the historical
  duplicate-task bug). Relink across sessions via a `SYNC_MARKER` line in task notes.
- Echo/conflict: `google_task_updated` + `google_local_synced_updated` detect which side
  changed since last sync; both-changed = last-writer-wins (commitment `updated_at` vs
  Google `updated`). All sync metadata is rewritten after every push/pull (no echo).
- **Sync direction semantics (2026-08):** per-user direction (bidirectional|push|pull,
  default bidirectional). Deletions flow WITH the direction: push-only means Google can
  never mutate or delete local commitments or import new ones; pull-only means Google is
  the source of truth — remote edits AND deletions apply locally (intentional, UI copy says
  so), local edits are RESTORED from Google (never kept diverged), and ZERO Google writes
  happen (all reconcile-originated Google DELETEs are push-gated, incl. marker branches).
  Google-wins conflicts get a "Merged from Google" note.
  Direction UI exists in TWO places (Ledger sync panel + Preferences) — keep in lockstep.
  Direction behavior is locked by tests/test_google_tasks_sync_direction.py.
- Endpoints: `POST /api/tasks/sync` (reconcile) + `GET/POST /api/tasks/sync-settings`.
  The 410 retired-write gate matches only `/api/tasks/sync-two-way` (exact) +
  `/api/commitments/*/sync-to-google` + writes under the task-lists prefix — so the new
  endpoints do NOT overlap the gate. Gate left untouched.
- `_should_skip`: never sync virtual sprint commitments (`id` starts `sync_`) or rows
  without a title.
- HTTP test harness: `env -u MONGO_URL` (keep JWT_SECRET); smoke at
  `/tmp/smoke_tasks_sync.py` (register→create→update→delete→sync-settings). After edits:
  py-compile + RESTART "Backend API" (uvicorn, NO --reload) before re-verifying.

## Today creation destination

Today quick-add and the empty-list “What's next” input default to Google Tasks
when its connection is available, including on Fulton Grace. A one-task workspace
override must not become the next task's default.

**Why:** The user explicitly asked for new tasks to save to Google Tasks by
default rather than the Fulton Grace workspace.

**How to apply:** Keep a durable local Commitment before attempting Google so
provider failure cannot lose the action. Show the linked Google tag immediately
on success, or the inline “Saved here; Google Tasks unavailable” note on fallback.
Do not treat an explicit create as consent to enable ongoing two-way sync or
overwrite existing direction/access preferences.

## One-tap reconnect — no separate "reauthorize" step
**Hard OAuth constraint:** Google can't silently widen an existing token's scopes.
Accounts created before the Tasks scope was added MUST re-consent exactly once; new
sign-ins already get `.../auth/tasks`. "No reauthorize step" = auto-detect + offer a
one-tap reconnect, NOT avoiding consent.
- Detect in the PULL path only: `_req` already refresh-retries, so a 401/403 reaching
  `_list_google_tasks` is *persistent*. `_is_auth_error` ⇒ reconnect on 401, and on 403
  UNLESS the body is a quota marker (transient) or a project/API-config marker
  (`accessNotConfigured`, not user-fixable). It raises `TasksAuthError`; `_do_reconcile`
  RETURNS `{"status":"needs_reauth"}` (NOT raises) so it survives `POST /api/tasks/sync`'s
  try/except — a raise would collapse to `{"status":"error"}` and hide it. Push stays silent.
- `FocusPage` shows a one-tap "Reconnect Google" banner on `needs_reauth` →
  `/api/auth/google/login?final_destination=<url>` (`prompt=consent` re-issues the scope);
  clears on next `ok`/`disabled`. Classifier pinned by `tests/test_google_tasks_sync_auth.py`.

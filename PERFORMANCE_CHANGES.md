# Ultradia — Performance Optimization Changes

Summary of the Emergent.sh performance optimization task. All changes strictly
preserved user-visible behavior, UI, and API response shapes.

## Phase 1 — Backend (N+1, pooling, bulk upserts)

### Circle detail N+1 eliminated
- **File:** `backend/server_legacy_routes.py` (the live `GET /api/circles/{id}/detail`).
- **Before:** built each member by calling `get_user_profile_with_stats()` — ~7 DB
  queries per member (1 user + 1 sprint count + 2 commitment counts + a 365-row
  sprint-log scan + circle count + last-activity). For a 20-member circle that is
  ~140 queries.
- **After:** added `_batch_member_circle_stats()` + `_legacy_current_streak()`.
  Computes `completion_rate` (1-decimal float) and `current_streak` for ALL
  members in **2 aggregations** (`commitments` `$group`, `sprint_logs` `$group`),
  plus 1 batched `users` fetch. Total ≈ **6 queries regardless of member count**.
- **Behavior:** identical response shape and values — verified live
  (`completion_rate: 88.1` == 96/109, matching the old per-member helper).
- **Root cause of the earlier blocker:** the refactored `routes/circles.py` was
  never registered in `server.py` (wrong prefix, dead code) and had drifted the
  response shape (`is_member`, missing `joined_at`, `status=="completed"`+`int()`).
  Fix was ported into the live legacy route instead of mounting the dead one.

### Connection pooling (already in place, confirmed)
- `backend/six_touch_health_digest.py`: a single module-level `_client`/`_db`
  (was a fresh `AsyncIOMotorClient` per `_get_db()` call → pool churn).
- `backend/digest_scheduler.py`: single module-level client for the scheduler.

### Bulk upsert for recurring tasks (already in place, confirmed)
- `backend/digest_scheduler.py::populate_recurring_tasks_for_user_scheduler`:
  one `bulk_write` of idempotent upserts (`pymongo.UpdateOne`) instead of a
  find_one + insert_one per recurring commitment.

## Phase 2 — Frontend caching (react-query)

- **NEW `frontend/src/lib/queryClient.js`:** shared `QueryClient`
  (`staleTime` 60s, `refetchOnWindowFocus:false`, retry 1) + `authFetch()` helper.
  Wired via `QueryClientProvider` in `frontend/src/index.js`.
- **`frontend/src/App.js`:** after the post-login parallel `Promise.all`, primes
  `queryClient.setQueryData(['profile'])` and `(['commitments'])` so other surfaces
  reuse the single post-login fetch. Circle live-activity poll now skips work when
  `document.hidden`.
- **`frontend/src/components/DashboardPage.jsx`:** data layer moved from a serial
  fetch waterfall + blanket 30s full-refetch + window-focus refetch → parallel
  `useQuery` hooks with right-sized `staleTime`/`refetchInterval`. Derivation logic
  preserved verbatim. `populate-recurring` runs once on mount (was every 30s).
- **`frontend/src/context/SprintProgramContext.jsx`:** status fetch → react-query;
  mutations call `refetchStatus()`.
- **Verified (testing_agent iteration_95):** 0 duplicate refetches on tab switch,
  0 API calls on idle/hidden tab, provider boots clean, 0 bugs.

## Phase 3 — Structural cleanup

- **Per-route lazy `Suspense` / bundle chunking:** already complete from the
  earlier code-split sprint — FocusPage, DashboardPage, CoworkingPage, CalendarPage,
  RelationshipManagementPage, TeamDashboardPage, SprintCalendarView are all
  `React.lazy()` in `App.js` (separate async chunks).
- **FocusPage decomposition:** extracted module-scope pieces into a new
  `frontend/src/components/focus/` submodule — `sprintConstants.js`,
  `SprintRhythmBar.jsx`, `DndPrimitives.jsx`. Pure move, behavior unchanged.
- **Deferred (high regression risk):** deeper splitting of the dense stateful
  render trees (`FocusPage` body, `DashboardPage`, `RelationshipManagementPage`)
  to <600 lines — recommended as small, individually-tested slices.

## Cleanup / DRY

- **`SPRINT_WINDOWS` de-duplicated:** new single source `backend/sprint_windows.py`
  (`SPRINT_WINDOWS` + `SPRINT_LABELS`), imported by `routes/sprint_rooms.py`,
  `routes/coworking.py`, `routes/sprint_syncs.py` (was 3 identical copies).
  Frontend `SprintRoomFocusCard.jsx` now derives its window map from the single
  `focus/sprintConstants.js` `SPRINT_SCHEDULE` source.
- **`LiveCounter` de-duplicated + reused:** extracted to
  `frontend/src/components/LiveCounter.jsx`; used by both the CoworkingPage hero and
  the new `/rooms` hero social-proof counter ("X people sprinting right now").

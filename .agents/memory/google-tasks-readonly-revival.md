---
name: Google Tasks read-only / import-only revival
description: Google Tasks history + live two-way sync; gating model, revival gotchas, and the one-tap "needs_reauth" reconnect for accounts whose token predates the Tasks scope.
---

# Google Tasks — live two-way sync (history: was import-only)

> **Update — two-way sync is now LIVE.** It runs over NEW paths
> `/api/tasks/sync` (reconcile) + `/api/tasks/sync-settings`, plus best-effort
> push hooks on commitment writes. The paths were chosen specifically so they do
> NOT match the method+path 410 gate below. The *old* endpoints stay retired/410:
> `/api/tasks/sync-two-way`, `/api/commitments/*/sync-to-google`, and direct
> `/api/tasks/lists*` writes. On-demand import still exists too.

History: the integration was first revived as on-demand import ONLY. Everything
below about the 410 gate, refresh-token preservation, and read-handler auth
signals still holds for the import + OAuth flow.

## Gating model — middleware, not handler edits
The legacy Google Tasks routes live in the 13k-line `server_legacy_routes.py`
blob that is `exec`'d, so retirement is enforced by an HTTP middleware in
`server.py` that matches by **method + path** (registered *before* CORS so CORS
wraps the 410). It 410s writes (`POST/PUT/PATCH/DELETE` on `/api/tasks/lists*`,
plus `/api/tasks/sync-two-way` and `/api/commitments/*/sync-to-google`) and lets
`GET /api/tasks/lists*` and `POST /api/tasks/import-to-commitments` through.
`request.url.path` excludes query strings; `redirect_slashes=False` means no
trailing-slash bypass.

**Why:** editing the exec'd blob per-handler is fragile; method+path gating is a
single auditable choke point and keeps Mongo data untouched.

## Gotchas (each cost real time)
- **Read handlers swallow the auth signal.** `get_task_lists` / `get_tasks` /
  `import_google_tasks_to_commitments` wrap `get_google_tasks_service()` in a
  broad `except Exception` that re-wraps everything as 500.
  `get_google_tasks_service()` intentionally raises `HTTPException(400)` (not
  connected) and `HTTPException(401)` (refresh failed) — the frontend modal keys
  the "Connect Google" CTA off exactly those codes. You MUST add
  `except HTTPException: raise` *before* the broad catch or the connect/reconnect
  flow silently turns into a 500 error state.
- **Backend API workflow runs uvicorn WITHOUT `--reload`.** `server.py` edits are
  NOT live until you restart the `Backend API` workflow. Symptom when forgotten:
  curl shows *inverted* gating (stale middleware). Always restart, then re-test.
- **Scope breadth ≠ reachable writes.** The OAuth scope is the full
  `.../auth/tasks` (write-capable, already approved on the consent screen so no
  Google re-review), but server-side writes are 410-gated. Don't assume a
  read-only scope.
- **Preserve `google_refresh_token` on re-consent.** In `google_callback`, only
  overwrite it when Google actually returns a new one (`if refresh_token:`);
  Google omits it on subsequent consents, so an unconditional set nulls it.
- **Imported commitments must set `id` explicitly.** Commitments are keyed by
  `id`; if the import doc omits it, the Pydantic `default_factory` mints a fresh
  unstable id each read → refetch/edit breaks and dedup misses. Dedup is by
  `google_task_id` (Google task ids are unique per-list, not globally — fine for
  current single-list import).

## Frontend
`GoogleTasksImportModal.jsx` (steps: loading→connect/select→importing→complete/
error). On 400/401 it redirects to
`/api/auth/google/login?final_destination=<current url>`. AI classification is
**opt-in, off by default** (both the checkbox `useState(false)` and the API
default `use_ai_classification=False`). Entry button on `FocusPage`;
`onImportComplete` calls a shared `refreshCommitments()` (also reused by
`BulkImportModal`). Do NOT touch the dormant `googleTasksConnected` live-sync
plumbing in `useFocusState.js`.

## One-tap reconnect (pre-scope tokens)
Accounts whose token predates the Tasks scope must re-consent exactly once; the
Focus room auto-detects this and offers a one-tap reconnect instead of a separate
"reauthorize" step. Full detail in `google-tasks-two-way-sync.md` (the reconnect is
driven by the two-way reconcile returning `needs_reauth`).

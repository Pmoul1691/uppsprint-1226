---
name: Retiring legacy endpoints
description: How to disable/retire endpoints that live in the exec'd server_legacy_routes.py blob without editing it, plus the OAuth-scope-removal caveat.
---

# Retiring endpoints defined in the legacy exec'd blob

`backend/server_legacy_routes.py` (~13.4k lines) is loaded via `exec(compile(...))`
at `backend/server.py:373`; its routes are registered on `api_router` (prefix
`/api`) and included at `server.py:379`.

## Rule
To retire such an endpoint, gate it with an `@app.middleware("http")` in
`server.py` that returns `JSONResponse(status_code=410, ...)` for the path —
do NOT surgically edit the blob to change handlers.

- Add the middleware **before** `app.add_middleware(CORSMiddleware, ...)`. In
  Starlette the last-added middleware is outermost, so CORS then wraps the 410
  (the short-circuit also harmlessly bypasses SessionMiddleware).
- Match the prefix precisely: `path == PREFIX or path.startswith(PREFIX + "/")`.
  A bare `startswith(PREFIX)` would over-match siblings (e.g. `/api/tasks/lists`
  must NOT catch `/api/tasks/classify`).

**Why:** the legacy file is exec'd as one unit; editing it is hard to review and
risks breaking unrelated routes. A middleware is reviewable, robust, and runs
before routing. The retired routes stay registered (shadowed) — only cosmetic
(still show in OpenAPI docs).

## OAuth scope-removal caveat
Dropping a Google scope (e.g. `.../auth/tasks`) from the signup consent URL only
affects **new** consents. Existing users keep previously-granted scopes in their
stored `google_tokens`/refresh tokens. So to actually disable a feature, retire
its consuming endpoints (410) — do not rely on scope removal alone. Keep scopes
still needed later (e.g. `.../auth/calendar` for a deferred one-way push).

## Also retire the FRONTEND callers
Gating an endpoint to 410 does **not** remove the React code that calls it. A
retired endpoint left with live frontend callers keeps firing failed requests on
every load and can still advertise the dead feature in the UI. Real example: the
Google Tasks retirement left `GET /api/tasks/lists` being called on every Focus/
Commitment-Ledger load (AppShell + useFocusState) plus a "Connect Google Tasks"
CTA that kicked off OAuth for a feature that no longer works.
**How to apply:** after 410-gating, grep the frontend for the path and remove the
fetch effects + any connect/CTA UI. Because the `*Connected` flag can then never
become true, the downstream branches gated on it are inert — safe to leave in
place rather than unpicking deep state threading (lower risk).

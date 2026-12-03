---
name: Legacy routes are authoritative
description: How to tell which API routes are live — server_legacy_routes.py plus the SUBSET of backend/routes/* that server.py actually include_router's; some modular files are dead, some are live.
---

# Legacy routes are authoritative; SOME backend/routes/* files are dead

The bulk of the served API lives in `backend/server_legacy_routes.py`, defined via
`@api_router.<verb>("/...")`. But `backend/routes/*` is **NOT uniformly dead** — many
of those modular routers ARE mounted via explicit `include_router` calls in
`server.py` (~lines 323-362): e.g. `promo`, `posts`, `external_posts`, `community`,
`subscription_cancel`, `teams`, `magic_link`, `analytics`, plus the optional list
(`sprint_rooms`, `sprint_syncs`, `coworking`, `scheduled_rooms`, `presence`,
`onboarding`, `live_rooms`, `student_verification`). Those are LIVE — edit them, not
a legacy duplicate.

A dead modular file can look complete and correct yet serve nothing. A code-bloat
cleanup deleted the unmounted duplicates (auth, admin, calendar, circles, coach,
cognitive, commitments, misc, sprint_program, sprints, subscription, tasks,
google_contacts) plus `routes/__init__.py`'s aggregator — it had re-imported them
all via relative `from .x import` even though none were mounted, an import that a
plain `grep routes.x` misses — and dead `utils/auth.py` + `utils/db_indexes.py`.
So `routes/*` is now mostly live; the one retired-but-not-dead file is
`routes/fub.py` (router unmounted, but `log_sprint_completion_to_fub` is still
called by the legacy blob and `services/fub_service` powers background digests).

**Why:** the codebase was mid-refactor toward `routes/*`; the migration is partial,
so whether a `routes/<x>.py` is live depends entirely on whether `server.py`
`include_router`s it. Don't assume either way.

**How to apply:**
- **Always grep `server.py` for `include_router` / the optional-router list FIRST** to
  learn whether the route lives in a modular file or in `server_legacy_routes.py`.
  Then edit the mounted one. (This nearly misled a session into treating the LIVE
  `routes/promo.py` as dead.)
- For an endpoint that's only in the legacy file, add it in `server_legacy_routes.py`
  as `@api_router.get("/your/path")`.
- Symptom of getting it wrong: the new route returns **404** even though the
  modular file looks right, and other sibling routes work. 404 (not 401/403) on a
  freshly added admin route almost always means it landed in a dead file.
- In the legacy file, auth helpers are module-scope: admin gating is
  `await verify_admin(request)`; general auth is `await get_user_from_request(request)`;
  `db` (motor) and `ADMIN_EMAILS` are module globals. Mirror an existing nearby route.
- Mongo indexes have their own live-path caveat (see db-index-live-path.md): only
  `server.py::create_db_indexes()` runs (`utils/db_indexes.py` has since been deleted).
- Detecting dead `routes/*`: a module is only live if `server.py` `include_router`s it
  (explicitly or via the optional loop). Check that AND relative re-imports in any
  `__init__.py`; for frontend orphans, match the import PATH segment (`ui/<name>`),
  not `\bname\b` — hyphenated names like `form-input` fool word-boundary greps.

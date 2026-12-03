---
name: Dev vs production detection signal
description: How to tell dev from production in this repo when gating dev-only endpoints/behavior.
---

# Detecting production vs development

There is no single env flag that is reliably set everywhere. Use TWO independent
signals and treat EITHER as "this is production":

1. `os.path.isdir(<repo>/frontend/build)` — production is a single-port deploy
   that serves the built React app from `frontend/build`; the deploy build step
   runs `npm run build`, so the dir exists in prod and is absent in dev. This is
   the same signal the static-serving block at the end of `backend/server.py`
   uses. A local production build also disables dev-only features. This is an
   intentional fail-closed result, not evidence that the permission check broke.
2. `os.environ.get("REPLIT_DEPLOYMENT")` — set only in published Replit
   deployments, never in the dev workspace.

**Why:** a dev-only auth-bypass "preview login" must be impossible to reach in
production. One heuristic can flip the wrong way (build dir missing in prod, or
present in dev); requiring neither-signal-present to enable the feature makes it
fail safe. The check must be per-request (not import-time) so a build appearing
later still disables it.

**How to apply:** in any dev-only endpoint, early-return/404 when
`os.path.isdir(_build_dir) or os.environ.get("REPLIT_DEPLOYMENT")`. Caveat: if dev
`MONGO_URL` ever points at the external prod Mongo, a dev-only endpoint still
writes/reads real data — keep dev pointed at the local `mongod`.

**DB-URL choice is DIFFERENT (fixed 2026-08-07):** after the 2026-08-06 incident
(stale `frontend/build` in dev silently pointed the backend at PROD Atlas; test
data had to be hand-deleted), the DB-URL guard in `db.py`/`server.py` now uses
ONLY `REPLIT_DEPLOYMENT` — directory presence no longer selects Atlas. Defense in
depth: the Backend API workflow command pins `MONGO_URL=mongodb://127.0.0.1:27017`,
`frontend/build/` is gitignored, and db.py prints a startup line
`[db] MongoDB target: LOCAL … | host=…` (print, not logging — db.py imports before
basicConfig). The two-signal "either ⇒ prod" rule above still applies to feature
gating (`_is_production()` in sms_reminders / admin_alerts / indexnow) — only the
DB-URL choice was restricted. Verification builds leaving `frontend/build` behind
are now harmless to the DB but still flip feature gates to "prod".

## Testing preview-only features

Exercise unbuilt-preview behavior in an isolated in-process app with a temporary,
absent build path. Verify each real production signal blocks it separately.

**Why:** Running a production build during release verification correctly turns
off preview-only endpoints, including short test Sprints. An HTTP test assuming
an unbuilt workspace can then fail with 404 instead of reaching its permission
check. Weakening the application guard to fix that test would expose the feature.

**How to apply:** Isolate the test's build-path and environment signals, not the
runtime guard. Do not delete or rename the real build output or add a production
override just to make preview tests pass.

---
name: Prod DB no-primary incident + Mongo client resilience
description: Diagnose a slow/erroring published site caused by an Atlas replica set with no primary; what the code can vs can't mitigate.
---

# "Published site is very slow" → suspect the production DB, not the bundle

## Diagnostic signature
- Symptom: published site feels very slow then errors. Static SPA shell still loads fast (~0.3s, `cache-control: no-store`, `server: uvicorn`) — only the **data layer** is down.
- Deployment logs show, repeating: `ReplicaSetNoPrimary` / `No primary available for writes, Timeout: 30s` / `primary marked stale due to electionId/setVersion mismatch`, with members listed as RSSecondary/Unknown.
- Widespread `500`s on DB-backed endpoints (e.g. sprint-rooms/today, circles/focus-presence, coworking/overview) AND `GET /api/oauth/start/google` 500 (login breaks).
- **Don't be fooled when probing liveness:** `/api/health` returns 200 fast (no DB), and auth-required endpoints return `401` fast (auth runs before the DB query). To confirm DB health live, hit an *authenticated* DB-backed read or just read deployment logs.

## Root cause & the REAL fix (Atlas-side, not code)
- The Atlas cluster has no elected primary (stuck/long election, a node down, or a shared/low tier under stress/maintenance). Code cannot fix this.
- Fix in the MongoDB Atlas dashboard: resume/restart the cluster, trigger failover, upgrade off a shared tier if recurring, or contact Atlas support if it won't recover.

## Recovery is two steps: fix the cluster, THEN restart the app
- Atlas dashboard can show a healthy elected PRIMARY (all nodes green) while the live app KEEPS 500ing. The driver logs the recovered primary as `primary marked stale due to electionId/setVersion mismatch`, e.g. new `(electionId, setVersion)=(...0003, 1)` is "stale" vs the cached `(...024b, 149)`.
- **Why:** per SDAM the client only ever raises its cached max (setVersion, electionId), never lowers it. If the cluster's config version RESETS to a low number (1) — which happens when the replica set is rebuilt/restored — the long-lived process rejects the new primary forever until it restarts. A setVersion that went backwards (149→1) is the tell that the cluster was rebuilt, not just failed-over.
- **Fix:** restart/redeploy the published app to clear the in-memory topology. Confirm recovery in deployment logs: a fresh `Waiting for application startup` + `Database indexes created/verified` proves it reconnected (indexes need a writable primary). Then WRITE endpoints returning 200 (POST analytics/landing-hero, POST presence/heartbeat) are the strongest "primary accepted" signal — reads alone can succeed off secondaries under primaryPreferred and mask a still-rejected primary.

## Code mitigation (backend/db.py) — softens the blow, does NOT fix it
- `serverSelectionTimeoutMS=5000`: fail fast instead of hanging on the 30s default (pages error in ~5s instead of freezing). Consider bumping to 10s if Atlas cold starts / brief elections cause false-positive 500s.
- `readPreference=primaryPreferred`: normal reads still hit primary (read-your-writes preserved); during a no-primary event reads fall back to healthy secondaries (may be slightly stale) so read-only pages keep loading.
- **Limitation:** writes still need a primary, so any endpoint that writes before returning (presence, last-seen, analytics/hero events, trial updates) still fails during a no-primary event — just faster. Pure/read-mostly endpoints benefit most.
- Both env-overridable: `MONGO_SERVER_SELECTION_TIMEOUT_MS`, `MONGO_READ_PREFERENCE`. PyMongo **kwargs override URI options**, so a future `readPreference` in the MONGO_URL string will NOT win unless these kwargs/env are removed.
- **Why:** an Atlas primary outage froze the whole published site for 30s/request; availability-first degradation (fast errors + read-only fallback) beats a frozen page.

## DB-aware readiness probe for monitoring (added 2026-06-15)
- `GET /api/health/db` (unauthenticated, in legacy file) probes Mongo: `read_ok` = default-pref `client.admin.command("ping")`; `primary_ok` = the SAME ping forced with `read_preference=ReadPreference.PRIMARY`. Returns **503 when primary_ok is false**, else 200. Each ping wrapped in `asyncio.wait_for(timeout=3)` (< client serverSelectionTimeoutMS=5000) so it fails fast.
- **Why forced PRIMARY (the non-obvious bit):** the client runs `primaryPreferred`, so a plain ping passes against a secondary during a no-primary outage (the exact failure in this incident) and would falsely report healthy. Forcing PRIMARY selection makes the probe fail when there's no writable primary — the condition that actually breaks the site.
- Keep `/api/health` a **liveness** check (no DB) on purpose: making it DB-aware risks the deploy/runtime process check restarting healthy workers during a normal replica-set election. Point external uptime monitoring at `/api/health/db`; keep liveness on `/api/health`.
- On primary-ping failure the probe calls `maybe_alert_db_down()` (server.py) → Sentry `capture_exception`, gated on `SENTRY_DSN` and throttled to once/300s **per worker** (module-level timestamp) so a monitor polling every few seconds can't spam alerts. Per-worker (not global) throttle is fine under `--workers 2`.

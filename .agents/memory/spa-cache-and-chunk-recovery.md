---
name: SPA cache-control + chunk-load recovery (single-port prod serving)
description: How production single-port FastAPI must cache the React build, and why every lazy import is wrapped to survive deploys.
---

In production the React build is served by FastAPI itself (single port) from `frontend/build` via the SPA fallback in `server.py`. This whole block is a no-op in dev (the build dir is absent there).

**Cache-Control contract — keep these in lockstep or deploys break for cached / still-open tabs:**
- `index.html` (SPA shell + the SEO-injected fallback) MUST be `no-cache, no-store, must-revalidate`. It carries the content-hashed chunk filenames; a stale copy points browsers at chunk files the new deploy deleted → 404 → blank page. It is explicitly excluded from the cached file branch so it always hits this fallback.
- `/static/**` (CRA content-hashed JS/CSS) is `public, max-age=31536000, immutable`, set via a `_StaticFiles` subclass overriding `get_response(path, scope)` (the standard Starlette signature). Safe because the hash changes whenever content changes.
- Other root files (favicon/manifest/svg — NOT hashed) get a short `max-age=3600`.

**Why:** the live app showed real post-deploy `404`s on an old `vendor.<hash>.chunk.js`.

**Client-side recovery:** every `React.lazy` in `App.js` is wrapped by `utils/lazyWithRetry.js`. On a ChunkLoadError it does a ONE-TIME `window.location.reload()` to pull the fresh index.html + the chunks that actually exist.
- Loop guard is a sessionStorage TIMESTAMP with a cooldown, NOT a boolean cleared on success. A boolean cleared on success can infinite-loop when a chunk fails even in the fresh build (e.g. an ad-blocker blocking the "sentry" chunk URL — craco names a cacheGroup literally `sentry`).
- The error matcher also checks the `'text/html' is not a valid JavaScript MIME type` message, because the SPA fallback returns index.html (HTML) for a missing-chunk URL.

**How to apply:** add new lazy routes with `lazyWithRetry`, not bare `lazy`.

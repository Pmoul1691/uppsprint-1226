---
name: BaseHTTPMiddleware breaks large static files in prod
description: Why the single-port app must never wrap StaticFiles in BaseHTTPMiddleware; large CRA bundle 500s prod-only.
---

# Don't use BaseHTTPMiddleware on the single-port app that serves the CRA build

**Rule:** Any always-on middleware on `backend/server.py` (which serves the CRA
build via StaticFiles on one port in prod) MUST be a **pure-ASGI middleware
class** (`def __init__(self, app)`, `async def __call__(self, scope, receive,
send)`), never `@app.middleware("http")` / `BaseHTTPMiddleware` — and never
Starlette's stock **`GZipMiddleware`** either. Anything that buffers/re-emits the
response stream breaks file-streaming responses. `GZipMiddleware` has no
path/content exclusion, so you can't keep it "just for JSON" and raising
`minimum_size` is not safe (affected JS/CSS/images/index HTML still exceed it):
remove it and let the deployment edge proxy compress. If app-level compression is
ever truly needed, write a dedicated pure-ASGI compressor that explicitly skips
`StaticFiles` / `FileResponse` / `StreamingResponse` and any multi-chunk body.

**Why:** `BaseHTTPMiddleware` buffers/re-streams the downstream response through
an anyio memory-object stream and re-raises any mid-stream error as a 500.
Behind the production proxy this turned **multi-chunk (large) static responses**
into hard 500s while small, single-chunk files served fine. Concrete outage:
every app route rendered blank because `GET /static/js/main.<hash>.js` (the big
bundle) 500'd, but `/assets/pricing.js` (6KB), `/gold-bloom.svg` (32KB) and the
SPA HTML shell all returned 200. Prod traceback was inside StaticFiles file
streaming (`anyio/_core/_fileio.py read` → `to_thread.run_sync(self._fp.read)`)
propagating through `starlette/middleware/base.py` `collapse_excgroups`. The only
`BaseHTTPMiddleware` was the retired-endpoint gate.

**Not locally reproducible:** the exact prod middleware stack
(Session+GZip+gate+CORS) serving a 3MB synthetic file through the real
`server.py` returns 200 on loopback. The failure only manifests behind the prod
proxy with real multi-chunk streaming. So you CANNOT confirm a fix on localhost —
verify by **redeploy**, then `curl` the large hashed bundle with both
`Accept-Encoding: gzip` and `identity`.

**How to apply:** implement gates as raw ASGI that bypass non-`/api/` paths fast
(only API requests can be gated), send the response via `await response(scope,
receive, send)` for the blocked case, and `await self.app(...)` otherwise. Keep
the `add_middleware` call at the same position so LIFO execution order
(CORS → gate → Session → routes/static) is preserved.

## Recurrence: GZipMiddleware (re-added, removed again)

A later "speed/resilience" change re-introduced `app.add_middleware(GZipMiddleware,
minimum_size=500)`. It caused the *exact same outage class*: every `/static/*`
bundle, every image `FileResponse`, and `/` (the SPA HTML shell — so the
healthcheck 500'd and the whole deployment was marked down) returned 500, while
small `/api/*` JSON kept working. Prod tracebacks ran through
`starlette/middleware/gzip.py` (lines 29/46/130). Redeploying did NOT help (it is
deterministic, not corruption). Fix = delete the middleware + its import again.
Tell: a single corrupt asset 500s ONE file (HEAD 200 / GET 500, siblings fine);
buffering middleware 500s EVERY file-streaming response with an identical gzip/
base traceback. This trap re-appears whenever someone adds response compression
"for speed" — gzip belongs at the edge proxy, not in this app.

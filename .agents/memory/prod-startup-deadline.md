---
name: Prod startup deadline crash-loop
description: Replit's ~30s boot deadline; why blocking work in FastAPI startup events crash-loops prod, the fire-and-forget fix shape, and the cold-start import budget.
---

# Replit ~30s startup deadline → crash-loop

Replit gives a deployed process a hard ~30s window to start serving before it
sends SIGTERM ("Child process died"). If FastAPI `@app.on_event("startup")`
handlers do blocking I/O, that I/O counts against the boot budget and can push
past the deadline → SIGTERM → restart → crash-loop (dev is unaffected because
there is no deadline locally).

**Why it bit us:** router imports + uvicorn bind already take ~23s on the
deployed container. Adding blocking `create_db_indexes` (~5-6s against Atlas,
40+ indexes) + `seed_public_rooms` (~1s Atlas) on top tipped total boot to ~29s.

**How to apply:**
- Startup events that aren't required to *accept* traffic must be fire-and-forget:
  put the real body in an `_impl()` coroutine and have the `@app.on_event("startup")`
  handler do only `asyncio.create_task(_impl())`. The worker then logs
  "Application startup complete" almost immediately and the slow work runs
  concurrently after.
- Only safe when the deferred work is **idempotent** (indexes, upserts/seeds) so
  serving a few requests before it finishes is harmless. Don't defer anything a
  request handler hard-depends on for correctness.
- **Keep a module-level reference** to each `create_task` result — asyncio holds
  only a weak ref and may GC a bare task mid-run. Add a `add_done_callback` that
  logs `task.exception()`, because `create_task` otherwise swallows exceptions.
- Verify by log ordering: "Application startup complete" must appear BEFORE the
  index/seed log lines. Not reproducible locally — confirm via the deployed boot.
- Under `uvicorn --workers N` every worker fires startup events, so all N run the
  deferred work concurrently; fine when idempotent, but prefer leader-gating
  (flock) for anything heavier (the background loops already do this).

---

# Production-only startup coverage

Exercise production-gated startup handlers, not just preview startup and builds.

**Why:** Preview deliberately skips some workers. An unavailable runtime name
in that skipped branch can crash a published revision even when compilation,
browser checks and the ordinary backend suite pass.

**How to apply:** Run the actual handlers through FastAPI's lifespan with the
production detector set both ways and database/provider workers replaced by
in-memory stubs. Verify shutdown too. Never enable real production messaging
against a development database merely to test startup.

---

# Cold-start import budget (added 2026-08-07)

**Target:** `python -X importtime -c "import server"` must stay under ~10 s on
this dev machine (prod runs ~5–7× slower; the floor + workers=1 must clear
Replit's 30s deadline).

**Deployment run command:** `--workers 1` (down from 2). Rationale: each worker
independently re-imports everything; the bg-loop flock already serializes to one
worker; halves the boot import bill with no correctness risk.

**Heavy SDKs must stay lazy — never re-add top-level eager imports of:**

| Package | Deferred in | Lazy loader |
|---|---|---|
| `livekit` | `routes/sprint_rooms.py`, `routes/scheduled_rooms.py`, `routes/live_rooms.py`, `routes/recordings.py` | `_ensure_livekit()` called inside `_check_livekit_configured()` and any direct `_LIVEKIT_AVAILABLE` guard |
| `resend` | `emails/service.py`, `emails/broadcast.py` | `_get_resend()` sets `resend.api_key` on first call |
| `sentry_sdk` | `backend/server.py` | `if SENTRY_DSN: import sentry_sdk …` — only imported in prod where DSN is set |

**Why these matter (self-time on the slow path):**
- `livekit` pulls in `google.protobuf` (~260ms), `aiohttp` (~290ms), `gevent+greenlet` (~740ms), `cryptography` (shared, ~854ms)
- `resend` pulls in `requests` + `charset_normalizer` (~800ms self each)
- `sentry_sdk` pulls in `gevent` chains (~1.1s cumulative when SENTRY_DSN set)

**Pattern for new lazy loaders (livekit example):**
```python
_LIVEKIT_AVAILABLE: Optional[bool] = None  # None = not yet tried
SomeSymbol = None

def _ensure_livekit() -> None:
    global _LIVEKIT_AVAILABLE, SomeSymbol
    if _LIVEKIT_AVAILABLE is not None:
        return
    try:
        from livekit.api import SomeSymbol as _S
        SomeSymbol = _S
        _LIVEKIT_AVAILABLE = True
    except Exception as _e:
        _LIVEKIT_AVAILABLE = False
        logging.getLogger(__name__).warning("LiveKit unavailable: %s", _e)
```

**Round 2 additions (same day):**
- `httpx` top-level import removed from server.py (inline in `refresh_google_token()`
  and google_callback in legacy routes) — it still arrives transitively, but never
  re-add it eagerly.
- `services.task_classifier` (7 names shared with the legacy exec blob) now imports
  in a **synchronous** `@app.on_event("startup")` handler that writes the names into
  `globals()` — server.py's module namespace IS the exec globals, so exec'd routes
  see them at request time. Must stay synchronous (not `create_task`); cost is
  ~113ms cold, negligible.
- `[deployment] build` now ends with `python -m compileall backend/ -q` so the prod
  container ships `.pyc` files and skips re-compiling the ~16k-line legacy file at
  every boot.

**Before/after profile (dev machine, __pycache__ cleared):**
- Before: 12,946ms total
- After round 1: 12,051ms; after round 2: ~3,361ms (variance is real; the floor
  dropped sharply — prod savings are ~5× larger)
- All 7 target packages confirmed absent from `sys.modules` at import time:
  livekit, resend, requests, charset_normalizer, greenlet, gevent, sentry_sdk
- Note: dev profile variance is ±15%; the key signal is the package list, not
  the absolute ms. Prod savings are what matter for the 30s deadline.

**Unavoidable floor (dev ~10-11s, prod ~55-65s before workers=1 halves it):**
fastapi+starlette (~4.8s), motor+pymongo+bson (~2.4s), anyio (~1.6s),
db.py (~0.25s), server.py body + legacy exec + route mounting (~0.9s).

**Regression check:** Compilation alone cannot validate runtime imports.
Keep the isolated lazy-loader and startup lifecycle checks, and smoke an
unauthenticated `GET /api/live-rooms` (401, not 500) when changing a loader.

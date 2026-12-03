---
name: Shared Mongo client + multi-worker background loops
description: How the web process shares one Mongo client/pool and how in-process background loops stay single-instance under uvicorn --workers; plus sandbox testing gotchas.
---

## Shared Mongo client (connection-pool fan-out)
`backend/db.py` owns the single `AsyncIOMotorClient` (bounded `maxPoolSize`, default 25) + `db` for the whole web process. Route/service/helper modules import it (`from db import db`, aliasing to keep local names) instead of constructing their own client.
**Why:** each per-module `AsyncIOMotorClient(...)` defaulted to maxPoolSize 100; ~20 modules each building one meant the web process could open hundreds of Mongo connections under load (Atlas connection exhaustion).
**How to apply:** any NEW backend module that needs Mongo imports from `db.py` — never `AsyncIOMotorClient(...)`. Only `server.py`'s shutdown hook may `client.close()`. Intentionally keep their own client: standalone scheduler processes (`digest_scheduler.py`, `timezone_digest_scheduler.py`), `scripts/`, `tests/`, `debug_calendar.py`, `utils/db_indexes.py` (dead).
The 3 digest helpers (`seed_circle_processor`, `weekly_wins_digest`, `six_touch_health_digest`) return a `_SharedClientHandle` whose `close()` is a no-op, so their callers' `client.close()` never closes the shared client — keep that pattern.

## Multi-worker background loops
Under `uvicorn --workers N` EVERY worker runs FastAPI startup events, so an in-process background loop registered as a bare `@app.on_event("startup")` would run N times (duplicate notifications/writes).
**Rule:** route every always-on loop through `server.py::_start_background_loops`, which is started only on the elected leader via `leader.run_when_leader`. `backend/leader.py` elects one leader with `fcntl.flock` (LOCK_EX|LOCK_NB) on a VM-wide lock file; the kernel releases the lock when the leader process dies, so a standby worker takes over within the ~60s poll interval.
**Why:** the two loops (Substack sync, favorite-room notifications) write to the DB / send email; duplicates would double-send under multiple workers. Prod run cmd uses `--workers 2` (2×25 = 50 conns, safe on any Atlas tier).

## Sandbox testing gotchas (Replit bash tool)
- Can't reliably run `uvicorn --workers` in the bash tool — multiprocessing spawn trips a sandbox syscall error (`run process: run_parent ... path exceeds MAX_PATH`). It sometimes boots, sometimes dies immediately.
- Background processes do NOT persist across separate bash tool invocations. Do any multi-step process test (start → kill → observe) inside ONE bash call.
- `pkill -f "<pattern>"` can match the bash tool's own command line (the pattern appears in argv) and SIGKILL your shell (exit 137). Kill by PID or `pkill -P <parent_pid>` instead; avoid negative-PID group kills (also hit the MAX_PATH error).
- To verify flock election/takeover deterministically, spawn two plain `python -c` workers contending on a temp lock with `leader._POLL_SECONDS` lowered; assert one acquires, the other blocks, then `kill -9` the holder and assert the other acquires.

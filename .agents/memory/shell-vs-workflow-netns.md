---
name: Agent shell can't see workflow sockets; localhost is IPv6
description: Two networking gotchas when probing local dev services (mongod, uvicorn, craco) from the agent bash shell
---

When probing locally-running workflow services (mongod, uvicorn, craco) from the
agent bash shell, two things mislead:

1. **`ss -ltn` (and netstat) show NOTHING for workflow-owned listening sockets.**
   The shell has a different proc/net view than the workflow processes. `ss`
   reported "27017 NOT listening" immediately before a `pymongo` connect AND a
   `curl localhost:8000` both succeeded. **Don't trust `ss`/port-listing to decide
   if a service is up — test connectivity directly** (curl the HTTP port, or do a
   real pymongo connect with a short `serverSelectionTimeoutMS`).

2. **`localhost` resolves to IPv6 `::1` first, but local `mongod` binds
   `127.0.0.1` only** (`--bind_ip 127.0.0.1`). So `mongodb://localhost:27017`
   from the shell gives `Connection refused` while `mongodb://127.0.0.1:27017`
   works. **Use `127.0.0.1` explicitly for pymongo from the shell.** (The backend's
   Motor client tolerates `localhost` fine; this only bites raw shell probes.)

**Why:** Both cost real debugging time chasing a phantom "Mongo is down" when the
real issue was shell visibility / IPv6, not the service.

**How to apply:** To check dev health, `curl -s -o /dev/null -w "%{http_code}"
http://localhost:8000/api/<something-db-backed>` and connect pymongo to
`127.0.0.1`. Only conclude a workflow is actually down from its workflow LOG
(e.g. mongod "shutdown complete" / status FINISHED), not from `ss`.

The shell's `MONGO_URL` can also differ from a workflow command that explicitly
overrides it (for example, the backend workflow may use local Mongo while the
shell secret points at another database). For temporary local capture fixtures,
use the workflow's explicit local URL and clean up any probe written through the
shell setting.

**Why:** A screenshot auth fixture was initially inserted into the shell-selected
database and was invisible to the local backend, while the temporary record also
needed explicit cleanup.

**How to apply:** Treat workflow command environment overrides as authoritative
for that workflow; never infer the target database from the shell environment.

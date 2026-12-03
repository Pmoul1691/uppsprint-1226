---
name: Dev secret refresh staleness
description: Updating a Replit Secret does NOT reach already-running dev processes/workflows here — verify secret-dependent fixes against prod after republish, not in dev.
---

# Dev secret refresh staleness

Rule: In this repl, changing a Replit Secret (e.g. `STRIPE_WEBHOOK_SECRET`) does NOT propagate to already-running dev processes. The agent bash shell keeps the OLD value (env frozen at agent start), and even `restart_workflow` on the affected workflow (e.g. `Backend API`) keeps serving with the OLD secret. Only a fresh **deploy/republish** (brand-new process reading the current secret store) — or a full repl container restart — picks up the new value.

**Why:** Observed directly — after updating the secret, a differential HMAC test against the local backend showed: signing with the OLD (stale-shell) value returned 200, signing with the newly-provided `whsec_` returned 400. Two workflow restarts did not change this. Chasing dev-side 400s wasted several restart cycles.

**Why (refined 2026-07-05):** the whole dev CONTAINER's injected env is frozen at container-creation; `restart_workflow` restarts the *process* but it re-inherits the same frozen container env, so it never reflects a store change. Values only refresh on a container rebuild/republish. (Apparent "changes" across restarts earlier were actually coinciding container rebuilds, not the restarts.)

**How to apply:**
- Don't trust dev-side webhook/signature self-tests to confirm a secret change — they keep using the OLD/frozen secret. `os.environ` in the agent shell and the sandbox are both stale; the JS sandbox doesn't even expose `process.env`.
- **Fingerprint the frozen value without printing it:** read a running workflow process's env — `/proc/<pid>/environ` (NUL-separated) of the uvicorn `Backend API` PID (find via cmdline). Compare `len` and a hash/prefix/suffix against a known-correct value. Useful to DIAGNOSE the stored shape (e.g. it caught the 145/183 concatenated secret), but remember it shows the FROZEN container value, so it will NOT reflect a just-made store change in an already-running container.
- `viewEnvVars({type:"secret", keys:[...]})` reads the live store but returns **existence only** (`true/false`), never the value or its length — good to confirm a delete/add registered, useless for verifying the value.
- You cannot verify a secret's VALUE from any dev process. Confirm the fix AFTER republish: hardcode the known-correct `whsec_` and run the synthetic signed-event test against `https://ultradia.io` (prod) expecting 200 (+ a wrong-secret control expecting 400), or resend a real event from the Stripe Dashboard.
- Practical sequence for a secret fix: (if re-entry keeps concatenating, DELETE the secret first — see `stripe-webhook-signature.md`) → `requestEnvVar`/Secrets-tab add → user submits → **republish** → verify against prod.

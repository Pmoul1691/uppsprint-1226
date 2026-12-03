---
name: Replit env var / secret name collision
description: Deleting a Replit env var that shares a name with a secret MAY also delete the secret — observed BOTH ways, so probe before bulk-deleting; also .replit can't be hand-edited.
---

# Env var ⇄ secret name collision

If a key (e.g. `MONGO_URL`) exists as BOTH an encrypted Secret and a `.replit [userenv]`
env var, the safety of `deleteEnvVars` for that key is INCONSISTENT across observations:

- Once observed: deleting the colliding env var ALSO removed the secret (they appeared
  to share one underlying namespace — "delete the env var, keep the secret" failed).
- 2026-06-13, separate repl: a controlled probe deleting a colliding env var left the
  secret fully intact; `viewEnvVars` showed env vars and secrets as independently managed.

**Why it matters:** if the cascade hits, the secret value is gone and only the user can
re-supply it (agents can't set secret values).

**How to apply:**
- Prefer the safe order: keep a value in only ONE store. When migrating, delete from the
  old store while only one copy exists, then add the other. Adding the secret BEFORE
  deleting the env var creates the collision (the order this repl ended up in).
- If you must delete a colliding env var, PROBE FIRST: delete the single LEAST-critical
  colliding key, immediately re-check with `viewEnvVars` that its secret survived, and
  only then delete the rest. Never bulk-delete on assumption.
- You CANNOT hand-edit `.replit` to remove userenv entries — direct edits/sed are blocked
  ("Direct edits to .replit ... not allowed"). Use `deleteEnvVars` with the right
  `environment` (production / shared / development) instead.
- For a key needed in dev+prod, one global Secret is enough; don't also keep a userenv copy.

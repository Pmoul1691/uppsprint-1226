---
name: .replit [userenv] plaintext secrets — migrated to encrypted Secrets
description: Historical credential exposure and the owner-confirmed rotation that cleared the GitHub push hold.
---

`.replit` is git-tracked (NOT gitignored). It injects env vars via the
`[userenv.production]` / `[userenv.shared]` tables as PLAINTEXT values. Historically
`JWT_SECRET`, `MONGO_URL` (the Atlas connection string, which carries DB credentials),
and `RESEND_API_KEY` lived there in plaintext, so they were committed to the repo and
visible to anyone with repo access or a fork.

**As of 2026-06-13 those three were migrated into the encrypted global Secrets store and
REMOVED from `.replit`.** Only non-sensitive `DB_NAME` (production) and `ADMIN_EMAILS`
(shared) remain as userenv plaintext. `backend/.env` (gitignored; `MONGO_URL=localhost`)
still holds dev values for local runtime. So the working tree is safe to push wrt these
keys.

**Rotation confirmed December 3, 2026:** the owner confirmed replacement of the
Atlas database password, `RESEND_API_KEY` and `JWT_SECRET`, deletion of the old
Resend key, and republishing. The owner accepted the one-time session invalidation
and explicitly authorized lifting the GitHub push hold. Exact secret-value
comparisons were unavailable; do not describe owner confirmation as an independent
comparison. The development Resend key's identity remains unverified.

**How to apply:** normal GitHub pushes are authorized under the delivery rules in
`replit.md`. Do not rewrite or force-push history. Historical credentials remain
recoverable from Git, but are no longer treated as active on the owner's confirmation.

**Why it matters:** removing the values from HEAD does NOT scrub git history — the old
plaintext values remain recoverable from past commits until they are rotated at the
provider. Until rotation, treat the old creds as compromised.

Tie-ins: prod reads these from the global Secret at deploy time (injected); dev forces the
local mongod via the guard in `db.py`/`server.py` (the global Atlas secret is injected in
dev too, so the guard is required). Mind the env/secret name-collision gotcha when touching
these (see replit-env-secret-name-collision.md).

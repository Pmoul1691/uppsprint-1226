---
name: User import / programmatic account provisioning
description: How to pre-create or bulk-import Ultradia user accounts so login adopts them and access isn't accidentally paywalled.
---

# Provisioning users programmatically (import / seed / migrate)

**Login adopts a pre-existing account by EMAIL.** Both the Google flow
(`/auth/session` in routes/auth.py) and the magic-link flow
(`_find_or_create_user` in routes/magic_link.py) look the user up by `email`
and reuse the existing doc. So you can pre-create users keyed by email and they
"adopt" the person on first sign-in — no password required, no duplicate.

**Why:** lets us migrate/bulk-create users without their old passwords. Set
`auth_methods` to include `"magic_link"` so everyone has a guaranteed
passwordless path; `email`-type users have no `password_hash`, so password
login won't work for them, but Google/magic-link will.

**Access gating gotcha (don't ship instantly-paywalled imports):** `/auth/me`
(server_legacy_routes.py) computes `requires_checkout`. 
- `pro` → set `subscription_status="active"` → never gated (no Stripe needed).
- `trial` → must be `subscription_status="trialing"` **and** `trial_expires_at`
  in the FUTURE. If the date is past, /auth/me auto-flips the user to
  `expired` and paywalls them. So imported trial users need a fresh future
  trial date, not their original (expired) one.

**Admin is not a user field.** It's the `ADMIN_EMAILS` env var (comma-sep;
see its default in code). To make an imported user an admin, add their
email there — editing the user doc does nothing.

**How to apply:** reusable importer lives at `backend/scripts/import_legacy_users.py`
(+ `legacy_users.json`). It's idempotent (skips existing emails) and targets
whatever `MONGO_URL`/`DB_NAME` point at, so the same script runs against dev and
production. Imported docs carry `imported_from_legacy: true` for easy
identify/undo (`db.users.deleteMany({imported_from_legacy:true})`).

**Dev vs prod:** the local dev `mongod` is a separate database from the live
deployment. Importing in the workspace only affects dev; production import means
running the script against the production database.

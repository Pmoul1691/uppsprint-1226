---
name: Signup and successful sign-in fan-out
description: Durable rules for side effects that must run across every live account-creation or session-minting branch, plus which paths must remain silent.
---

There is NO single signup chokepoint in this backend — user creation is scattered
across the legacy blob and the modular `routes/*`. Any "fires on every signup"
feature must be added to each LIVE new-user branch or it silently misses users.

Live, externally-initiated new-account branches (add side-effects to all):
- Email + password register (legacy `/auth/register`).
- Google OAuth callback — the *new-user* branch (legacy).
- Guest checkout — account creation after Stripe (legacy `/subscription/complete-registration`).
- Magic link — first login create branch (`routes/magic_link.py` `_find_or_create_user`).
- Team invite — first login create branch (`routes/teams.py` `magic_accept_invite`).

Welcome email: every live branch above sends EXACTLY ONE via the shared idempotent
`emails/welcome_sender.py::maybe_send_welcome_email` (legacy calls it through the
`_maybe_send_welcome_email` wrapper). Google OAuth previously double-sent (old inline
`email_service.send_email` block alongside the shared sender) — the inline block was
removed so the shared sender is the single source on every path.

Dead / skip (do NOT fire signup side-effects here):
- Legacy `/auth/session` (Emergent session flow) — the handler now raises an
  UNCONDITIONAL 401 at the top; its whole new-user create branch (incl. a leftover
  welcome call) is unreachable. It's still mounted via `api_router` but auth-dead.
- Dev bootstrap / demo seeding endpoint (dev-only; gated by `frontend/build` dir OR
  `REPLIT_DEPLOYMENT`).
- `routes/auth.py` — NOT in `server.py`'s `include_router` list, so dead.
- Seed/import/admin-provisioning scripts (not externally-initiated signups).

**Why:** the chokepoints are split across legacy + modular files and some "legacy"
routes are still mounted; classifying live-vs-dead needs the `include_router` view,
not just a grep. The `/auth/session` branch was missed on the first pass of the
admin-signup-alert work and only caught in review.

**How to apply:** grep `users.insert_one` across `backend/`, then for each hit (a)
confirm it's a *create* branch (not an existing-user update), and (b) classify
live-vs-dead via `server.py` `include_router` (legacy blob is exec'd into the
server namespace) and dev-gating. Only genuine new-account creates get the hook.

Successful-authentication side effects have a separate fan-out from signup
side effects. Token refreshes, ordinary authenticated API requests, failed
attempts, and idempotent re-entry paths must remain silent.

**Why:** there is no central session-created event, and account creation is only
one subset of successful authentication. Hooking user lookup or token validation
would generate alerts on normal app traffic.

**How to apply:** whenever a new authentication method is added, invoke the
shared best-effort owner-alert scheduler only after that branch has definitively
authenticated and minted/returned its session. Never await SMS delivery in the
member's response path.

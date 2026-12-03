---
name: Stripe catalog as source of truth
description: Pricing tiers resolve to real Stripe Price objects by lookup_key; manifest + resolver in backend/services/stripe_catalog.py; mode-agnostic, fail-closed.
---

# Stripe pricing = catalog Prices, resolved by lookup_key

Checkout no longer sends inline `price_data`. Both checkout paths resolve a real
Stripe **Price** via a stable `lookup_key` and pass `{"price": price_id, ...}`:
- `/subscription/checkout` (server_legacy_routes.py): `lookup_key = f"{tier}_{billing_period}"` (pro/student).
- `/teams/checkout` (routes/teams.py): `team_monthly` / `team_annual` (volume-tiered Price, `quantity = seat_count`).

The manifest + resolver live in `backend/services/stripe_catalog.py` (`CATALOG`,
`resolve_price_id`, idempotent `sync_catalog`, CLI `python -m services.stripe_catalog sync|dryrun|show`).

**Why:** Inline price_data meant tiers never appeared in the Stripe dashboard and
the hand-made dashboard catalog silently disagreed with what the app charged.

**How to apply / gotchas:**
- `lookup_key` is **mode-scoped**: the same key exists independently in test and
  live. App code is mode-agnostic — it resolves against the configured
  `STRIPE_API_KEY`. The resolver cache key is `"{mode}:{lookup_key}"` so test/live
  never cross-leak.
- `STRIPE_API_KEY`/`STRIPE_WEBHOOK_SECRET` are a SINGLE **global** secret shared by
  BOTH dev and prod (no env-scoping), and `_mode_tag()` derives test-vs-live PURELY
  from the key prefix (`sk_live_`/`rk_live_` ⇒ live). So swapping the global secret
  to a live key flips dev AND prod to live at once — dev can then create REAL charges
  (don't run checkout in the dev workspace). Clean dev=test/prod=live scoping is NOT
  in place: scoping a global secret needs delete+re-add and risks name-collision
  deletion (see replit-env-secret-name-collision) — accepted tradeoff at launch.
- WENT LIVE 2026-06-16: set live `sk_live_` + live `whsec_` (webhook at
  https://ultradia.io/api/webhook/stripe, the 6 handled events). Verify with
  `python -m services.stripe_catalog show` → must say `live mode` and resolve all 6
  lookup_keys. The LIVE catalog already existed (created out-of-band via Stripe MCP),
  so NO `sync` was needed. GOTCHA: pasting a **publishable** key (`pk_…`) shows up as
  `test mode` + Stripe 403 `secret_key_required` — re-request the SECRET key.
- **Fail-closed**: a missing/inactive Price raises `CatalogError` → callers return
  503. There is intentionally NO inline-price fallback. Runtime trusts whatever
  active Price carries the lookup_key (does NOT re-validate amount/interval against
  CATALOG), so a dashboard mis-edit would be trusted until fixed — guard via
  `tests/test_stripe_catalog.py` (drift: CATALOG team tiers must match
  `per_seat_*_cents` in routes/teams.py, and flat amounts must match SUBSCRIPTION_TIERS).
- **Team Price is volume-tiered** (`tiers_mode=volume`): per-seat amount chosen by
  TOTAL seats, applied to every seat — equals the old `per_seat_*_cents * seats`.
  Invoice line shows the generic product name "Ultradia for Teams"; `team_name`
  lives only in session/subscription metadata (accepted tradeoff).
- Tier **granting is metadata-driven**: checkout sets `tier`/`billing_period` in
  session + subscription metadata; the webhook reads `metadata.get("tier")`. The
  price_data→price switch does not affect granting.
- Correct Pro price is **$29/mo, $265/yr** (the dashboard's old $35/$275 were wrong
  and are deactivated). Coaching products are a separate business — leave untouched.
- Stripe product display names, descriptions, metadata, and images can be updated
  through the API, but the platform account's own `settings[branding]` cannot be
  modified through the account API endpoint ("You cannot use this method on your
  own account"). Change the account logo/icon in Stripe Dashboard instead.

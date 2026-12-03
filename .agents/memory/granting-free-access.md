---
name: Granting free access (promos / comps / trials)
description: How to grant a user free paid access so it actually expires; which fields are enforced vs. write-only.
---

# Granting free access that actually expires

To grant a user N days/months of free paid access, set on the user doc:
`subscription_status="trialing"`, `subscription_tier="trial"`,
`trial_expires_at=<ISO datetime now+N>`.

**Why:** `/api/auth/me` (server_legacy_routes.py) is the ONLY enforcement path. It
parses `trial_expires_at` and auto-flips `trialing`/`needs_checkout` → `expired`
(+ `requires_checkout=true`) once that timestamp passes; the frontend then routes
`expired` users to `/pick-plan`. So a grant expressed as a future `trial_expires_at`
on a `trialing` user expires automatically with zero new enforcement code.

**Do NOT** grant by setting `subscription_tier="pro"` + `pro_credit_expires_at`.
`pro_credit_expires_at` is written in a couple of legacy spots but **read nowhere**,
so such a grant never expires (free forever). Grep confirms no readers — that's an
*accidental* footgun, not the way to grant forever.

## Granting PERMANENT Pro on purpose (the deliberate "forever" path)
When you actually WANT free-forever Pro (e.g. a lifetime promo like KICKSTARTER in
`routes/promo.py`), set `subscription_status="active"`, `subscription_tier="pro"`, and
**clear** `trial_expires_at` (set it to `None`).
**Why:** `/auth/me` only flips to "expired" for statuses in {trialing, needs_checkout}
*with a truthy* `trial_expires_at`, and only gates `requires_checkout` for
{expired, canceled, incomplete_expired, unpaid}. So "active"/"pro" with no trial date
is never gated and never expires. The Stripe webhook matches users by
`stripe_customer_id`/`stripe_subscription_id` (both null for a promo-only user), so it
can't touch the grant either — only the user voluntarily completing Stripe checkout
changes it.
**Anti-downgrade rule:** never let a weaker *trial* grant (BETA26) overwrite an
already-`active` user — refuse a trial-kind code when `subscription_status=="active"`,
or a lifetime grantee who re-enters a 6-month code would get silently downgraded.

**How to apply:** any "comp this user", promo code, or manual free-access request
should reuse the trial machinery above. Refuse users who already have a
`stripe_subscription_id` — the Stripe webhook is authoritative for their status and
also writes `trial_expires_at`; flipping a paying user to `trialing` fights renewal.
Make the grant idempotent (don't extend on re-redeem) and atomic via a conditional
Mongo filter (e.g. `{"promo_code_redeemed": {"$ne": CODE}}`).

## Permanent Pro on billing surfaces

Permanent Pro and team-seat access have no personal Stripe customer by design.
Billing surfaces must treat active Pro without a Stripe customer as valid included
access, never as a missing subscription that requires Checkout.

Legacy admin grants may also carry `is_permanent_member` or `is_permanent_pro`.
Those explicit markers are authoritative and must normalize stale expired/trial
status to active access before the paywall decision.

**Why:** Stripe's portal cannot open without a customer id, but that is not evidence
that payment is owed. Conflating the two incorrectly paywalls complimentary members.

**How to apply:** keep `requires_checkout` authoritative for access gating. Billing
endpoints should return an explicit included-Pro state; the UI should show active
access with no charge/card controls. Only genuinely lapsed statuses may turn a
missing Stripe customer into a Checkout redirect.

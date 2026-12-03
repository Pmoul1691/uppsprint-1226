---
name: Stripe customer-facing discount codes (coupons + promotion codes)
description: How discount codes work in this repo + two dahlia API-version traps; plan-scoping is enforced at checkout, NOT via coupon applies_to.
---

# Discount codes = Coupon + PromotionCode, synced from a manifest

Customer-facing discount codes live in a `COUPONS` manifest in
`backend/services/stripe_catalog.py`, synced idempotently by deterministic
`coupon_id` (CLI: `python -m services.stripe_catalog coupons-sync|coupons-dryrun|coupons-show`).
A code = a Stripe **Coupon** (the discount) + a **PromotionCode** (the string a
user types at checkout). JD = $14 off ($1400) usd, `duration=forever`, on monthly
Pro ($29 → $15/mo as long as subscribed).

## Two pinned-API-version (`2026-05-27.dahlia`) traps — both bit us

1. **PromotionCode.create needs the coupon NESTED**: pass
   `promotion={"type": "coupon", "coupon": <coupon_id>}`. A top-level `coupon=<id>`
   param raises `Received unknown parameter: coupon`. (When READING a promo code back,
   the coupon is under `promotion.coupon`, unexpanded = an id string.)
2. **Coupon `applies_to` (product restriction) is SILENTLY IGNORED**: `Coupon.create`
   accepts `applies_to={"products":[...]}` without error but never stores it (verified
   with a real product id). Stripe also OMITS `applies_to` from a coupon that applies
   to everything, so a coupon with no key in `to_dict()` = applies to ALL products.

**Why it matters:** because of trap #2 you cannot rely on a coupon to confine a
discount to one plan.

## Plan-scoping is enforced at CHECKOUT, not on the coupon

`create_checkout_session` (server_legacy_routes.py) sets
`session_params["allow_promotion_codes"]=True` ONLY when `tier=="pro" and
billing_period=="monthly"`. That gate is the AUTHORITATIVE scoping: the promo box
only appears on monthly Pro, and JD is the ONLY active Stripe promotion code, so it
can't reach annual/student/team. **How to apply:** keep JD the only active promo
code, OR if you add more, remember `allow_promotion_codes` accepts ANY active
applicable code on that session — there is no per-code gate.

## Other durable facts

- Stripe coupons are **immutable** — to change a discount, use a NEW `coupon_id`
  (don't try to edit). `sync`/`show` validate the LIVE coupon's amount/currency/
  duration against the manifest and the promo code's active+coupon ref, failing loud
  on drift; `show` reads ACTUAL live state (an earlier bug had it echo the manifest
  and falsely claim a product restriction).
- `PaymentTransaction.amount` records the **list** price (pre-discount); the only
  reader (stripe-health churn agg) hardcodes $29/$2208 by period. Stripe invoices are
  authoritative for what the customer is charged; internal revenue analytics merely
  overstate discounted users. Accepted.
- `duration=forever` + the 7-day trial: new customers get the trial then $15/mo
  forever; returning customers (no trial) get $15/mo immediately.
- DEPLOY ORDERING: coupon + promo are LIVE in Stripe immediately (single global
  key), but the `allow_promotion_codes` checkout change only surfaces the code box
  after a PROD redeploy. Interim risk = code unusable, never misbilling.
- Don't run real checkouts in the dev workspace (global live key = real charges);
  validate via `coupons-show` + a post-deploy live smoke test.

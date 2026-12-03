---
name: Admin alerts (signup + login + paid conversion) & Stripe user linkage
description: How founder-facing admin emails work, which auth events count as logins, the paid-alert claim, Stripe linkage, and the invoice-before-checkout race.
---

# Admin alerts (emails/admin_alerts.py)

Three founder alerts to ADMIN_EMAILS, production-only, fire-and-forget, and never allowed to break the member action:
- **New signup** — wired into every live signup branch (see signup-fanout.md).
- **Successful login** — sent only after an interactive password, Google, magic-link, or team-invite sign-in; never from `/auth/me`, token refresh, sync, or session checks.
- **Paid conversion** — first time real money moves for a user.

**Why:** Login alerts are intended for personal greetings. Triggering them from generic authentication middleware would send repeated emails throughout a member's session, so every new interactive auth branch must opt in explicitly.

**How to apply:** New login methods must call the shared login-alert scheduler only after authentication succeeds. Keep refresh and background-auth endpoints silent. SMS and email delivery are independent so one provider cannot suppress the other.

Login SMS branding follows the public authentication host, not the user's
membership. `oneday.upsprint.io` produces a distinct “OneDay sign-in” alert;
other hosts keep “UpSprint.io sign-in.” Prefer `X-Forwarded-Host` at the edge.

**Why:** One person can use both products, so membership cannot identify which
login experience actually produced the alert.

**How to apply:** Every interactive auth branch with a request object passes the
host-derived experience to the shared SMS scheduler. Do not change the email
alert classification or infer the product from profile flags.

The owner SMS recipient accepts strict E.164 plus common pasted phone formats. Normalize punctuation, a bare 10-digit US number, or an 11-digit US number before validation; still fail closed for anything that cannot be recognized safely.

**Why:** A valid owner number stored with ordinary punctuation caused production login SMS alerts to be skipped before Twilio was called.

**How to apply:** Validate the normalized destination without logging it, then verify a controlled send by fetching Twilio's final message status; `queued` alone does not prove delivery.

## Paid-conversion trigger design

- Hook: Stripe webhook `invoice.payment_succeeded`/`invoice.paid` branch in `server_legacy_routes.py`, gated on `amount_paid > 0` (excludes $0 trial-start invoices) + an **atomic once-per-user claim** (`update_one({user_id, admin_paid_alert_sent: {$ne: True}}, {$set: ...})`, check `modified_count`). Required because Stripe fires BOTH invoice events for one payment and the same branch runs on every monthly renewal.
- **Guest checkout is special**: guests pay BEFORE the account exists, so the invoice webhook can't find them — `complete_guest_registration` fires the paid alert directly and creates the user with `admin_paid_alert_sent: True`.
- Dedupe field lives on the user doc: `admin_paid_alert_sent`. Introducing such a flag normally requires backfilling existing paid users or they all re-alert on next renewal — verified 2026-07-20 that prod had ZERO users with a `stripe_subscription_id` (all 23 "active" users are comps), so no backfill was needed.

## Stripe↔user linkage gotchas

- Guest-checkout users historically got NO `stripe_customer_id`/`stripe_subscription_id` on their user doc → invisible to ALL subscription webhooks (renewal, past_due, cancel). Fixed: registration now copies both IDs from the `payment_transactions` record (the checkout.session.completed webhook writes them there first).
- `payment_transactions.amount` is **dollars (float)**, not cents — convert before mixing with Stripe's cent amounts.
- **Ordering race (still open, shared fragility)**: for no-trial subs, `invoice.payment_succeeded` can arrive before `checkout.session.completed` writes the Stripe IDs onto the user; the lookup misses, the handler 200s (Stripe won't retry) → active-flip, trial-converted email, AND paid alert silently skipped. Affects any feature keyed off that lookup.

**How to apply:** any new "on payment" side-effect goes in the invoice branch behind its own atomic claim flag; any new account-creation path that involves Stripe must copy the Stripe IDs onto the user doc.

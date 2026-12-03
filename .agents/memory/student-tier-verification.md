---
name: Student tier + SheerID verification gating
description: How the discounted student tier, third-party student verification, and students-only room gating fit together; trust model and fail-open decisions.
---

# Student tier + SheerID verification

## Retired pricing offer

Student and teacher pricing is retired for new purchases.

**Why:** the user said students are not the target customer right now.

**How to apply:** do not offer or re-enable discounted student checkout, including through stale clients or old verification links. Retain historical student tier handling, subscription access, and webhook reconciliation. Do not cancel or reprice existing subscribers without a separate instruction: retiring an offer is not authorization to alter their billing.

The verification notes below describe the retained historical infrastructure, not an active pricing offer.

## Where subscription logic actually lives (TRAP)
- The **active** `/api/subscription/checkout` + Stripe webhook handlers are in
  `backend/server_legacy_routes.py`. `backend/routes/subscription.py` is **DEAD /
  not wired** — editing it has zero effect. Always confirm which module is mounted
  before changing checkout/webhook behavior.
- `/api/subscription/tiers` returns tiers **keyed directly by tier_id** (no `{"tiers": …}`
  wrapper). Frontend reads `j[tierId]`.
- **Display name ≠ key:** the discounted tier is shown to users as **"Teachers & Students"** (set via
  `SUBSCRIPTION_TIERS["student"].name`; flows to the tiers API + Stripe checkout product name),
  but its key / stored `subscription_tier` value / test-ids / verification + Study-Hall gating
  all stay **`"student"`**. Rename the *label* only — never the key.
  **Why:** existing subscribers carry `subscription_tier="student"`; renaming the key would
  require a DB migration of every stored value plus every gate that checks `== "student"`.

## Verification is independent of subscription_tier
- A user can be a *verified student* without paying. The gate is the helper
  `is_verified_student(user)` = `student_verified` flag AND a non-expired
  `student_verification.expires_at`.
- **Fails OPEN on a malformed / missing expiry date by design** — if the stored
  date can't be parsed we treat the user as still-verified rather than locking out a
  paying student.
  **Why:** churning a paying student over a date-parsing bug is worse than briefly
  honoring a stale verification; expiry is a soft signal, payment is the hard one.

## SheerID trust model (server-side only)
- Never trust the client's claim of success. On `POST /confirm` the backend fetches
  the verification from SheerID server-side and accepts it **only when
  `currentStep == "success"`** AND (when present) `programId == SHEERID_PROGRAM_ID`.
  **Why:** a SheerID account can host multiple programs (teacher/military/etc.);
  without the programId check any success from the account would unlock student pricing.
- **Anti-replay:** one `verification_id` ↔ one account, enforced by a partial unique
  index on `student_verification.verification_id` PLUS a code-level pre-check.
  The concurrent-write race is caught via `DuplicateKeyError → 409`.
- PII: store only `verification_id` + timestamps; SheerID holds the documents.
- 503-safe: when `SHEERID_ACCESS_TOKEN` / `SHEERID_PROGRAM_ID` are unset, `/status`
  still returns 200 (`configured:false`) and `/confirm` returns 503 **before** auth.

## Webhook must not stomp paid tiers
- `checkout.session.completed`, `invoice.payment_succeeded`, and
  `customer.subscription.updated` must derive the tier from `metadata.tier` and
  **preserve** an existing paid tier (`pro`/`student`/`team`/`coaching`) — the old
  bug hard-coded `subscription_tier="pro"`, which would silently downgrade students.

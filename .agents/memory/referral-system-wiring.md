---
name: Referral system wiring
description: Attribution fan-out across all three signup paths, Google OAuth post-auth approach, link format, reward gate.
---

## Rule
Google OAuth creates the user server-side before the frontend gets control, so a `?ref=` query param **cannot** be read by the OAuth callback handler — the code exists only in the browser's localStorage. The solution is a two-phase approach: `captureReferralCode()` persists `?ref=` to localStorage on page load; after OAuth returns with `is_new_user=1`, `AuthCallback.jsx` fires `POST /api/referral/attribute` (fire-and-forget, idempotent) with the stored code, then clears localStorage.

## Three paths covered
- **Magic link**: `referral_code` stored in the token doc at request time → read at consume time by `_find_or_create_user` in `magic_link.py` → `link_referral()` called. Cross-device safe.
- **Google OAuth**: localStorage ref → `POST /api/referral/attribute` (AuthCallback after `is_new_user=1`) → `link_referral()`.
- **Email/password registration**: `referral_code` in request body → `register_user` calls `link_referral()`.

## Key facts
- Referral link format: `https://ultradia.io/r/{CODE}` — from `referral_service.referral_link(code)`, controlled by `REFERRAL_BASE_URL` env. The old `/api/referral/me` endpoint used `Host` header + `/join/` path (wrong in dev, inconsistent with the `/r/` redirect route). Fixed.
- `referred_by` field on user doc = referrer's `user_id` (NOT the code). The `/api/referral/me` referred_users list queries `db.users.find({"referred_by": current_user_id})`.
- Reward crediting is gated by `REFERRAL_REWARDS_ENABLED` (default false). Attribution (db.referrals writes + referrals_count updates) runs regardless of the gate.
- **Economics LIVE (2026-06-22):** Pete confirmed "10 sign-ups = 1 month free, recurring". Configured via env (shared scope) as `REFERRAL_REWARDS_ENABLED=true`, `REFERRAL_REFERRALS_PER_GRANT=10`, `REFERRAL_MONTHS_PER_GRANT=1` — RECURRING per-grant, NOT a one-time `REFERRAL_MILESTONES` (milestones fire once, wrong for "every 10"). This matches the `/api/referral/me` display math (hardcoded `//10`, `%10`, "free month" singular), so no frontend copy change. Shared env ⇒ dev grants too; prod needs a redeploy to pick it up.
- **Grant mechanism (don't regress):** `_recompute_and_grant` gives timed Pro via the TRIAL machinery (`subscription_status="trialing"` + future `trial_expires_at`), the ONLY enforced-expiry path (`/auth/me` flips expired trial → free/active). It must NOT use `pro_credit_expires_at`+`active`/`pro` — that field is read nowhere, so it grants free-FOREVER (see granting-free-access.md). Guards: never touch a paying Stripe subscriber (`stripe_subscription_id`) or a permanent `tier=="pro"` user — they still bank `pro_credits_months`/`referral_months_granted` for display but their subscription is untouched. Grant is atomic via compare-and-swap on `referral_months_granted` (from-zero CAS must `$or` match 0/None since `{field:0}` misses absent fields).
- `UserProfilePage.jsx` already has the full referral UI (copy button, progress bar, stats grid) — it was pre-built before the backend was wired.
- `link_referral()` in `referral_service.py` is idempotent via unique index on `invitee_id` in `db.referrals`.

**Why:** OAuth state is opaque to the frontend; piping arbitrary data through it requires backend changes to the OAuth handler (fragile). Post-auth POST is the same pattern as promo code redemption and is safe because `link_referral` is idempotent.

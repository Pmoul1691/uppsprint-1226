---
name: Google OAuth post-auth redirect carry
description: Why Google OAuth can't carry a destination PATH server-side, and the localStorage bridge that restores it in AuthCallback; plus the trialing→no-checkout fact that makes anonymous→deep-link land where intended.
---

# Carrying a post-auth destination through Google OAuth

**Constraint:** Google OAuth returns to ONE registered redirect URI, so the backend
callback can only preserve the originating **domain** of `final_destination`
(multi-domain support) — it strips the path/query and always bounces to
`/auth/callback` with a one-use exchange code in the fragment. Magic-link (consume endpoint) by contrast honors the
FULL `final_destination` itself, including a destination-local exchange for other trusted origins. So a `?redirect=/some/path` works for
magic-link and returning-token users out of the box, but is LOST on the Google path.

**The bridge (frontend-only, no backend/auth-contract change):**
- Before leaving for Google, stash the *relative* destination in
  `localStorage('ultradia-post-auth-redirect')` (only when it isn't the default).
  Same-origin localStorage survives the Google round-trip. This mirrors the
  existing promo-code localStorage pattern and the referral post-auth attribution.
- In `AuthCallback`, read-and-clear it and navigate there, but ONLY if it's a safe
  relative path (`/…`, not `//…`) — open-redirect guard.

**Why it's stale-safe without extra cleanup:** the Google start handler runs on
EVERY Google attempt and either sets (has dest) or removes (default) the key, and
the Google handler refreshes that value for each attempt. Email handoffs carry their
validated destination separately and take precedence over the browser's stored value.

**Non-obvious gating fact:** brand-new signups (Google *and* magic-link) are created
`subscription_status="trialing"`, and trialing ⇒ `requires_checkout=False`. So new
anonymous visitors are NOT forced through `/pick-plan` — a preserved deep-link lands
them straight in-app. The checkout gate only catches expired/canceled/past_due.

**How to apply:** any feature that needs an anonymous visitor to land on a specific
in-app destination after signup must use this bridge for the Google path (the
`?redirect=` param alone is silently dropped by Google's callback). Don't assume new
users hit a paywall first — they're on a free trial.

## Linking Google to an existing magic-link account

An existing signed-in account must never enter the ordinary anonymous Google-login
callback without a binding. The client first requests an authenticated, short-lived,
single-use link intent. OAuth state carries that intent's user ID and email; the
callback updates exactly that user only when Google's verified email matches.

**Why:** Looking up the callback user only by the selected Google email can switch the
browser to another UpSprint account or create a duplicate account. An unrestricted
final destination can also expose the newly minted session token through a redirect.

**How to apply:** Existing-account Google connection prompts must use the link-intent
endpoint, never construct the anonymous OAuth URL directly. Consume mismatches without
mutating either account, constrain callback origins to trusted HTTPS hosts, and assess
the two Google token stores independently so a stale copy cannot mask a valid one.

## Scope isolation

Ordinary Google sign-in requests identity scopes only. Calendar, Tasks, and People
permissions belong to explicit feature connection flows and use a `purpose` value to
select only that feature's scopes. Account-link intents also remain identity-only.

**Why:** Requesting Gmail metadata, Contacts, Calendar, and Tasks during every login
can cause Google to block ordinary users at its consent screen when an optional scope
is unverified. Owner or configured test accounts may still succeed, hiding the issue.

**How to apply:** Every new Google-powered feature must add its own explicit purpose
and reconnect entry point. Never expand the default login scope, and never treat
`include_granted_scopes` as permission to request unrelated scopes.

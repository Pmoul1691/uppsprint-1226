---
name: Card-free seven-day trial
description: UpSprint requires a subscription after seven days; OneDay remains free.
---

# Card-free seven-day trial

The owner replaced Free + Pro with a card-free seven-day trial on 2026-10-21 and explicitly reconfirmed subscription-required access on 2026-11-21 when offered a permanent free solo alternative.

- New members try UpSprint for seven days without providing a card.
- Existing unexpired seven-day Pro trials retain access until their recorded expiry. Pro/student trial statuses are not evidence of permanent access.
- After expiry, members must choose a subscription to continue. Do not automatically charge or create a Stripe subscription without their authorization.
- OneDay membership remains complimentary, including code-free enrollment. Preserve its server-authorized entitlement without rewriting personal paid subscriptions, not an arbitrary hostname bypass.
- Do not grant a second Stripe trial to a member who has already used one.
- Preserve paid team seats and authorized complimentary grants. A stale personal trial timestamp must not override a current paid or partner entitlement.
- Any expiry normalization must use compare-and-set so a concurrent billing webhook cannot be overwritten.

**Why:** The owner explicitly requested charging after seven days and selected “No card at signup; require subscription when the trial ends.” OneDay must remain free.

**How to apply:** Keep signup, authentication, billing and offer copy consistent with this policy. Enforce expired access server-side as well as in the UI. Keep billing, cancellation, logout, and account deletion reachable.

Two separate ASGI gates (the Pro entitlement gate and the ended-trial gate) both run on every API request. An account-control exemption must be added to BOTH, or the second gate still returns 402. Turning Google Tasks sync off is exempt only for a strict JSON `false` body, so both gates read the body and replay it.

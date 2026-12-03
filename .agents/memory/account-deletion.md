---
name: Self-serve account deletion
description: Deletion endpoint invariants — purge-manifest fan-out, team billing guard, fail-closed Stripe.
---

`POST /api/account/delete` (routes/account.py, confirm:"DELETE") purges a user across a ~65-collection manifest.

**Fan-out rule (the trap):** whenever a NEW user-keyed collection is added anywhere in the backend, it must ALSO be added to `_purge_manifest` in routes/account.py, or deletion silently leaves PII behind. Filters on absent fields are no-ops, so adding entries is always safe. A first audit already missed google_contacts, sprints, sprint_history, user_cognitive_states, scheduled_rooms (owner_user_id key!) — assume new collections will be missed too.

**Invariants (don't weaken):**
- Team-lead guard 409s on ANY `stripe_subscription_id` on a led team (regardless of status — past_due/unpaid still bill), or on other members. Only empty unbilled led teams are disbanded.
- Personal Stripe cancel is FAIL CLOSED (502 blocks deletion); Google token revoke is best-effort.
- payment_transactions/subscription_history are ANONYMIZED (email→"[deleted]"), never deleted (financial records).
- deletion_log audit stub stores sha256(email) only — never raw PII.
- users doc is deleted LAST so a mid-purge crash leaves a retryable account.

Frontend danger zone lives in NotificationSettings.jsx (type-DELETE input); success clears local+session storage and hard-redirects "/". Integration tests: tests/test_account_deletion.py against the live dev backend (restart Backend API first — no --reload).

## Admin cleanup

Main UpSprint and canonical OneDay admins share the same purge. They may delete any account without positive Stripe payment evidence, regardless of access tier, trial state, complimentary access, recency, or activity.

**Why:** The owner explicitly wants control to remove beta and other non-paying accounts. Access labels and Stripe identifiers are not proof of payment, so they must not block deletion. Actual positive payment evidence must.

**How to apply:** Recheck eligibility on the server immediately before purge. Block self, administrator/privileged OneDay roles, accounts with positive Stripe payment evidence, and team leads with billing or other members. Require byte-for-byte email plus `DELETE`. Admin purge errors must leave the user document for retry.

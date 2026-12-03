---
name: Admin Broadcast tool (irreversible bulk email)
description: Safety/compliance invariants for the admin bulk-email "Broadcast" feature — the non-obvious rules that keep irreversible sends from double-sending or going out non-compliant.
---

# Admin Broadcast tool — irreversible bulk-email invariants

The admin "Broadcast" tab sends bulk email two ways, chosen per send. Because a send
is irreversible, the safety design has a few non-obvious invariants. Re-deriving them
from the code is easy to get subtly wrong, and each one maps to a real bug caught in
review.

## Two mechanisms, different compliance models
- **Registered users** (Mongo `users`) → **transactional** one-message-per-recipient
  via Resend Batch (chunked). Each message is `to=[single address]` — never many
  addresses in one `to`, which would CC/expose recipients to each other.
- **Marketing list** (~14k Resend audience) → **Resend Broadcasts** (create → send).
- **Footer asymmetry:** Resend appends its managed unsubscribe footer to *broadcasts*
  only. Transactional sends get NO managed footer, so registered-user raw-HTML MUST
  have a minimal preferences/unsubscribe footer appended by us (simple mode already
  wraps one). Never rely on the admin to include it — append it unconditionally.

## Irreversible-send invariants
- **Freeze the recipient set at preview, don't recompute at send.** The confirmation
  phrase shows a count; if `/send` re-queries the user list, account changes between
  preview and send make the actual send differ from what was confirmed. Persist the
  normalized recipient list on the draft and send exactly that.
- **Marketing retry must reuse the existing `broadcast_id`.** `Broadcasts.create()`
  succeeds before `Broadcasts.send()` can fail (esp. `quota_blocked`). A naive retry
  re-runs create → a *duplicate* Resend broadcast. Store `broadcast_id` and, on retry,
  skip create and only re-run send.
- **Never re-claim a partially-sent transactional batch.** The atomic claim
  (`find_one_and_update` draft→in_progress) may allow re-claiming marketing
  `quota_blocked`/`send_failed` (safe, reuses broadcast_id), but must NOT re-claim a
  transactional `failed`/`partial` — re-running would re-send to everyone who already
  got it. Terminal for transactional; make a new draft instead.
- **Frontend: lock the send button after ANY send response** (success, partial,
  quota_blocked, or network error), not just success. Re-sending in-app is never the
  safe path — a new send requires regenerating the preview (which mints a fresh draft
  and clears the result). For `quota_blocked`, direct the admin to the Resend
  dashboard (the broadcast already exists there).

**Why:** all four were live bugs at review time; the irreversibility means a single
slip = duplicate or non-compliant mass email to real users.

**How to apply:** any change to the send/preview/claim flow or the Resend call shapes
must preserve these. See also `resend-broadcast-sending.md` for the underlying
Resend Broadcasts/contacts-quota mechanics.

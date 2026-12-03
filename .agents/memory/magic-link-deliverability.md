---
name: Magic-link email deliverability + signup-stall diagnosis
description: How to diagnose "signups stopped" (delivered-but-unopened = spam placement) and the deliverability levers applied to the sign-in email.
---

# Signup-stall diagnosis playbook

"Zero new signups" does NOT mean broken machinery. Verify in this order before touching code:
1. Google OAuth round-trip (works ⇒ auth stack fine).
2. Magic-link request endpoint (200 + `dispatched:true` + Resend message ID in logs).
3. Resend `email_events` for recent sign-in sends: **delivered but never opened/clicked = spam/promotions placement**, not a bug.
4. Traffic itself — the 2026-07 stall was a traffic collapse (693→24/day) + junk FB in-app referrals, with Gmail spam placement compounding it.

**Data gotchas:**
- `db.email_events` rows: `subject` and `received_at` are TOP-LEVEL fields; `created_at` is often None — query/sort on `received_at`.
- `db.magic_email_tokens` has a TTL index (`expires_at`, 15 min) — rows auto-delete, so an empty collection does NOT mean no one requested links.

# Deliverability levers applied (2026-07-20)

Sign-in email (`backend/routes/magic_link.py`):
- **Multipart**: always pass `text_content=` alongside `html_content` — HTML-only is a classic Gmail spam signal. `emails/service.py::send_email` only attaches `text` when provided, so other callers are unaffected.
- **Personal sender**: `from_email="peter@ultradia.io"`, `from_name="Pete (Ultradia)"` (same identity as the welcome email). Generic `notifications@` on an auth email is a Promotions/spam signal.
- DNS auth (SPF/DKIM/DMARC p=none on ultradia.io) was already healthy — don't re-litigate DNS first.

Signup page (`AuthPage.jsx` post-send card): spam/promotions-folder hint + one-shot "Resend the link" button (`resendStatus` idle→sending→sent). Resend swallows errors (anti-enumeration: identical UX either way); backend rate limit 5/15min/email bounds abuse, rate-limited requests still return 200 with `dispatched:false`.

**How to apply:** any new outbound email must send multipart; user-facing auth emails should use the personal sender. If Gmail placement still poor, next lever is monitoring Resend open events by tag (`magic-link`).

# Post-auth destination safety

Magic-link destinations must be either a single-slash relative path or an HTTPS URL on an exact trusted host. Reject script/data schemes, protocol-relative paths, credentials, backslashes, and lookalike domains before writing the session token and redirecting.

**Why:** A permissive destination can execute in the trusted origin immediately after the session JWT is placed in browser storage, turning an open redirect into credential theft.

**How to apply:** Validate every stored final destination at consumption time, fail closed to `/app`, and preserve malicious-scheme and lookalike-host regression tests.

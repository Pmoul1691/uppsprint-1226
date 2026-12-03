---
name: Transactional email send-status contract
description: emails.service.send_email signals failure via return status, not exceptions — reserve-before-send callers must check it.
---

`emails.service.get_email_service().send_email(...)` (Resend-backed) returns
`{"status": "sent" | "disabled" | "error", "messageId": ...}` and DOES NOT raise
on failure — `"disabled"` means no RESEND_API_KEY, `"error"` means the SDK threw
and the exception was swallowed.

**Why:** Any sender that reserves a once-per-period dedupe row BEFORE sending
(the SMS-reminder pattern: insert a unique-indexed row, then send) will
permanently suppress a user if it treats a non-raising call as success. A
transient Resend error or a missing key marks the period "sent" and the unique
index then blocks every retry — the user silently never gets that email again.

**How to apply:** After `send_email`, check `result.get("status") == "sent"`.
On anything else, delete the reservation row (roll back) and return failure so a
later scheduler run retries. A bare `try/except` around `send_email` is NOT
enough because failures don't raise. (The weekly Results email learned this the
hard way in review; weekly_wins / six_touch predate the reserve pattern so they
just log-and-continue with no dedupe row to corrupt.)

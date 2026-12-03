---
name: AI SMS coach replies (Twilio inbound)
description: Free-form inbound texts get one Claude coaching reply — strict ordering after STOP/START/HELP + check-in, dual gate, sid reserve semantics.
---

# AI SMS coach replies

`services/sms_coach.py::maybe_coach_reply`, hooked at the END of
`routes/sms.py::twilio_inbound`.

- **Ordering is a safety property:** coach runs ONLY after STOP/START/HELP and
  `apply_checkin_reply` have declined. Opt-out and structured check-in replies
  must always win over a chatty reply. Also runs behind the existing
  "production requires SMS_WEBHOOK_SECRET" gate for all reply-driven actions.
- **Gates:** dual `_is_production() AND _automated_sending_enabled()`
  (SMS_AUTOMATED_ENABLED — same 10DLC master switch as outbound loops), plus
  user must have `sms_consent: True` and not `sms_opted_out`. Coach is silent
  everywhere until that flag is flipped in prod.
- **At-most-once + retry semantics:** MessageSid is reserved in
  `db.sms_coach_log` (unique sparse index, created in server.py
  create_db_indexes) BEFORE the LLM call; on generation failure the reserve is
  DELETED so a genuine Twilio retry (our response never delivered) can try
  again. Per-user daily cap (SMS_COACH_DAILY_CAP, default 5) counts only
  `status:"sent"` rows and is checked before the LLM call.
- **Untrusted input:** the inbound body is delimited as data in the prompt;
  `sanitize_reply` rejects JSON/fenced output and hard-caps 300 chars. The
  whole path never raises — silence on any failure (webhook must never 500).

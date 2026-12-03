---
name: Weekly automated email = Friday Results (replaced Sunday wins)
description: The single scheduler-driven weekly email is now the Friday 3PM-local Results recap, not the Sunday wins digest.
---

The hourly `digest_scheduler` loop's automated weekly email is the **Friday 3 PM
(user-local) Results dashboard email** (`weekly_results_email.py`), which
REPLACED the Sunday 5 PM weekly-wins recap. Only the SCHEDULER call was swapped.

- Audience = users active THIS WEEK only (`is_active = sprints>0 or tasks>0`);
  quiet weeks are skipped entirely (no empty reports). Standard gate otherwise:
  `notifications.weekly_summary` default-true + skip `is_seed_user` + has email +
  per-user local Friday 15:00.
- Stats deliberately mirror `GET /api/sprints/stats` EXACTLY (UTC trailing-7-day
  window, `date`-string buckets, Mon–Sun daily breakdown). **Why:** the email is
  meant to match the in-app Results dashboard the user sees. Do NOT "fix" it to a
  user-local window — that would make the numbers diverge from the dashboard.
- Idempotency: once-per-`(user_id, kind, local_week)` via a unique index on
  `db.weekly_results_log` (created in `server.create_db_indexes`); reserve the row
  BEFORE sending, then honor the send-status contract (see
  transactional-email-send-status.md) and roll back on non-"sent".
- AI insight (added 2026-07-04): `_build_ai_insight` (services/
  weekly_insight_generator.py) adds one Claude-written paragraph. Fail-open —
  None on any failure just omits the template block. A cheap `find_one` dup
  pre-check runs BEFORE the LLM call so retries/dup weeks don't pay for
  generation; the reserve/rollback dedupe itself is unchanged.
- `weekly_wins_digest.py` is KEPT intact: its admin endpoints
  (`server_legacy_routes` weekly-digest preview / send-test / send-all) still send
  the OLD wins email, so an admin manual "send all" would blast the deprecated
  format. Repoint or deprecate those if it ever matters.

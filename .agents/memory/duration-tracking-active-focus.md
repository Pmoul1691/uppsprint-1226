---
name: Duration tracking = unpaused execution
description: Background execution counts as focus within the Sprint deadline; never infer duration from task timestamps.
---

# Logged duration is unpaused execution, including background work

**Rule:** Sprint duration counts unpaused execution, including work in other tabs
or applications. Cap it at the planned focus duration. Manual pauses and recovery
never count. Never derive duration from a Commitment's `started_at` or a server
record that happens to remain live.

**Why:** The user explicitly changed the foreground-only policy: the timer must
continue when someone navigates away from UpSprint. Working elsewhere is not
evidence of distraction. The earlier risk still matters: old Commitment timestamps
once produced roughly 56 hours of invented focus.

**How to apply:**
- Use the browser's running execution checkpoint and deadline to reconcile
  throttled or suspended tabs. Preserve per-Commitment baselines when switching
  work within one Sprint. Never count the same elapsed interval twice.
- Backend `update_commitment` only stores a client-sent `duration_minutes`,
  defensively clamped to `[1,180]` (180 = UI max custom sprint). No timestamp
  fallback. Tasks completed without a timed sprint carry NO tracked duration.
- All timed completions floor to 1 min even if active seconds ≈ 0 (matches the
  backend clamp). If "0 active = no duration" is ever wanted, that's an API/schema
  decision, not a bug.
- Lurking wall-clock trap: `PUT /sprints/log/{log_id}/complete` still computes
  `now - started_at`, but the UI never calls it (it uses `/sprints/quick-complete`,
  which passes duration). If that endpoint is ever revived, fix it too.
- Display/stats already treat missing duration as falsy (`duration_minutes || 0`),
  so cleared/absent durations simply don't contribute to totals.

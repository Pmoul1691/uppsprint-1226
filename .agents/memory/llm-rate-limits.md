---
name: Per-user LLM rate limits
description: How paid-AI endpoints are cost-guarded; new AI endpoints must opt in.
---

Paid-LLM endpoints are guarded by a per-user fixed-window counter in `db.rate_limits` (atomic `$inc` upsert on user_id+feature+window_start; unique index + TTL registered in server.py's index creator).

**Rules:**
- The limiter **fails OPEN** on Mongo errors — it is a cost guard, not auth. Never make it fail closed.
- Any NEW endpoint that calls a paid model must add its own `check_rate_limit(user_id, feature, max_calls, window_seconds)` call **after auth, before any model work** — there is no global middleware, coverage is opt-in per route. (All legacy AI endpoints were swept and capped 2026-07-26; the invariant is now "every AI endpoint has one", keep it that way.)
- Operating-plans generate is limited only on the AI/generic path (deterministic FAITHFUL_ENGINES kinds are free and must stay unlimited); same pattern for tasks-import (limit only when `use_ai_classification` is on).
- **Fail-soft AI endpoints must swallow the 429**: recovery-coaching catches HTTPException 429 and returns its deterministic fallback with HTTP 200 (its contract is "the popup never breaks"). Don't let a cost guard surface as an error on an endpoint that promises graceful degradation.
- Place the limit AFTER any cache check (cached hits cost nothing and shouldn't burn quota), and clamp caller-supplied fan-out params (e.g. weekly-productivity's `weeks_back` → [1,12]) — the per-hour limiter alone doesn't bound per-request fan-out.
- 429 responses carry `Retry-After`; a DuplicateKeyError on the upsert means the increment did NOT apply, so retry-once does not double-count.

**How to test:** pre-seed a `rate_limits` row at the cap and hit the live endpoint expecting 429 (see tests/test_account_deletion.py's 429 test for the pattern) — no model call is triggered.

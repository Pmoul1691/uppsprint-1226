---
name: Coaching Summaries + feature-flag admin-gate gap
description: The Sprint-Plans-style ENABLED/COHORT/admin gate has a latent admin-access bug; plus the coaching transcript/log privacy contract.
---

# Sprint-Plans-style feature gating: the admin-access gap

Optional, rollout-gated features (sprint_plans, coaching_summaries) gate access with a shared
pattern: `_enabled_for(user)` returns True if `user.get("is_admin")`, else requires
`<FEATURE>_ENABLED` truthy and (if `<FEATURE>_COHORT` set) the email in the cohort. Out-of-cohort
requests get **404 (not 403)** so the feature stays invisible; object authorization is enforced
separately by `coach_user_id`/owner filters on every endpoint.

**The gap:** admin status in this app is driven by the `ADMIN_EMAILS` env, **not** a stored
`is_admin` user field (seeded admins like the primary account have NO stored field). But
`sprint_plans.py::_get_user` only reads the raw user doc — it never resolves `ADMIN_EMAILS` — so
`_enabled_for`'s `user.get("is_admin")` branch is effectively **dead** for env-based admins. With
no flag/cohort set, even admins silently get 404 and never see the feature.

**Fix applied in coaching_summaries.py:** `_get_user` sets
`user["is_admin"] = stored OR email in ADMIN_EMAILS` so the documented "admins always have access"
actually works without flipping a global flag (which would expose an unfinished feature to all
users) or duplicating admin emails into a cohort.

**Why:** any new feature cloning the sprint_plans gate ships a non-functional admin gate unless it
resolves admin from `ADMIN_EMAILS`. `sprint_plans.py` still has this latent gap — fix it there too
if/when admin pre-rollout access matters.

**How to apply:** when cloning this gate, resolve `is_admin` from `ADMIN_EMAILS` in `_get_user`
(or extract a shared resolver). To enable for real (non-admin) users, set `<FEATURE>_ENABLED=1`
(+ optional `<FEATURE>_COHORT` of emails); both are unset by default in dev.

# Coaching transcript/log privacy contract

The raw session transcript is used ONLY for the single Claude call and is **never persisted**
(stored doc excludes it; events store counts/metadata only). The model OUTPUT is transcript-derived
and can contain client quotes, so **do not log raw model output or upstream provider error
messages** on failure paths — log exception *type* + response length only, and return generic
user-facing error strings. Treat this as part of the never-store-the-transcript promise.

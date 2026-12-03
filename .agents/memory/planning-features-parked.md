---
name: Planning features launch state (were parked, now LAUNCHED)
description: Sprint Plans and My Plan were parked, then launched; member access now defaults on in code while explicit disable/cohort controls remain available.
---

# Planning features — LAUNCHED 2026-07-04

**Current state:** Sprint Plans and My Plan are launched for members. The
frontend launch guard is on, and both backend feature gates default to enabled
when their environment values are absent. An explicit false value remains an
emergency off switch; an explicit cohort remains a rollout restriction.
Coaching Summaries was later retired and is not part of the planning surface.

**Why:** A launched member feature must not silently disappear because a
deployment environment value is missing or stale.

**How to apply:** Preserve default-on behavior for Sprint Plans and My Plan.
Use explicit false/cohort values only for intentional rollback or restricted
rollout, and keep normal-member config plus shared Plans-navigation tests.

# Original parking (2026-06-14 → 2026-07-04)

The owner deliberately narrowed the in-app product to four tabs — **Focus ·
Commitments · Sprint Rooms · Results** — to keep Ultradia "THE product to come
focus and execute," not a do-everything planner. The original parked set was
**My Plan / Operating Plans**, **Sprint Plans**, and **Coaching Summaries**.

**Why:** conscious anti-feature-creep decision (2026-06-14). Nothing was deleted
— "put it all in the background and we can launch later."

**How it's parked:** a single frontend flag `PLANNING_FEATURES_LAUNCHED` (in
`AppShell.jsx`, module scope above `Dashboard`). Its three per-feature `useEffect`
config fetches early-return when the flag is false, so `*Enabled` stay false and
the Header `mainTabs` never inserts those tabs. Flip the flag to `true` to restore
the original per-feature flag + cohort gating exactly as before.

**Why the frontend flag (not just env flags):** each feature's server `/config`
uses an ENABLED env flag + COHORT allowlist, **but admins always pass the gate**
(`_enabled_for` returns true for admins). The owner account is an admin, so env
flags alone would NOT hide the tabs from them. The frontend flag hides them for
everyone including admins.

**Re-launch gotcha (resolved):** Sprint Plans and My Plan now share the same
default-on, explicit-disable/cohort semantics. Coaching Summaries is retired;
stale `/coaching` links redirect to Focus instead of reviving the old feature.

**Reachability:** these tabs are reachable ONLY via the Header nav (driven by the
booleans). No `setActiveTab("My Plan"|"Sprint Plans"|"Coaching Summaries")` exists
anywhere else; the welcome modal's "Set Up My Plan" button routes to the unrelated
`"8-Hour Plan"` tab. So gating the booleans fully removes access.

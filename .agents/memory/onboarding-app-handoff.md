---
name: Onboarding → app handoff (autostart first sprint)
description: Why an onboarding action that must run code on the Focus page needs a hard nav + a timestamped localStorage flag, not an SPA navigate.
---

# Onboarding → app handoff (e.g. one-tap "start my first sprint")

When an onboarding action needs to trigger behavior on a *mounted* app page
(Focus), you cannot rely on a mount-once effect firing after the user clicks.

**Why:** the first-run action needs to start behavior on the mounted FocusPage.
An SPA tab switch does not remount an already-mounted route element, so a
mount-once effect keyed on the click will not re-run.

**How to apply:**
- Write the intent to `localStorage`, then switch to the Focus tab. If a full
  page load is needed for a newly mounted FocusPage to consume it, use
  `window.location.assign('/app')`.
- Any onboarding→app localStorage handoff flag MUST carry a `ts` and be honored
  only if fresh (10 minutes). A lingering flag otherwise silently re-fires on a later
  mount (tab switch, refresh, next-day visit). Consume/remove the flag even when
  stale so it can't resurrect.
- Consume the intent only in the delayed callback, with a ref guard. Consuming
  during effect setup lets Strict Mode cleanup cancel the only start.

Named first actions are saved Commitments, not merely timer labels. Resolve an
open match or save through the existing daily allowance before automatic start.
On save failure, offer retry and an explicit unsaved personal timer choice.

**Why:** Naming a first Commitment implies it remains available after the Sprint,
but Free creation limits must not restrict personal timer use.

**How to apply:** Keep save retries tied to the same operation key. Never silently
substitute an unsaved timer label for a promised saved Commitment. Finishing the
Sprint does not mark its Commitment done.

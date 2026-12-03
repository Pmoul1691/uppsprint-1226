---
name: First-run flow (activation)
description: Durable gotchas for the modal-free new-user onboarding — gate data source, autostart handoff, celebration honesty.
---

# First-run flow (new users, 0 completed sprints)

Role-picker and other blocking onboarding modals are retired; the first-run experience is an inline flow gated on the dashboard for users with zero completed sprints. The user subsequently requested a skippable daily Sprint-planning popup for all members; that explicit exception is described in sprint-backbone.md. Durable rules:

- **team_id must come from the PROFILE fetch**, not `/api/auth/me` — the auth response does not serialize team_id, so gating on `user.team_id` silently treats team seats as solo users.
- Handoff into a running sprint uses the timestamped localStorage autostart intent (10-minute freshness), plus a sessionStorage "already launched" flag so users aren't re-trapped mid-sprint. Consume a fresh intent only when its delayed start callback runs: React Strict Mode cancels the first effect pass, so consuming during effect setup drops the sole start.
- First-sprint celebration fires **only after the completion write succeeds** — the celebration certifies the persisted milestone, never optimistic UI. Celebrations must never block.
- **No-untitled-sprints guardrail:** starting requires a named first commitment; the named title overrides unnamed task objects, and imported tasks get a descriptive fallback title instead of "(untitled)".

## Role-aware first-login walkthrough

First-login guidance should teach actual use, not present a feature slideshow. Members follow Start a Sprint → choose a Commitment → solo or Room → focus, recovery, and record. Coaches and leaders need a group-workspace introduction, not instructions to share their personal Commitments.

**Why:** The user approved a skippable, replayable walkthrough to address product confusion, after finding that the coach experience looked like ordinary member participation.

**How to apply:** Extend the existing first-run flow rather than stacking another onboarding layer. Keep guidance inline and nonblocking, stop it during active focus or Room video, and remember dismissal or completion at the account level across devices. Do not imply Common Commitments exists until it is built.

## Interpreting activation evidence

Report recorded Sprint starts separately from saved Commitments and completed Sprints. Missing best-effort tracking is not proof that a member never tried. An old “live” lifecycle record is not proof of current focus, and lack of a fresh login is not proof that someone never returned with an existing session.

**Why:** Activation audits can otherwise mislabel attempted work as inactivity or stale sessions as ongoing work.

**How to apply:** Describe what the records establish and what remains unknown. Do not infer the reason someone stopped, or present independent milestones as a mandatory sequence.

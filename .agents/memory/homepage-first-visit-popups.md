---
name: Homepage first-visit popups
description: Request-only anonymous focus quiz, invitation safety, and public SSG verification.
---

The public focus quiz is request-only on every host where its entry exists.
Keep its explicit accessible link, anonymous focus score, estimated chronotype
and ideal-day map.
Do not revive the retired Honest Question or automatic intro-video popups.

**Why:** the owner's December 1, 2026 accessibility brief explicitly withdrew
earlier permission to open the UpSprint homepage quiz automatically.
**How to apply:** no first-visit timer, scroll trigger or signup prerequisite.
Keep the quiz dismissible and reopenable. Preserve OneDay invitations, codes,
branding and free access. The quiz is not enrollment and never grants membership.
Do not stack it with pricing dialogs or authenticated onboarding.

First-visit dialogs must remain closed during server rendering. Access browser
APIs only after mounting or from browser-only handlers.

**Why:** the homepage runs in both CRA and a prerendered public SSG island.
**How to apply:** verify the public build as well as the development homepage.
Their top-level providers differ, so one tree's storage behavior does not establish
the other's. A legacy app-provider storage failure must not be mistaken for a
failure in the anonymous public quiz.

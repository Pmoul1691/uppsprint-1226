---
name: Popup / attention discipline
description: Which auto-appearing popups are allowed and the rule against stacking them, for a focus-tool brand.
---

Every popup must have a visible top-right close, skip, or minimize control so the person can dismiss it.

**Why:** The user explicitly required this for every popup on the site.

**How to apply:** Reuse the popup's safe cancel or dismiss handler. Closing an optional prompt must not submit its form, grant consent, or stop a running Sprint. Closing a Room's leave confirmation keeps the member in the Room.

Ultradia deliberately minimizes auto-appearing popups because the brand (intentional productivity, ultradian focus) is about respecting attention. The test for any auto-popup: does it interrupt work, or appear at a natural boundary as a payoff?

Rules to stay consistent with:
- **Daily Sprint planning is an explicit exception.** The user requested a
  skippable 1–4 Sprint popup for all members, followed by a Room choice. Show it
  at daily entry, never over an active Sprint, Room video or another prompt.
  Closing it must not save or start anything. See sprint-backbone.md.
- **No exit-intent popup.** ExitIntentPopup was removed (component file deleted, lazy import + site-wide `!user` render pulled from App.js). An attention-grab on the way out is off-brand, and it stacked on the landing page's HonestQuestionPopup. Don't reintroduce exit-intent-style interrupts.
- **No year-countdown popup or countdown launcher.** The user called the days-left-in-the-year popup “just noise” and requested its deletion.

**Why:** The user wants fewer distractions, not another prompt about time running out.
**How to apply:** Do not restore daily year-countdown interruptions or a Progress action that reopens them.
- **Never stack auto-appearing interruptions on a brand-new user.** The first-run
  experience is an inline one-screen flow that hands off directly to Focus; it
  should not be paired with another automatic modal.

**Why:** user explicitly wants fewer distractions; product ethos = honesty + respecting attention.
**How to apply:** before adding any new auto-triggered popup/modal, confirm it
won't co-fire with the first-run flow and isn't an exit-intent-style
interrupt. On-brand auto-popups that were intentionally KEPT:
BrainHealthPopup (post-sprint payoff) and SprintRecapModal (team boundary).
Click-triggered feature modals are not
distractions and are fine.

- **Public focus quiz:** request-only. Keep its explicit entry, anonymous
  self-reported score and estimated chronotype, without a signup gate.

**Why:** the owner's December 1, 2026 instruction supersedes earlier auto-open
permission.
**How to apply:** keep it separate from authenticated first-run flows and never
open it automatically. See homepage-first-visit-popups.md for the scope.

- **Quick Launch modal:** historical approval for a once-per-session, dismissible launcher does not override the later Sprint-first simplification. Do not restore it as another automatic entry step.

- **UpSprint Feature Guide:** an explicit exception approved for the authenticated
  home. It appears only while the member's account-level completion flag is
  false, and completing either action persists dismissal across devices. It
  introduces Commitments, Sprints, Community, and Progress before the member
  chooses the inline first-Sprint flow; it must not appear over that flow or be
  reset per session/device.

**Why:** the guide is meant to explain the product once, not become a recurring
login interruption.

**How to apply:** keep its visibility server-authoritative and completion
idempotent. Any future automatic guide must wait until this guide is no longer
visible.

- **First-login daily-price research question:** an explicit user-requested
  exception to the usual no-new-user-modal rule. It asks willingness to pay,
  not consent to buy; no answer may trigger checkout or change billing.
  Skip/decline is a durable answer, not a reason to ask again later.

**Why:** the user specifically asked for a popup at first login, while the
existing attention rules still prohibit interrupting active focus or stacking
automatic dialogs.
**How to apply:** keep it confined to a new member's first usable app visit,
defer it around active Sprints and other dialogs, and do not interpret "yes" as
purchase authorization.

- **Price-question reporting:** use the saved, account-backed answer as the
  source of truth for aggregate reporting, not optional client analytics.
  Keep the owner view aggregate rather than exposing individual members.

**Why:** browser analytics can be disabled or blocked, while a one-time answer
must remain countable across devices and later sessions.
**How to apply:** future research reports should count durable answers, and
exclude payment actions or assumptions from a "yes" response.

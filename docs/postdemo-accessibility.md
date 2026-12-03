# Post-demo accessibility pass

Restore point: `a11y-before`. No publishing or external Git push.

## Changes

- Existing modal pop-ups share a named Radix dialog with modal semantics,
  keyboard focus containment, Escape dismissal and focus return. Backdrop and
  content stay together, preserving each host's colors and the dark Room scope.
- Add Commitment retains its existing animated layout. Its nested dropdowns
  work without dismissing the whole dialog. Escape closes the dropdown first.
- Settings sheets return focus to the Account control when the original menu
  item no longer exists. Late focus restoration does not dismiss a new popup.
- The header account/navigation panel remains a nonmodal navigation region,
  with Escape, a close button and backdrop dismissal. It is not mislabeled as
  a modal dialog.
- Existing custom keyboard traps remain where appropriate. Full-screen LiveKit
  Rooms remain stages, not modal dialogs. Confirmation and chooser overlays
  were updated without changing media ownership.
- Today duration choices, filters, repeat controls and checkbox labels, Plan
  controls, mobile navigation and icon-only actions have accessible names and
  44px hit areas where updated. No Today layout redesign was introduced.
- Raised the older partner scope's muted text and error contrast. Fixed
  Tailwind accent wash opacity variants using RGB channels, preserving the
  established wash/ink pairing and each host's action colors.
- The public focus quiz never opens automatically. Its explicit link, answers,
  focus score, chronotype and ideal-day results remain available.

## Dialog inventory

Updated active families include:

- Today cleanup, shortcuts, focus warnings, Add Commitment and settings sheets.
- People, imports, notes, member-message reporting/block management and sharing.
- Calendar/import settings, voice capture and Commitment editing.
- Circles, community guides, onboarding, assessments, Sprint enrollment and
  recaps, weekly sessions, Method explanations and the public Room preview.
- Progress report detail/branding and recording consent/summary.
- Admin user detail, screenshot and coaching panels, seat expansion and partner
  member progress. Existing destructive, busy and access guards remain.
- Room preflight, invitations, Commitment editing and Leave/End confirmation.

Already accessible custom dialogs were retained, including the focus quiz,
BrainHealthPopup, ExperiencesPage and FocusPriceInterestPrompt. Menus, drawers,
CalendarSelector, CirclePresence, RoomControlPopover and RoomChatRosterRail were
not indiscriminately changed into modal dialogs. The first-Sprint celebration
remains nonblocking.

CalendarAnalysis, CalendarGuide, TimezoneSelector and SmartScheduleModal had no
current production render callsites in the inventory. The unopened legacy
Stage1Today daily-entry surface retains its existing custom trap.

## Verification and scope

Final counts and outcomes are recorded in `replit.md`. Evidence is under
`generated-artifacts/a11y-*` and `generated-artifacts/a11y/`.

Passed: 852 frontend tests, 2,745 backend tests (161 skipped), both production
builds, 26 release/recovery/public checks, 16 accessibility browser cases,
eight cross-tab timer checks, 96 marketing browser checks and two local
four-account media cases.

The built-app checks cover UpSprint and Fulton Grace at 1280px and 390px in
light and dark mode: dialog names, Tab/Shift+Tab, nested dropdowns, Escape,
focus return, visible control contrast, touch targets and overflow. Public
checks cover all four hosts and request-only quiz entry. Existing release,
cross-tab timer, marketing and local synthetic-media checks are also run.

A source-structure comparison found all 209 existing request calls unchanged
across 68 changed UI source files. There are no backend application, route,
timer, authentication, billing, access or data-model changes in this pass.
The backend vocabulary assertion was updated to check the shared dialog's
`title="Progress report"` rather than its former inline ARIA attribute.

This is not a full WCAG certification or a screen-reader audit. Every migrated
dialog has not been individually exercised through its complete business
workflow. Browser account/API fixtures are local; they do not prove real Google
login or production behavior. Media checks use synthetic cameras/microphones
and a disposable local SFU, not physical phones or the hosted network.

The initial 42-case browser batch passed 40 cases. Its two new Fulton Grace
public cases used an incorrect community fixture, selecting a different valid
entry template. Supplying the real brokerage shape made both cases pass.
All 42 distinct cases therefore passed across the final runs, without changing
the homepage or relaxing its expected headline.

The separate Today redesign stays held. Outreach remains unimplemented pending
the missing contact/scheduling rules. Existing notes were not migrated.

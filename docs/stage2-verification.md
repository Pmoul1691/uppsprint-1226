# UpSprint Stage 2 verification

## Status

Nothing was published. The existing RG Group and Sober Productivity Group
membership and Commitment-sharing rules were not changed. Pricing and the
money-back guarantee were not changed.

The requested entry-path fixes, shared-Room regression coverage, and
preview rehearsal setting are implemented. The November 22 release cleanup
subsequently passed all 2,334 executed backend checks and all 465 frontend unit
tests. The 143 skipped backend checks are not passes. See
`docs/release-verification.md` for current results and verification limits.
The detailed failures further down this document describe the earlier run,
not the current backend or frontend unit result.

## Application fixes

| Problem | Application change |
| --- | --- |
| Idle members had no obvious Room entry controls | The entry panel no longer requires an already active Sprint or Room. |
| Daily setup and an empty Circle pushed Room controls down the page | The empty Circle is hidden on Today until relevant; Room actions sit before daily setup. Existing Circle boards still appear first. |
| Two unrelated navigation destinations were both called Rooms | The organization directory has the distinct label “Your organization's Rooms.” |
| Explicit Join, Create, and solo choices silently returned to an intention field | They now open the chosen path in the shared chooser. |
| Starting from the Commitment list only focused an input | It now opens the chooser with the selected Commitment. Add opens the actual Add form. |
| The solo chooser could start without a daily session | It now creates a server-owned daily Sprint before starting the timer, preserving the chosen organization scope and a retry identity. Failed saves do not start a local-only timer. |
| Tapping Done made a member's Room board disappear | Room-specific session restore keeps the finished session visible through the Room window. |
| Results replaced intention lines | The Room board displays the intention and Done/Not done together. |
| First-Done matching depended on a nonexistent Circle roster | The prompt uses the server's first_done flag. The real API returns no roster before matching. |

Room ritual polling now refreshes every five seconds. Existing access checks
still run before returning Room participants or restoring sessions.

## Regression coverage and publish protection

The configured publishing build runs `npm run test:stage2` before production
builds. This is configuration only, not a publish.

The twelve selected browser checks cover:

1. RG workday entry and Sprint/Commitment actions, desktop and phone.
2. Sober link joining and reload, desktop and phone.
3. Room navigation and explicit, week-scoped sharing, desktop and phone.
4. Today's visible Room controls and Commitment completion, desktop and phone.
5. RG nonmember denial, with no weekly board exposed.
6. Two members in one simulated Room seeing both intentions and both outcomes.
7. A brand-new simulated signup reaching a first Sprint, saving Done, and
   receiving the Circle prompt without an existing Circle roster.
8. Explicit solo entry saving its daily session and keeping the timer after reload.

The first four entries each contain two viewport checks, yielding twelve total.

Browser tests use stateful API fixtures and inert LiveKit transport. They do
not prove real Google login, camera/audio transport, or delivered email.
Local backend tests separately use real authenticated HTTP requests and a
disposable Mongo database, including two Room members reading both outcomes.

## Five-minute rehearsal

A platform admin can enable the preview-only option on Today. It is off by
default. New daily-plan solo and shared Sprints then use five minutes of focus.
Recovery remains fifteen minutes. Existing sessions do not change.

The API disables rehearsal settings whenever either REPLIT_DEPLOYMENT is set
or frontend/build exists. Preview Room access also fails closed under those
production signals. The production-compiled solo timer ignores the preview
marker and uses seventy-five minutes. Tests cover both server signals and
development versus production timer behavior.

This is a daily-plan rehearsal option, not a duration override for every
legacy private or externally scheduled Room. See stage2-release-checks.md
for instructions.

## Completed verification

| Check | Result |
| --- | --- |
| Selected Stage 2 browser checks, within the full run | 12 passed |
| Focused backend checks | 44 passed |
| Complete frontend unit run | 384 passed; 7 failed; 2 additional suites could not import |
| Production member application build | Passed |
| Marketing production build | Passed |
| Changed Python modules compile | Passed |
| Full backend run, isolated by module | 112 modules passed; 81 modules failed; no module timeouts |
| Full authenticated browser run | 88 passed; 32 failed; 2 skipped |
| Full marketing browser run | 66 passed |

### Focused backend breakdown

| Module | Passed |
| --- | --- |
| test_circle_layer.py | 9 |
| test_sprint_days.py | 8 |
| test_preview_sprints.py | 3 |
| test_group_spaces.py | 14 |
| test_profile_completion.py | 10 |

These cover authorization, explicit sharing, Room result visibility and
session restore, daily session lifecycle, solo closing safeguards, and
preview-only duration controls.

### Frontend unit failures

The full run contains 92 suites: 86 pass and 6 fail. Four suites contain
the seven failed assertions; two suites cannot load.

| Suite | Observation |
| --- | --- |
| AuthenticatedHomePage.test.js | Three expectations about the earlier home actions and copy fail. This component was not changed here. |
| WeeklyCoachingPage.test.jsx | The locked-retry acceptance fixture does not produce the expected saved request. Needs separate investigation. |
| appShellSprintLaunch.test.js | Two source-text checks expect the earlier FirstRunFlow and chooser implementation, rather than the current shared component. |
| AddCommitmentModal.presentation.test.js | A source-text expectation still requires the earlier placeholder copy. |
| NotificationSettings.meetingReports.test.js | Jest cannot resolve react-router/dom through the installed router package. |
| SprintSetupModal.test.js | Same router import failure. |

The new solo-launch persistence, failure, and account-switch tests pass.
The timer's development-only five-minute guard tests pass.

### Full backend results

All 193 test modules were attempted separately with a ninety-second limit per
module and local-only Mongo configuration. None timed out. Isolation avoids
cross-module async-fixture contamination in the original monolithic run.

JUnit totals: **1,485 passed, 526 failed, 202 errors, 17 skipped.** The error
count includes collection failures. These are not 728 newly confirmed product
defects; a large part of the older suite cannot run its intended HTTP setup.

Of the 81 unsuccessful modules:

- 55 show connection-refused errors because they call the local API without
  starting its test harness.
- 5 Follow Up Boss modules try to read the missing legacy
  /app/frontend/.env file and fail during collection.
- 21 contain other assertion, authorization-fixture, or mock-contract failures.
  They were not changed to make the aggregate result look green.

The last category includes account deletion, capacity and cognitive copy,
Commitment allowance, Experiences, onboarding codes, Google Tasks sync,
plan concurrency, invitation fixtures, and weekly email expectations.
Those failures need their own investigation. They must not all be dismissed
as stale tests without checking.

The initial monolithic run was interrupted when it stopped progressing.
The per-module run above is the completed full backend result.

### Full authenticated browser failures

All 122 checks finished. The twelve selected Stage 2 checks passed within
this run. The two skipped tests are the opt-in real-local-API browser journeys,
not the new shared-Room or signup checks.

| Failed checks | Count | Observed reason |
| --- | --- | --- |
| Commitment access, editing, optional details, older Free allowance, Today layout, navigation, and timer-save tests | 15 | Tests try to click a top-level Commitments tab. Stage 2 has Today, Rooms, Circle, Progress; these tests stop before reaching the behavior they intended to check. |
| Earlier first-run and live-room offer tests | 4 | They look for the former first-run-flow or first-run-task-input surface instead of the daily Sprint entry. |
| Earlier day-count persistence tests, desktop and phone | 2 | They look for the earlier daily-sprint-picker control. |
| RG mentor-section links, desktop and phone | 2 | They look for the retired “Group workspace” navigation and “Shared progress” link. These are distinct from the passing RG entry and privacy checks. |
| OneDay landing, help, admin, dashboard switching, invitation, and activation checks | 6 | They expect old hero copy, lounge/Community wording, or former sign-in, admin, and floating-Room controls. The intended downstream behaviors were not verified by these failed checks. |
| Active-Sprint chooser navigation | 1 | The test leaves More open, then clicks the top Rooms tab; the menu's dismissal backdrop intercepts it. |
| Primary-action color | 1 | The test expects the solo action to have a solid coral background. It is now the transparent secondary link beneath the primary Room action. |
| Mobile project drag/tap | 1 | The test never reaches its expected focus-page wrapper. Drag/tap behavior remains unverified by this check. |

These are observed failure points, not a blanket claim that every failed
scenario is safe. Tests that stop at missing controls do not verify persistence,
entitlements, or downstream navigation. Updating those scenarios and investigating
any resulting application failures remains separate work.

## Verification limits

- No real participants, cameras, microphones, locked-phone audio, or external
  calendar clients were used for this pass.
- Real Resend inbox delivery was not verified.
- The unauthenticated preview was captured successfully at phone size.
  Signed-in screens were checked with automated browser fixtures, not by
  bypassing authentication in the screenshot tool.
- One overlapping high-concurrency browser/build attempt hit the workspace
  process limit and a Terser EAGAIN error. The standalone production builds
  then passed. Interrupted or resource-starved runs are not counted as passing.

The broader suite is not a clean release signal. Nothing was published.

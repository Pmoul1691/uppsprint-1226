# Signed-in browser readiness review

Follow-up: the November 1 [OneDay entry review](oneday-entry-review.md) clears the six OneDay browser cases listed below. The original run counts remain historical, not a new full-suite result.

Review date: October 31, 2026, Central time.

## Scope

Review the 32 previously failing signed-in browser scenarios. Separate obsolete expectations and incomplete fixtures from customer-facing defects. Nothing was published. Pricing, the money-back guarantee, organization access, and RG/Sober sharing rules were not changed.

## Customer-facing fix

Deleting the last Commitment could leave it visible after reloading.

The app restored its cached list at startup but only applied the server's replacement list when it contained at least one item. A successful empty response therefore failed to clear the old row. Startup now applies successful empty lists too.

Main application file: `frontend/src/components/AppShell.jsx`.

The existing edit/delete scenarios now pass at both desktop and phone widths, including deletion confirmation and persistence after reload.

## Verification

| Check | Result |
| --- | --- |
| Full signed-in browser run, 122 scenarios | 105 passed, 15 failed, 2 skipped |
| Follow-up four-scenario run after fixture corrections | Walkthrough passed; two RG mentor-navigation checks and mobile project-picker check still failed |
| Final focused RG mentor-navigation retry | Both still failed |
| Production frontend build with `CI=true` | Passed with non-blocking source-map and build-tool warnings |
| Original Stage 2 release-gate scenarios within the full run | All 12 passed |

Across the review and focused follow-up, 18 of the original 32 failures are cleared. Fourteen remain unresolved or superseded by current product rules. This is not an all-green full-suite result.

The production build used a temporary output directory, not `frontend/build`, so it did not switch the running preview into production-mode behavior.

## What now passes

- Desktop and phone primary navigation and every current More-menu destination.
- Today Room entry, visible Commitments, and the primary Room action's styling.
- Optional Commitment details and save acknowledgments.
- Commitment editing, deletion confirmation, and absence after reload.
- Starting a Sprint from a saved Commitment and repeating the flow.
- Fixed-length first-Sprint setup and the current live-Room offer.
- The walkthrough's real Start Sprint control and required-intention guard.
- Background countdown, navigation back to an active Sprint, save failures, delayed saves, and safe retries.
- Complimentary OneDay access and billing restrictions in the updated member-navigation scenario.
- The 12 release-gate scenarios, including RG/Sober entry and restrictions, peer-visible intentions/results with simulated Room connections, and a new signup reaching first Done and the Circle prompt.

These are fixture-based browser checks. They do not prove live authentication, calendar delivery, real inbox delivery, or actual two-person LiveKit camera/audio connectivity.

## Fourteen checks not cleared

| Area | Count | Finding and verification limit |
| --- | --- | --- |
| Historical Free access | 3 | Tests expect three daily Commitments and solo access for an expired trial. The actual rendered page correctly requires subscription selection. Existing expired-trial and autostart-bypass protection checks pass. Do not restore the old Free policy to satisfy these assertions. |
| Daily-count persistence | 2 | Tests target the retired `daily-sprint-picker` and immediate-save behavior. Current planning starts through the Sprint-first card. Reload and next-day count carryover need checks against that current flow and its real response contract. |
| OneDay entry and roles | 6 | Checks stop at retired hero copy, Room links, account-menu/FAB controls, sign-in selectors, or access-code copy. Invitation activation, Google signup activation, and the current staff entry path are not cleared by these failures. Trace the real journeys before changing assertions. |
| RG classroom/mentor navigation | 2 | Correcting the navigation label alone did not resolve these. The fixture first rendered the profile-completion prompt; explicitly modeling a completed returning-member profile then exposed an empty workspace render. The remaining rendering/data-contract cause is unresolved. Do not call these working links or just selector failures. |
| Phone project-picker/drag interaction | 1 | The fixture initially stopped at profile completion. With an explicit completed-profile response, it reaches Today but does not find the old project-badge controls. Touch, scrolling, and long-press behavior were not reached and remain unverified in the current layout. |

No remaining test was skipped, disabled, force-clicked through an overlay, or made to pass by weakening app authorization.

## Files changed

- `frontend/src/components/AppShell.jsx`: accept an authoritative empty Commitment list.
- `frontend/tests/authenticated/member-navigation.js`: follow actual desktop/phone navigation and dismiss the More overlay before selecting primary navigation.
- `frontend/tests/authenticated/app-entry-routes.spec.js`: current navigation, Room action, and shared Sprint setup expectations.
- `frontend/tests/authenticated/sprint-finish.spec.js`: navigate to Commitments through the current menu.
- `frontend/tests/authenticated/mentor-schedule.spec.js`: current accessible navigation name and explicit returning-member profile-completion fixture. The two RG cases remain red.
- `frontend/tests/authenticated/focus-project-picker-mobile.spec.js`: explicit returning-member profile-completion fixture. The interaction case remains red.

## Recommendation

Hold the broad release-readiness claim. Prioritize current OneDay invitation/sign-in verification and the unresolved RG classroom/mentor render, then rebuild daily-plan and trial tests around current product rules. A real two-person Room rehearsal remains separate from these mocked browser checks.

The full backend and frontend unit suites were not rerun in this review. Their previously documented failures are not cleared by this frontend build or browser run. See `docs/stage2-verification.md` for that earlier baseline.

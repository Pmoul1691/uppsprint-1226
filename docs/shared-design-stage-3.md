# Stage 3: OneDay shared screens

Workspace changes only. Nothing was published or republished.

## What changed

- OneDay's public entry uses the same public-entry template, illustrative Room preview and short explainers as Sober Founders. Its existing free-entry wording is retained as content.
- Joining remains an explicit choice. Signing in alone does not enroll someone. Join failures offer a retry, and membership must be confirmed before opening the member workspace.
- Sign-in, Google callback loading and email-link loading use shared presentation. Authentication handlers and return destinations are unchanged.
- The OneDay member route renders the same FocusPage, Today workspace, running timer and Progress surfaces as the base app. It retains the OneDay daily Sprint scope and Room destination.
- Its existing first-login setup, shared Room entry, aggregate activity, period filters and help-request controls remain reachable from Today using shared components.
- Community and support can be collapsed. Its aggregate activity is not an individual ranking. The member view still does not fetch mentor, owner or admin data, including when a staff member uses it.
- The shared Room welcome preserves the existing Room key, per-account session guard, media-off entry, active-Room protection, cancellation and manual reopen.
- First-login setup retains all three choices, optional work context, dismiss behavior, saved Commitment carry, hard navigation and existing private-focus duration. Responses and dismissal are isolated between accounts.
- Mentor invitations use shared branding and form/error presentation without changing acceptance or role grants.
- The optional focus check-in remains available as a quiet, request-only action in the shared entry template. It preserves its questions, saved answers, income estimate, ideal-day map and existing entry action. The shared popup uses the central brand, including its portal.
- Panels, sheets and the Rooms shortcut preserve `/oneday` on the main UpSprint host as well as the dedicated OneDay host. Refreshing or closing a panel retains the brand, community controls and OneDay scope of the next Sprint.
- Retired the separate OneDay community layout and Room-welcome implementation. The old brand component is only a compatibility adapter to the common identity primitive for dormant marketing consumers.

## Accent

The original OneDay surface defines `#BD625F` as its accent. The shared contrast
adjustment produces **`#B45D5A`**, with **4.51:1** contrast for white button text.
Dark mode derives `#B86562` with dark button text. All neutral, recovery, warning
and error colors remain shared.

The visual brand still has exactly three values: display name, logo and accent.
Business capabilities and access statements are separate from visual identity.

## Preserved boundaries

No route, backend implementation, account, membership, database content,
authentication handler, Google integration, Stripe billing, SMS or MCP changes.
No permissions were widened. Existing staff administration remains separate
from the member work view. Invitations, monthly codes and free access retain
their server-side rules.

No work from the queued Fulton Grace replacement or held cross-tab timer task
was applied. Fulton Grace and public UpSprint marketing remain downstream stages.

## Verification

| Check | Result |
| --- | --- |
| Full frontend suite | 149 suites, 754 tests and 1 snapshot passed |
| Release browser checks | 20 passed |
| OneDay browser checks | 25 passed |
| Shared host, workspace-alias and foundation browser checks | 14 passed |
| Targeted OneDay marketing and optional-quiz regressions | 10 passed |
| Targeted OneDay backend tests | 45 passed |
| Optimized production frontend build | Passed |

The OneDay browser checks cover all four member roles at both widths, free
joining, error/retry, help-request creation and closure, all three setup choices,
setup dismissal, explicit mentor-invitation acceptance, email return, Google
return and newly signed-in account activation. Dedicated-host checks verify
entry, sign-in, Today, running timer, Results and Room identity. Six added unit
tests cover per-account Room entry, active-Room protection, dismissal and late
setup responses across account switches.

Commands:

```sh
cd frontend
CI=true npm test -- --watchAll=false --runInBand
npm run test:oneday -- --output=../generated-artifacts/stage3-oneday/verified-role-results
npm run test:stage2 -- --output=../generated-artifacts/stage3-oneday/release-corrected-results
PLAYWRIGHT_CHROMIUM_PATH=$(command -v chromium) npx playwright test \
  --config=playwright.auth.config.js app-entry-routes.spec.js \
  --grep 'shared screens:|OneDay shared entry|OneDay shared workspace stays|Shared foundation:' \
  --output=../generated-artifacts/stage3-oneday/corrected-shared-results
BUILD_PATH=../generated-artifacts/stage3-production-build \
  GENERATE_SOURCEMAP=false npm run build
cd ../backend
env -u MONGO_URL python -m pytest \
  tests/test_oneday_open_access.py tests/test_oneday_staff.py \
  tests/test_oneday_monthly_codes.py tests/test_oneday_mentor_invites.py \
  tests/test_oneday_oauth_destination.py tests/test_oneday_scoreboard.py -q
```

The backend tests use the existing isolated local harness, disposable test
database and throwaway signing key, not production accounts or provider keys.

## Evidence and limits

Captures are in `generated-artifacts/stage3-oneday/`: entry, Today, running timer,
Results and Room at 1280px and 390px, plus sign-in at both widths. A self-contained
HTML review embeds all twelve captures.
Long Today and timer pages are shown as readable viewport crops in the review.
Results is captured directly from the expanded Progress panel. Original
full-resolution captures remain alongside the review.

Browser host routing directs the OneDay hostname to workspace assets and local
API fixtures. It verifies host resolution without publishing. Email and Google
handoffs are fixture-backed; it does not prove live email delivery or a real
provider login. The two-browser Room check verifies shared intentions and closing
results through one stateful API fixture. Its video transport is inert: it does
not prove a real two-person media connection or video-grid transition.

The public-entry phone screenshot was also inspected through the app-preview
capture. Signed-in evidence comes from the authenticated browser tests, not a
temporary authentication bypass.

The first browser run exposed outdated expectations for the retired layout and
automatic enrollment; these were corrected to assert shared controls and explicit
Join. Extending the Room fixture to three hosts initially left one obsolete test
variable; that test-only error was fixed before final verification.

The completion review caught a main-host alias regression that dedicated-host
checks had masked: panel navigation dropped `/oneday`. It also caught missing
optional quiz access through the marketing suite. Both were corrected before the
revised verification. Main-host tests now open and close Progress, reload a shared
sheet, use Rooms, and assert that the next Sprint still sends `scope: 'oneday'`
at both widths. The marketing tests retain the full quiz behavior rather than
only replacing old layout selectors.

## Rollback

Code references: `uniform-design-stage-3-before` and
`uniform-design-stage-3-after`. These supplement automatic workspace checkpoints.

# Stage 2: Sober Founders shared screens

Workspace changes only. Nothing was published or republished.

## What changed

- The dedicated Sober Founders host and existing entry alias use a reusable public-entry template rather than the separate animated landing design.
- The template retains the existing headline, gift wording, free-access statement, Room destination and sign-in destination. Its short explainers are shared with the base entry content.
- A static shared Room illustration replaces the separate animated preview. It is explicitly labelled illustrative, not live attendance.
- Shared sign-in branding and loading presentation replace the Sober-specific logo/layout branches. Authentication handlers, handoff exchanges and return paths were not changed.
- Access and privacy facts live in content configuration, separate from the three-value visual brand record.
- Workspace Room opening is a shared, capability-driven component. The existing Room key, per-account session guard, account-switch behavior, active-Room protection and manual reopen action remain intact.
- The membership join card uses shared presentation. Its existing join request and membership confirmation are unchanged.
- Shared member workspace content uses the same centered column. A phone grid-sizing issue discovered during screenshot review was fixed for every host, with an actual card-bounds assertion rather than relying only on document scroll width.
- The shared Room join screen reads its logo and display name from the site brand instead of hard-coded UpSprint artwork.
- Retired the duplicate Sober Founders logo component and Room welcome presentation after migrating their consumers.

## Accent

The existing Sober Founders app manifest and install settings both specify
`#0F8A5F`. That is the existing main brand color, rather than the coral from the
retired custom landing page.

The foundation's contrast adjustment produces **`#0F875D`**, with **4.52:1**
contrast for white button text. Neutrals, recovery green, warning and error
roles remain shared. The visual brand record still contains exactly display
name, logo and accent color.

## Preserved functions

- Existing routes and identifiers.
- Email and Google sign-in handlers, referral/promo handling and return destinations.
- Code-free Sober Founders joining and indefinite free Pro access, without modifying existing paid billing.
- Per-session automatic Room opening, cancellation, reload dismissal and manual reopen.
- Private-by-default weekly sharing and existing completion actions.
- Existing membership and management authorization.
- Accounts, stored data, Stripe, SMS and MCP behavior.

No backend implementation, credentials, accounts, database contents or access
rules were changed.

## Verification

| Check | Result |
| --- | --- |
| Full frontend suite | 147 suites, 747 tests and 1 snapshot passed |
| Release browser checks | 19 passed |
| Additional host and shared-foundation browser checks | 10 passed |
| Optimized production frontend build | Passed |

Commands:

```sh
cd frontend
CI=true npm test -- --watchAll=false --runInBand
npm run test:stage2 -- --output=../generated-artifacts/stage2-sober/release-results-final
PLAYWRIGHT_CHROMIUM_PATH=$(command -v chromium) npx playwright test \
  --config=playwright.auth.config.js app-entry-routes.spec.js \
  --grep 'Sober shared screens|Sober Founders subdomain|Shared foundation' \
  --output=../generated-artifacts/stage2-sober/browser-results-final
BUILD_PATH=../generated-artifacts/stage2-production-build \
  GENERATE_SOURCEMAP=false npm run build
```

Browser checks cover:

- Email signup at 390px and Google signup at 1280px, both retaining the dedicated host and Room return path.
- Free membership joining, Room entry cancellation, no automatic reopen on reload and manual reopening.
- Today, a running Sprint and Results at 1280px and 390px, with the green host accent and no clipped timer card.
- Base-host member screens in light and dark mode, plus sign-in at both widths.
- Two separate browser contexts displaying both members' intentions and closing results through a shared stateful Room fixture.
- Existing release coverage for private sharing, completion persistence, nonmember exclusion, room navigation and returning to a running Sprint.

Earlier failures found during migration were resolved before the final checks.
They included retired-component imports, an outdated workspace structure
assertion, old Start Sprint button labels, phone grid sizing and a browser
clock frozen before lazy-route loading completed.

## Evidence and limits

Captures are under `generated-artifacts/stage2-sober/`: entry, Today, running
timer, Results and Room at both 1280px and 390px, plus both sign-in captures.
A self-contained HTML review is generated there for delivery.

The dedicated hostname is rewritten to the workspace in browser tests. API
responses are local fixtures, not production account changes. The two-browser
Room check verifies stateful REST intentions and results. Its video transport
is mocked, so it does **not** prove real LiveKit media, a two-person video grid,
live Google authentication or real email delivery.

The public entry was also checked through the running workspace preview.
The development server retains the existing nonblocking MediaPipe
source-map warning. Backend suites were not rerun because no backend logic
changed. No marketing-page build or marketing browser suite was claimed for
this stage.

OneDay, Fulton Grace and public UpSprint marketing remain downstream stages.
Their custom presentation is not declared finished by this stage.

## Rollback

- Before: annotated code tag `uniform-design-stage-2-before`.
- After: annotated code tag `uniform-design-stage-2-after`.

These code references supplement Replit's automatic checkpoints. They are not
published releases. The queued Fulton Grace replacement work was not started,
and the separate cross-tab pause/resume change was not applied.

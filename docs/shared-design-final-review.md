# Four-site shared design review

Workspace review only. Nothing was published or republished.

## What changed

- One shared design foundation, app shell and member screens.
- Each site's identity record contains its display name, logo and accent only.
- Shared Today, Sprint, Results, Rooms, Circles, Plans, settings and partner-entry
  presentation. Old entry addresses still open the shared screens.
- Shared light/dark neutrals, Inter Tight/Inter, rounded controls, bordered
  surfaces and a clear primary action. Retired decorative animation, sheens and
  old public palettes were removed or mapped to semantic compatibility tokens.
- UpSprint homepage, pricing, features and blog use that foundation without
  replacing their wording, prices, checkout behavior or product imagery.
- The marketing router now retains ownership of its existing prerendered
  metadata after hydration. CRA's separate metadata behavior is unchanged.
- A real delayed-read check protects newly saved Commitments from an older
  background response. This was necessary to preserve Fulton Grace quick start.

No real account, production data, route, authentication, Google provider,
billing, Stripe, SMS, MCP or access/privacy rule was changed.

## Final accents

Ratios below measure the final light accent against white button text.

| Site | Original accent | Final light accent | Contrast |
| --- | --- | --- | --- |
| UpSprint | #AE4F56 | #AE4F56 | 5.182:1 |
| OneDay | #BD625F | #B45D5A | 4.512:1 |
| Sober Founders | #0F8A5F | #0F875D | 4.522:1 |
| Fulton Grace Focus | #043B87 | #043B87 | 10.603:1 |

OneDay and Sober Founders were darkened just enough to pass 4.5:1. The shared
brand helper derives hover, wash and readable dark variants. Default dark coral
is #E07A80 with #121215 text, a 6.469:1 ratio. Recovery, warning, error, ink and
neutrals do not change by site.

## Results by stage

Every full frontend result includes one passing snapshot.

| Stage | Full frontend suite | Release checks | Additional results |
| --- | --- | --- | --- |
| 1. Shared foundation | 147 suites, 745 tests passed | 18 passed | 6 foundation checks; marketing build and optimized CRA build passed |
| 2. Sober Founders | 147 suites, 747 tests passed | 19 passed | 10 shared-host/foundation browser checks; optimized CRA build passed |
| 3. OneDay | 149 suites, 754 tests passed | 20 passed | 25 OneDay browser checks, 14 shared checks, 10 targeted marketing checks, 45 backend checks; optimized CRA build passed |
| 4. Fulton Grace | 150 suites, 763 tests passed | 20 passed | 14 shared checks, 49 access/host/Room/leadership regressions, 24 brand/demo regressions, 2 actual API/browser modes at both widths, 1 actual local-media case; optimized CRA build passed |
| 5. Public pages and final matrix | 151 suites, 781 tests passed | 20 passed | Both production builds; 90 marketing, 14 shared, 25 OneDay, 25 Sprint/save/cross-tab and 207 protected backend checks; 8 prerender/hydration pairs; 4 native four-host journeys, 2 Fulton Grace role/access modes and 1 native audio/video case passed |

### Failures and reruns

- Before Stage 1, the release baseline was 17 passed and one failed. The stage
  finished with all 18 passing.
- Stage 1 marketing initially had 87 passing checks and one empty-DOM timeout
  during preview rebuild activity. That unchanged check passed on a focused
  rerun. This was not a clean first-pass full marketing result.
- Stage 3 corrected obsolete browser-fixture expectations and a workspace-alias
  panel regression. Its final counts above passed.
- Stage 4 corrected the actual delayed-read Commitment race, with unit and
  real-browser coverage. Its final counts above passed.
- Stage 5 initially stopped an incomplete marketing run to finish typography
  and primary-action requirements. The completed first marketing run then had
  85 passing checks and 3 outdated visual expectations: a 48px standalone
  heading, section headings strictly smaller than a phone H1, and an
  accent-filled repeated embedded checkout button. Those assertions were
  replaced with exact approved type sizes and primary/secondary color checks.
  Prices, navigation, checkout and accessibility assertions were retained.
- The generated-page check caught a pre-existing Features title overwrite
  after hydration. An island-only metadata alias prevents that imperative
  overwrite without changing the prerendered title, canonical or schema.
  All 8 route/viewport pairs subsequently passed.
- The temporary text comparison now ignores decorative bullet glyphs replaced
  by Lucide icons and normalizes running clock values. The actual words, prices
  and anchor labels/destinations match the pre-edit capture on all four pages.

## Commands

### Full frontend and release checks, run after every stage

From `frontend`:

```sh
CI=true npm test -- --watchAll=false --runInBand
npm run test:stage2
```

The stage-specific output folders and additional Stage 1 to 4 commands are
recorded in `docs/shared-design-stage-1.md` through
`docs/shared-design-stage-4.md`.

### Additional browser and build commands

```sh
cd frontend
npm run build:marketing
npm run test:marketing -- --output=../generated-artifacts/stage5-marketing/marketing-results
npm run test:stage2 -- --output=../generated-artifacts/stage5-marketing/release-results
PLAYWRIGHT_CHROMIUM_PATH=$(command -v chromium) npx playwright test \
  --config=playwright.auth.config.js app-entry-routes.spec.js \
  --grep 'shared screens:|OneDay shared entry|OneDay shared workspace stays|Shared foundation:' \
  --output=../generated-artifacts/stage5-marketing/shared-results
npm run test:oneday -- --output=../generated-artifacts/stage5-marketing/oneday-results
PLAYWRIGHT_CHROMIUM_PATH=$(command -v chromium) node tests/design/prerender-parity.cjs
BUILD_PATH=../generated-artifacts/stage5-production-build \
  GENERATE_SOURCEMAP=false npm run build
```

The original Stage 4 real-flow commands, from `backend`:

```sh
env -u MONGO_URL RUN_FG_BROWSER=1 python -m pytest tests/test_fulton_grace_browser.py -q -s
env -u MONGO_URL RUN_FG_MEDIA=1 python -m pytest tests/test_fulton_grace_media.py -q -s
```

Its 49 selected backend checks are the Fulton Grace access/host/install/
leadership/partner/Room/startup files in the Stage 5 selection below. Its
additional 24 use `tests/test_fulton_grace_brand.py` and
`tests/test_fulton_grace_demo.py`.

### Stage 5 protected backend selection and final real-host matrix

From `backend`:

```sh
env -u MONGO_URL python -m pytest \
  tests/test_magic_link.py tests/test_subscription_portal.py \
  tests/test_billing_subscription.py tests/test_seo_meta.py tests/test_seo_lockstep.py \
  tests/test_fulton_grace_domain_access.py tests/test_fulton_grace_host.py \
  tests/test_fulton_grace_installable.py tests/test_fulton_grace_leadership.py \
  tests/test_fulton_grace_brand.py tests/test_fulton_grace_demo.py \
  tests/test_fulton_grace_partner.py tests/test_fulton_grace_rooms.py \
  tests/test_fulton_grace_startup.py tests/test_oneday_open_access.py \
  tests/test_oneday_staff.py tests/test_oneday_monthly_codes.py \
  tests/test_oneday_mentor_invites.py tests/test_oneday_oauth_destination.py \
  tests/test_oneday_scoreboard.py tests/test_group_spaces.py -q
env -u MONGO_URL RUN_UNIFORM_SITE_DESIGN=1 \
  UNIFORM_PRODUCTION_BUILD=/home/runner/workspace/generated-artifacts/demo-readiness/cra-build \
  python -m pytest tests/test_uniform_site_design.py -q -s -x --tb=short
```

The text/navigation comparison uses the retained pre-edit and post-edit JSON
and its helper under `generated-artifacts/stage5-marketing`.

## Screenshots and what they prove

All 40 captures were generated from the optimized build and visually reviewed.
The self-contained gallery is `generated-artifacts/demo-readiness/review.html`.
It contains the final check results, full-size images, colors and explicit
verification limits. Logs are retained beside it under `logs/`.

The required views are entry, Today, running Sprint, Results and a Room, for
all four exact hostnames at 1280px and 390px. The report labels each capture and
supports opening its full size. Results comes from the actual expanded Progress
panel rather than a replacement page.

The exact browser hostnames are routed to workspace assets and an isolated
local backend. Authorized synthetic accounts pass the real auth guard.
Commitments and Sprints use actual UI/API persistence. The Room check uses
two independent browser processes, actual participant tiles, a real local SFU,
synthetic cameras and increasing native decoded-video counters.

The Sober workspace retains its actual existing group-space address; OneDay
retains `/oneday`. These are preserved route contracts, not separate designs.

## Rollback points

Each pair is an independently named code rollback reference:

| Stage | Before | After |
| --- | --- | --- |
| 1 | uniform-design-stage-1-before | uniform-design-stage-1-after |
| 2 | uniform-design-stage-2-before | uniform-design-stage-2-after |
| 3 | uniform-design-stage-3-before | uniform-design-stage-3-after |
| 4 | uniform-design-stage-4-before | uniform-design-stage-4-after |
| 5 | uniform-design-stage-5-before | uniform-design-stage-5-after |

These are code references, not a claim that a separate database backup was
made. No production data migration was performed.

Tonight's narrower regression pass also has `fg-demo-2026-11-30-before` and
`fg-demo-2026-11-30-after` code references.

## Demo readiness decision

The automated candidate checks passed. Nothing was published. The Room camera
startup race was fixed by waiting for the media connection before allowing
toggles and reflecting the actual camera state. Today now preserves its
pending-save controls, retry state and confirmed discard flow. Timer
calculations and persistence contracts were not changed.

Obsolete Sprint browser expectations were updated to the current Today flow.
Commitment done persists that Commitment and advances while the Sprint keeps
running. Only finishing the Sprint counts a completed Sprint. Both recovery
modes, Web Locks and IndexedDB cross-tab fallback were exercised.

The four-host harness now dismisses existing optional first-visit Room welcomes
through Cancel before testing Start Sprint. It stops proxy traffic during
browser cleanup. These are test fixes, not changes to welcome or access rules.

Real inbox delivery, physical-device audio/video on the hosted service and
actual phone installation are still unverified. The candidate therefore does
not have unconditional real-device demo clearance.

The follow-on Today design pass and tasks 308 and 309 remain held. The current
idle accent ring, small numbered day blocks, Circle ordering, existing Room
toolbar/solo presentation and absence of Your people are known deferred work,
not completed features. No new feature work was started for this readiness pass.

## Intentional boundaries and unverified areas

- No publishing occurred, so the screenshots do not claim that the published
  sites already contain these changes.
- UpSprint keeps its long-form marketing sections and original imagery.
  Partner entry pages use the common short entry template. Shared design does
  not mean replacing protected marketing words or deleting product proof.
- Existing static product imagery preserves its original embedded UI/content.
  CSS cannot restyle pixels within an image. Current interactive screens use
  the shared tokens.
- The existing SoftwareApplication structured-data Free-offer wording was
  preserved under the no-content/no-plan-change rule. Reconciling it with
  current trial terms needs a separately approved content change.
- Compatibility exports and old addresses remain where needed to preserve
  imports and navigation. They delegate to shared screens rather than retaining
  their own visual system.
- Leadership data and privacy rules, membership/codes/free access, email/Google
  auth, billing and phone-install behavior retain their existing boundaries.
  Stage 4 actual-flow and selected backend tests cover them. No real provider
  email, Google consent, Stripe charge, SMS delivery or physical installation
  was performed for this visual migration.
- Local synthetic-camera media does not prove physical devices, hosted TURN,
  restrictive networks or a live deployed SFU.
- The final screenshots are light mode. Shared light/dark tokens and readable
  accent derivation have test coverage; not every four-host screen has a
  separate dark-mode screenshot.
- Stage 2 and 3 earlier Room checks were stateful browser fixtures, not native
  media proof. The final optimized-build matrix passed native decoded-video
  checks for all four hosts. The separate Fulton Grace audio/video check passed
  native audio packet and video decode checks, mute/camera toggles and leaving.
- The selected backend run is not a claim that every legacy or live-provider
  backend test was run. It passed with 26 warnings.
- The previously merged cross-tab change was retained and checked with the
  current 25-case Sprint/save/cross-tab suite. The superseded Fulton Grace job
  and held Room/Your people feature work were not started.

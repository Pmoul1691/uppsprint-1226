# Shared design foundation verification

## Scope and safety

Stage 1 builds the shared product foundation. The individual Sober Founders, OneDay, Fulton Grace and public marketing migrations are separate dependent stages.

Nothing was published or republished. No provider configuration, database, account, authentication logic, billing rules, SMS, MCP or authorization change is part of this stage. The cross-tab Sprint synchronization work and the superseded Fulton Grace task are not included.

The independent pre-edit rollback reference is the annotated Git tag `uniform-design-stage-1-before`, at `dc2c575fd013f9b1d3da81ce11a5195a2e6be4df`. This is a code rollback reference, not a claim that a manual Replit checkpoint was created.

## Brand inventory

The shared brand record contains only display name, logo and accent color. Host resolution is centralized. Organization membership and role gates remain separate from presentation.

| Site | Display name | Existing accent source | Final light action accent | White text contrast | Derived dark action |
| --- | --- | --- | --- | --- | --- |
| upsprint.io | UpSprint | Approved design, #AE4F56 | #AE4F56 | 5.18:1 | #E07A80 |
| oneday.upsprint.io | OneDay | Existing OneDay surface accent, #BD625F | #B45D5A | 4.51:1 | #B86562 |
| soberfounders.upsprint.io | Sober Founders | Existing installable-app brand, #0F8A5F | #0F875D | 4.52:1 | #1D8E67 |
| fultongrace.upsprint.io | Fulton Grace Focus | Existing brokerage brand, #043B87 | #043B87 | 10.60:1 | #5C80B1 |

OneDay and Sober Founders were darkened in 1% steps until white text reached at least 4.5:1. Hover and wash derive from the supplied coral reference. Dark action variants use dark text and meet the same contrast minimum. Recovery and status colors do not change by host.

Existing logos are retained: the UpSprint mark, OneDay SVG, Sober Founders wordmark and Fulton Grace Focus logo.

## Feature inventory retained for later host stages

| Site | Existing functions that must remain |
| --- | --- |
| UpSprint | Commitment selection and completion, explicit Sprint start, timer controls, Rooms, Circles, Plans, Results, settings, sign-in, paid access |
| Sober Founders | Group link entry, existing group membership, complimentary access and group privacy |
| OneDay | Invitations, free access, monthly access codes, member and leadership roles, first-login flow |
| Fulton Grace Focus | Start Sprint, private two-agent Room, members list, leadership view and privacy, email sign-in, phone install |

## Baseline checks

| Command | Result before implementation |
| --- | --- |
| `CI=true npm test -- --watchAll=false --runInBand` | 143 suites passed, 716 tests passed, 1 snapshot passed |
| `npm run test:stage2` | 17 passed, 1 failed |

The baseline release failure was the fixture-backed two-member Room closing-results check. The first browser had not displayed Sam's Not done result before its fake LiveKit connection ended. This check does not establish real media connectivity.

## Final checks

| Check | Final result |
| --- | --- |
| `CI=true npm test -- --watchAll=false --runInBand` | 147 suites passed, 745 tests passed, 1 snapshot passed |
| `npm run test:stage2` | 18 passed |
| Authenticated Playwright configuration, `--grep 'Shared foundation:'` | 6 passed |
| `npm run build:marketing` | Passed |
| Optimized frontend build with isolated `BUILD_PATH` and no source maps | Passed |
| `npm run test:marketing` | 87 passed initially; one homepage empty-DOM timeout |
| Marketing focused rerun, `--grep 'homepage approved copy keeps'` | The remaining check passed |
| `git diff --check` | Passed |

The responsive checks cover Today, explicit Sprint start, the running timer, account settings, Results and form navigation at 1280px and 390px. Member screens are checked in light and dark modes. The two-context Room release check uses 1280px and 390px and verifies the shared intention/result ledger. Sign-in checks switch forms but do not send email or start Google authentication.

Layout assertions also protect the active Commitment title from collapsing and the self-preview tile from growing beyond its container. The anonymous preview confirmed that both Inter and Inter Tight actually loaded.

The marketing timeout occurred during preview rebuild activity. Its focused rerun passed without changing marketing copy or the assertion. This is recorded as a transient first-run failure, not hidden as a clean first-pass result.

The existing release-test names contain the word "publish". The command ran local tests only. No publish or republish operation was performed.

Backend code was unchanged. This stage did not rerun the full backend suite or use production accounts.

The running development server retains its non-blocking MediaPipe missing-source-map warning. The optimized build passed.

Screenshots from the shared-foundation browser checks use synthetic member fixtures, not production accounts. They must not be described as a real two-account Fulton Grace media test.

Twenty captures are in `generated-artifacts/shared-foundation/`: Today, timer, settings and Results at both widths in both modes, plus sign-in and Room entry at both widths. The self-contained review file is `generated-artifacts/stage1/shared-foundation-review.html`. These generated review files are intentionally excluded from Git and deployment.

The independent after-stage code rollback reference is `uniform-design-stage-1-after`. The before/after references supplement Replit's automatic checkpoints; neither is presented as a manually created Replit checkpoint.

## Shared foundation implemented

- `DESIGN.md` is the design authority. The two older guides now point to it.
- Central three-value branding supplies the name, logo and contrast-safe action color. Brand identity does not grant access.
- Inter Tight headings and numbers, Inter body text, shared light/dark roles, the new neutral scale, flat cards, pill buttons and a single floating-surface shadow are available throughout the common UI.
- The member shell uses a 56px header and a centered 640px column. Common sheets inherit the active brand through document-level tokens without remounting the timer.
- Today uses the central brand rather than hostname-specific wording. Sprint start remains the primary action; Google import and Commitment creation are secondary. Planned and completed Sprint blocks use actual state, and the phone dial is 280px.
- Shared building blocks cover Sprint groups, Commitment rows, status pills, inputs, empty states, Results, leader tables and readable errors with icons.
- Sprint blocks are 48px squares. They wrap rather than stretching across the column, show no invented block for an empty plan, and disclose counts beyond the eight visible blocks.
- Active Commitment details sit below their title instead of competing for its width.
- Results preserves real completed counts, including work beyond the plan and completed Sprints without a planned target.
- Room controls, invitations, chat, participant fallbacks, the minimized Room and device panels use shared semantic colors. Named gold-token declarations and references are removed from frontend code. Decorative pulse, ping and shimmer utilities no longer animate.
- The live Room check-in panel uses the shared surface and controls. Camera-off captions are neutral, the solo self-preview stays in normal flow, and secondary invitation controls no longer compete with the large invite action.
- Authorized team views have Today, Team and Results navigation. Existing member, invitation, seat and reporting operations remain in place. Denied team requests do not expose this navigation or member data.
- Do Not Disturb uses the same quiet warning treatment on every host. Its notification rules are unchanged.

## Boundaries and remaining stages

This is the foundation stage, not a claim that all four sites have already migrated.

- Sober Founders still needs its host-specific entry and workspace presentation moved onto the shared template.
- OneDay still needs its custom entry, community and brand wrappers replaced while preserving invitations, free access, codes and roles.
- Fulton Grace still needs its public, member and leadership wrappers migrated, then its Monday demo paths checked, including a real two-account private Room and phone installation.
- UpSprint's homepage, pricing, features and blog still need the dedicated public-marketing stage. Their wording, prices and plan behavior were not rewritten here.
- Existing compatibility selectors remain for these later migrations. The shared template and common surfaces use the new roles.
- Official third-party identity marks retain their own colors. Real video fills, media captions and neutral modal backdrops keep the contrast treatments they need.
- The older Sprint Room behavior expansion and Your people feature are not part of this stage. Invitation URL generation, access decisions and media behavior were not changed.

The two-context Room browser check verifies the intention/result ledger and responsive entry UI with inert signaling. It does not establish real SFU connectivity, decoded video, remote participant-grid switching, or a successful live Fulton Grace invitation. Those claims require the later host-specific checks.

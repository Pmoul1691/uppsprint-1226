# Ultradia

All agents must follow [DESIGN.md](DESIGN.md) for all UI work.

## GitHub delivery

Automatically push completed changes to `Pmoul1691/uppsprint-1226`
after all required checks pass. Do not push unfinished or failing work.
Pushing code is not permission to publish the app; the owner publishes.
The GitHub push hold was lifted on December 3, 2026 after the owner confirmed
rotation of the exposed MongoDB Atlas password, Resend API key and JWT_SECRET,
deletion of the old Resend key, and republishing. Read-only verification confirmed
production database access; exact secret-value comparisons were unavailable.
Normal pushes are authorized. Do not rewrite or force-push history.
Earlier delivery notes below describe the hold as it stood at those times.

On December 3, 2026, the owner authorized a fresh current-code snapshot in the
new repository after normal pushes of the original history failed on a missing
Git object. The new repository has independent history; the original workspace
history and original remote are preserved. Future pushes must build on the new
repository's history, not force-push the unrelated original branch.

## Approved post-demo queue

The owner confirmed the demo is finished and authorized the six-item post-demo
queue on December 1, 2026: sign-in reliability, Meet-style Rooms, Room controls
and Your people, header/metadata fixes, outreach/notes, then accessibility.
Work here in that order without further approval pauses. Mentor booking #254
stays parked. The separate Today redesign is not part of this queue.

Do not publish. The owner publishes each delivery after reviewing its checks.
Save its named restore point before edits. Run full frontend and safely isolated
backend suites, release checks, and built-browser checks at 1280px and 390px on
UpSprint and Fulton Grace origins. Record exact results and limitations below.
Meet-style Rooms, Room controls and Your people share `meet_room_layout`;
outreach/notes uses `outreach_notes`. The Room preview is restricted to the two
owner-approved Pete accounts listed in the production rollout note below, OFF
for everyone else. Outreach/notes retains its separate, single-account preview
restriction. Do not widen privacy or access.

Intentional productivity / virtual coworking app. Each Sprint is 75 minutes focus + 15 minutes recovery. Members choose 1 to 4 daily Sprints in a skippable daily planning popup, default 2, then choose a Room or solo focus. Existing longer plans remain compatible.

## Stack

- **Backend**: FastAPI (Python 3.12), served by uvicorn. Entry: `backend/server.py` (`app`). All API routes are under the `/api` prefix.
- **Frontend**: React 19 + CRA via `@craco/craco`. Entry under `frontend/`. Uses yarn lock metadata but installs reliably with npm (`--legacy-peer-deps`).
- **Database**: MongoDB 7.x (local `mongod`, data in `backend/.mongodata`).

## Local development (Replit)

Three workflows:

- **MongoDB** — `mongod --dbpath backend/.mongodata --bind_ip 127.0.0.1 --port 27017`
- **Backend API** — `cd backend && uvicorn server:app --host 0.0.0.0 --port 8000`
- **Start application** — `cd frontend && npm install ... && npm start` (craco on port 5000, webview)

The craco dev server (port 5000) binds to `0.0.0.0`, allows all hosts (required for the Replit proxied preview iframe), and proxies `/api` → `http://localhost:8000`, so the frontend uses same-origin relative URLs (`REACT_APP_BACKEND_URL=""`).

### Environment

- `backend/.env`: `MONGO_URL`, `DB_NAME`, `JWT_SECRET`, `CORS_ORIGINS` (gitignored).
- `frontend/.env`: dev server host/port + `REACT_APP_BACKEND_URL=""` (gitignored).

## Deployment

VM deployment (needs persistent MongoDB + always-on background loops):

- **Build**: builds the React app (`npm run build`).
- **Run**: starts `mongod`, then uvicorn serving on port 5000.

In production the React build is served by FastAPI itself (single port). `backend/server.py` has a conditional static-serving block at the end that only activates when `frontend/build` exists — a no-op in development. For a durable production database, point `MONGO_URL` at an external MongoDB.

## Notes

- `backend/emergentintegrations/` is a local shim replacing the unavailable proprietary `emergentintegrations` package (LLM chat + Stripe checkout), backed by the real `openai`/`anthropic`/`stripe` SDKs.

## Design rules

- **2-click rule (all UpSprint environments):** every action in upsprint.io, Fulton Grace, all partner programs, leadership/admin dashboards, mentor views and sign-in must take no more than 2 clicks from the screen the user lands on (Today for members, Leadership for Fulton Grace admins, mentor home for mentors). Typing does not count as a click, and third-party sign-in screens (Google) do not count. Only account deletion, cancelling billing and anything involving money may keep extra confirmation steps. To meet it: put the control on the landing screen, use sensible defaults instead of choice screens, replace confirmation pop-ups with an undo message for reversible actions, and turn multi-step wizards into one step. Do not add new screens or tabs to meet the rule. Apply it to every future change. The rule comes from CMPGN: "Everything in cmpgn should take no more than 2 clicks to execute." Keep the action-by-action table in `docs/two-click-audit.md` current.

## User preferences

(None recorded yet.)

## Post-demo delivery notes

### Item 1: sign-in reliability, December 1, 2026

- Saved restore point `auth-fix-before`. Nothing published.
- Existing JWT cookies, database session cookies and Bearer credentials now
  agree with the sign-in check. All real sign-in paths set the shared secure
  backup cookie. Same-origin recovery restores the original token, without
  extending expiry or granting cookie-only access to normal writes.
- Fixed a database-error handler that incorrectly returned an invalid-session
  response. Server failures now leave valid browser credentials intact.
- Tests passed: 154 frontend suites, 815 tests and one snapshot; 2,727 backend
  tests with 159 skipped; 20 release browser checks plus four recovery checks
  covering UpSprint/Fulton Grace at 1280px/390px, including reload and new tabs;
  96 marketing browser checks; app and marketing production builds.
- Restart tests passed for existing JWT and database sessions through a stopped
  process, new revision and concurrent instance. Blank signing configuration
  fails closed. Test services used isolated local data and throwaway keys.
- The first full backend run exposed one existing Settings demo-description
  wording mismatch. Corrected it to the existing vocabulary contract and reran
  both full suites successfully. A combined build/browser command later hit its
  shell time limit without a failing assertion; the browser rerun passed all 24.
- Production investigation confirmed 21 auth/me failures during November 30,
  9:50–9:58am Central, but failures predated publish completion and successful
  checks occur before and after. The historical trigger remains unproven; there
  is no evidence establishing secret rotation or a deployment-wide logout.
- Real owner/work-email Google sign-in and the unpublished fix on production
  remain unverified. Detailed evidence: `docs/postdemo-signin-reliability.md`.

### Item 2: Pete-only Meet-style room preview, December 1, 2026

- Kept the older `meet-room-before` restore point and saved the fresh baseline
  as `meet-room-before-dec01`. Nothing published.
- Built an adaptive full-stage grid, large solo view, screen-share stage and
  participant strip, exclusive side panels, compact header timer, centered
  controls and larger native Today dock. Kept media connections, timers,
  access rules and Leave/Undo handlers unchanged.
- Enabled the preview only for the designated Pete account in development.
  Production configuration is untouched and the flag defaults OFF, even if
  this code is published without separately enrolling anyone.
- Tests passed: 156 frontend suites, 825 tests and one snapshot; 2,732 backend
  tests with 161 skipped; app/marketing builds; 24 final flag-OFF release and
  recovery checks; four real-browser cross-tab timer checks.
- Two four-account media checks passed on the local compiled app using
  UpSprint/Fulton Grace origins at 1280px, 1440px and 390px. They covered decoded
  video/audio, screen sharing, panel changes, More/Escape, native dock/full-screen
  transitions and Leave/Undo, with contrast, 44px targets and viewport bounds.
- Screenshot review caught inherited entry-card spacing clipping the room
  footer. Reset that margin only when the preview is present, rebuilt and
  repeated both media checks and the final 24 release checks successfully.
- Cameras/microphones were synthetic, with a real disposable local SFU. This
  does not certify physical devices or the hosted network. The old info-only
  dock for minimized `/join/:id` sessions remains info-only; no media ownership
  was moved. Details: `docs/postdemo-meet-room.md`.

### Item 3: Room controls and Your people, December 1, 2026

- Saved restore point `room-fixes-before`. Nothing published.
- Added always-visible invitations with host colors and a sign-in return path,
  large current Commitment with Done/Next and inline empty entry, a large solo
  dial, simpler More toolbar and phone layout. Today choices also update
  roommates while the Room is docked, without changing timer logic.
- Added Your people with up to eight authorized favorites/recent Sprint partners,
  live focus dots, Messages targeting and actual in-app Room invitations.
  Kept message focus protection, blocks and organization privacy intact.
- Fixed Fulton Grace's missing live dot using a separately authorized private
  roster read. Private Rooms remain absent from the public catalogue.
- Tests passed: 161 frontend suites, 847 tests and one snapshot; 2,744 backend
  tests with 161 skipped; app production build; 24 release/sign-in checks;
  eight cross-tab timer checks. Marketing build and 96 marketing browser checks
  passed earlier in this delivery, with no later marketing-source changes.
- Two compiled-app media checks passed on UpSprint/Fulton Grace origins at
  1280px, 1440px and 390px. Four accounts covered actual local video/audio
  transport, sharing, task cycling, remote updates, panels, dock and Leave/Undo.
  An idle fifth account covered empty state, favorites, Message and invitation.
  Recovery used an explicit simulated deadline; cameras/mics were synthetic.
- An initial release launch used a missing downloaded browser. Repeated with
  the installed Nix Chromium; all release and timer checks passed.
- The preview remains Pete-only in development and OFF by default in production.
  Physical devices, mobile Safari and the production network are not certified.
  Older join-only records are not guessed into coworking history.
- GitHub push is held because historical credential rotation is unverified.
  No history was uploaded or rewritten. Detailed evidence and screenshot
  locations: `docs/postdemo-room-controls.md`.

### Item 4: Today header and homepage metadata, December 1, 2026

- Saved restore point `small-fixes-before`. Nothing published.
- The one-screen Today header now matches its existing 1120px laptop content
  at 1024px and wider. Other screens keep their previous header cap; phone
  layouts remain unchanged.
- The main homepage search/social description is now: "Do focused work in timed
  Sprints with others, share Commitments and see your progress." Backend and
  prerendered metadata agree. No visible homepage copy or Fulton Grace headline
  changed.
- Tests passed: 161 frontend suites, 848 tests and one snapshot; 2,745 backend
  tests with 161 skipped; app and marketing production builds; 26 compiled-app
  release/recovery/public-page checks; eight cross-tab timer checks; 96 marketing
  browser checks.
- Browser checks covered UpSprint/Fulton Grace Today at 1280px and 390px, matching
  header/content edges and no horizontal overflow. Fulton Grace's signed-out
  page retained its headline, four-agent preview, three How it works visuals,
  leadership sample, earlier information, blue styling and working sign-in.
- The first backend run overlapped the marketing rebuild and imported without
  generated public routes. It also caught one old description expectation.
  Updated that expected copy and reran after the build: all backend tests passed,
  with no application route changes.
- Screenshots: `generated-artifacts/fg-signin/*-today-*.png` and
  `generated-artifacts/fg-dark-hero/`. Logs: `generated-artifacts/small-fixes-*`.
  GitHub push remains held for the historical-credential review.

### Item 5: outreach and notes, earlier block on December 1, 2026

- Saved restore point `phase4-before`.
- Not implemented. The requested authoritative Phase 4 text is absent from
  workspace documents, attachments, available Git history and saved task plans.
  The saved plan explicitly requires that source before inventing missing rules.
- The brief names the desired controls, but does not settle which contacts form
  the list, what the monthly goal counts, eligible working dates, or the precise
  monthly rollover and daily rounding rules. These affect real contact work and
  must be agreed in plain language before implementation.
- No outreach interface, scheduled work or notes migration was introduced.
  Existing notes remain untouched. No half-built outreach feature can appear.
- No code changed for this item, so item 4's passing checks remain valid.
  Continued to the approved accessibility pass rather than stopping the queue.
- This historical block is resolved by the approved-spec delivery below.

### Item 6: accessibility, December 1, 2026

- Saved restore point `a11y-before`. Nothing published.
- Added named, keyboard-contained dialogs with Escape and safe focus return
  across the active pop-ups. Kept navigation menus nonmodal and live video
  Rooms as stages. Updated touch targets and icon labels without a redesign.
- Fixed older partner muted/error contrast and accent-wash opacity tokens.
  The marketing focus quiz now opens only from its explicit link.
- Tests passed: 163 frontend suites, 852 tests and one snapshot; 2,745 backend
  tests with 161 skipped; app and marketing production builds.
- All 26 release/recovery/public-page checks passed. All 16 new accessibility
  browser cases passed: signed-in UpSprint/Fulton Grace at 1280px/390px in light
  and dark mode, plus request-only quiz checks on all four hosts.
- Eight cross-tab timer checks and all 96 marketing browser checks passed.
  Two four-account media checks passed on UpSprint/Fulton Grace, including
  desktop/phone layouts, decoded audio/video, invitations, sharing, panels,
  current Commitments, Your people, native dock and Leave/Undo.
- Verification caught and fixed dialog-wrapper errors and a real nested-select
  bug: a dropdown could move between pointer-down and pointer-up, letting a
  duplicate backdrop-click handler dismiss its parent. A new regression test
  and the built-browser dropdown/Escape checks now pass.
- Updated native keyboard fixtures and vocabulary assertions for shared dialog
  semantics. The first browser batch passed 40 cases; its two new Fulton Grace
  public fixtures incorrectly supplied a community rather than brokerage
  organization. Corrected only those fixtures and reran both successfully.
  No Fulton Grace homepage change was needed.
- Compared 209 existing request calls across 68 changed UI files; their
  structure stayed unchanged. No backend application, data-model, route, timer,
  auth, billing or access logic changed. The separate Today redesign stays held.
- Media used synthetic cameras/microphones and a disposable local SFU.
  Physical devices, real Google login, screen readers and the production
  network are not certified. This is not a full WCAG audit.
- Restarted the frontend workflow and reviewed the running public page and
  compiled Today/Room screenshots. Detailed scope and limitations:
  `docs/postdemo-accessibility.md`. Evidence: `generated-artifacts/a11y-*`,
  `generated-artifacts/a11y/` and `generated-artifacts/meet-room-audits/`.
- At this point items 3, 4 and 6 were complete and item 5 was blocked. The later
  delivery below resolves that block. GitHub push remains held for the
  historical-credential review.

### Item 5: outreach and private notes completed, December 1, 2026

- Saved fresh restore point `phase4-before-approved`, preserving `phase4-before`.
  The owner supplied the authoritative spec after item 6. Nothing published.
- Added the monthly contact plan, tag/selection/import entry, working-date
  choices, visible goal cap, Today's contacts, Done/Note/Skip, daily/monthly
  progress, capped rebalancing, morning repair and month-end summary.
- Done counts a contact once per month, including concurrent retries. Unfinished
  work goes first next working day; overflow is shown rather than overloading
  the day. No automatic carry into a new month.
- Added call blocks using the existing timer and 30/45/60/75 choices. What's
  next cycles the day's contacts. No timer internals changed.
- Added the private Notes side sheet from Today/account menu, search and
  filters, in-place source details and inline Today note counts. Existing notes
  stay in their original storage and are aggregated at read time.
- `outreach_notes` defaults OFF, with the original single-account development
  preview only. Existing People permissions remain in force. Production Outreach
  and all billing, sign-in and leader privacy rules remain unchanged.
- Final checks passed: 164 frontend suites, 856 tests and one snapshot; 2,763
  backend tests with 165 skipped; both production builds; 42 combined release/
  accessibility cases; eight cross-tab timer checks; 96 marketing browser cases.
- Four compiled-app, real-data outreach journeys passed on UpSprint/Fulton
  Grace at 1280px/390px, including saves/reload, call blocks/cycling, notes,
  Skip, legacy sources, account-menu entry, flag OFF and no horizontal overflow.
- Corrected browser fixture startup/teardown and valid-domain setup. A browser
  batch that overlapped rebuilding assets was rerun on a stable build; all 42
  final cases passed. No production access check was weakened.
- Restore point after delivery: `phase4-after`. Details and evidence:
  `docs/postdemo-outreach-notes.md`. Physical phones, actual owner Google login,
  live Google imports and the production network are not certified.
- Items 3, 4, 5 and 6 are complete. GitHub push is still held for the documented
  historical-credential review. The separate Today redesign stays on hold.

### Two-account production Room rollout: configured, owner publish required

- The owner approved enabling the new Room, Room controls and Your people for
  exactly `peter@1691inc.com` and `peter@fultongrace.com`, after Outreach and Notes
  is finished. Item 5 is complete. Saved `room-two-account-rollout-before`
  before this configuration-only delivery. Nothing published.
- The flag is configuration-controlled in `backend/services/feature_flags.py`.
  A database `true` override alone cannot enroll anyone in this restricted
  preview. Both production configuration keys were initially unset.
- Set and reread only these production-scoped configuration values through the
  environment configuration tools:
  - `MEET_ROOM_LAYOUT_MODE=allowlist`
  - `MEET_ROOM_LAYOUT_EMAILS=peter@1691inc.com,peter@fultongrace.com`
- A targeted read-only check of the external production MongoDB confirmed both
  accounts exist and neither has an explicit Room opt-out. No database record
  needed changing. No accounts were created and no other member was enrolled.
- The actual flag resolver passed a configuration check: both approved emails
  ON, an unrelated email OFF, an explicit opt-out OFF.
- These production configuration changes require a publish to reach the running
  app. The owner must publish; the agent must not. Afterward verify both accounts
  receive `meet_room_layout=true` and an unrelated account receives false.
  That live verification has NOT been performed.
- To switch both accounts OFF, set production `MEET_ROOM_LAYOUT_MODE=off` and
  have the owner republish. To remove just one account, remove only that email
  from production `MEET_ROOM_LAYOUT_EMAILS`, retain `allowlist` mode, and have
  the owner republish. Recheck the server flag after reload.
- No other feature flag or production `outreach_notes` value was changed.
  No application code changed in this configuration step; the item 5 checks
  remain valid. This is prepared enrollment, not a claim that the live Room
  preview has activated before the owner's publish.

### One-account production Outreach rollout: ready for owner publish

- The owner approved Outreach and Notes for `peter@1691inc.com` only. A targeted,
  read-only check of the external production database found that account and
  confirmed it has no explicit `feature_flags.outreach_notes=false` opt-out.
  No account data was written.
- Set and reread only these production configuration values:
  - `OUTREACH_NOTES_MODE=allowlist`
  - `OUTREACH_NOTES_EMAILS=peter@1691inc.com`
- `peter@fultongrace.com` and all other accounts are excluded. Both Room keys
  remain unchanged: `MEET_ROOM_LAYOUT_MODE=allowlist` and its existing two-account
  email list. No other flag was changed.
- **Ready for the owner's publish.** Nothing published. Configuration needs
  an owner publish before the running production app picks it up. This is not
  a claim that Outreach is already live for that account.
- To switch it OFF: set production `OUTREACH_NOTES_MODE=off` and have the owner
  republish. Do not change the Room keys. After publish, verify the owner's
  Outreach flag is true and the Fulton Grace account and an unrelated account
  both receive false. That live verification has not been performed.

### Today: timer and Commitments first, December 1, 2026

- Saved restore point `today-timer-first-before`. No publish initiated by the
  agent. The shared placement applies on all hosts, independent of either
  preview flag; the broader held Today redesign remains held.
- Today now begins with the timer and Commitments. Only logo/account stay in the
  header. Existing Share/Help/workspace/notification utilities, trial and DND
  notices, prompts, Progress, Team/Circle/Your people, invitations, Google
  connection information, outreach/Notes and the active Room dock are below both.
- Phone Room controls stay in normal flow and wrap, not over the timer. Kept
  the original actions, access and media ownership. Timer and Commitment
  controls remain with their primary sections. No new screens or tabs.
- Updated DESIGN.md and `docs/two-click-audit.md`; moved actions retain direct
  one- or two-click paths. Unrelated old audit limitations are not claimed fixed.
- Final checks passed: 164 frontend suites, 857 tests and one snapshot; 2,763
  backend tests with 165 skipped; app/marketing builds; 58 combined release,
  recovery, public-page, accessibility and layout cases; eight cross-tab timer
  checks; 96 marketing cases; four real-data Outreach journeys; two four-account
  Room/media journeys.
- The 16 new layout cases cover UpSprint/Fulton Grace at 1280px/390px with all
  four Room/Outreach flag combinations. Real-data cases also check valid ON/OFF
  accounts. Room checks confirm the dock stays below the work and still supports
  invitations, audio/video, task sync, expansion and Leave/Undo.
- Screenshots and exact limits: `docs/postdemo-today-work-first.md`. All test
  services were isolated. Physical phones, actual owner Google login and live
  production activation were not certified. No production account data changed.
- A publish checkpoint appeared during work; these results cover the final
  workspace, not a claim about which UI revision is currently live. The Outreach
  allowlist above was prepared afterward and is ready for the owner's publish.
- GitHub push remains held for the documented credential-history review.

### Compact personal progress on Today, December 3, 2026

- The owner chose the progress summary only, not the larger uploaded audit.
  Saved `today-personal-progress-before`; used `feature/today-personal-progress`.
  Nothing published and no production data or configuration changed.
- Added private completed Sprints, distinct completed Commitments and recorded
  focus minutes above the current Commitment and primary action. This week is
  the default in the member's timezone; Today and matching Results take one
  click. Results now has the same totals, chronological history and daily detail.
  Existing deeper tools remain available on demand.
- Kept genuine zeros, explicit loading/unavailable states and usable Sprint
  controls on failure. Optional weekly goals use only a stored explicit goal.
  Saved Sprints, Results and Commitments refresh the numbers automatically.
- Compacted only Today's dial and spacing to preserve initial-viewport
  Commitment/Start visibility. Removed the duplicate lower progress row.
  Room dials, timer logic, access, billing and sign-in are unchanged.
- Final checks passed: production app build; 166 frontend suites, 869 tests and
  one snapshot; 2,776 isolated backend tests with 165 skipped; all 20 release
  browser checks; four new compiled-app journeys on UpSprint/Fulton Grace at
  1280px and 390px. Browser journeys include actual Start, finish and record-Result
  controls, matching selected Results, live refresh, unavailable-state recovery
  and no horizontal overflow.
- The first backend run hit a shared demo-fixture count mismatch. Isolated
  checks and the complete second run passed without changing that fixture or
  application behavior. Initial viewport checks caught and corrected mobile
  spacing before the final build and passing browser run.
- This is the explicitly approved exception to the earlier timer-first and
  Results-only placement rules. The broader Today redesign stays held.
- Details and limits: `docs/today-personal-progress.md`. Screenshots and logs:
  `generated-artifacts/personal-progress/` and
  `generated-artifacts/personal-progress-*.log`. Physical phones, mobile Safari
  and live production sessions were not tested.

### Combined progress and mentor-booking review, December 3, 2026

- Confirmed the merged mentor-booking work and personal progress summary are
  both in the current workspace. No application changes or regression fixes
  were needed. Added six browser regression cases and this verification record.
- Both production builds passed. Full frontend: 167 suites, 873 tests and one
  snapshot passed. Full isolated backend: 2,785 passed, 165 skipped.
- All 38 compiled-app browser checks passed: 20 release checks, four Today/
  matching Results journeys on UpSprint/Fulton Grace at 1280px/390px, 12 mentor
  scheduling cases and two calendar invitation/cancellation cases.
- The new mentor cases cover consent/revocation, saved state after reload,
  provider failure without losing verified state, leadership privacy and phone
  overflow. Python compilation and the installed Calendly SDK import passed.
- Separate real Calendly-account booking verification remains open. These
  checks used local fixtures/mocks, not real external bookings. Physical
  devices and production sessions were not certified.
- Normal GitHub delivery extends `feature/today-personal-progress` in
  `Pmoul1691/uppsprint-1226` with the combined code. GitHub main stays unchanged.
  Nothing published; no production data, settings or secrets changed.
- Evidence and scope: `docs/combined-progress-mentor-verification.md` and
  `generated-artifacts/combined-review-*.log`.

### Today: direct Room button and top Room dock, December 4, 2026

- Saved `today-room-top-before-20261204`. Nothing published and no production
  data, secrets or preview enrollment changed.
- Replaced the one-screen Today "With others" checkbox with the secondary
  "Join/ Start a room" button. It joins the existing available Room directly,
  uses the existing Rooms chooser when no Room is available, and returns to an
  already joined Room. Joining no longer requires pressing Start Sprint.
- Moved the existing active Room dock above the progress summary and timer on
  desktop and phone. This is an owner-approved exception to timer-first
  placement, shared by every host. Kept the media owner, Room controls, timer
  logic, privacy and access checks unchanged.
- Updated DESIGN.md and the two-click audit. No new screen, tab or menu level.
- Passed: app production build; 167 frontend suites, 874 tests and one snapshot;
  full isolated backend suite, 2,785 passed and 165 skipped; 20 release checks,
  four progress/Results journeys, eight accessibility cases, and 16 existing
  layout cases on UpSprint/Fulton Grace at 1280px/390px.
- A new opt-in browser test passed all eight real-data Room journeys: both
  hosts, both widths, Room preview ON/OFF. It checks the direct button, a
  connected local media transport, dock above timer, no overflow, expand,
  return and Leave with Sprint start still available.
- The first frontend run caught an old test expecting no Room button. Updated
  that expectation; the complete rerun passed. New browser-harness retries fixed
  synthetic camera setup and in-flight request cleanup, not application code.
- Screenshots: `generated-artifacts/today-room-top/screenshots/`. Logs:
  `generated-artifacts/today-room-top-*.log`. These are isolated local checks,
  not certification of physical phones, real devices or the hosted network.
- Normal GitHub delivery continues on `feature/today-personal-progress` in
  `Pmoul1691/uppsprint-1226`. Main and the published app remain unchanged.

### Homepage link-preview snapshot, December 4, 2026

- Replaced only `og-home.png` with the running signed-out homepage hero at
  1408 × 768, device scale 1, after fonts and visible images loaded. No dialogs
  were present. PNG size: 138,549 bytes.
- Updated homepage Open Graph/Twitter image versions to `v=2026-12-04` and
  accurate image alt text in the backend, marketing metadata and app shell.
  Homepage copy and other pages' images remain unchanged.
- Marketing production build passed; all 28 SEO metadata/lockstep tests passed.
  A Slackbot-user-agent fetch against the local backend returned exactly one
  `og:image` and one `twitter:image`, both using the new canonical image URL.
  The local image returned 200 with `image/png`; dimensions remain 1408 × 768.
- Nothing published. The public URL will serve the new snapshot only after
  the owner publishes. Slack may retain previews for previously shared links.
- Follow-up publish-readiness checks passed: all 96 marketing browser checks,
  a fresh app production build, and all 20 release browser checks against that
  built app. The release script also passed all 20 checks against the running
  development app. Its earlier ESLint-plugin startup failure did not recur when
  reusing a ready server; no application or dependency fix was needed.
  Logs: `generated-artifacts/og-preview-app-build.log`,
  `generated-artifacts/og-preview-release-checks.log` and
  `generated-artifacts/og-preview-built-release.log`. Nothing published.

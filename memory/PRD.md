# Ultradia - Product Requirements Document

## Original Problem Statement
Build a category-defining SaaS platform for real estate professionals called "Ultradia" based on the Ultradian Rhythm productivity method. Brand: warm ivory (#FDFAF4), Playfair serif, gold accents, crimson CTAs. Strict copy rules (no em-dashes, no AI tells).

---

### Navigation hardening + universal pre-sprint Commitments popup — Jun 3, 2026 (iter 106, frontend 100% functional PASS)

**PART A — No one stranded (navigation audit + fixes):** Full route audit found in-app nav solid (tabs + logo→Focus + Back-to-Focus + mobile nav + room minimize-dock) and all marketing/legal/content pages already carry a nav (UltradiaNav / Navigation / PageLayout). Two real dead-ends fixed:
- **PickPlanPage paywall trap** → added an escape: `pick-plan-signout` (clears token+user, →'/'), `pick-plan-support` (mailto), and a clickable `pick-plan-logo-home`. Trial-expired users can now leave.
- **AuthPage** → logo (`auth-logo-home`) now navigates to '/'.

**PART B — Commitments popup before EVERY session (option a):** The up-to-3 commitments ritual now also gates the Focus page, not just rooms.
- `SprintSetupModal.jsx` gained 3 commitment inputs (`sprint-setup-commitment-1/2/3`, #1 pre-filled with the task title) alongside the duration/break pickers.
- `useFocusState.js`: `startTask` is demoted to just open the modal, so **every** start path (What's Next AND clicking an existing committed task) flows through the popup. `handleSprintStart` now starts the timer, sets `sessionCommitments` for live display, PUTs `started_at`/`in_progress`, and POSTs the NEW commitment lines (those ≠ active task) as real commitments tagged to the current sprint slot (verified 200, never 422).
- `ActiveTimerCard.jsx`: renders a live "This sprint" block (`sprint-commitments-live`) during the focus phase.
- Verified end-to-end: popup → timer + live commitments + persistence (new commitment appears in Today's Commitments/Results after reload).

Note: testing agent left two seed commitments on Peter's account (TEST_followup_calls, TEST_email_sweep) + the roadmap task in_progress.

---


### "Cold Calling" → "Prospecting" rename + SprintRoomModal split refactor — Jun 3, 2026 (iter 105, frontend 100% PASS)

- **Copy rename:** every visible "Cold Calling" / "Cold Calls" / "cold called" → "Prospecting" / "Prospected" / "prospecting calls" across `RoomsMarketplacePage.jsx` (filter chip label + "Morning Prospecting" sample), `ScheduleRoomModal.jsx` (category label), `FeaturesPage.jsx` + `CommunityPage.jsx` (demo copy). The internal category **key `cold_calling` is intentionally preserved** (backend enum/validation/seed + `data-testid` stable) — only human-facing labels changed.
- **Refactor (no behavior change):** split the 942-line `SprintRoomModal.jsx` into `components/sprintRoom/`: `RoomChrome.jsx`, `ParticipantGrid.jsx`, `WorkingOnPanel.jsx`, `ObjectivesSidebar.jsx`, `ScreenSharePresenter.jsx`, and shared `roomShared.jsx` (`parseMeta`, `useRoomTick`, `useCountdown`). `SprintRoomModal.jsx` is now 299 lines (modal shell + ChooseStep + ErrorStep) and re-exports `{ RoomChrome, ChooseStep, ErrorStep }` so `SprintRoomContext`'s import surface is unchanged. Verified end-to-end: the live room interior mounts + edit-commitments propagation still works.

---


### Edit commitments mid-room + public "live now" Live-Rooms count on /rooms — Jun 3, 2026 (iter 104, backend 3/3 + frontend 100% PASS)

- **Edit commitments mid-room (any room):** New "Commitments" control-bar button (`sprint-room-edit-commitments-btn`) opens an editor overlay (`commitments-editor`, inputs `edit-commitment-1/2/3` pre-filled from current metadata; `save-commitments-btn` / `cancel-commitments-btn`). Save calls `localParticipant.setMetadata({...meta, commitments})`; `useRoomTick` now also listens to `RoomEvent.ParticipantMetadataChanged` so the roster + per-tile commitments live-update for everyone with no rejoin. (`SprintRoomModal.jsx` RoomChrome.)
- **Public Live-Rooms pulse on /rooms hero:** New **public** (no-auth) `GET /api/live-rooms/live-count` → `{count, by_room}` via a single LiveKit pass (`_all_live_counts`, mounted before the authed list endpoint). New `LiveRoomsPulse.jsx` pill in the `RoomsMarketplacePage` hero (`rooms-live-rooms-pulse`): always renders an inviting "Live rooms are open right now · Drop in →" CTA (upgrades to a live headcount when >0), linking authed users to `/app` and visitors to `/auth?mode=register&next=/app`. Polls every 60s, respects `document.hidden`.
- Tests: `backend/tests/test_live_count_iter104.py` (3/3). ⚠️ Preview only — REDEPLOY for ultradia.io.
- Known follow-up (non-blocking): `SprintRoomModal.jsx` is ~942 lines — split RoomChrome/WorkingOnPanel/ParticipantGrid into separate files later.

---


### Always-on Live Rooms + pre-entry Commitments popup + landing Method explainer — Jun 3, 2026 (iter 103, backend 6/6 + frontend 100% PASS)

User asked for: (1) always-on open "Live rooms" (up to 25 people, auto-overflow), (2) a pre-entry popup to add up to 3 "Commitments" visible to others, (3) a landing-page Ultradian Method description. User choices: a mix of one **freeform "Open Focus"** room + **themed rhythm rooms**; global/public (not team-gated); one room auto-spawns Room 2/3… at 25; popup prompts up to 3 but allows fewer + pre-fills from Focus commitments; commitments shown **both** per-tile and in a shared roster.

**Always-on Live Rooms (NEW)** — `backend/routes/live_rooms.py`:
- `GET /api/live-rooms` (authed): 4 global rooms — `open-focus` (freeform), `deep-work`, `creative`, `admin` (rhythm). Returns live occupancy + instances + phase. Rhythm rooms run a **global rolling 75/15 clock anchored to the Unix epoch** so everyone worldwide shares the same phase.
- `POST /api/live-rooms/{key}/join` (authed): **overflow routing** — picks the first `live-{key}-N` instance with < 25 participants (via LiveKit `list_rooms`), else spawns the next index; idempotent `CreateRoomRequest(max_participants=25, empty_timeout=4h)`. Embeds up-to-3 sanitized commitments in LiveKit participant **metadata** so the room sees them. Mounted in server.py optional-routers loop.
- Frontend discovery: `components/coworking/LiveRoomsSection.jsx` (cards w/ occupancy + phase pills + Join), inserted into `CoworkingPage.jsx` (both team + non-team returns), polls every 30s (respects `document.hidden`). `lib/rollingCycle.js` mirrors the backend clock.

**Pre-entry Commitments popup (NEW, ALL rooms)** — `SprintRoomContext.jsx` + `SprintRoomModal.jsx`:
- `ChooseStep` now generic + captures up to 3 commitments (`room-commitment-1/2/3`), pre-filled from the user's Focus commitments (`prefillCommitments`), editable, enter-with-fewer allowed.
- `openLiveRoom()` added to the global provider; `handleEnter` branches sprint vs live; rhythm ticker recomputes from `computeRollingPhase` (loops forever, never "closed"); freeform stays `open`. `/api/sprint-rooms/join` also accepts `commitments` now ("any room").
- In-room visibility (**both**): `ParticipantGrid` shows each tile's commitments (`sprint-room-tile-commitments-{id}`); new `WorkingOnPanel` roster (`live-room-roster`) for live rooms (sprint rooms keep ObjectivesSidebar). New `open` phase handled (default-mute + self-unmute, screen-share allowed via `canShare`, chip "OPEN ROOM · FOCUS FREELY", MinimizedDock label).

**Landing Ultradian Method explainer (NEW)** — `LandingPage.jsx` `landing-method-explainer`: 3 cards (The 90-minute cycle / 75 min focus / 15 min recover) + retained "See the full method →" link to `/method`.

Tests: `backend/tests/test_live_rooms_iter103.py` (6/6). The multi-participant LiveKit interior was code-reviewed + the single-user shell verified live. ⚠️ Preview only — REDEPLOY for ultradia.io.

---


### P1 + P2 roadmap batch — mic autonomy, break status, in-room tasks, custom duration, network-noise fixes — Jun 3, 2026 (iter 102, 100% frontend PASS + backend pytest 4/4)

User: "Do all of P1 and P2" (approved full self-unmute mic autonomy).

**P1 — Sprint Room (`SprintRoomModal.jsx`, shared by `RoomJoinPage.jsx`):**
- **Default-mute + self-unmute (reverses enforced silence).** Mic now starts MUTED on entering a focus/warmup window (transition-scoped via `prevPhaseRef`, NOT a continuous force-mute) and auto-unmutes when the break begins. New mic toggle button (`sprint-room-mic-btn`) calls `localParticipant.setMicrophoneEnabled` so anyone can self-unmute during focus and stay unmuted. `LiveKitRoom audio={phase==="break"}`. Backend join grant already permits mic publishing (no source restriction); the admin `update_phase` escape hatch was updated to always allow mic (`can_pub_mic = True`). Focus phase chip changed "MIC MUTED" → "FOCUS · HEADS DOWN".
- **Break status + Break button** (`sprint-room-break-btn`): toggles a `status:'break'` participant attribute (`setAttributes`). Per-tile **ON BREAK** badge (`sprint-room-tile-break-{id}`) + honest per-tile **MUTED** badge driven by `p.isMicrophoneEnabled`. New `useRoomTick()` hook subscribes to TrackMuted/Unmuted + ParticipantAttributesChanged so badges actually re-render.
- **Committed tasks in room + "What's next":** ObjectivesSidebar now highlights the first objective as "What's next" (crimson eyebrow + warm bg) and adds a per-objective **Mark done** button (`sprint-room-objective-done-{n}`) that PUTs `/api/commitments/{id} {completed:true}` and advances — execute without leaving the room.

**P2:**
- **Custom sprint duration (hidden advanced option)** in the Focus duration popover (`WhatsNextPanel.jsx`): 5 guided presets stay default-visible; a "Custom duration…" toggle (`duration-custom-toggle`) reveals a number input (`duration-custom-input`, clamped 5–180) + Set (`duration-custom-apply`). Does not compete with the canonical 6-sprint defaults.
- **Intermittent 422 on /api/analytics/track — ROOT-CAUSED + FIXED.** `routes/analytics.py` was mounted BEFORE the legacy routes and its `TrackEvent` required `event_type`, but the frontend sends `{event, properties, session_id}` → 422 on every sprint-start/commitment-save. Also the modular router's `db`/`get_user_from_request` were never initialized (would 500). Fix: mounted `analytics_router` AFTER the legacy exec + `api_router` so the maintained legacy `/analytics/track` (accepts `{event,...}`) serves; modular still uniquely serves `/analytics/landing-hero`. Also relaxed the modular `TrackEvent` model + made auth optional as defense-in-depth.
- **Intermittent 404 on nav-results — FIXED.** `DashboardPage.jsx` called non-existent `/api/circles/my-circles`; switched to `GET /api/circles` (bare array w/ `member_count`, matches the consumer).
- Regression-guarded by `backend/tests/test_analytics_and_circles_fixes.py` (4/4 pass).

⚠️ Preview only — REDEPLOY for production (ultradia.io). The LiveKit room interior is not E2E-testable in preview (needs an active sprint window + media); verified by code review + lint + the testable surfaces.

---



### Native presence + "looking for a partner" matchmaking (focus-group #6) — Jun 3, 2026

- **In-product replacement for the WhatsApp "who's available right now?" group.** New `routes/presence.py` (registered as optional router): `POST /api/presence/heartbeat` (mark online, optional looking flag), `POST /api/presence/looking` (broadcast/clear partner status), `GET /api/presence/available` (global online list + lookers, excludes self, lookers-first). Presence collection upserts `{user_id,name,picture,team_id,last_seen,looking_for_partner,looking_since}`; "online" = pinged within 90s. Indexes on user_id (unique) + last_seen.
- **App-wide heartbeat** in App.js (pings every 45s while authed + tab visible) so anyone with Ultradia open shows as online.
- **"Who's around" panel** (`components/coworking/PresencePanel.jsx`) at the top of the Sprint Rooms (Live) view: online face-pile + count, a gold **"Looking for a partner"** broadcast toggle (→ crimson "· live"), a highlighted **"LOOKING FOR A PARTNER RIGHT NOW"** list with a per-looker "Create a room" CTA, and a **sonner toast** when a new person starts looking. Verified: render, online count, lookers list, toggle persists; backend `tests/test_presence.py` (2 passed).
- ⚠️ Preview only — REDEPLOY for production.


### Navigation clarity (no feature creep) + focus-group roadmap captured — Jun 3, 2026

**Built now (small, validated navigation only):**
- **"← Back to Focus" button atop every non-Focus page** (Results/Sprint Rooms/Commitments/etc.) via `renderPage()` in App.js (`data-testid="back-to-focus-btn"`), shown only when `activeTab !== 'Focus'`. Verified.
- **Room "Leave" now has a no-popup two-tap confirm** ("Leave" → "End session?" → ends), so users stop losing the room by accidentally hitting Leave instead of "Back to Focus" (which keeps it running). `SprintRoomModal` RoomChrome.
- **Return-to-room dock made more prominent** (gold ring + shadow, label "Tap to return to your room →"). `SprintRoomContext` MinimizedDock. NOTE: the room already supported "Back to Focus" (minimize, keeps LiveKit alive) + a global return dock; this was a clarity fix, not new capability.
- ⚠️ Preview only — REDEPLOY for production.

**Focus-group roadmap — DEFERRED per user ("no feature creep until stable, no bugs"):**
- T1 #1 Committed-tasks-in-room (partially done via objectives sidebar; gap = live "What's Next" in room). #3 Default-mute + self-unmute (🚩 reverses enforced-silence). #4 Break status + Break button on tiles.
- T2 #5 Custom sprint duration behind guided defaults (🚩 keep advanced/hidden). #6 Native presence + "looking for a partner" matchmaking (replaces the WhatsApp coordination job; highest strategic value).
- T3 #7 Notion/Todoist/Asana read-sync (Notion first, 🚩 keep focus page simple). #8 Slack presence/check-in webhooks + start/join. #9 WhatsApp → SKIP (heavy API for a presence signal; #6 solves it in-product).


### Trial-first paywall + Stripe "broken link" fix — Jun 3, 2026

- **Defer the paywall to the END of the 7-day trial (no plan prompt on first login).** Root cause: new users were created with `subscription_status: "needs_checkout"` → `requires_checkout=true` → forced to `/pick-plan` immediately. Fix: (1) creation now sets `"trialing"` (`routes/magic_link.py`, `server_legacy_routes.py` email signup); (2) the single gate `get_current_user` now treats both `trialing` AND legacy `needs_checkout` users as in-trial (full access) until `trial_expires_at`, then flips to `expired` → `requires_checkout=true`. `requires_checkout` no longer includes `needs_checkout`. This auto-heals existing stuck users. Verified: mid-trial → requires_checkout=false; expired → true.
- **Stripe "pay link broken" — was NOT the Stripe endpoint** (checkout returns a valid `cs_live_…` and redirects to the real Stripe page). Actual cause: `FirstTimeOnboarding` (App.js top-level, all routes) overlaid `/pick-plan` and intercepted the "Continue" button → "nothing happens". Fix: gate it off `location.pathname === "/pick-plan"` and `/subscription/*`. Also removed an unneeded `credentials:'include'` from the `PickPlanPage` checkout fetch (it uses Bearer auth) to avoid a cross-origin CORS-with-credentials failure (`allow_origins=['*']` + `allow_credentials=True` is invalid for credentialed requests) — the likely production "error appears" case. Verified: plain click on /pick-plan now redirects to checkout.stripe.com.
- ⚠️ Both fixes are in PREVIEW — REDEPLOY required to reach production (ultradia.io).


### FOUNDATION: Canonical six-sprint Ultradian Method + sprints-per-day — Jun 3, 2026 (iter 101, 6/6 PASS)

- **Unified the whole app onto the canonical six-sprint architecture from "The Ultradian Method" (Ch. 2)** — 75-min focus + 15-min recovery (90-min block) each, on the user's local clock: 1) Revenue Generation 7:30, 2) Creative & Strategic 9:15, 3) Revenue Rhythm 11:00, 4) Administrative 13:15, 5) Development 15:00, 6) Completion 16:45. Sprints 1–3 non-negotiable, 4–6 flexible. The Focus page previously ran a 3-sprint "ALPHA" drift; `focus/sprintConstants.js` now RE-EXPORTS the single canonical `SPRINT_SCHEDULE` from `utils/constants.js` (added per-sprint `tasks`). Backend `sprint_windows.py` switched to all 6 windows/labels (more joinable sprint rooms). Seeded public rooms renamed to the 3 non-negotiables (`server.py`). `TASK_CATEGORIES` remapped to the 6 sprints (revenue→1, creative→2, relationship→3, admin→4, learning→5, prep→6).
- **Sprints-per-day picker (1–6)** in the Focus `SprintRhythmBar`: user chooses how many of the six sprints they'll run today (1–2 = beginner norm, 6 = "Operational & biological mastery"). Renders only the first N planned sprints. Persists to `localStorage('ultradia-sprints-per-day')` + `PUT /api/user/preferences {sprints_per_day}` (default 2, clamped 1–6 server-side). `getSprintsPerDay/setSprintsPerDay/getPlannedSprints` helpers in sprintConstants.
- **In-room suggested tasks**: `SprintRoomModal` ObjectivesSidebar empty-state now shows the sprint's canonical Chapter-2 tasks (`sprint-room-suggested-tasks`). (Only renders inside a live LiveKit room → not E2E-tested in preview.)
- **Landing hero header** now three lines: "Virtual Coworking. / Collaborative Accountability. / Transparent Execution." `MethodPage` full-day schedule aligned to the 6 canonical sprints.
- Verified: iter 101 = 6/6 frontend PASS; backend round-trips (preferences, 6 windows, seeded room names) curl-verified.


### P3 (partial): Screen-share during the break — Jun 3, 2026

- **Break-only screen-share in Sprint Rooms** (`SprintRoomModal.jsx` → `RoomChrome`, also reused by `RoomJoinPage`). A "Share screen" / "Stop sharing" pill appears in the room header ONLY while `phase === "break"` (the 15-min community window). Uses the existing LiveKit connection via `localParticipant.setScreenShareEnabled()`. An effect force-stops any active share the instant the room leaves `break` (focus/closed/pre) so a screen can never bleed into a focus sprint. New `ScreenSharePresenter` renders the active ScreenShare track (local or remote) as a large bordered presenter tile above the participant grid with a gold "<name> is sharing" chip. Backend already grants `SCREEN_SHARE` (source 3) in the join token — no backend change needed. data-testids: `sprint-room-screenshare-btn`, `sprint-room-screenshare`.
- **NOT yet built (deferred from P3):** "Who's about to sprint" presence row (user chose BOTH /rooms + Focus) and the simple Spotify focus-playlist iframe pin per room. Screen-share live E2E is untestable in preview (needs LiveKit creds + an active break window + getDisplayMedia); verified by lint + no-regression smoke test instead.


### Phase 3 close-out: DashboardPage <600 + /rooms avatar stack + hydration fix — Jun 3, 2026 (iter 100, 5/5 PASS)

- **DashboardPage.jsx decomposed 971 → 529 lines (UNDER the 600 Phase-3 limit).** ALPHA-gated dead UI (How-You-Compare comparison, 4-stat grid + StatCard, weekly-activity charts + sprint-distribution pie, assessment/execution-preview) extracted verbatim into NEW `dashboard/results/alphaSections.jsx` (ComparisonSection / StatsGridSection / ChartsSection / AssessmentSection). Visible bottom block (Recently Completed + Today's Progress) + motivational footer extracted into existing `dashboard/results/sections.jsx` (BottomSection / MotivationalFooter). `recharts` import removed from the page. Behavior identical; Results tab verified unchanged.
- **(P1) Live avatar stack on /rooms hero counter.** `GET /api/coworking/live-counter` now also returns `avatars: [{name,picture}]` (up to 8) for the highest-priority active bucket (live sprinters first, else today's). `LiveCounter.jsx` gained a `showAvatars` prop: renders up to 5 overlapping avatars + "Peter + N others sprinting right now". `/rooms` hero opts in (`showAvatars`); all-zero still renders nothing. Backend guarded by `tests/test_live_counter_avatars.py` (2 passed).
- **(P2) Recurring AddCommitmentModal hydration warning FIXED (root-caused, not deferred).** Real cause: the Emergent dev visual-editor babel transform wraps dynamic JSX (`.map` + `{interpolation}`) in `<span style="display:contents" data-ve-dynamic>` — invalid children of `<select>`/`<option>`, firing validateDOMNesting. Only the Sprint-Slot select used dynamic content (Priority/Time selects are static and clean). Fix: convert ONLY that select to the shadcn Radix `Select` (portal of divs, where spans are valid). Confirmed 0 nesting/hydration warnings on modal open (iter 100). Other two static selects left as-is.


## Recent Updates - Jun 2026

### "Results" nav link + DashboardPage now live & partially decomposed — Jun 2026

- **NEW: "Results" is the 3rd top-nav link** (`dashboard/Header.jsx`): `mainTabs` is now `[{key:"Focus"}, {key:"Sprint Rooms"}, {key:"Dashboard", label:"Results"}]`. The label shows "Results" while the internal tab key stays "Dashboard" (so the existing renderPage case + TabIcon work unchanged). Desktop + mobile navs updated (mobile grid 2→3 cols; testids `nav-results`/`mobile-nav-results`). Verified live: clicking Results renders the (react-query) DashboardPage. Dashboard is now visible & UI-testable.
- **DashboardPage decomposition (now visible — 1068 → 963 lines):** extracted the two VISIBLE sections (`CompletedTodaySection`, `AverageMetricsSection`) into `dashboard/results/sections.jsx`. Verified live on the Results tab (Completed Today empty state, Avg Sprint/Task Time, Total Completed 96). Remaining DashboardPage blocks are ALPHA-hidden dead code (Charts/Comparison/Assessment/StatsGrid) — low priority.
- **FocusPage <600: still deferred by design** (high-risk logic-to-hook move on the most-used live page; prop-drilling is a smell, not a bug).

## Recent Updates (earlier) - Jun 2026

Verified iteration_96 (backend 6/6 pytest + frontend 100% in-scope, 0 bugs).
- **(P1) "X people sprinting right now" on /rooms hero:** the `/rooms` hero now renders a live social-proof pill next to "Create a room now" wired to the existing `GET /api/coworking/live-counter`. Shows "N people sprinting right now" (crimson pulse) → "N people sprinted today" (gold) → "N commitments closed in 24h", and renders NOTHING when all-zero. `data-testid=rooms-live-counter`.
- **(DRY) `LiveCounter` extracted + reused:** new `src/components/LiveCounter.jsx` (props noun/nounPlural/className/testid; hidden-tab polling guard). CoworkingPage's inline copy removed and replaced with the shared component (testid preserved: `coworking-live-counter`); `/rooms` uses noun "person/people".
- **(DRY) `SPRINT_WINDOWS` single source:** new `backend/sprint_windows.py` (`SPRINT_WINDOWS` + `SPRINT_LABELS`) imported by `routes/sprint_rooms.py`, `routes/coworking.py`, `routes/sprint_syncs.py` (was 3 identical copies). Frontend `SprintRoomFocusCard.jsx` now derives its window map from the single `focus/sprintConstants.js` `SPRINT_SCHEDULE`.
- **(Doc) `/app/PERFORMANCE_CHANGES.md`** created summarizing Phases 1–3 + cleanup.

### Performance Optimization — Phase 3 (Structural Cleanup) — Jun 2026

Two goals: (1) per-route lazy Suspense for bundle chunking, (2) decompose monolith components.
- **Per-route Suspense / bundle chunking: ALREADY COMPLETE** (from the Feb code-split sprint). Verified all heavy tab components are `React.lazy()` in `App.js`: FocusPage, DashboardPage, CoworkingPage, CalendarPage, RelationshipManagementPage, TeamDashboardPage, SprintCalendarView. Each ships in its own async chunk. No further work needed here.
- **FocusPage decomposition (LIVE — 2591 → 1429 lines, ~45%, all slices verified iter 97 + 98, 100% pass):** extracted into `src/components/focus/`: `sprintConstants.js` (ALPHA_FEATURES, SPRINT_SCHEDULE, TASK_CATEGORIES, groupCommitmentsBySprint), `SprintRhythmBar.jsx`, `DndPrimitives.jsx`, `AddCommitmentModal.jsx` (~454), `ActiveTimerCard.jsx` (~268), `CommitmentsList.jsx` (drag-drop + Google Tasks, ~289), `WhatsNextPanel.jsx` (start-sprint hero + settings, ~323). Certified end-to-end: start-sprint countdown, pause/resume/stop, duration/break pickers, Endel toggle, drag-drop reassignment, add-commitment persistence — all behavior-identical.
- **RelationshipManagementPage decomposition (hidden — 1318 → 455 lines, UNDER 600, lint-clean):** fully split into a `relationship/` submodule — `constants.js` (TOUCH_ORDER/LABEL/LONG), `cards.jsx` (6 leaf cards), `LoadMoreButton.jsx`, `ContactRows.jsx` (SimpleContactRow, SixTouchContactRow, ConversationPanel, ConvoItem), `views.jsx` (SimpleView, SixTouchView). All verbatim moves; verified via ESLint no-undef (hidden component, no UI surface).
- **DashboardPage decomposition: DEFERRED** — hidden + most render is ALPHA-gated dead UI, and its `StatCard` closes over theme vars (extraction needs editing dead call sites for zero user value). Low ROI; left intact.
- **FocusPage <600 target: DEFERRED to a dedicated pass (deliberate engineering call).** FocusPage is at 1429 lines (45% smaller, fully verified). Reaching <600 requires lifting ~900 lines of timer/commitments business logic into a `useFocusState` hook / `useFocusContext` — a high-risk move on the most-used LIVE page. The prop-drilling is a code smell, not a bug; not worth risking near launch. Recommended as its own focused, fully-regression-tested effort.
- **Hydration warning (AddCommitmentModal `<select>`): INVESTIGATED — not a code defect.** All three native `<select>` elements contain only valid `<option>` children (no `<span>`); the React dev-stack misattributes a benign dev-only `validateDOMNesting` warning to the modal. Zero behavior/production impact; nothing to fix in static markup.

### Performance Optimization — Phase 2 (Frontend Caching) COMPLETE — Jun 2026

Introduced `@tanstack/react-query` v5 to de-duplicate fetching and right-size polling, with zero user-visible behavior change (verified iteration_95: 100% in-scope pass, 0 bugs).
- NEW `src/lib/queryClient.js`: shared `QueryClient` (staleTime 60s, `refetchOnWindowFocus:false`, retry 1) + `authFetch()` token helper. Wired via `QueryClientProvider` in `index.js`.
- `App.js`: after the post-login parallel `Promise.all`, primes `queryClient.setQueryData(['profile'])` + `(['commitments'])` so the Dashboard/other surfaces reuse the single post-login fetch. Circle live-activity poll now skips work when `document.hidden`.
- `DashboardPage.jsx`: data layer rewritten from a serial waterfall + blanket 30s full-refetch + window-focus refetch → parallel `useQuery` hooks (profile/sprints-stats/community-comparison/commitments/my-circles/assessment) with right-sized `staleTime`/`refetchInterval`; derivation logic preserved verbatim, fed via per-query `useEffect`. populate-recurring now runs once on mount (was every 30s). (DashboardPage remains hidden from nav as required.)
- `context/SprintProgramContext.jsx`: status fetch converted to `useQuery(['sprint-program','status'])`; mutations call `refetchStatus()`.
- Verified: tab-switch Focus↔Sprint Rooms = 0 duplicate refetches; 10s idle on Focus = 0 API calls (no polling storm); provider boots clean.

### Performance Optimization — Phase 1 (Backend) COMPLETE — Jun 2026

Root cause of the "route shadowing" blocker: `routes/circles.py` (the refactored Phase 1 file) was **never registered** in `server.py` and used the wrong prefix (`/circles` not `/api/circles`), so it was dead/unreachable. The live `/api/circles/{id}/detail` is served by `server_legacy_routes.py`. The dead refactor had also drifted the response shape (added `is_member`, dropped `joined_at`, changed `pending_requests` shape) and miscomputed stats (`status=="completed"` + `int()` instead of legacy `completed:True` + 1dp float).

Fix (approach a — low-risk, behavior-preserving): ported the batched optimization **into the live legacy route**, preserving the exact API path, response shape, and values.
- Added `_batch_member_circle_stats()` + `_legacy_current_streak()` in `server_legacy_routes.py`: computes per-member `completion_rate` (1dp float) and `current_streak` for ALL members in 2 aggregations instead of `get_user_profile_with_stats()` (~7 queries) PER member. Circle detail went from ~140 queries (20 members) to ~6 total, regardless of member count.
- Verified live: `/api/circles/circle_670b32d66fcd/detail` returns identical shape; `completion_rate: 88.1` exactly matches the old per-member helper (96/109 → 88.1).
- Connection pooling (`six_touch_health_digest.py` shared `_client`) and bulk-upsert recurring tasks (`digest_scheduler.py` `UpdateOne` bulk_write) were already implemented/active — confirmed.
- `routes/circles.py` left in place (unimported, harmless) to avoid `routes/__init__.py` churn.

## Recent Updates - Mar 2026

### Real joinable public rooms on /rooms (seeded, production-safe) — Mar 2026

User: "make the suggested improvement" — seed real recurring public rooms (hosted by the founder) so /rooms shows genuinely joinable sessions next to the private samples.

**Changes (`server.py` startup hook `seed_public_rooms`):**
- Idempotently upserts 3 recurring PUBLIC Sprint Rooms (privacy=shareable, status=active, stable share_token) owned by the founder account (`SEED_HOST_EMAIL`, default peter@1691inc.com): "Founder's Cold Call Hour" (featured, cold_calling, 8am), "Midday Deep Work" (heads_down, 12pm), "Listing & Admin Power Hour" (admin, 3pm CT). Recurrence window rolls forward each boot so it never expires.
- Also upgrades the host's placeholder title ("Test" → "Founder, Ultradia.io") so the host cards read credibly.
- Runs on EVERY backend boot in every environment → production self-seeds on deploy (no manual DB work). Falls back gracefully if host user missing.
- These surface via existing `GET /api/rooms/discover` (returns 3, featured first) and render on `/rooms` as fully joinable cards (verified `joinableCount: 3`) ABOVE the 6 client-side private samples (`privBadges: 6`). Join URLs use PUBLIC_FRONTEND_URL (ultradia.io) — correct for production.

NOTE: seeded into preview DB now; production gets them automatically via the startup hook after deploy (requires the founder user to exist in prod, which it does).

### Sample "Private" rooms on /rooms (See live rooms) — Mar 2026

User: clicking "See live rooms" (hero secondary CTA → `/rooms`) showed an empty directory on a cold launch. Wanted sample rooms shown, labeled "Private" so a visitor cannot try to enter an empty room.

**Changes (`RoomsMarketplacePage.jsx`):**
- Added `buildSampleRooms()` — 6 representative real-estate rooms with hosts/categories/streaks and `next_occurrences` relative to load (some "Live now" / "Soon" / "Upcoming"). Each flagged `is_sample:true, privacy:"private"`.
- `combined = [...realRooms, ...sampleRooms]` (samples respect category filter) feeds the buckets, so the directory is never empty.
- `isPrivateRoom()` + `LockIcon`: private rooms show a "Private" lock badge and are NON-joinable (join `<a>` replaced by disabled "Private room"/"🔒 Private"; favorite hidden). Verified `joinLinks = 0`, 6 private labels.
- Hero subcopy softened to point at "Create a room now".

### Landing repositioned: universal virtual coworking + de-duplicated — Mar 2026

User: "Sections of the landing page are redundant. I also want to take out the real estate specificity. I want this to become the predominant virtual coworking site."

**De-duplication (`LandingPage.jsx`):** Cut the entire "The Room" section (`landing-room`) — it duplicated the hero room mockup AND re-explained the 75/15/90 mechanic already covered by the hero value strip + "long version." Sections 8 → 7. CoworkRoomMockup now appears once (hero only).

**De-specified to universal coworking** (removed all real-estate copy):
- Hero eyebrow: "For real estate · Never work alone" → "Live virtual coworking · Never work alone".
- Hero "long version": removed "agent / cold-calling / listing prep"; now generic.
- Killer: "Real estate is the loneliest sales job in America" → "Working alone is the loneliest way to do your best work." Body de-sales-ified ("dial" → "start").
- Three Pillars bodies: "agents / thirty calls / your team / coaching" → "people / the thing / the room".
- Method teaser: removed "28 years coaching 1,600+ agents to $2.8B in volume" → generic ultradian-rhythm framing.
- Audiences: "Solo / Teams / Whole brokerage" → "Who shows up / Built for anyone who works on their own" with broad personas: Freelancers-founders-makers · Remote teams · Students & writers.
- Pricing: removed "per agent / 11 seats / brokerage tier 26"; link "See team and brokerage pricing" → "See team pricing".

Verified live (DOM + screenshot): redundant room section gone, eyebrow/killer/audiences all universal, lint clean. NOTE: feature name "Sprint Rooms" retained; only the audience/positioning copy was broadened.



User decision (this is THE launch version): keep only the **Focus** section and **"productivity circles"** (= Sprint Rooms live coworking + the Circles sub-tab). Strip everything that does not support focus + execution. Removal style = HIDE from nav/UI only (code/routes preserved, fully reversible). Keep all plumbing (landing, sign-in/magic-link, pricing/Stripe, onboarding, profile/stats, billing).

**Changes:**
1. **`dashboard/Header.jsx`** — `mainTabs` reduced from `["Focus","Sprint Rooms","Dashboard","Calendar","Relationships"]` → `["Focus","Sprint Rooms"]` (desktop + mobile). Mobile bottom nav `grid-cols-5` → `grid-cols-2`. Hidden from app UI: Dashboard, Calendar, Relationships/CRM (Follow Up Boss), Teams, Coach, Community.
2. **`App.js`** — renderPage `default` case switched from `DashboardPage` → `FocusPage` so the now-hidden Dashboard is never the fallback. Default landing tab already "Focus".
3. **`CoworkingPage.jsx`** — non-team upsell hero "Invite teammates" button (routed to hidden Dashboard) replaced with `<CreateRoomNowButton variant="primary" />`; secondary CTA nulled.
4. Verified authed (Peter JWT): main nav = `['Focus','Sprint Rooms']`, Sprint Rooms renders, Circles sub-tab (`coworking-view-circles`) present = True, Focus renders as default.

**Logo wordmark → Playfair Display (every page):** User wants the header logo to match their logo image. Font identified as **Playfair Display** (already loaded via Google Fonts). Updated wordmark to capital "Ultradia.io", `font-family: 'Playfair Display', Georgia, serif`, weight 600 in: `UltradiaNav.jsx` (marketing), `dashboard/Header.jsx` (app), `Navigation.jsx` (content pages), `PageLayout.jsx` footer. Verified live computed style on preview = Playfair Display 600, font loaded. (User reported still seeing old font on preview; verified server is serving new font, so likely browser cache — asked them to hard refresh; pending confirmation.)

**Sprint Room mockup → Ultradia "Digital Vellum" light treatment:** `CoworkRoomMockup.jsx` rebuilt from the earlier dark Google-Meet-colored version to a brand-own light room (ivory `#FDFAF4` canvas, white tiles, gold-ringed avatars, crimson mic-locked badges, gold-outlined controls + crimson-outlined Leave pill). Legally distinct from Google Meet (no Google colors/logo) and consistent with the real in-app room. Shared across LandingPage / HowItWorksPage / CoworkingPage.



User feedback after v1 above-the-fold rewrite: wanted (1) a new headline, (2) the Sprint Room images above the fold, (3) the room people to look like the Google Meet UI.

**Changes:**
1. **Headline** (`LandingPage.jsx`): "Ship the work you have been avoiding all week." → **"Do the important work you have been avoiding all week."** Crimson emphasis kept on "avoiding all week." Scaled to `lg:text-[3.75rem]` to fit the two-column hero.
2. **Two-column hero**: Hero restructured to `grid lg:grid-cols-2`. Left = headline + vertical value strip + CTAs + fineprint. Right = live Sprint Room preview (`<CoworkRoomMockup />`) now ABOVE THE FOLD. "The long version" explainer stays full-width below. On mobile it stacks copy-then-room.
3. **Google Meet UI redesign** (`ultradia/CoworkRoomMockup.jsx`, shared by LandingPage + HowItWorksPage + CoworkingPage): rewrote from the ivory card to a Google Meet aesthetic — dark `#202124` canvas, rounded `#3c4043` video tiles, participant name + red `#ea4335` mic-off glyph in lower-left (sells the "mics locked" mechanic), and a Meet-style control bar (lucide icons: MicOff red, Video, Hand, MoreVertical, red PhoneOff leave). Top chrome keeps SPRINT 2 · FOCUS·MIC LOCKED chip + countdown. Props (`mates`, `countdown`) preserved.

**Verified**: Desktop screenshot at 1920px confirms headline, value strip, CTAs, and the dark Meet-style room grid (Alice Tran / Marcus Lee / Devon Carter / You) all render above the fold. Correct preview URL is `https://sprint-focus-hub.preview.emergentagent.com`.

### Resend DNS — root cause found (Feb 28, 2026)
Resend reports `ultradia.io` as `pending`, NOT verified. SPF + MX on host `send` are verified; the **DKIM TXT is missing/misconfigured**. Live DNS lookup: `resend._domainkey.ultradia.io` returns NXDOMAIN, and a stray TXT on host `send` has the literal value `resend._domainkey` (host/value swapped at Name.com). Fix: delete the bad `send` TXT, add TXT host=`resend._domainkey` value=`p=MIGf...QIDAQAB` (full DKIM key from Resend API). Production sender still blocked until DKIM verifies.

### Landing page above-the-fold rewrite — Feb 28, 2026

User feedback: "I don't like the landing page. I feel like the value is hidden under the fold."

**Diagnosis**: The previous hero burned ~9 lines of body copy explaining mechanics before showing the CTAs or any concrete outcomes. A cold-email visitor scrolled away before grasping what the product does.

**Fixes** (`LandingPage.jsx` Section 1):
1. **Headline rewritten** from poetic identity ("The live Sprint Room for real estate agents who hate working alone.") to outcome-led ("Ship the work you have been **avoiding all week.**"). Scaled down one step (`text-[4.25rem]` desktop, was 5.5rem) to free up vertical space. Georgia serif made explicit via inline style so it always renders.
2. **3-up Value Strip** inserted immediately after the headline — three concrete outcomes a cold visitor can grok in 3 seconds:
   - A live room, on demand. (solo / 1:1 / group of six)
   - Mics lock for 75 minutes. (cameras on, no small talk)
   - 15 minutes back. (talk shop, recharge, ship again)
   Each row uses bold-headline + soft-sub anatomy with a crimson dot.
3. **CTAs reshuffled**: Primary is now `Start 7-day free trial` (crimson). Secondary is `See live rooms` (outline dark). Previously the order was reversed and the trial CTA was buried at the right.
4. **Pricing fine-print** pulled up directly under the CTAs.
5. **"The long version"** — the original 9-line mechanics explainer is preserved below a soft divider with a gold eyebrow `THE LONG VERSION` — still on the page for skeptics, just no longer occupying the fold.

**Result on 1440×900**: eyebrow + headline + value strip + CTAs + pricing all visible without a single scroll. The "what do I get?" question is answered before the visitor's first scroll wheel turn.



## Recent Updates - Feb 28, 2026 (cont.)

### Phase 5 Total Site Overhaul — Final Sweep — Feb 28, 2026

User approved Phase 4 with "a"; executing Phase 5.

**1. Active-timer takeover** (`FocusPage.jsx` lines ~1290-1404):
- Replaced the bordered card + `<CircularTimer />` ring with the "one-thing-per-screen" Digital Vellum takeover:
  - Big `font-light tabular-nums tracking-tighter` countdown scaled `clamp(5rem, 14vw, 12rem)` — center of attention.
  - Ultradian Sine — gold `stroke-opacity:0.25` SVG sine wave drifting horizontally behind the timer via `@keyframes ultradian-drift` (24s linear infinite).
  - Eyebrow + sub: `FOCUS · MIC LOCKED` (crimson) → "Mics are locked. Notifications are off. Heads down."; `BREAK · MICS UNLOCKED` (gold) → "Mics unlocked. Refill coffee. Stretch."
  - Card BG transitions softly between ivory (focus) and warm `#FBF4E4` (break) over 600ms — the "Golden Hour Shift" delight moment from the design spec, baked into the same CSS transition.
  - Controls: dark primary pill for Resume, crimson primary pill for "Done. What's next →", gold-warm pill for Skip Break, ghost gold for Pause/Skip. "End sprint early" now ghost text in top-right.

**2. Endel widget** (`FocusPage.jsx` Focus-Sounds-active block):
- Purple `#7C3AED` indicator dot → gold `#C5A059`. Text colors collapsed to Vellum ink-70/40. Brand-language consistent with the rest of the app.

**3. SprintRecapModal** — bg switched from raw `bg-white` (with `shadow-[0_8px_40px_-12px_rgba(120,90,40,0.35)]`) to flat `bg-[#FDFAF4]` with the canonical soft border. Inner list rows + scroll area same.

**Phase 5 still-deferred** (small, post-launch):
- More-menu dropdown chrome refresh.
- Mobile QA pass (`390x844`).
- ScheduledRoomsSection card chrome.

**Phase 5 status**: The 3 most-visible/most-emotional surfaces (active timer, Endel, recap) are now Vellum-consistent. The total site overhaul is functionally complete.



## Recent Updates - Feb 28, 2026 (cont.)

### Phase 4 Total Site Overhaul — Public Marketing Pages — Feb 28, 2026

User approved Phase 3 with "a"; executing Phase 4 — tighten `/`, `/method`, `/how-it-works` to canonical Digital Vellum tokens.

**Goal**: The public pages were already in Vellum spirit but had two-generation drift — old eyebrow tracking (`0.28em`, sans-semibold) and `bg-white` cards inconsistent with the signed-in app.

**LandingPage.jsx**:
- All eyebrows tightened from `text-xs sm:text-sm tracking-[0.28em] uppercase text-[#AD893E] font-semibold` to canonical `text-[10px] sm:text-xs tracking-[0.22em] uppercase text-[#8A6A2E] font-bold` (and crimson/gold variants where semantic).
- Card surfaces switched from `bg-white shadow-sm` to `bg-[#FDFAF4] hover:bg-[#FBF4E4]` with the canonical `border-[#E8DFC7]` (removed legacy `#E8D4A0`).
- Pricing cards same Vellum treatment.

**MethodPage.jsx**:
- Same eyebrow + border + bg sweep applied.
- "Two to Six" sprint detail cards (lines ~165) now use Vellum tokens.
- Section 6 ("Who built it") eyebrow color preserved (`#E8B962`) for dark-bg readability.

**HowItWorksPage.jsx**:
- The two "Solo agents" / "Brokerages" rooms cards converted to Vellum tokens.
- The killer call-out eyebrow tracking tightened.

**OG card unchanged** — already audited and live at 1200×630 with `?v=2026-02-26` cache-buster in `index.html`. No further work needed.

**Phase 4 deferred** (Phase 5 sweep):
- Pricing chip animations / hover states.
- Footer typography polish.
- Final cross-page micro-spacing audit at mobile breakpoint.



## Recent Updates - Feb 28, 2026 (cont.)

### Phase 3 Total Site Overhaul — Global Chrome — Feb 28, 2026

User approved Phase 2 with "a"; executing Phase 3 — chrome/modals/toasts/onboarding.

**`Header.jsx`** — full Vellum refresh:
- Background: `bg-[#FDFAF4]/95` with `border-[#E8DFC7]` (was white/dark dual).
- Logo: smaller `w-7 h-7` gold bloom + Georgia "Ultradia.io" wordmark (was sans-serif semibold).
- Main nav: active tab now dark pill (`bg-[#2C2410] text-[#FDFAF4]`), inactive in ink-60 with warm hover. `rounded-full` instead of `rounded-lg`.
- Data-testids switched to kebab-case (e.g. `nav-sprint-rooms` instead of `nav-sprint rooms`) so the rename is testable.
- Mobile bottom nav: same palette + active = ink (not gold). Same kebab-case testids.

**`OnboardingFlow.jsx`** — full editorial rewrite:
- Card: ivory `bg-[#FDFAF4]` + soft border (was raw white/dark).
- Removed centered icon circle + emoji icons; replaced with gold eyebrow "Welcome to Ultradia.io".
- Headlines: Georgia serif scaled `clamp(1.5rem,4vw,2rem)`. Subtitle + description in soft ink.
- Step indicator: 0.5px gold horizontal bars (was circles).
- Primary CTA: dark pill (`bg-[#2C2410] text-[#FDFAF4] rounded-full`) instead of gold-fill. Skip CTA: ghost gold.

**`App.js` Toaster** — bright `richColors` removed, sonner toast classNames now reference Vellum tokens via `toastOptions.classNames`. Toasts render as ivory cards with soft border, gold action buttons, crimson outline for errors.

**`CreateRoomNowButton.jsx` DurationPopover** — Vellum refresh:
- Bg `#FDFAF4` instead of white; shadow removed.
- Eyebrow gold-dark `#8A6A2E` 11px tracking-[0.22em].
- Duration buttons: single-pixel border, soft warm hover, large `font-light` tabular-nums for the numbers.
- Footer copy cleaned (no more green-tick decoration during idle).

**Phase 3 deferred** (Phase 5 sweep):
- Endel Focus Sounds player widget (still purple).
- More-menu dropdown card chrome (still has remnant tokens).
- CancelSubscriptionModal, ScheduledRoomsSection card chrome.
- Recap modal (SprintRecapModal).
- The CircularTimer ring during active focus.



## Recent Updates - Feb 28, 2026 (cont.)

### Phase 1 polish + Phase 2 Total Site Overhaul — Feb 28, 2026

**Phase 1 follow-up (user feedback "important buttons should be outlined in red")**:
- `What's Next` card now has 2px crimson outline (`border-2 border-[#C5392F]`) and crimson eyebrow + "Start this sprint →" CTA. The most important button on the Focus page is unmistakable.
- `SprintRoomFocusCard` adopts the same crimson 2px outline when a room is LIVE; ivory + soft border when idle.

**Phase 2: Dashboard, Calendar, Relationships — Digital Vellum hero zones**:

1. **`DashboardPage.jsx`** — token block collapsed to Vellum (ivory bg, ink text, gold-eyebrow/dark-2C2410 hierarchy). New hero zone: gold eyebrow date + Georgia headline "Good {time}, {Name}." + sub "Here is your week, at a glance." Container widened to `max-w-5xl` and breathing room bumped to `py-12`. Refresh button restyled as a ghost gold IconButton. `CreateRoomNowButton` remains crimson primary.

2. **`CalendarPage.jsx`** — same token sweep. New hero zone: gold eyebrow "The week" + Georgia headline "Your calendar." + sub "See your week. Find optimal sprint windows." `Two-Way Sync` button restyled to the dark Vellum primary pill (ink bg, ivory text, rounded-full). Carefully repaired JSX after the structural edits.

3. **`RelationshipManagementPage.jsx`** — Vellum tokens applied across all sub-component scopes via replace_all on duplicated `cardBg` / `innerBg` definitions. Stats tiles + setup card + outreach surface all now share the Vellum aesthetic. Em-dash in the hero sub-copy replaced with a period to keep with brand guidelines.

**Phase 2 deferred items** (won't catch in Phase 2; reserved for Phase 3 chrome sweep or Phase 5 final sweep):
- Dashboard internal cards (Hot Leads, Today's Progress, Completed Today) — still legacy styling.
- Calendar's "Analyze My Calendar" button — still red rectangle, will become ghost gold pill in Phase 5.
- Many child mini-components (CalendarSelector, EventGuide modal, TimezoneSelector modal) — retain their current styling.

**User cadence**: Reviewing after each phase. Pause here.



## Recent Updates - Feb 28, 2026 (cont.)

### Phase 1 Total Site Overhaul — "Digital Vellum" — Feb 28, 2026

User feedback: "the UI once signed in is very primitive. I want a beautiful, very intuitive, and minimalist UI." User picked: 1a (Focus + Sprint Rooms first), 3a (sparse Apple-style), 4a (light theme), and confirmed "Stick with the apple aesthetic."

Design specialist produced `/app/design_guidelines.json` — "Digital Vellum" aesthetic: Apple-sparse industrial focus + warm editorial newspaper warmth. Extreme whitespace. One thing per screen.

A clickable 5-state preview was built at `/preview/redesign` (`/app/frontend/src/preview/RedesignPreview.jsx`) so the user could see and approve before any live-code changes. User picked "A" — execute the overhaul.

**Phase 1 live changes (Focus page + Sprint Room interior)**:

1. **`SprintRoomFocusCard.jsx`** — rewritten as a minimalist editorial card. Eyebrow + Georgia headline + sub copy + dark primary CTA. No more 90-min ring or avatar stack on the Focus page (those moved into the room itself).

2. **`SprintRoomModal.jsx`** — `ChooseStep`, `ErrorStep`, `RoomChrome`, `ObjectivesSidebar`, `ParticipantGrid` all refreshed with Vellum tokens (Georgia serif headlines, gold/crimson accents, no shadows, ivory bg, soft warm borders, gold-numbered objectives, gold ghost back button).

3. **`SprintRoomContext.jsx`** — `MinimizedDock` rewritten with phase chip, big tabular-nums countdown, ivory bg, no shadow.

4. **`FocusPage.jsx`** surgical edits (kept all 2740 lines of state/hooks intact):
   - New **Hero zone** at top: gold eyebrow date + Georgia "Good morning/afternoon/evening, {Name}." headline.
   - **"What's Next"** card rewritten: Vellum ivory bg, gold eyebrow, Georgia headline, meta row, "Start this sprint →" ghost CTA. Killed the red gradient.
   - **Duration/Break/Endel pill row** desaturated to gold ghost pills + dark-pill Endel toggle.
   - **Settings row wrapper** stripped (no card chrome) for cleaner sparse layout.
   - **"Add a commitment"** changed from heavy bordered button to ghost gold underlined inline action.
   - **`SprintRhythmBar`** rewritten: typographic-only strip (no yellow tint, no borders, no checkboxes) with eyebrows, sans-serif titles, past sprints dimmed, active sprint marked with crimson underline.

**Preview infrastructure**: `/preview/redesign` route added in App.js for the 5-state interactive blueprint preview. Useful for future phases.

**Phase 1 deferred items** (intentionally NOT touched to avoid scope creep — handle in Phase 5 sweep):
- Endel Focus Sounds widget child component (still has purple play button).
- CircularTimer inside active-timer state (the big countdown takeover with Ultradian Sine wave) — currently still uses the previous ring design.
- Bottom-of-page sections (SprintSyncWidget, ScheduledRoomsSection, SprintRecapInline).

**User cadence**: Reviewing after each phase. Pause here until approval to proceed to Phase 2 (Dashboard / Calendar / Relationships).



## Recent Updates - Feb 28, 2026 (cont.)

### Sprint Room overhaul (4 user-reported issues) — Feb 28, 2026

User feedback: rooms not elegant, screen half cut off, Focus page Sprint Room UI weak, no back button, 3 objectives should be statically visible. User design choices: `1a 2b 3a 4e`.

**1. Fullscreen layout fix** (`SprintRoomModal.jsx`, `RoomJoinPage.jsx`):
- Live room view wrapper switched from `max-w-5xl mx-4 rounded-2xl` modal → `fixed inset-0 bg-[#FDFAF4]` truly fullscreen.
- `RoomChrome` height switched from `h-[80vh]` → `h-full` with `shrink-0` headers/footers and `flex-1 min-h-0` body so the participant grid fills.
- `RoomJoinPage` removed the redundant `<VideoConference />` mount that was doubling up the participant rendering with our custom chrome.

**2. Objectives sidebar inside the room** (`SprintRoomModal.jsx`):
- New `ObjectivesSidebar` renders a 280px right-rail panel showing up to 3 commitments tagged to the current `sprint_slot`, fetched from `/api/commitments`. Persistent during the whole sprint.
- Empty state copy: "No commitments tagged to this sprint yet. You can still focus — the room is the work."

**3. Back-to-Focus button + persistent minimize** (`SprintRoomContext.jsx` NEW, `App.js`):
- New `SprintRoomProvider` mounted at App.js root (above the route switcher) owns the `<LiveKitRoom>` mount so the connection survives tab navigation.
- `useSprintRoom()` hook exposes `openRoom(slot) / close() / minimize() / restore()`.
- `RoomChrome` shows a prominent **← Back to Focus** button in the top-left that calls `onMinimize` (in-app rooms) or `onLeave` (public /join/:roomId guests).
- `MinimizedDock` — small floating pill in the bottom-right (280px wide) with phase chip, live countdown, "Tap to return to the room" affordance, and a Leave option. Visible across every tab.

**4. Always-visible richer Sprint Room card on /focus** (`SprintRoomFocusCard.jsx` NEW):
- Replaces the old thin yellow "Join Sprint Room" pill.
- 90-min ring (75/15) on the left, headline + sub on the right, live participant avatar stack when a room is active, "YOUR OBJECTIVES FOR SPRINT N" 3-item preview, and either a crimson "Join Sprint Room" (if live) or `CreateRoomNowButton` + "Preview Sprint N" outline secondary.
- Computes the next-upcoming sprint window when idle — shows "Next room in Xm" or "Next room at 8:00 am" with countdown that ticks every minute.

**Testing**: `testing_agent_v3_fork` iteration_94 — all four issues verified at DOM + code-path level. 0 bugs, 0 regressions. Real LiveKit session test requires an active sprint window (8/13/16 local).



## Recent Updates - Feb 28, 2026 (continued)

### Naming collapse: "Coworking" → "Sprint Rooms" — Feb 28, 2026

User decision: collapse the 3-name vocab (Coworking / Sprint Room / Room) down to a single brand name **Sprint Rooms**.

**User-visible renames (12 files)**:
- `Header.jsx`: tab `"Coworking"` → `"Sprint Rooms"` (desktop + mobile bottom nav). Icon condition updated.
- `App.js`: dashboard switch `case "Coworking":` → `case "Sprint Rooms":`.
- `DashboardPage.jsx`: `setActiveTab('Coworking')` → `setActiveTab('Sprint Rooms')` so the dashboard CTAs route correctly.
- `OnboardingFlow.jsx`: highlight key updated (drives `setActiveTab` during onboarding tour).
- `CoworkingPage.jsx`: hero eyebrow fallback `"COWORKING"` → `"SPRINT ROOMS"`.
- `CirclesPage.jsx`: section `<h1>Coworking</h1>` → `<h1>Sprint Rooms</h1>`.
- `LandingPage.jsx`: hero headline "The live coworking room" → "The live Sprint Room".
- `HowItWorksPage.jsx`: section heading "Cowork in silence." → "Sprint in silence." Body copy "Coworking works. … Sprint Rooms make it portable." → "Sprint Rooms work. … We made it portable."
- `SprintRoomModal.jsx`: chrome label `"COWORKING ROOM"` → `"SPRINT ROOM"`.
- `CoworkRoomDemoModal.jsx`: badge `"LIVE VIDEO COWORKING · DEMO"` → `"SPRINT ROOM · DEMO"`.
- `SprintRoomDemo.jsx`: subhead "what coworking on Ultradia actually looks like" → "what a Sprint Room on Ultradia actually looks like".

**Intentionally kept (internal, zero user benefit, high churn risk)**:
- File names: `CoworkingPage.jsx`, `CoworkingHero`, `CoworkRoomMockup`, `CoworkRoomDemoModal`.
- API routes: `/api/coworking/overview`, `/api/coworking/live-counter` (would require backend + frontend churn; URL is invisible to users).
- All `data-testid="coworking-*"` selectors (internal test stability).
- Code comments referring to "coworking" as a concept.

**Verification**: Playwright confirmed nav now reads "Focus · Sprint Rooms · Dashboard · Calendar · Relationships"; clicking the renamed tab correctly routes to the hero; final user-visible audit found 0 remaining "Coworking" strings outside of comments / testids / API paths.



## Recent Updates - Feb 28, 2026

### Production smoke + Live social-proof counter — Feb 28, 2026

**P0 — Production smoke (https://ultradia.io)**:
- New 1200×630 OG card serving live at `/og-image.png` with `?v=2026-02-26` cache-buster.
- `og:image` + `twitter:image` meta on `/` and `/method` point to new card.
- `/method` returns 200.
- `POST /api/auth/email-link/request` live (validates email payload correctly).

**P1 — Live social-proof counter in Coworking hero**:

Backend (`/app/backend/routes/coworking.py`):
- New `GET /api/coworking/live-counter` (public, no auth) returning `{live_now, sprinted_today, completed_24h}`.
- In-process 30-second cache (`_LIVE_COUNTER_CACHE`) so 14k cold blast hits don't hammer Mongo.
- 3 cheap Mongo queries: distinct users in active sprint_rooms today, distinct users in any sprint_room today, count of commitments completed in last 24h.
- Fail-safe: returns zeros on any Mongo exception so the hero degrades gracefully.

Frontend (`/app/frontend/src/components/CoworkingPage.jsx`):
- New `<LiveCounter />` component slotted into the hero between the body copy and the mechanic pills.
- Priority-rendered: shows `X agents sprinting right now` (crimson pulsing dot) if `live_now > 0`, else `X agents sprinted on Ultradia today` (gold dot) if `sprinted_today > 0`, else `X commitments closed in the last 24 hours` (gold dot) if `completed_24h > 0`, else **renders nothing** (no "0 agents" embarrassment).
- Refreshes every 60 seconds. Lightweight, no auth, fails silently.
- Verified both states via Playwright: non-zero renders the pill correctly; all-zero correctly hides the pill.



## Recent Updates - Feb 26, 2026 (continued)

### OG card + per-route meta + Resend smoke test — Feb 26, 2026

**1. New 1200×630 OG card** (`/app/frontend/public/og-image.png`):
- Replaced the old 1280×896 PNG (wrong aspect ratio, would crop awkwardly in Facebook/Twitter/LinkedIn/Slack unfurls) with a clean 1200×630 brand card.
- Composition: ivory bg (#FDFAF4), gold bloom proxy + ULTRADIA.IO wordmark top-left, "THE ULTRADIAN METHOD" eyebrow with gold rule, Liberation Serif Bold headline "Work the way the body actually works.", subhead "Two to six 90-minute sprints a day. Mics lock. Heads down. The rhythm your brain already runs on.", bottom rule + ultradia.io URL + crimson dot + "For agents who execute." tag.
- Generation script preserved at `/tmp/make_og.py` (uses Pillow + Liberation system fonts; no external deps).
- Old PNG backed up at `/app/frontend/public/og-image-backup.png`.

**2. Cache-busted social-share URL** (`/app/frontend/public/index.html`):
- `og:image` and `twitter:image` now point to `https://ultradia.io/og-image.png?v=2026-02-26`. Forces Facebook / Twitter / LinkedIn to re-scrape on next link share instead of serving the stale 1280×896 from their CDN.

**3. Per-route document.title for /method** (`/app/frontend/src/components/ultradia/MethodPage.jsx`):
- useEffect now sets `document.title = "The Ultradian Method | Ultradia.io"` and a method-specific `<meta name=description>` on mount, restoring previous values on unmount. Improves browser-tab readability and any in-app history/share UX. Social crawlers continue to read `/index.html` so the global og/twitter tags still apply correctly.

**4. Resend smoke test — production sender STILL BLOCKED**:
- Direct send via `notifications@ultradia.io` → Resend rejected: "The ultradia.io domain is not verified."
- Sandbox send via `onboarding@resend.dev` to `peter@1691inc.com` → SUCCESS (message id `a67059c3-ed4b-4025-b76b-5b10399e9697`). Confirms SDK + API key + request pipeline are healthy. **Only remaining blocker is DNS verification of ultradia.io in the Resend Domains dashboard.**



## Recent Updates - Feb 26, 2026

### Coworking Tab P0 Overhaul + Nav Reorder — Feb 26, 2026

**Goal**: Pre-launch (14k email blast) UI/UX pass to make Coworking the visually obvious main driver of the product. User feedback: "lacks virtually any UE and UI".

**1. Nav reorder** (`/app/frontend/src/components/dashboard/Header.jsx`):
- `mainTabs` reordered to `["Focus", "Coworking", "Dashboard", "Calendar", "Relationships"]`. Applies to both desktop top nav and mobile bottom 5-col grid.

**2. Coworking page hero + explainer** (`/app/frontend/src/components/CoworkingPage.jsx`):
- New `CoworkingHero` component: gold→ivory gradient panel, Georgia serif headline "Sprint together. Mics locked. 90 minutes.", body copy, four mechanic pills (Mics lock at start · 75 min focus · 15 min break · Open to your team), `CreateRoomNowButton` primary CTA + secondary outline button, and a live `CoworkRoomMockup` on the right column (visible md+).
- New `HowSprintRoomWorks` 3-step strip: 01 Join the room → 02 Mics lock. You ship. → 03 15 minutes back. Cards with Georgia serif titles, gold step numbers.
- Non-team upsell branch now uses the same hero (heading: "Work alongside other agents.") so blast visitors land on something visual.
- Existing LIVE NOW / TODAY / RECENT sections preserved below; the previous in-page header was replaced by the hero and a slimmer "YOUR TEAM" eyebrow + Live/Circles segmented toggle.

**3. Bug fix**: Initial pass removed an outer-scope `textSecondary` variable that was still referenced inside the Suspense fallback for the Circles lazy load → caused the Coworking tab to crash on toggle. Restored the variable. Verified manually (Circles toggle now renders `CirclesPage` cleanly).

**Testing**: `testing_agent_v3_fork` (iteration_93) — 92% pass on desktop + mobile, found the Circles regression, now fixed and self-retested via Playwright.


## Recent Updates - Feb 22, 2026

### Cleanup pass: dashboard cache DRY + dead code removal — Feb 22, 2026

**1. Dashboard SWR cache refactored to shared helpers**:
- Extracted `readSwrSnapshot(key, ttlMs)`, `writeSwrSnapshot(key, data)`, `clearSwrCache(key)` from `useStaleWhileRevalidate.js` into named exports alongside the hook.
- App.js dashboard cache (`fetchDashboardData` useEffect) now calls `readSwrSnapshot` / `writeSwrSnapshot` instead of hand-rolling localStorage JSON parse + Date.now() math. Single source of truth for cache mechanics.
- Cache key prefix unified — all SWR entries now live under `ultradia.swr.*` (was `ultradia.dashboard.*` before). Old entries become orphaned, naturally evicted on quota / clearing.
- Hook itself preserved for future single-value SWR consumers.

**2. Deleted dead code**:
- Removed `/app/backend/routes/user.py` (333 lines). Confirmed via grep that nothing outside the file imported `user_router` or `init_user_routes`. The active profile/LinkedIn endpoints live in `server_legacy_routes.py`.
- Removed corresponding `from .user import …` line + `'user_router', 'init_user_routes'` entries from `routes/__init__.py`.

**Verification**:
- Backend boots cleanly (no import errors).
- `GET /api/profile/me` 200 + `PUT /api/profile/me` 200 + bio persists (re-verified live with Peter's account).
- `POST /api/auth/email-link/request` still returns `{ok, dispatched:true}`.
- `/auth` frontend renders with zero `pageerror` events (cache helper imports compile cleanly).
- ESLint + ruff lint clean on all touched files.



### Perf Sprint Days 2-7 (all 5 in one batch) — Feb 22, 2026

**1. Skeleton screens** (`/app/frontend/src/components/skeletons/PageSkeleton.jsx` NEW):
- Single reusable component with 6 variants: `dashboard`, `rooms`, `focus`, `calendar`, `relationships`, `team`. Each variant matches the silhouette of the real content (KPI strip + grid, horizontal strip + cards, sprint rhythm bar, date list, contact rows, stat cards + roster).
- Pale gold `#E8D4A0/40` blocks on cream background with `animate-pulse`. `aria-busy="true"`, `aria-live="polite"`, sr-only "Loading X…" label.
- Wired into: `<Suspense fallback>` for /rooms and /team routes in App.js, in-component `loading` returns in RelationshipManagementPage and TeamDashboardPage. RoomsMarketplacePage already had its own SkeletonGrid (preserved).

**2. Dashboard SWR cache** (App.js fetchDashboardData useEffect):
- Stale-while-revalidate with 5-min TTL backed by localStorage. Key: `ultradia.dashboard.<token.slice(-16)>` so a previous user's cache cannot bleed into a new login on the same browser.
- Hydrates `userProfile`, `commitments`, `members`, `feedItems`, `communityBenchmarks`, `circleBenchmarks`, `activeCircleId` BEFORE the parallel fetch fires. Background fetch still runs and overwrites within ~300ms.
- Persists snapshot AFTER successful parallel fetch.
- Generic helper hook `useStaleWhileRevalidate(key, fetchFn, ttlMs)` also created at `/app/frontend/src/hooks/useStaleWhileRevalidate.js` for future use (not yet wired into the dashboard inline path to minimize regression risk).

**3. Route prefetcher** (`/app/frontend/src/components/RoutePrefetcher.jsx` NEW):
- Authed-only component mounted at top of App.js. Fires `import()` for RoomsMarketplagePage, FocusPage, CalendarPage, RelationshipManagementPage (and TeamDashboardPage if `is_team_admin`) during browser idle (requestIdleCallback with 4s timeout fallback).
- Respects `navigator.connection.saveData` and 2g/slow-2g effectiveType. Pauses on hidden tab.
- Verified: 4/4 target chunks appear in `performance.getEntriesByType('resource')` after 8s idle for authed users. Anonymous users get 0 prefetches.

**4. Mobile touch-target audit + fix**:
- Mobile bottom nav buttons (`dashboard/Header.jsx`): bumped from `py-2.5` (height ~50px) to `py-3 min-h-[56px]` (verified at 63px tall on 390×844 viewport). Added `aria-current="page"` on the active tab for a11y.
- Sitewide safety net in `index.css`: `@media (pointer: coarse)` rule forces 44×44 minimum on any icon-only aria-labeled button/link without explicit padding. Non-touch devices unaffected.
- Sweep of common offenders (`p-1`, `px-2 py-1`) found only 1 (modal close X), which is non-critical.

**5. Lighthouse-equivalent measurements**:
- All 5 public routes serve in TTFB 0.12–0.17s on the preview ingress (gzipped).
- Main bundle still 106 KB (iter87 baseline preserved). Added components are small: PageSkeleton 215 lines, useStaleWhileRevalidate 84 lines, RoutePrefetcher 53 lines — all bundled into the main chunk.
- Background loads: 4 lazy chunks prefetched during idle for authed users so first nav click is instant.

**Tests**: iter91 — 14/14 acceptance criteria PASS on first run. Verified: skeleton renders + transitions, cache writes localStorage on first visit + hydrates before fetch on second visit + token-keyed (no cross-user bleed), prefetcher loads 4 chunks for authed/0 for anon, mobile bottom nav 56px+ min-height with aria-current, all regression routes still render.

**Notable side-finding** (informational, not in scope):
- ✅ User bio field PERSISTS correctly via `PUT /api/profile/me` — verified live.
- ✅ LinkedIn import endpoint WORKS — `POST /api/user/linkedin/import` accepts `{manual_data, linkedin_url}` (active version in `server_legacy_routes.py:9191`).
- 🟡 Dead code: `/app/backend/routes/user.py` has duplicate (never-wired) profile + linkedin endpoints. Worth deleting in a future cleanup pass.



## Recent Updates - Feb 22, 2026

### Pre-launch QA pass — Feb 22, 2026

Comprehensive testing agent run (iter92) found 0 P0 blockers, 1 P1, 2 P2. All addressed:

**P1 — Catch-all 404** (`NotFoundPage.jsx` NEW + `App.js` `<Route path="*"/>`):
- New brand-voiced 404 page: gold bloom mark, "This room doesn't exist.", "The link might be expired, mistyped, or pointing somewhere I haven't built yet." Two CTAs: Back to ultradia.io (crimson primary) + Back to dashboard / See live rooms (secondary, contextual based on auth state).
- Wildcard route registered last in `<Routes>` so all unmatched URLs fall through to it.

**P2 — Analytics 422 fixed** (`LandingPage.jsx`):
- Backend `/api/analytics/landing-hero` schema requires `variant: ^[AB]$`. Frontend was sending `variant: "two-page-v1"` and getting 422 on every page view. Changed to `variant: "A"`. Verified live: A=200, two-page-v1=422.

**P2 — AuthPage inline email error** (`AuthPage.jsx`):
- Form `noValidate`, input no longer `required`, custom regex validates client-side. Inline error span is always the source of truth.

**Performance baseline** (gzipped preview ingress): / 0.17s · /method 0.13s · /auth 0.13s · /rooms 0.12s · /pricing 0.23s · 404 0.12s. Main bundle 112KB.



### Magic-link email auth + nav logo restyle — Feb 22, 2026
Two user-requested follow-ups to the two-page redesign:

**1. Nav logo restyle** (`UltradiaNav.jsx`):
- Wordmark "ultradia.io" now Georgia serif, `fontWeight: 700`, `text-xl sm:text-[1.4rem]`, tracking-tight, color #2C2410. Mirrors the hero headline treatment.

**2. Passwordless email magic link** (Google OAuth remains primary):
- NEW `/app/backend/routes/magic_link.py` with two endpoints:
  - `POST /api/auth/email-link/request {email, final_destination?}` — Always returns 200 to prevent enumeration. Rate-limited to 5 requests / 15 min / email via Mongo lookback. Generates JWT (15-min TTL) encoding `{email, nonce, magic_email: True}`, inserts a row into new `magic_email_tokens` collection, sends Brevo email with link `https://<host>/auth/magic/<jwt>`.
  - `GET /api/auth/email-link/consume/{token}` — Decodes JWT, validates nonce row is unused + not expired (atomic `find_one_and_update`), find-or-create user, mint 7-day session JWT, return HTML bootstrap that drops `ultradia-token` + `ultradia-user` into localStorage and redirects to `final_destination` (defaults to `/app`).
  - One-time-use enforced — 2nd consume returns 307 `?magic_error=already_used_or_expired`.
  - Email is RFC-validated (pydantic `EmailStr`) and always lowercased.
- **Auto-link policy**: existing Google user requesting magic link → `auth_type` stays `"google"`, `auth_methods` becomes `["google", "magic_link"]` via `$addToSet`. New user via magic link → `auth_type="magic_link"`, `auth_methods=["magic_link"]`, full 7-day trial onboarding identical to Google flow (referral code, default circle assignment, etc).
- **MongoDB indexes** (created in `server.py:create_db_indexes()`): TTL on `expires_at` (auto-purge expired rows), `(email, created_at desc)` for rate-limit lookback, unique `(email, nonce)` to prevent collisions.
- **Brand-consistent email template**: warm ivory background, gold accent eyebrow, Georgia serif, crimson CTA pill. Signed "— Peter".
- **Open-redirect protection** in consume route: `final_destination` only honored if relative path or same-origin (ultradia.io / emergentagent.com).
- **Frontend** (`AuthPage.jsx` rewrite):
  - Google CTA primary (crimson). Below: "or" divider. Below that: email input + "Send me a sign-in link" outlined button.
  - On submit: swaps to "Check your email" success state with "Use a different email" reset link.
  - `?magic_error=*` query param renders a crimson banner with human-readable message.
- **Frontend** (`MagicLinkLandingPage.jsx` NEW, route `/auth/magic/:token`): minimal bridge that `window.location.replace`s to the backend consume endpoint (so the backend can return HTML that runs the localStorage bootstrap).
- **Selectors added**: `google-login-btn`, `auth-email-link-form`, `auth-email-link-input`, `auth-email-link-submit`, `auth-email-link-sent`, `auth-email-link-reset`, `auth-email-link-error`, `auth-magic-error`, `magic-link-landing`.

**JWT hardening**: `magic_link.py` reads `JWT_SECRET` via `os.environ["JWT_SECRET"]` (raises on missing) instead of a silent fallback that diverged from the actual `.env` value — eliminates a class of "tokens won't decode after deploy" bugs.

**Tests** (NEW `/app/backend/tests/test_magic_link.py`): 11/11 pytest pass. Coverage: shape, anti-enumeration, rate limit, invalid JWT, expired JWT, one-time-use, new-user creation, existing-Google-user auto-link, open-redirect rejection, lowercase normalization. Frontend Playwright (iter90): all 6 new selectors verified, nav wordmark style verified `fontWeight: 700` Georgia, 5 regression routes still render.

**Known limitation surfaced (not blocking)**: Production OAuth start endpoint returning 500 on `clickable-search.emergent.host/api/oauth/start/google` is a STALE PRODUCTION FRONTEND BUILD pointing at a deleted preview backend. The CURRENT preview (`sprint-rhythm-hub.preview.emergentagent.com`) returns 307 → Google correctly. Fix is at deploy time: ensure prod build uses `REACT_APP_BACKEND_URL=https://ultradia.io` so OAuth + API calls stay same-origin. The new magic-link path gives users a working sign-in even while OAuth is broken in prod.



### Two-page site split: home + /method — Feb 22, 2026
User shipped a final, verbatim spec to split ultradia.io into a two-page site. Home is the conversion arc, /method is the deep-dive on the Ultradian Method (linkable, shareable, standalone). Same brand chrome on both pages.

**Home page (`/app/frontend/src/components/LandingPage.jsx` — full rewrite):**
8 sections, exact verbatim copy from spec:
1. **Hero** — "The live coworking room for real estate agents who hate working alone." Subhead: "Drop into a live room with one other agent or a small group. Cameras on, mics locked. 75 minutes of focus and execution, then 15 minutes of community and disconnection. 90 minutes total." Plus Focusmate framing line. CTAs: "See live rooms" → /rooms · "Start 7-day free trial". Fine print: "7 days free · No card to start · $35 a month or $275 a year · Cancel any time."
2. **The Killer** (dark slab) — "Real estate is the loneliest sales job in America."
3. **The Room** — 2-col with CoworkRoomMockup preserved (4 agents, MIC LOCKED chips, timer), 4 rules (locked mics / camera or avatar / never recorded / recap at the bell), "Sprint Rooms are never recorded." caption.
4. **The Three Pillars** — 3 numbered PillarCards (Community / Collaborative Accountability / Transparent Execution). Long-form body copy per pillar.
5. **The Method (teaser)** — "Start with two 90-minute sprints a day. Build to six." + Kleitman/BRAC framing + "See the full method →" link to /method.
6. **One Room. Three Ways In.** — Solo / Teams / Brokerages cards (Teams highlighted).
7. **Pricing** — "$35 a month or $275 a year. 7 days free." Section has `id="pricing"` for the nav anchor.
8. **Final CTA** (dark slab) — "Next week the work is on the calendar or it is not. Decide now."

**Method page (`/app/frontend/src/components/ultradia/MethodPage.jsx` — NEW):**
7 sections, exact verbatim copy from spec:
1. Hero — "The Ultradian Method"
2. The Rhythm — Kleitman/BRAC, "Why 90 minutes."
3. Two to Six — "The floor and the ceiling."
4. What a Full Day Looks Like — 6 sprint cards (Foundation 6am, Lead Generation 8am, Client Work 10am, Lunch and Reset 12pm, Listings and Pipeline 1:30pm, Close-Out 3:30pm)
5. Two-Sprint Days — "When the day is already booked."
6. Who Built It (dark slab) — "28 years. 1,600 agents. $2.8B in sales volume." Peter Moulton bio.
7. CTA — "Two sprints tomorrow."

**Nav rewrite (`/app/frontend/src/components/ultradia/UltradiaNav.jsx`):**
Simplified per spec: logo + The Method (→ /method) + Pricing (→ /#pricing, scrolls to home pricing section) + Start trial. Sign-in preserved for existing users. Mobile drawer mirrors.

**Footer rewrite (`/app/frontend/src/components/ultradia/UltradiaFooter.jsx`):**
Link order updated per spec: The Method · Pricing · About · Privacy · Terms · Coaching: Ultradian Partners.

**Routing changes (`/app/frontend/src/App.js`):**
- NEW route `/method` (lazy MethodPage).
- `/how-it-works` → `<Navigate to="/method" replace />` (preserves old inbound links).

**Guardrails enforced:**
- Zero em dashes in user-facing copy on `/` and `/method` (testing agent verified body innerText U+2014 count = 0 on both pages).
- Brand palette only (#AD893E gold, #F5EDD6 pale gold, #E8D4A0 mid gold, #2C2410 dark, #FDFAF4 cream, #C5392F crimson CTA).
- Georgia serif typography.
- No popups/modals (CoworkRoomDemoModal removed from LandingPage; `?cowork=1` auto-open dropped).
- No stock photography (only CoworkRoomMockup avatars from randomuser.me which were already in the codebase).
- No countdown timers.
- Pricing display universally updated: "$35 a month or $275 a year".

**Bonus brand cleanup:** Scrubbed lone em dash from `/rooms` empty-state copy ("Pick a session below and join — no account needed" → "...and join. No account needed").

**Tests:** iteration_89 — 44/44 frontend checks pass. All 8 home sections render in order, all 7 method sections render, sprint grid renders all 6 cards, nav anchor cross-page works, footer order matches, /how-it-works redirects to /method, /rooms /pricing /about /privacy /terms still render, zero em dashes in rendered copy.



## Recent Updates - Feb 21, 2026

### Below-fold landing rewrite · Tight + foundational — Feb 21, 2026
User feedback: "the below-fold feels sloppy. Concise and direct about why people should invite others into their life and why collaborative accountability and transparent execution are so important."

**Before** (6 sprawling sections): manifesto slabs → stat band → how-the-day → audiences → pricing → closing

**After** (5 tight sections):
1. **The Killer** — single dark slab: "Real estate is the loneliest sales job in America. You are a one-person small business. Nobody sees your hours. Nobody pushes you to dial. Nobody knows if you shipped. So most days you didn't."
2. **Collaborative Accountability** (NEW) — "Invite people into your day. Suddenly you live it." with 3 numbered principle cards: "You don't drift in a room" / "You don't lie to a room" / "You don't grind alone"
3. **Transparent Execution** (NEW) — "If nobody sees your day, nobody can save it." with 3 numbered principle cards: "The work is on the calendar" / "Your teammates see it live" / "The week gets better"
4. **The Method** (compressed) — merged Peter cred + 6-sprint SprintTimeline into ONE band (was previously two separate sections)
5. **Audiences** (tightened) — "One room. Three ways in." — 3 cards with shorter copy
6. Pricing + Closing CTA unchanged

**New component**: `PrincipleCard` (numbered, gold rule, Playfair headline, ~50 lines, co-located in LandingPage.jsx)

**Removed components**: `Slab` and `Stat` (no longer used — could be deleted in future cleanup)

**Tests**: All 6 new sections render (verified via Playwright). Production build still 106KB. Zero regressions.



### Landing-page strategic repositioning · Coworking-led — Feb 21, 2026
User mandate: "The landing page doesn't properly articulate our value anymore. Lean into the coworking aspect — this is going to be the foundation."

**Hero rewrite** (`/app/frontend/src/components/LandingPage.jsx`):
- New headline: **"The coworking room for real estate agents who hate working alone."**
- Subhead: "Drop into a live Sprint Room with other agents. Cameras on. Cold-calling, listing prep, admin — whatever you've been putting off. Real people, real time, in 90-minute focus blocks."
- Eyebrow: pulsing red dot + "For real estate · Never work alone"
- Removed A/B variant system (single positioning, hardcoded to `variant: "coworking-v1"`)
- Primary CTA dynamic: "Join a room now (N live)" when `liveCount>0`, else "See live Sprint Rooms" → both route to `/rooms`
- Secondary CTA kept as "Start 7-day free trial" (Stripe checkout path preserved)
- New `LiveHostsGrid` component below CTAs — pulls real avatars from `/api/rooms/discover`, shows up to 8 hosts + "See who's on →". Returns null when empty (never lies about activity).

**Section reorder**: `CoworkingPreviewSection` moved from below manifesto to immediately under the hero. Final order: hero → cowork preview → manifesto → stats/Peter → how-the-day-works → audiences → pricing.

**Reference energy**: Flow Club (warmth, live coworking framing) + Focusmate (people-first avatar prominence).

**Tests**: iteration_88 — 9/9 acceptance criteria pass, all 5 regression routes still render, prod build 104KB (no perf regression from Day 1 work).



### 7-Day Perf Sprint · Day 1 — Hard speed wins — Feb 21, 2026
**Main production bundle: 604KB → 106KB (-83%)** on every cold load.

**Methodology**: Built production bundle, ran `source-map-explorer` on `main.*.js`, identified framer-motion as a 127KB silent passenger pulled in by an eager `FirstTimeOnboarding` import that needed only its sub-hook.

**Changes**:
1. **Dead code purge** — deleted 16 unused shadcn UI files (`aspect-ratio`, `hover-card`, `menubar`, `navigation-menu`, `context-menu`, `slider`, `toggle-group`, `sheet`, `alert-dialog`, `scroll-area`, `carousel`, `input-otp`, `drawer`, `resizable`, `command`) + 16 unused npm packages (axios, embla-carousel-react, vaul, input-otp, cmdk, react-resizable-panels, 9 radix-ui sub-packages). `react-day-picker` + `calendar.jsx` restored because `FocusPage` uses it.
2. **Extracted `useOnboarding` hook** into `/components/onboarding/useOnboarding.js` so the heavy `FirstTimeOnboarding` modal (depends on framer-motion ~127KB) could go lazy. Wrapped its render site in `<Suspense fallback={null}>` at App.js L2917.
3. **Image compression** — `og-image.png` 1068KB → 359KB (-66%) via `pngquant`.
4. **Webpack splitChunks config** in `craco.config.js` (production builds only) — pushes framer-motion / sentry / livekit / fullcalendar / recharts / radix into their own async vendor chunks. Each chunk is now cacheable independently and only loaded when its feature is used.

**Result** (production build):
| Metric | Before | After | Δ |
|---|---|---|---|
| Main entry chunk | 604 KB | 106 KB | **-83%** |
| Cold-load JS (gzipped est.) | ~180 KB | ~35 KB | **-80%** |
| og-image.png | 1068 KB | 359 KB | -66% |
| Unused npm deps | 16 | 0 | clean |

**Tests**: iteration_87 — 10/10 public routes render, dashboard `/app` fully initialized, FirstTimeOnboarding lazy modal verified, `/focus` calendar restored. **Zero regressions.**



### Frontend Code-Split Sprint — Feb 21, 2026
User flagged the site as slow. Backend was already optimized in iter85 (indexes + caching). The remaining bottleneck was the React bundle.

**Changes** (`/app/frontend/src/App.js`):
- Converted 16 previously eager imports to `React.lazy()`: AuthPage, AuthCallback, SubscriptionSuccess, SubscriptionCancel, PickPlanPage, OnboardingFlow, SprintSettings, FeedbackWidget, OnboardingChecklist, FloatingTimer, OnboardingTooltips, ExitIntentPopup, TrialBanner, WeeklyStrategicSession, AnalyticsPage, SprintSuggestionToast
- Wrapped `<Routes>` block in a top-level `<Suspense>` so every newly-lazy route works
- Wrapped Dashboard JSX in its own `<Suspense>` so all dashboard-internal lazies share a boundary
- Each top-level conditional (FloatingTimer, SprintSuggestionToast, ExitIntentPopup) gets its own `<Suspense fallback={null}>`

**Impact**: Smaller initial JS chunk for the landing/marketing pages — those 16 components are no longer parsed at first paint. Dashboard, auth, subscription, and modal code each ship in their own chunk and load on-demand. Combined with the iter85 backend audit (40-54% endpoint speedup), the perceived UX should be noticeably snappier.

**Tests**: iteration_86 — 9/9 critical routes render with zero Suspense/React errors. Dashboard `/app` fully initializes for authed user. Zero regressions on iter82-iter85 features.



### Notify-on-next-session + Live Counter + Featured Rooms + Perf Audit — Feb 21, 2026
Three retention/conversion features shipped + a backend performance audit. Hot endpoints now 40-54% faster.

**Performance audit**:
- Added Mongo indexes on hot collections that were doing full scans: `scheduled_rooms` (5 indexes incl. id-unique + status/privacy/category compound), `room_favorites` (user_id+room_id unique), `feed_items` + `feed_reactions`, `user_sessions`, `activity_logs`. Result: `/api/rooms/discover` 260ms→119ms (-54%), `/api/commitments` -42%, `/api/onboarding/checklist` -50%.
- `/api/rooms/discover` anonymous responses cached for 60s, busted on any room mutation.
- `/api/rooms/live-count` cached for 15s.
- LandingPage live-count polling now pauses when tab is hidden.

**Notify-on-next-session** (`/app/backend/routes/scheduled_rooms.py`):
- Background loop `_notify_favorite_loop()` wakes every 5 min via `asyncio.create_task` on startup
- Finds favorited rooms starting in next 15 min, sends Brevo email + creates feed_item per (user, room) pair
- Idempotency via `room_favorite_notifications` collection composite key {user_id, room_id, occurrence_iso}
- Admin-only manual trigger: `POST /api/admin/scheduled-rooms/notify-favorites/run`

**Live "N rooms running right now"** counter on landing hero:
- `GET /api/rooms/live-count` returns `{live:int, as_of:iso}` (shareable+active rooms only, 15s cache)
- LandingPage hero CTA text dynamically updates: "1 room running right now — drop in free" when live>0

**Featured / Seed Founder Rooms**:
- `scheduled_rooms.featured` boolean field
- Admin endpoint `PATCH /api/admin/scheduled-rooms/{id}/featured?featured=true`
- Discover endpoint always sorts featured rooms FIRST (regardless of category/favorites)
- `/rooms` page renders a dedicated [data-testid=featured-rooms-section] above Live Now / Starting Soon / Upcoming
- Featured ribbon badge on every featured card with gold star icon

**Tests**: iteration_85 — 10 new backend + 23 regression = **33/33 green**.



### Favorites + Categories + Onboarding Gamification — Feb 20, 2026
Three Focusmate-inspired retention/conversion patterns shipped in one sprint.

**Backend**:
- `POST/DELETE /api/rooms/{id}/favorite` — idempotent upsert into new `room_favorites` collection
- `GET /api/rooms/favorites` — returns user's favorited rooms with full discover-shape enrichment
- `GET /api/rooms/discover` — now accepts `?category=cold_calling|listing_prep|admin|heads_down|misc` and `?prefer_favorites=true`; enriches each room with `is_favorite` (best-effort auth) and `category` field
- `POST /api/scheduled-rooms` — accepts new `category` field (pydantic-validated enum)
- `GET /api/onboarding/checklist` (NEW route file `/app/backend/routes/onboarding.py`) — derives 4-step welcome state from existing data: profile_complete, first_sprint, first_commitment, first_room

**Frontend**:
- `RoomsMarketplacePage.jsx` — category chip rail ([data-testid=rooms-filter-{category}]), prefer-favorites toggle (auth only), favorite heart on every card (optimistic update + auth-gate redirect), category badge on each card, filtered-empty-state with "See all categories" CTA
- `ScheduleRoomModal.jsx` — 5-button category picker before recurrence section
- `OnboardingChecklist.jsx` (NEW) — compact pill with 4 dots → expandable panel with progress bar, per-step CTAs, dismissible. Mounted top of `<main>` inside Dashboard. Self-hides when complete or dismissed (localStorage key `ultradia-onboarding-dismissed`).

**Tests**: iteration_84 — 17 new backend tests + 6 iter83 regression = 23/23 green. All frontend selectors verified.



### Public Rooms Marketplace — Focusmate-inspired enrichment v2 — Feb 20, 2026
Pulled the highest-converting patterns from Focusmate's dashboard into our `/rooms` directory. Cold visitors now see live social proof and an at-a-glance feel for what's happening right now.

**Backend** (`/app/backend/routes/scheduled_rooms.py` — `GET /api/rooms/discover`):
- Response now includes `owner_title`, `owner_timezone`, `owner_member_since` (ISO), `owner_total_sprints`, `owner_current_streak`, and `duration_minutes` per room.

**Frontend** (`/app/frontend/src/components/RoomsMarketplacePage.jsx` — rewrite):
- **Live Now strip** (`[data-testid=live-now-strip]`): horizontal scroll row with pulsing crimson border for rooms whose session is currently in progress (between start-60s and start+duration). Click-to-join.
- **Starting Soon strip** (`[data-testid=starting-soon-strip]`): same shape, gold accent, for rooms starting within the next 60 minutes.
- **Upcoming sessions grid**: enriched cards with Focusmate-style social-proof chip row (`[data-testid=marketplace-room-{id}-proof]`) — sprint count, current streak, member-since, host timezone. Host title shown under name.
- Hooks order fixed (useMemo above the early return) so `/rooms` compiles cleanly.

**Tests**: iteration_83 — 6/6 backend pytest green, 17 frontend flows verified.



### Public Sprint Rooms Marketplace — Feb 20, 2026
Top-of-funnel acquisition surface. Anonymous, indexable directory of every shareable Sprint Room with at least one upcoming session in the next 14 days. Every host effectively becomes a marketing channel.

**Backend** (`/app/backend/routes/scheduled_rooms.py`):
- `GET /api/rooms/discover?limit=N` — anonymous, returns `{rooms: [{id, name, description, recurrence, next_occurrences[], owner_name, owner_picture, join_url}]}`. Filters to `privacy=shareable`, `status=active`, first occurrence within 14 days. Sorted by soonest upcoming session.

**Frontend**:
- `/app/frontend/src/components/RoomsMarketplacePage.jsx` — card grid with owner avatar, recurrence label, countdown pill, "Join this room" CTA → `join_url`. Skeleton on load, error-state retry, empty-state "Start a room" with `data-testid=marketplace-start-room-btn`. Mounted at `/rooms` (public, no auth) — `App.js` line 52 lazy import, line 2714 Route.
- `UltradiaNav.jsx` — "Rooms" link added to desktop nav and mobile drawer (`data-testid=nav-link-rooms` / `nav-link-rooms-mobile`).
- `LandingPage.jsx` — pulsing "Browse public Sprint Rooms — drop in free" CTA below hero buttons (`data-testid=hero-rooms-link`).

**Tests**: `/app/backend/tests/test_rooms_discover.py` — 6/6 green (shape, anonymous, limit clamp, populated visibility, private-room exclusion, >14d exclusion). Frontend: 7/7 flows verified via Playwright.



### Per-invitee Google Calendar auto-add — Feb 20, 2026
**Backend** (`/app/backend/routes/scheduled_rooms.py`):
- Renamed `_add_to_owner_google_calendar` → `_add_to_google_calendar(user, room)` — now works for any user, not just the owner.
- New `_fan_out_invitee_google_calendar(emails, room)` — for each invitee email, looks up matching Ultradia users and silently inserts the room onto their primary Google Calendar (if they have `google_tokens` stored). Returns `{matched, added, event_ids}`. Per-invitee failures are swallowed so one bad token can't break the fan-out.
- Called at both create time (`POST /api/scheduled-rooms`) and additive invite time (`POST /api/scheduled-rooms/{id}/invite`). Persists per-email event IDs at `scheduled_rooms.invitee_google_event_ids` for idempotency.
- Also fires on `/join` for authed users joining a shareable room they weren't originally invited to — so the "click-link → sign in → join" path now auto-adds the room to the user's Google Calendar with one round-trip.
- 27/27 scheduled-rooms tests green (added `test_fanout_invitee_google_calendar_matches_users_by_email`).

### Scheduled Sprint Rooms (recurring + one-off coworking with calendar invites) — Feb 20, 2026
The "Cowork is the wedge" thesis productised. Any paying user can spin up a one-off or recurring Sprint Room, invite teammates or outsiders by email or shareable link, and the platform fans out calendar invites with ICS attachments. Guests get one free session per email before being prompted to sign up — turning every owner's invite list into an organic acquisition channel.

**Backend** (`/app/backend/routes/scheduled_rooms.py` — NEW):
- `POST /api/scheduled-rooms` — create (gated on paid plan: pro/team/brokerage/coaching/active-stripe-sub OR team membership). Generates `share_token` for shareable rooms; fans out Brevo invites with ICS attachment for private rooms; best-effort `_add_to_owner_google_calendar()` inserts on creator's primary Google Calendar if `google_tokens` doc exists.
- `GET /api/scheduled-rooms` — owner-scoped list with `next_occurrences` (next 3) + join_url.
- `DELETE /api/scheduled-rooms/{id}` — idempotent cancel (returns `already_cancelled: true` on second call).
- `POST /api/scheduled-rooms/{id}/invite` — append invitees + send fresh ICS email.
- `GET /api/scheduled-rooms/public/{id}` — public detail for guest join page. **Security tightened**: shareable rooms require valid `?t=token`; private rooms 404 anonymous callers (no leak) and require either the owner or an invitee email match.
- `GET /api/scheduled-rooms/{id}/ics` — public ICS download; 410 when no future occurrences left.
- `POST /api/scheduled-rooms/join` — mint LiveKit access token for authed user OR guest. Private rooms enforce invitee email allowlist; shareable rooms validate `share_token`. **Guest gating**: first session per `guest_email` is free; second attempt returns `402` with `signup_url`. Time gate: join window is ±5 min around session start to session end + 5.

**Backend helpers**:
- `next_occurrences(rec, n)` — pure recurrence engine. Supports `once`/`daily` (weekdays only) / `weekly` (specific days_of_week).
- `build_ics(room, join_url)` — RFC-5545 ICS with VEVENT + VALARM (-PT5M) + RRULE (FREQ=DAILY/WEEKLY) + UNTIL bound. Now raises `ValueError` (→ 410) if no future occurrences instead of 500.
- `send_invite_emails()` — base64 ICS as Brevo attachment + branded HTML email body.
- `_add_to_owner_google_calendar()` — best-effort, never blocks creation if tokens are stale/missing.

**Brevo helper** (`/app/backend/emails/service.py`):
- `send_email(..., attachments=[{"name": "x.ics", "content": "<base64>"}])` — new optional `attachments` param.

**Frontend (new components)**:
- `/app/frontend/src/components/ScheduleRoomModal.jsx` — owner creation modal: name, description, kind (Once/Daily/Weekly), day-of-week picker (weekly only), start time, duration, first/end dates, privacy toggle (Shareable / Private), invitee emails textarea (private only). Auto-detects browser timezone. Brand cream + crimson chrome.
- `/app/frontend/src/components/ScheduledRoomsSection.jsx` — list/card UI on FocusPage. Shows next 3 sessions + "Add to my calendar" (ICS download) + "Copy join link" (shareable) + invitee count (private). Trash icon to cancel.
- `/app/frontend/src/components/RoomJoinPage.jsx` — public `/join/:roomId?t=...` route. Renders room name, host, next sessions. Authenticated visitors → one-tap join. Anonymous visitors → guest name/email form with "First sprint is on us." copy. On 402, swaps to signup CTA with prefilled email.

**Mounted at**:
- `/app/frontend/src/components/FocusPage.jsx` line ~1838 — `<ScheduledRoomsSection />` above the team Sprint Room CTAs.
- `/app/frontend/src/App.js` — `/join/:roomId` lazy-mounted public route + `RoomJoinPage` lazy import.

**Tests**: `tests/test_scheduled_rooms.py` (9 unit/integration) + `tests/test_scheduled_rooms_public.py` (26 end-to-end via REACT_APP_BACKEND_URL ingress). 39/39 cowork-related backend tests green. Frontend Playwright smoke verified create flow, modal, list refresh, and public join page.



### Coworking — promoted to primary marketing wedge — Feb 20, 2026
User decision: "The cowork function will be the primary product that draws users to become paid members. The method will make it sticky. We need to make it very prominent in the site and the marketing."

**Frontend** (`/app/frontend/src/components/LandingPage.jsx`):
- NEW `<CoworkingPreviewSection>` injected directly after the dark Manifesto slab — the highest-visibility cream section on the landing page. Two-column layout: left = "Cowork in silence. Watch your team produce." (`text-6xl`, gold "Watch your team produce." emphasis) + 4-sentence Pete-voiced body + crimson "See the room" CTA → `/coworking-demo` + black-bordered "Join a room" CTA → `/pricing` + 3 micro-bullets (silent body-double, never recorded, Pete on standby).
- Right = `<CoworkRoomMockup>` — pixel-clean compact preview of the live Sprint Room chrome (SPRINT 2 · FOCUS · MIC LOCKED chip · 57:42 countdown · 2×2 grid of teammate tiles with MIC LOCKED corner chips · "never recorded" footer).
- Same cream + white + gold + crimson palette as the in-app room — visual continuity from marketing to product.

**Frontend** (`/app/frontend/src/components/ultradia/UltradiaNav.jsx`):
- NEW "Cowork" link, leftmost in the desktop and mobile nav. Crimson color, pulsing red dot, bold weight — visually outranks "How it works / Pricing / About". Routes to `/coworking-demo`. Mobile mirror added.

### Sprint Recap streak counter — Feb 20, 2026
Turned the recap modal from a one-off into a daily ritual.

**Backend** (`/app/backend/routes/coworking.py`):
- `users.react_streak = {current, longest, last_react_date}` mutated atomically on every successful reaction `POST /api/commitments/{id}/react`. Streak rules: yesterday→today extends, gap > 1 day resets, same-day extra reactions are idempotent.
- Pure helper `_bump_react_streak(user, today_str)` for deterministic unit-testable streak math.
- `last_recap.streak` now bundled into `/api/coworking/overview` response with `{current, longest, last_react_date, already_reacted_today, will_extend_on_next_react}`.
- React API now returns the updated streak so the FE never has to refetch.

**Frontend** (`/app/frontend/src/components/SprintRecapModal.jsx`):
- NEW `<StreakPill>` shared between modal + inline card. Three states:
  - `current === 0` → ivory "Start a streak" pill (motivation).
  - `current ≥ 1` → ivory "N-day react streak" pill with longest-day tooltip.
  - Milestone days (3, 7, 14, 30, every 30 thereafter) → CRIMSON pill with white text — the dopamine hit.
- `RecapItemRow` accepts `onStreakUpdate` callback; modal/inline state updates live as the user taps reactions (no refetch).

**Tests**: `tests/test_coworking.py` extended with 4 streak unit tests (consecutive-day extend · gap reset · same-day idempotent · first-ever). 13/13 coworking tests green.



### Sprint Recap loop (modal + inline + empty-state recap) — Feb 20, 2026
The social-completion moment at the end of every sprint. Three coordinated surfaces, one shared component.

**Backend** (`/app/backend/routes/coworking.py`):
- New `_last_ended_sprint(local_now)` helper picks the sprint slot whose end window fell in the last 60 min of the user's local time. Returns `{sprint_slot, label, ended_at_local, minutes_since_end, just_ended}`. `just_ended` flips after 30 min so the modal stops auto-popping but the inline card stays available.
- New `_build_last_recap(user, team, tz_str, today_str, users_map)` aggregates teammates' completions (exclude self) in that slot since the slot's start, attaches reaction roll-ups + my_reactions, returns None when nothing closed.
- `GET /api/coworking/overview` now ships a `last_recap` field with `{sprint_slot, label, minutes_since_end, just_ended, date, items, recap_key}`. Falls back to None for non-team users + edge cases.

**Frontend** (`/app/frontend/src/components/SprintRecapModal.jsx` — new):
- `<SprintRecapModal>`: full-screen modal with brand chrome (ivory header, white body, crimson "Done" CTA, Playfair serif heading "The work is done. Lift your team."). One-tap 🔥/🎯/💪 chips per teammate row, optimistic UI + revert on API failure.
- `<SprintRecapInline>`: same row component without the modal shell. Used inside Coworking "Live Now" empty state when a sprint just wrapped, replacing the "The room is quiet." card with "React to the work."
- `<SprintRecapWatcher>`: mounted once on the authenticated shell. Polls `/api/coworking/overview` on mount + every 5 min. Auto-opens the modal when `last_recap.just_ended === true` and the user hasn't dismissed that specific `recap_key`. Dismissal persists in `localStorage.ultradia.recap.dismissed.{recap_key}` so a tab refresh can't re-pop the same modal.

**Wired into** `CoworkingPage.jsx` (empty-state swap) and `App.js` (global watcher, lazy-loaded behind Suspense, no gate on `user.team_id` since `/api/auth/me` doesn't currently return it — backend short-circuits non-team users to `last_recap: null`).

**Tests**: `tests/test_coworking.py` extended with `test_last_ended_sprint_picks_most_recent_window` covering the 30/60-min windows + both no-recap edge cases. All 9 coworking tests green. Modal + inline screenshots verified on preview.



### Sprint Room re-skin to brand palette (cream + white) — Feb 20, 2026
- [x] Re-themed `SprintRoomDemo.jsx` AND the live `SprintRoomModal.jsx` from charcoal/black to warm ivory `#FDFAF4` background, white tiles with cream gradients, `#E8DFC7` borders.
- [x] Avatar circles: gold `#C5A059` rings with `#8A6A2E` initials.
- [x] MIC LOCKED badge: crimson `#C5392F` on white (preserved alarm color where it matters most).
- [x] BREAK · TALK FREELY chip: gold border with dark-gold text.
- [x] Enter-the-room CTA: crimson (replaces previous gold).
- [x] Pete-on-standby tile: cream gradient with Playfair-serif quote.
- [x] Removed all `isDarkMode` branching from room chrome — single brand-aligned look in every environment.

### `/coworking-demo` route shipped — Feb 20, 2026
- [x] Lazy-mounted `SprintRoomDemo.jsx` at `/coworking-demo` (no auth) with toggle buttons for Focus/Break/Alone/Full-team so anyone can capture a clean Sprint Room screenshot. Playwright can't execute WebRTC handshakes, so this is the only way to produce marketing-quality room visuals.

### Stripe LIVE production checkout RESOLVED — Feb 20, 2026
- [x] **Root cause**: Emergent's pod environment injects `STRIPE_API_KEY=sk_test_emergent...` as a process-level env var. `load_dotenv()` does NOT override existing env by default, so the live `sk_live_51T3kGL...` key in `/app/backend/.env` was being silently ignored. Backend was running Stripe in TEST mode while .env claimed LIVE.
- [x] **Fix**: `/app/backend/server.py` now calls `load_dotenv(ROOT_DIR / '.env', override=True)`. Verified the override only impacts Stripe — `MONGO_URL`, `DB_NAME`, and `REACT_APP_BACKEND_URL` are only set in .env (not in process env), so production data routing is unchanged.
- [x] **End-to-end verified**:
  - `stripe.Account.retrieve()` returns `Ultradian Partners` · LIVE · charges_enabled=True · webhook at `https://ultradia.io/api/webhook/stripe` enabled and livemode.
  - `POST /api/teams/checkout` returns real `cs_live_...` URL.
  - `POST /api/subscription/checkout` returns real `cs_live_...` URL.
  - Test team drafts cleaned up post-verification.

---



### Coworking — Phase 2 (unified surface + reactions + Pete standby + room digest) — Feb 19, 2026

User asked for a "minimal, beautiful, easy to understand and use" UI. Shipped a unified Coworking experience that merges Circles + Sprint Rooms + Sprint Syncs into one tab with 4 vertical sections.

**Backend** (`/app/backend/routes/coworking.py`):
- `GET /api/coworking/overview` — single aggregated endpoint returning `{on_team, live_rooms, todays_schedule, recent_completions, my_team}`. Non-team users get a stripped shape.
- `POST /api/commitments/{id}/react {reaction: fire|target|muscle}` — Slack-style toggle on completed teammate work. Team-gated. Blocks self-reactions and reactions on incomplete work.

**Backend** (`/app/backend/services/team_scoreboard.py`):
- `_build_room_digest(team)` aggregates Sprint Room + Sprint Sync activity for the week.
- `_render_html()` accepts optional `room_digest` and renders a "Coworking" block in the Friday Team Scoreboard email when there's activity. Block is suppressed when all counts are 0.

**Frontend** (`/app/frontend/src/components/CoworkingPage.jsx`):
- New page mounted at Coworking tab (replaces direct CirclesPage routing).
- Header with team name + Live/Circles segmented pill control.
- **Live now** section: active rooms grid or "The room is quiet." empty state.
- **Today** section: SprintSyncWidget + per-slot timeline showing avatar chips of teammates with commitments.
- **Recent Work** section: feed of team's last 24h of completions with Slack-style reaction chips (🔥/🎯/💪). Optimistic UI with gold ring for the current user's reactions.
- **Circles** sub-view: existing CirclesPage rendered lazily.
- Brand-clean: zero em-dashes, ivory + gold + crimson palette.

**Frontend** (`/app/frontend/src/components/SprintRoomModal.jsx`):
- "Pete on standby" tile renders in `ParticipantGrid` when `participants.length <= 1`. Rotating tips every 20s, mic still locked, silent body-double aesthetic.

**Tests**: `/app/backend/tests/test_coworking.py` — 8 new tests covering overview auth + shape, react validation + 404 + auth, scoreboard digest render + suppression. All green. Testing agent iter 80: 100% backend + frontend, zero bugs.



### Sprint Sync — the dogfood prerequisite — Feb 19, 2026
The behavioral pre-step that makes Sprint Rooms actually fire. Teammates can now propose a sprint and have others tap-to-join.

**Two modes** (both backed by the same `sprint_syncs` collection):
- **Broadcast**: "I'm sprinting at Slot 2 today. Who's in?" Loose intent signal.
- **Invite**: "Sprint with me at 1pm." Calendar-style RSVP. Accepting auto-creates a commitment with the matching `sprint_slot` so the Sprint Room CTA pill fires automatically.

**Dual notification channel**: in-app polling (60s + on window focus) + Brevo transactional email fanout via `BackgroundTasks` so the API never blocks on email latency.

**Backend** (`/app/backend/routes/sprint_syncs.py`):
- `POST /api/sprint-syncs {mode, sprint_slot, message?}` — creates sync, creates proposer's virtual commitment (with overwrite guard so manual plans win), queues per-recipient emails.
- `GET /api/sprint-syncs/today` — active syncs visible to user (proposer OR recipient), decorated with `is_proposer`, `my_response`, `in_count`, `out_count`.
- `POST /api/sprint-syncs/{id}/respond {status: in|out|maybe}` — only recipients. `in` upserts a virtual commitment; `out` deletes it. Atomic via single aggregation-pipeline update so process crashes can't leave the user without a row.
- `POST /api/sprint-syncs/{id}/close` — proposer or admin only.

**Frontend** (`/app/frontend/src/components/SprintSyncWidget.jsx`):
- Renders on Focus page above the Sprint Room CTA. Section label SPRINT SYNC + `+ Propose a sprint` action.
- Empty state: *"No one on your team has proposed a sprint today. Be the one."*
- Active sync cards show proposer + mode + sprint window + optional message + in/out counts + role-appropriate actions (Close for proposer, I am in / Not this one for recipients).
- `CreateSyncModal` has two mode cards (Broadcast/Invite), three sprint slot cards, 200-char message textarea. Submitting fires POST and shows toast.

**Tests**: `/app/backend/tests/test_sprint_syncs.py` — 7 tests including a full broadcast→respond→close roundtrip. All green. Testing agent iter 79: 100% backend + frontend, zero bugs.



### Sprint Rooms (LiveKit Cloud) — Phase 1 MVP — Feb 19, 2026
Virtual coworking surface where teammates work side-by-side in silence for 90 minutes. Body-doubling, but enforced by the server.

**Product decisions baked in**:
- Available to all Team / Brokerage subscribers (gated by team membership)
- User picks **Video on** or **Audio-only avatar tile** at join time
- "Join Sprint Room" pill appears on Focus when 1+ teammate has the same sprint slot scheduled today and the window is open or about to open
- Auto-generated room names: `sprint-<team_id>-<slot>-<YYYY-MM-DD>`
- Recording is **off forever**. Footer says it out loud: *"Sprint Rooms are never recorded."*

**Backend** (`/app/backend/routes/sprint_rooms.py`):
- `GET /api/sprint-rooms/today` — match engine; aggregates teammates' commitments by `sprint_slot`, returns slots with phase (`pre|focus|break|closed`).
- `POST /api/sprint-rooms/join {sprint_slot}` — mints a 15-min LiveKit JWT, lazily provisions the room, upserts a `sprint_rooms` Mongo doc.
- `POST /api/sprint-rooms/{room}/phase/{phase}` — admin escape hatch; drops `MICROPHONE` from `can_publish_sources` during focus and force-mutes live mic tracks.
- `POST /api/sprint-rooms/webhook` — JWT + SHA256 verification.
- Env: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` added to `/app/backend/.env`.
- Pip dep: `livekit-api==1.1.0`.

**Frontend**:
- `SprintRoomModal.jsx` — three-step modal (`choose` → `live` → `error`). Mic enforced muted client-side during focus phase as belt-and-suspenders alongside server permission.
- `FocusPage.jsx` — polls `/today` every 60s + on focus, renders CTA pill list above the Day-Rhythm bar.
- Packages: `livekit-client@2.19.0`, `@livekit/components-react`, `@livekit/components-styles`.

**Tests**: `/app/backend/tests/test_sprint_rooms.py` — 9 tests including a live LiveKit Cloud round-trip (create → list → delete a real room). All green. Testing agent iter 78: 100% e2e on backend + frontend.



### Drag-to-reorder commitments between sprint groups — Feb 19, 2026
- [x] Replaces the old delete-and-re-add flow on `/focus`. Users can now drag any commitment card into any sprint group on the Day-Rhythm view; the new sprint is persisted via `PUT /api/commitments/{id}/assign-sprint?sprint_slot=N`.
- [x] Implementation in `/app/frontend/src/components/FocusPage.jsx` uses `@dnd-kit/core` (already in package.json): `DndContext` + `useDraggable` (cards) + `useDroppable` (sprint groups). Optimistic local update + `toast.success`. Reverts on API error.
- [x] Touch-friendly: PointerSensor activation distance 5px so taps still register as click-to-start. TouchSensor uses 200ms long-press.
- [x] Tested via testing_agent_v3_fork — 7 `draggable-commitment-*` testids and 4 `droppable-sprint-group-*` testids confirmed on Focus tab, no console errors.

### Auto-run Daily Calendar Analysis at 6am + dashboard card — Feb 19, 2026
- [x] **Backend cron**: `/app/backend/services/auto_daily_analysis.py` — `run_auto_daily_analysis_round()` picks up every user where it is 6am local AND Google Calendar is connected. Runs the existing `analyze_weekly_calendar(start==end)` and persists the result in a new collection `daily_analyses` keyed on `(user_id, date)`.
- [x] **Scheduler hook**: `digest_scheduler.py` now calls the round right after the 6am briefings.
- [x] **API**: three new admin/auth endpoints in `server_legacy_routes.py`:
  - `GET  /api/calendar/daily-analysis/today` → `{available, analysis, date}` or `{available:false}`
  - `POST /api/calendar/daily-analysis/dismiss` → idempotent
  - `POST /api/calendar/daily-analysis/run-now` → admin-gated manual trigger
- [x] **Frontend card**: `/app/frontend/src/components/dashboard/DailyAnalysisCard.jsx` renders on `/app` dashboard between Hot Leads and the streak chip. Shows top 3 findings + day score + "See the read" / "Dismiss" buttons. Re-fetches on window focus so a card created during the day surfaces without reload.
- [x] Verified end-to-end by testing_agent_v3_fork: seeded a fake doc → card renders → dismiss persists `dismissed_at` → subsequent /today returns `available:false`.

### Friday Team Scoreboard email (Pete-voiced rollup) — Feb 19, 2026
- [x] **`/app/backend/services/team_scoreboard.py`** — hand-rolled (no Jinja dependency) HTML email sent to team leads every Friday at 4pm in their local timezone via Brevo.
- [x] Aggregates this week's sprint completions, commitment completions, and current streak per member. Calls out the leader and the lightest-engaged member.
- [x] **Scheduler hook** in `digest_scheduler.py` calls `run_team_scoreboard_round()` once per hourly tick; only fires on Friday 16:00 local.
- [x] Brand-clean copy (no em-dashes), CTA points to https://ultradia.io/team.
- [x] `_render_html` unit-tested in `tests/test_daily_analysis_and_ab.py`.

### A/B landing-hero tracker prefix fix verified — Feb 19, 2026
- [x] Removed leftover double-prefix on `GET /analytics/landing-hero/summary` in `/app/backend/routes/analytics.py`. Both `POST /api/analytics/landing-hero` (public impression/click) and `GET /api/analytics/landing-hero/summary` (admin-only rollup) now respond 200.
- [x] Verified via curl + pytest (`tests/test_daily_analysis_and_ab.py`, 8 tests, all green).

### Tests added this session
- `/app/backend/tests/test_daily_analysis_and_ab.py` (10 tests, all pass — includes notification-preferences round-trip)
- `/app/backend/tests/test_iter76_supplemental.py` (5 supplemental, written by testing agent, all pass)

### Notification preference toggles wired into Settings UI — Feb 19, 2026
- [x] Added `daily_analysis: bool = True` and `team_scoreboard: bool = True` to `NotificationPreferences` model (`/app/backend/models/schemas.py`).
- [x] `GET /api/notifications/preferences` now merges stored prefs over the full default set, so users who saved preferences before the new fields existed still see the toggles populated.
- [x] `/app/frontend/src/components/NotificationSettings.jsx` renders two new toggles in the "Activity Notifications" section:
  - "Pete's Daily Calendar Read" (`data-testid="toggle-daily-analysis"`) — visible to everyone.
  - "Friday Team Scoreboard" (`data-testid="toggle-team-scoreboard"`) — visible only when `GET /api/teams/me` returns `team.is_admin === true`.
- [x] Verified end-to-end by testing_agent_v3_fork: toggles render with correct conditional visibility, click→Save→reload round-trip persists through the backend.
- [x] `fetchPreferences` now merges API response over local defaults to avoid shipping `undefined` for older API responses missing the new keys.

---

## Recent Updates - May 19, 2026

### Calendar Analysis: weekly → daily (per user) — May 19, 2026
- [x] **User feedback**: "The calendar analysis tool appears to analyze the entire week or month. I want this to be a tool the user engages with on a daily basis."
- [x] **`/app/frontend/src/components/CalendarAnalysis.jsx`** retrofitted:
  - Replaced `getWeekRange()` (Sunday→Saturday) with `targetDate` state defaulting to today.
  - NEW day-picker control between the header and content: `← Previous day · Today · Tue, May 19 · Next day →` so the user can scrub one day at a time.
  - POST body now sends `start_date == end_date == targetDate` (single-day window).
  - Copy rewritten: "Daily Calendar Analysis" · "Read your day through the Ultradian lens. Designed to be run every morning." · "Analyze today" CTA · "Reading today…" loading state · "Quick wins for today" · "Re-read today" button.
  - Cut the per-day "Weekly Action Plan" grid (Mon/Tue/Wed/Thu/Fri) since it was meaningless for a single day.
- [x] **`/app/backend/services/weekly_analysis.py`** made day-aware:
  - Detects `start_date.date() == end_date.date()` and switches to a single-day code path.
  - Appends a `DAILY ANALYSIS OVERRIDES` block to the AI system prompt: speak about today, empty `weekly_action_plan`, single-key `daily_scores`, 2-4 quick wins that are doable before the day starts.
  - User message rewritten for single-day framing.
- [x] **Endpoint signature unchanged** (`POST /api/calendar/analyze-weekly` still works for multi-day inputs and is back-compat). Single-day path is gated by `start == end`.
- [x] **End-to-end verified on preview**: live API call for today returned 15 events / 28.6 hours (was 64 / 102.8h on the weekly window), 11 back-to-back meetings (was 44), `weekly_action_plan: None`, and quick_wins that are immediately actionable ("Block 7:30–9:00 AM tomorrow for your #1 revenue task", "Add 15-minute breaks between your next 3 meetings"). UI modal screenshotted clean.

### Mobile bottom tab bar (Task B) — May 19, 2026
- [x] **NEW mobile-only bottom tab bar** in `/app/frontend/src/components/dashboard/Header.jsx`:
  - Fixed-position 5-tab nav: Focus · Dashboard · Calendar · Relationships · Circle
  - Inline-SVG stroked icons (lucide-style), 22px, gold accent on active tab
  - Safe-area-inset padding for iPhone notch / home indicator
  - Hidden on `md+` so desktop is untouched
  - Each tab has `data-testid="mobile-nav-{tab}"`
- [x] **App.js container padding**: added `pb-20 md:pb-0` to the main authenticated wrapper so content never hides behind the bottom nav.
- [x] **Verified at 390×844** (iPhone 14 Pro): nav renders, tab switching works (clicked Calendar → page changed + Calendar icon highlighted gold).

### Onboarding rebuild (Task C) — May 19, 2026
- [x] **Replaced theory-first onboarding** in `/app/frontend/src/components/onboarding/FirstTimeOnboarding.jsx`. Old: 5 slides explaining Ultradian science. New: 3 action steps that end with the user's actual first sprint loaded.
  - **Step 0 — Welcome**: Gold bloom mark + "Welcome. I'm Peter." + Pete-voice one-liner + crimson "Plan my first sprint" CTA + Skip option.
  - **Step 1 — Three commitments**: Eyebrow "SPRINT 1 · THE NEXT 90 MINUTES" + 3 numbered inputs with real-estate-flavored placeholders ("Call back the lead from yesterday", "Send CMA to the Maple Ave sellers", etc). Enter advances to next input or submits when on last. Submit button shows count: "Set my first sprint (3)". Soft-fails: if API call fails for any commitment, still advances to step 2.
  - **Step 2 — Ready**: ✓ + "Your first sprint is loaded." + closing Pete line + "Open Ultradia" CTA that calls `onComplete()`.
- [x] **Backend integration**: each commitment POSTed to `/api/commitments` with `sprint_slot=1`, `due="Today"`, `priority="High"`, `category="revenue"`. Promise.all for parallel creation.
- [x] **Component API unchanged**: `<FirstTimeOnboarding isOpen onComplete isDarkMode />` + `useOnboarding()` hook contract preserved. No caller-side changes in App.js needed.
- [x] **End-to-end verified on preview**: walked through all 3 steps with Playwright. 3 commitments persisted to mongo with correct sprint_slot/due/priority, then cleaned up. Lint clean.

### Dashboard rhythm bar + sprint grouping (Task A) — May 19, 2026
- [x] **NEW `SprintRhythmBar`** in `/app/frontend/src/components/FocusPage.jsx` — horizontal day strip showing all sprints (3 or 6 depending on `ALPHA_FEATURES.SIX_SPRINT_SLOTS`). Each card shows sprint number, name, time window, commitment count, and a status icon (⏱ active with crimson ring · ✓ all done · · past muted · ○ future). Lives above "Today's Commitments".
- [x] **NEW `groupCommitmentsBySprint`** helper — buckets `todayCommitments` into per-sprint groups ordered by sprint number. Items without a `sprintSlot` fall into an "Unscheduled" group at the bottom.
- [x] **Replaced flat `.map(todayCommitments)`** with grouped renderer. Each non-empty sprint becomes its own labeled section: `SPRINT 1 · Morning Focus · 08:00 - 09:30 · N commitments`. Current sprint label colored crimson.
- [x] **Removed redundant "Current Sprint" card** that sat above the bar — now redundant with the rhythm bar's active state.
- [x] **Collapsed "Executed Today (96)"** into a `<details>/<summary>` toggle to kill the strikethrough wall of completed items.
- [x] **Verified on preview**: rhythm bar renders, 4 sprint groups detected, current sprint highlighted in red, executed-today toggle works.

### Legacy public page audit (Task D — option 2) — May 19, 2026
- [x] **Deleted 7 component files** (all orphaned after route removal):
  - `HomePage.jsx` (legacy "/" — replaced by `LandingPage`)
  - `AboutPage.jsx` (legacy — replaced by `ultradia/AboutPage`)
  - `PreviewPage.jsx`
  - `TestimonialsPage.jsx`
  - `PhilosophyPage.jsx`
  - `MediaPage.jsx`
  - `SinglePostPage.jsx` (paired with `/media/:slug`)
- [x] **Routes replaced with `<Navigate>` redirects** so any inbound links / Google snippets stay alive:
  - `/preview` → `/`
  - `/testimonials` → `/about`
  - `/philosophy` → `/about`
  - `/media` and `/media/:slug` → `/`
  - `/home` for unauth users → `/` (was rendering legacy HomePage)
- [x] **Cross-link cleanup**: removed `/media`, `/philosophy`, `/testimonials` links from surviving SEO pages (`WhyUltradiaPage`, `CommunityPage`, `FAQPage`, `UltradianRhythmPage`, `CollaborativeAccountabilityPage`). Now point to `/about` or `/`.
- [x] **Surviving SEO pages (kept per user)**: `/research`, `/faq`, `/why-ultradia`, `/features`, `/integrations`, `/collaborative-accountability`, `/ultradian-rhythm-productivity`, `/team-accountability-software`.
- [x] **All redirects verified live** via Playwright: `/preview`, `/testimonials`, `/philosophy`, `/media`, `/media/test-article`, `/home` all land at the correct destination.

## Recent Updates - May 11, 2026

### Magic-link team invites + onboarding gate — May 11, 2026
- [x] **NEW `POST /api/teams/invite/{token}/magic-accept`** (public, no auth required) — one-click invite acceptance:
  - Looks up the invite by token, validates (not expired, not cancelled, team active, seats available).
  - Finds existing user by invite email OR creates a passwordless user (`auth_type = "team_invite"`, `subscription_tier = "team"`, name derived from email local-part).
  - Attaches user to team (idempotent via `$addToSet`), marks invite accepted, pulls email from `pending_member_emails`.
  - Returns `{auth_token, user, team_id, team_name}` — a fresh 30-day JWT so the recipient lands logged in.
  - Idempotent on `status == "accepted"`: re-issues a JWT for the original accepter.
- [x] **`/app/frontend/src/components/ultradia/AcceptInvitePage.jsx` rewritten** to auto-magic-accept on mount:
  - Three phases: `loading` → `accepting` → `done` (or `error` on any failure).
  - On success, drops `auth_token` in `localStorage.ultradia-token`, then hard-redirects to `/team` so App.js refetches profile and picks up the new `team_id`.
  - Falls back to a visible error screen with "Back to ultradia.io" CTA if invite is expired/cancelled/missing.
- [x] **Onboarding modal gated for team-invite users**:
  - `App.js` legacy onboarding check now skips when `profileData.team_id` is set.
  - `App.js` new `FirstTimeOnboarding` modal now requires `!user.team_id` to render.
  - Rationale: invited members already have context from the team lead; the welcome-flow overlay was actively in the way (saw it block the dashboard during smoke tests).
- [x] **NEW pytest cases in `tests/test_teams.py`** (+8 = 42 total): magic-accept (creates new user + attaches + JWT, reuses existing user by email, rejects expired/cancelled/inactive-team/full-team, idempotent on already-accepted, 404 on missing token).
- [x] **End-to-end verified on preview**:
  - Live magic-accept call (no auth) created Alice (`user_3710484a5cb9`) with `auth_type: "team_invite"`, attached her to Bird's Eye Test, marked invite accepted, returned a valid 30-day JWT.
  - Dashboard `/api/teams/me/members` correctly shows 2/5 filled, both members listed, invite status flipped to `accepted`.
- [x] **Total tests**: 99 passing across team + FUB + digest + birthday suites.

### Team Admin Dashboard — May 11, 2026
- [x] **Backend extensions to `/app/backend/routes/teams.py`**:
  - `GET /api/teams/me/members` enriched: now returns `team_name`, `filled_seats`, `open_seats`, `per_seat_cents`, `stripe_subscription_status`, `trial_expires_at`, and per-member activity (today's commitments + sprints + current/max streak + last login + last sprint completion + admin badge). Single mongo aggregation per metric, sorted admin-first then by today's sprints + streak.
  - `POST /api/teams/me/invite` — admin only. Validates seat capacity (filled + pending + new ≤ seat_count), de-dupes against existing pending invites, generates secure tokens, inserts to `team_invites`, fires Brevo invite emails.
  - `POST /api/teams/me/invite/{token}/resend` — admin only. Refreshes expiry if expired, re-fires Brevo email.
  - `DELETE /api/teams/me/invite/{token}` — admin only. Marks invite `cancelled`, pulls email from team's `pending_member_emails`.
  - `POST /api/teams/me/seats/expand` — admin only. Calls `stripe.SubscriptionItem.modify` with new quantity + new inline `price_data` if volume tier crossed (11 or 26 threshold). Prorates current period. Updates mongo only on Stripe success.
- [x] **Frontend `/app/frontend/src/components/ultradia/TeamDashboardPage.jsx`** at route `/team`:
  - `TeamHeader` with team name, billing meta, trial-end callout, seat usage progress bar, "Add seats" button.
  - Three stat cards: seats filled · sprints today (team-wide) · active streaks count.
  - `MemberRoster` table: avatar + name + admin badge + today's commits ratio + today's sprints + streak (crimson when ≥5d).
  - `InvitePanel`: textarea for emails (auto-parses comma/newline/semicolon), pending/accepted/cancelled sections, resend + cancel actions per pending invite, capacity-aware send button.
  - `ExpandSeatsModal`: +/- stepper + numeric input + live volume-tier preview ($35/$30/$25 per seat by threshold).
  - Auth-gated: redirects to `/auth?mode=login` if no user; shows empty state with CTA to `/pricing` if `is_team_admin = false`.
- [x] **`UltradiaNav.jsx`**: added conditional "Team" link (desktop + mobile) visible only when `user?.is_team_admin === true`.
- [x] **`App.js`**: lazy-loaded `TeamDashboardPage` + wired `/team` route with Suspense fallback.
- [x] **NEW pytest cases in `tests/test_teams.py`** (+6 = 34 total): admin add-invites (seat capacity 409, dedupe 409, insert with capacity, lead email excluded), admin cancel-invite (success + missing 404).
- [x] **End-to-end verified on preview**:
  - `GET /api/teams/me/members` returns full activity rollup for Peter (101 sprints, 19d streak, 102 commitments tracked).
  - `POST /api/teams/me/invite` with 2 emails persists + emails. Over-cap (5 emails when only 2 seats available) returns 409 with seat math message.
  - Dashboard at `/team` renders header + roster + invite panel cleanly.
- [x] **Total tests**: 91 passing across team + FUB + digest + birthday suites.

### Landing page "punch in the face" rewrite — May 10, 2026
- [x] User feedback: "Is the landing page boring and too much info? I want it to punch the reader in the face." Rewrote `LandingPage.jsx` end to end.
- [x] **Hero**: massive single statement ("Your calendar is full. / Your pipeline is not." — second line in crimson `#C5392F`). One-sentence subhead replacing 4 paragraphs. Two CTAs (crimson primary, outlined secondary). Kicker eyebrow names all three audiences ("FOR REAL ESTATE · SOLO · TEAMS · BROKERAGES").
- [x] **Manifesto slab** (full-bleed dark `#2C2410`): three numbered statements — "01 Motion is not progress. / 02 Discipline is not your problem. Structure is. / 03 Visibility is the cure." Big serif, 4xl→7xl, with gold eyebrows.
- [x] **Stat band**: three giant gold numbers — `$2.8B`, `1,600`, `6` — 6xl→8xl tabular-nums. Single Pete line below ("I am Peter Moulton. I built this. It is the same rhythm I installed inside teams that doubled production. Now it runs from a phone.").
- [x] **Sprint timeline**: compressed from vertical timeline with per-sprint mockups to a clean 3-column numbered card grid. One sentence per sprint.
- [x] **Audience cards**: tightened copy — 1-line headline + 1-line body per card.
- [x] **Pricing strip**: condensed to one statement + two CTAs ("Start free trial" + "See team and brokerage pricing" link to `/pricing`).
- [x] **Closing slab** (full-bleed dark): "Next week the work is on the calendar / or it is not. Decide now." with massive crimson CTA.
- [x] **What got cut**: the entire Section 2 problem prose (3 paragraphs), the Section 4 wedge prose (3 paragraphs about collaborative accountability + transparent execution), the long Method paragraph, the 6-question FAQ accordion. All visual filler replaced with rhythm and contrast.
- [x] **Rhythm**: cream → DARK → cream → cream-tan → cream → cream-tan → DARK. Reader hits two full-bleed dark walls on the scroll. No em-dashes in user-facing copy.
- [x] **Verified on preview** with full-page scroll screenshots: hero, manifesto, stats, sprint grid, audience cards, closing slab all render correctly at 1920px. Lint clean.

### Self-serve Team & Brokerage billing — May 10, 2026
- [x] **NEW `/app/backend/routes/teams.py`** — full team billing + membership module wired into `server.py`.
  - **Pricing curve (volume tier, per seat)**: $35 (2-10) · $30 (11-25) · $25 (26+). Annual = 11 × monthly per seat. `per_seat_monthly_cents()`, `per_seat_annual_cents()`, `quote_for_seats()` helpers.
  - **Endpoints**:
    - `POST /api/teams/quote` — public quote (no auth). Returns `per_seat_cents`, `total_cents`, `savings_label`.
    - `POST /api/teams/checkout` — authed. Creates Stripe Checkout Session in `subscription` mode with inline `price_data` (variable per-seat amount), `quantity = seat_count`, `metadata.kind = "team"`, 7-day trial for new customers. Stores team `draft` doc with `pending_member_emails` + lead-as-first-seat. Returns Stripe URL.
    - `GET /api/teams/invite/{token}` — public, returns `team_name`, status, expired flag for the accept page.
    - `POST /api/teams/invite/{token}/accept` — authed. Attaches user to team, marks invite accepted, sets `user.team_id` + `subscription_tier = "team"`.
    - `GET /api/teams/me` — current user's team (None if not a member).
    - `GET /api/teams/me/members` — admin only, full roster + invite statuses.
    - `POST /api/brokerages/rollout-request` — public, persists to `brokerage_rollout_requests` and emails Peter via Brevo.
  - **Webhook hook**: existing `/api/webhook/stripe` handler in `server_legacy_routes.py` now branches on `metadata.kind == "team"` and calls `handle_team_checkout_completed()` which (1) retrieves the Stripe subscription, (2) flips team status to `active`, (3) generates a 32-byte URL-safe token per pending email and bulk-inserts into `team_invites` collection (30-day expiry), (4) marks lead's user record `is_team_admin = true` + `team_id`, (5) sends Brevo invite emails (Pete-voiced, gold CTA, magic accept link).
- [x] **NEW `/app/frontend/src/components/ultradia/TeamsCheckoutModal.jsx`** — full checkout modal: team name input, seat slider (2 to 26+ with brokerage tier callout) + numeric input, monthly/annual toggle, member email textarea (auto-bumps seat count if more emails than seats), live quote summary with tier-unlock prompts ("Add N more seats to unlock $30 per seat"), Pete-voiced CTAs.
- [x] **NEW `/app/frontend/src/components/ultradia/BrokerageRolloutModal.jsx`** — hands-on rollout inquiry form (name, email, phone, brokerage, offices, agents, notes). Posts to `/api/brokerages/rollout-request`. Pete-voiced success state.
- [x] **NEW `/app/frontend/src/components/ultradia/AcceptInvitePage.jsx`** — invite magic link landing page at `/teams/accept/:token`. Fetches invite, shows team name + Pete-voiced welcome. Handles expired/already-accepted states. Stores token in `localStorage` and routes to `/auth?mode=signup&next=...` if user isn't signed in. On accept, redirects to `/app` after 2.5s.
- [x] **Pricing page rewired**: mailto CTAs replaced with modal triggers. Brokerage card now offers both self-serve (Buy 26+ seats) AND hands-on (Request a rollout) — per user spec "5: B & C".
- [x] **NEW pytest `/app/backend/tests/test_teams.py`** (28 cases): pricing tiers (5 monthly + annual + quote display + tier labels + rejects), `_clean_emails` (case + dedupe + exclude + invalid), `_is_expired` (future/past/malformed/missing), `handle_team_checkout_completed` (full draft→active promotion + invite generation, idempotent re-run when already active, no-op for missing team_id, no-pending-emails-still-activates), invite HTML rendering.
- [x] **End-to-end verified on preview**:
  - `POST /api/teams/quote` returns correct tier prices (5 → $35, 15 → $30, 50 → $25 with brokerage label).
  - `POST /api/teams/checkout` (authed as Peter) returns a real Stripe LIVE checkout URL (`cs_live_...`) and persists the draft team with pending invites in mongo.
  - `POST /api/brokerages/rollout-request` returns request_id and persists the inquiry.
  - Teams checkout modal opens on Pricing page, quote computes live as seat count changes, CTA gated until team name + min 2 seats.
- [x] **Total tests**: 85 passing across team + FUB + digest + birthday suites (28 new + 57 existing).

### Marketing pages: routing fix + audience-broadening rewrite (solo / teams / brokerages) — May 10, 2026
- [x] **Bug fix**: previous fork created new marketing pages (`LandingPage.jsx`, `ultradia/HowItWorksPage.jsx`, `ultradia/PricingPage.jsx`, `ultradia/AboutPage.jsx`) but never wired routes in `App.js`. `/how-it-works` rendered blank, `/pricing` redirected to legacy `#pricing`, `/about` used old AboutPage, and `/` still rendered the legacy HomePage.
- [x] **Bug fix**: `HowItWorksPage.jsx` had wrong relative imports (`./ultradia/UltradiaNav` from *inside* the ultradia folder) which would have crashed the page on render. Fixed to `./UltradiaNav`.
- [x] **Routes wired**: `App.js` updated — `/` → `LandingPage` (unauth) · `/how-it-works` → new `HowItWorksPage` · `/pricing` → new `PricingPage` · `/about` → new `ultradia/AboutPage`. `/home` retained as fallback to legacy `HomePage` for compat.
- [x] **Audience broadening (per user direction)**: rewrote messaging across all four pages to attract solo agents, teams, AND brokerages.
  - **Landing**: hero subhead now names all three audiences ("Works the same for a solo agent, a five-person team, or a brokerage with a hundred producers in the room"). NEW "Built for the room you work in" three-card section between the wedge and method sections. Updated pricing strip line ("One product. Same price for every agent. Solo. Team. Brokerage.").
  - **About**: rewrote middle three paragraphs to address solo + team-lead + brokerage-owner motivations; final line now reads "Team and brokerage rollouts welcome."
  - **How It Works**: new "Visibility scales with the room" three-card section before closing CTA, explaining how the same daily structure works for each audience.
  - **Pricing**: rewrote hero subtitle (no longer says "no seats / no tiers"); NEW "For teams and brokerages" section with two cards — Teams ($35/agent/month, up to 25 producers, team-lead visibility, mailto CTA `peter@1691inc.com`) and Brokerages (Custom rollout, office-wide + multi-office, manager training, mailto CTA).
- [x] **Voice rules preserved**: no em-dashes in user-facing copy (verified via grep — only 1 em-dash remains, inside a `// code comment` in LandingPage.jsx). First-person Pete voice maintained. No stock photography (Pete photo is user-uploaded asset on `customer-assets.emergentagent.com`).
- [x] **Verified on preview**: screenshotted all four pages with new `UltradiaNav` (How it works · Pricing · About). All three new audience sections render correctly. Lint passes on all touched files.

---

## Recent Updates - May 2, 2026

### Google Contacts Integration: re-enabled (admin-gated) + cross-match enrichment + birthday digest section — May 2, 2026
- [x] **Admin-gating** for the Google Contacts UI until Google verification clears:
  - `NotificationSettings.jsx` re-imports `GoogleContactsCard` and renders it only when `user?.is_admin`. Non-admin users never see the Connect button on Settings.
  - `routes/google_contacts.py` `auth/start` endpoint now requires `user.is_admin`, returns 403 with friendly "private beta" detail message for non-admins.
- [x] **Cross-match enrichment** — `routes/fub.py` now joins synced Google Contacts onto the FUB outreach roster:
  - `_normalize_phone()` strips formatting + leading "1" so '(555) 123-4567' / '+15551234567' / '555-123-4567' all match.
  - `_build_birthday_lookup()` indexes synced contacts by `e:email` and `p:digits-only-phone` keys for O(1) join inside the daily slice computation.
  - `_attach_birthday()` mutates each FUB contact in-place with `birthday_in_days`, `birthday_label` ("Birthday today" / "tomorrow" / "in N days"), `birthday_month`, `birthday_day`, `birthday_turning_age`.
  - Applied to both `_outreach_today_simple` and `_outreach_today_six_touch`. Lookup is built ONCE per request — silent-fails to empty dict when Google Contacts isn't synced.
- [x] **Frontend birthday badges** in `RelationshipManagementPage.jsx`:
  - Gold gradient pill `🎂 Birthday in 5 days` rendered next to the contact name in both `SimpleContactRow` and `SixTouchContactRow`. `data-testid="rm-birthday-{contact.id}"`. Hover tooltip shows "Turns N" when year is known.
- [x] **Friday Health Report birthday section** — `six_touch_health_digest.py`:
  - New `_upcoming_birthdays(db, user_id, today, window_days=14)` reuses the same Google Contacts collection.
  - Context now includes `upcoming_birthdays: [{name, email, phone, days_away, month, day, turning_age}]`.
  - `_pete_prompt()` extended — birthday nudge takes priority over channel-gap / stale-contact / default branches: "Pete here. Alice's birthday is tomorrow. Pick up the phone or write a 60-second handwritten note. Birthdays are the highest-ROI touch on the calendar."
  - Email template now renders a `🎂 Birthdays · next 14 days` section between the stale-contacts list and the Pete prompt, with gold-bordered cards showing name + turns-age + phone/email + "Today/Tomorrow/In N days" callout.
- [x] **Tests** (89 passing across the affected suites):
  - NEW `tests/test_fub_birthday_match.py` (10 cases): `_normalize_phone` (formatting + intl), `_attach_birthday` (today/tomorrow/in N days/no-match/case-insensitive email/empty-lookup), `_build_birthday_lookup` (window filter + email+phone indexing).
  - Extended `tests/test_six_touch_health_digest.py` with: `_pete_prompt` birthday-priority over channel-gap/stale, today vs tomorrow phrasing, template renders 🎂 section when birthdays present and hides when empty.
- [x] **Verified end-to-end on preview**:
  - Seeded 2 fake Google Contacts records matching Peter's roster (1 by email `jim.abbott@bairdwarner.com`, 1 by phone `7082753404`).
  - `/api/integrations/fub/outreach/today` returned both contacts with `birthday_in_days` + `birthday_label` correctly attached ("Birthday in 5 days · turns 46" / "Birthday tomorrow · turns 41").
  - `/api/admin/health-digest/preview` returned `upcoming_birthdays: 2`, with Pete prompt firing the birthday-priority variant verbatim.
  - Non-admin user hit `/auth/start` → 403 with private-beta message. Admin → got valid OAuth URL.
- [x] **GCP config user still owes**:
  1. Add the `contacts.readonly` scope to OAuth Consent Screen (already submitted for verification — pending)
  2. Add the redirect URIs to "Authorized redirect URIs" in the OAuth client config:
     - `https://ultradia.io/api/integrations/google-contacts/auth/callback`
     - `https://sprint-focus-hub.preview.emergentagent.com/api/integrations/google-contacts/auth/callback`
- [x] **Behavior when locked**: until verification clears + GCP redirect URIs added, the Connect button works only for admins (Peter on preview). All downstream features (birthday badges in roster, birthday section in Friday digest) silent-fail to empty when no Google Contacts are synced — non-admin users never see anything broken or unfinished.

---


- [x] **NEW `/app/backend/six_touch_health_digest.py`** — Friday 8 AM (user's local TZ) Pete-voiced relationship-management health report. Sends to all FUB-connected users with `users.fub.outreach.tag` set (six-touch + simple). Skips seed users; respects `notifications.weekly_summary` (default true).
  - Sections per Peter's spec: cycle progress (Day X of Y) · channel coverage breakdown for last 7 days · streak status · top 3 wins this week · top 10 contacts last touched 90+ days ago · Pete-voice opener + prompt + subject · CTA → `ultradia.io/app?tab=Relationships`.
  - Channel coverage groups by `touch_type` for six-touch and maps simple-mode actions (`called`/`texted`/`noted`) into the same 6-channel buckets so simple users still get a meaningful breakdown.
  - Stale-contact section pulls the FUB roster (paginated, capped at 2000), filters by `lastCommunication.date` < 90 days ago, sorts oldest-first. Best-effort — silently omits the section if FUB API fails.
  - Streak counts consecutive calendar days (not Mon-Fri) — matches the May 2 7-day-a-week unlock.
  - Subject buckets: quiet ("the relationship work was quiet this week"), streak ("N days running. Don't break it on the weekend."), stale ("N contacts haven't heard from you in 90 days."), default ("your Six-Touch health report.").
- [x] **NEW `/app/backend/emails/templates/six_touch_health_report.html`** — warm-ivory Jinja2 template matching the existing weekly_wins_digest design. KPI hero (touches/streak/cycle day), inline cycle progress bar, per-channel bar grid with red zero-counts and weakest-channel callout, gold-bordered receipt cards for top wins, crimson-bordered stale-contact rows with phone/email/days-since, Pete-voice opener + plan-for-next-week prompt, "Open today's roster" CTA.
- [x] **NEW admin endpoints** in `server_legacy_routes.py`:
  - `GET /api/admin/health-digest/preview?user_email=` — returns `{target_email, subject, html, context}`. 400 when user has no FUB outreach config.
  - `POST /api/admin/health-digest/send-test` — fires to admin's email via Brevo (bypasses scheduler timing).
  - `POST /api/admin/health-digest/send-all` — admin override to send to all eligible users immediately.
- [x] **Hooked into `digest_scheduler.run_scheduler()`** — fires hourly check, sends when `local.weekday() == 4 and local.hour == 8`.
- [x] **NEW pytest `/app/backend/tests/test_six_touch_health_digest.py`** (30 cases): Pete-voice variants for 3 buckets × opener/prompt/subject, channel coverage grouping (six-touch + simple-action mapping + zero-touches no-weakest), streak (consecutive + today-not-active rollback + zero), top wins ordering, build_health_context skip-when-no-config, admin endpoint auth (3 endpoints × auth/non-admin), preview returns full payload, 404 for unknown user, HTML template conditional rendering (zero-touches hides breakdown/receipts/stale, streak fire emoji at ≥5, full-payload renders all sections), eligible-user filter smoke. **30/30 passing**.
- [x] **Verified end-to-end on preview**: admin preview returned `subject="Peter, 1992 contacts haven't heard from you in 90 days."`, week_total=16, streak=3, weakest_channel="Facebook DM", top_wins=3, stale_total=1992 (top 10 shown), HTML 21k chars rendered cleanly with all sections. All 95 FUB + digest tests pass (1 pre-existing weekly_wins TestUsersFilter dotenv issue — not my regression).

---


- [x] **Root cause** of "Network error connecting to Follow Up Boss" on https://ultradia.io: `emergent-main.js` was being loaded unconditionally on production via a top-level `<script src=...>` tag. That script monkey-patches `fetch()` and forwards each request via `window.postMessage()` to an editor parent that doesn't exist on the live site. Request objects with bodies (any authenticated POST) cannot be structured-cloned → fetch threw before leaving the browser → the frontend showed the generic "Network error" toast. Same root cause was likely silently breaking other writes (Stripe checkout, settings saves, sprint completes) for any user not realizing it.
- [x] **Fix in `/app/frontend/public/index.html`**: gated `emergent-main.js` behind `window.self !== window.top` (same iframe check that already existed for `debug-monitor.js` and CDN tailwind). Now Emergent dev-tools only inject inside the editor preview iframe, never on prod.
- [x] **Diagnostic hardening**:
  - `FUBIntegrationCard.jsx#handleConnect` rewritten to read response as text first (so it can surface real server messages even when body isn't valid JSON) and to differentiate true network failures (with actual error message) from server errors (with HTTP status + detail).
  - `routes/fub.py` `/api/integrations/fub/connect` wrapped each side-effect (encryption / webhook reg / mongo write) in clean try/except that returns JSON 500s with the actual exception class name. No more HTML error pages from this endpoint.
- [x] **Verified on preview**: re-connecting with the new key (`fka_14Cu8...djxk`) returns 200 with full account meta + preserves the existing six-touch outreach config (Top 200 / 6mo / tiers). All 12 FUB integration tests still pass.
- [x] **User action required**: deploy to push the index.html fix to ultradia.io. After deploy, FUB connect on prod will succeed.

---

## Recent Updates - May 1, 2026

### Google Contacts Integration (Phase 1: Connect + Birthday Cards) — May 1, 2026
- [x] Separate incremental OAuth flow — "Connect Google Contacts" card in Settings → Integrations. Independent of main Google login, requests only `contacts.readonly`.
- [x] Backend `/app/backend/routes/google_contacts.py` (auth/start, callback, status, sync, disconnect, birthdays endpoints) with Fernet-encrypted token storage + auto-refresh.
- [x] Frontend `GoogleContactsCard.jsx` (Settings tile) and `BirthdayCard.jsx` (top of Six-Touch view, silent-fails when not connected).
- [x] 13 pytest cases at `tests/test_google_contacts.py`. Verification doc at `/app/memory/google_verification_prep.md`.
- [x] **Status**: code in place, currently HIDDEN from UI — paused at user's request pending GCP `contacts.readonly` scope verification.

### FUB Conversation History — April 30, 2026
- [x] `services/fub_service.py` `fetch_text_messages()` + `fetch_calls()`. New endpoint `GET /api/integrations/fub/contacts/{person_id}/messages` returns unified texts+calls stream with `bodies_redacted_by_fub` flag.
- [x] `RelationshipManagementPage.jsx` `<ConversationPanel />` lazy-loads last 15 texts/calls per contact with color-coded direction dots, redaction warning callout, deep link to FUB.
- [x] 5 pytest cases at `tests/test_fub_contact_messages.py`. All 43 FUB tests pass.

### Auth Fix: Bearer "null" Token Bug — April 30, 2026
- [x] `routes/fub.py` `_get_user` rewritten to tolerate literal `"null"`/`"undefined"` Bearer values then fall back through session_token cookie + auth_token cookie (matches auth.py resolver pattern).
- [x] All FUB-touching frontend components use shared `fetchOpts()` helper that only emits Authorization header when a real token exists, always sets `credentials: "include"`.
- [x] `connect_fub` preserves existing `outreach` sub-document on reconnect.

### Six-Touch Relationship Nurturing — April 30, 2026
- [x] Two-mode relationship management: Simple cycle (existing) + Six-Touch nurturing (new). Six-Touch implements the verbatim guide (Touch 1 Text → 2 FB DM → 3 IG DM → 4 LinkedIn → 5 Phone Call → 6 Handwritten Note over 6 or 12 months).
- [x] `OutreachConfig` extended with `method` / `cycle_months` / `use_tiers`. Tier-aware cadence (T1 = 0.5x, T2 = 1.0x, T3 = 1.5x, T4 = 2.0x, default 2). Cycle reset logic when anchor period rolls over.
- [x] `_outreach_today_six_touch()` paginates full FUB roster (up to 2000) and computes per-contact progress for the current cycle.
- [x] `/outreach/templates` returns verbatim guide content (6 touches with template/principles/tips/months) + business response script + core values.
- [x] `RelationshipManagementPage.jsx` rewritten with `SixTouchView`, `SixTouchContactRow` (tier badge, "Next: <touch>" chip, overdue indicator, 6 progress dots, expandable script panel with personalized template + copy button, channel buttons primary "Mark <Next> ✓" + 5 secondary + Skip).
- [x] 8 pytest cases at `tests/test_fub_six_touch.py`.

---

## (Earlier history truncated — see prior PRD revisions for April 28 and earlier entries)

---

## Core Functionality
- 90-minute timer (variable: 30/45/60/75/90 min) and daily sprint commitments
- Community platform with "circles" for accountability
- Coaching platform for professional coaches
- Email digest system (daily/weekly summaries)

## Subscription Tiers
- Free: basic timer, 1 circle, basic tracking
- Pro $35/mo or $275/yr (7-day Stripe trial, card upfront)
- Coaching: custom

## Technical Architecture
```
/app
├── backend/
│   ├── server.py
│   ├── server_legacy_routes.py  (13k+ lines — refactor pending)
│   ├── routes/  (fub.py, google_contacts.py, posts.py, community.py, external_posts.py, ...)
│   ├── services/  (fub_service.py, ...)
│   ├── tests/
│   └── emails/
├── frontend/
│   └── src/components/  (FUBIntegrationCard.jsx, RelationshipManagementPage.jsx, ...)
└── memory/  (PRD.md, test_credentials.md, google_verification_prep.md)
```

## Environment Variables
- `MONGO_URL`, `DB_NAME`
- `JWT_SECRET`
- `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`
- `BREVO_API_KEY`
- `FUB_ENCRYPTION_KEY` (Fernet)
- `FUB_SYSTEM_KEY` (optional)
- `PUBLIC_BACKEND_URL`, `CORS_ORIGINS`
- `EMERGENT_LLM_KEY`

---

## Pending Features (Prioritized Backlog)

### P0 (Immediate)
- **DONE (pending deploy)**: production fetch() blocker fix — user to deploy index.html fix to ultradia.io
- After deploy: user reconnects FUB on prod, picks Top 200 / Six-Touch / 6mo / tiers, Relationships tab populates

### P1 (Short-term)
- Friday "Six-Touch Health Report" email via Brevo (channel coverage, tier-1 slips, 90+ days untouched)
- Google OAuth `redirect_uri_mismatch` on prod — blocked on user adding callback URI in GCP Console
- Apple ID Login Integration — blocked on user Apple Developer enrollment
- Outlook Calendar OAuth + Sync — blocked on user Azure AD App Registration

### P2 (Medium-term)
- Refactor `server_legacy_routes.py` (13k+ lines) into modular routers
- Refactor `App.js` (3k lines)
- Refactor `FocusPage.jsx` (2.4k lines)
- Re-enable Google Contacts UI once GCP `contacts.readonly` scope is approved
- Database backups & uptime monitoring
- Chrome Extension for timer

---

## Known Issues
- **Resolved (pending deploy)**: Production fetch() blocker — fix shipped, awaiting deploy
- **P1 Blocked**: Google OAuth `redirect_uri_mismatch` — waiting on user GCP config
- **P2**: Server / FE refactor pending

## 3rd Party Integrations
- Google OAuth — user API key
- Google Calendar/Tasks API — user API key
- Stripe LIVE — user API key
- Brevo — user API key
- Follow Up Boss REST API — per-user encrypted API key (FUB_ENCRYPTION_KEY)
- Claude Sonnet 4.5 (Calendar Analysis) — Emergent LLM Key
- Riverside.fm / Substack RSS (public feeds)

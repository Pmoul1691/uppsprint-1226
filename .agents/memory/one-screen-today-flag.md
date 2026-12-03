---
name: One-screen Today feature flag
description: One-screen Today flag (now on for everyone) with its kill switch, URL-state navigation, and the 75-minute timer trap.
---
- Since Nov 28, 2026 `one_screen_today` is ON for every account on every host. Kill switch is backend-only: env `ONE_SCREEN_TODAY_MODE` = on (default) / off (beats any per-account true) / allowlist (`ONE_SCREEN_TODAY_EMAILS`). Per-account `users.feature_flags.one_screen_today=false` opts one account out. The frontend remembers the last server answer per user to avoid a flash of the old layout; the server answer always wins.
**Why:** the user asked to make the demo view live site-wide with a one-place way to turn it off.
**How to apply:** flag-off paths still exist and stay tested; keep new behaviour behind the flag so the kill switch restores the old app.
- The shared TimerContext hard-forces 75 minutes for every Sprint. A chosen length only applies when the task carries `sprintLengthMin`; the backend only honours `focus_minutes` when sent. Both must change together or the server and dial disagree.
- Rooms joined from Today use `openLiveRoom(room, {enterNow:true, dock:'today'})`; other entry points keep the old two-step leave and embedded layer.
- QA gotcha: after "Discard Sprint", a new start returns 409 "still running in another tab" for about a minute.
- The Fulton Grace demo hold was removed. Partner brand colours reach portaled sheets via a style prop (sheets render outside the shell), and the Today focus arc takes the workspace colour, otherwise it stays the default red.
- "What's next" leads only in recovery or right after a Sprint ends in this tab; a Sprint finished earlier today must not flip the emphasis (the daily session keeps focus_completed_at all day).
- Phase 2 prompt queue: with the flag on, every post-Sprint or onboarding prompt goes through one app-wide queue (one at a time; silent during a Sprint, an open/docked Room, or DND; dismissals last the calendar day per user). Hooks must return `active = wanted` when the queue is disabled so flag-off is unchanged. Keep the queue hooks free of Room/LiveKit imports or Jest breaks ("TextEncoder is not defined").
**Why:** the user asked for one calm flow after a Sprint with no pop-up stacking (Nov 28, 2026).
**How to apply:** new prompts register a queue slot instead of opening their own modal; the brain-health popup is replaced by the inline Sprint saved card, not queued.
- The timer never saved on a natural end. With the flag on, Today saves when recovery begins, then the card counts down recovery locally. The daily session can close after Done/Not done, so the card remembers the tapped result itself.
- Phase 3 (Nov 28, 2026): with the flag on, Today is the whole app. Other places are URL state on Today: `?panel=rooms|circle|progress|team`, `?sheet=settings|messages|profile|billing|schedule|plans|projects`, `?room=<key>`. Opening pushes history (Back closes); closing a deep-linked overlay replaces. Old tab routes redirect into Today. Schedule/Plans/Projects are wide sheets from the avatar menu; "More rooms" opens the full Rooms list (embedded Rooms page) as ?panel=rooms.
**Why:** the user asked that nothing navigate away, with Back and refresh working.
**How to apply:** route any new "go to X" through the shell's wrapped tab setter or the overlay hook, not a new route.
- Progress numbers on Today (row, embedded dashboard, coach note) must all come from the single local-day today-progress endpoint. The older weekly sources count in UTC and disagreed (streak "paused" after Sprints today).
- Choosing “What's next” during Recovery is an upcoming choice, not a change to the finished Sprint.
  **Why:** the member needs immediate visible feedback without changing the saved task, timing or statistics.
  **How to apply:** use the choice for the displayed upcoming title and next Start; preserve the active/frozen Sprint identity. Cycle all eligible open choices before wrapping, and show inline entry only when none exist.
- Browser-fixture gotcha: Plans/Projects check JWT expiry client-side, so the local fixture's plain token triggers "Session Expired"; leader/sheet browser checks swap in a JWT-shaped token.
- Jest here has no Testing Library and react-router-dom's DOM entry does not resolve; tests mock it to `react-router` with a TextEncoder polyfill inside the mock factory, and use the small DOM helper next to the Today components.

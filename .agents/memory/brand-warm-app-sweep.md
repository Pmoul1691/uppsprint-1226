---
name: App-wide warm brand sweep (final)
description: Rules and traps from the full blue/green kill + polish pass across the logged-in app
---

- Blue is banned app-wide except the four-color Google "G" mark (only remaining #4285F4 fills: CoachLogin + FocusPage G logos). Grep `#1a73e8|#4285f4|#1b66c9` should return only those + marketing/ultradia (warm-themed via .theme-warm).
- Green kept ONLY for Recover/break-phase semantics and small ✓/connected icons; everything else marigold (#C8862C light / #E0A458 dark chrome / #B57522 hover).
- **Trap:** any public page rendered outside `.theme-warm` scope resolves `var(--accent)` to the Material blue in :root. AuthPage needed the `theme-warm` class added to its root div; check this before adding new public surfaces.
- Global keyboard shortcuts (n/./s/c///?) + Focus Mode affirmation overlay live in FocusModeGuard inside AppShell.jsx (it has both useTimer and setActiveTab). "c" deliberately only navigates to Focus — completion/persistence must stay in the Focus page path (duration-tracking invariant).
- Global marigold `:focus-visible` outline appended at the end of index.css.
- Admin stats now expose activation_health + churn_risk per user (batched sprint_logs aggregation, no N+1); test accounts flagged via is_test_account and excluded from paid metrics.

---
name: "Missing/blank component in dev preview = check console, not the screenshot"
description: When a component or inline SVG renders blank in the CRA dev preview but the code looks fine, suspect a runtime throw caught by ErrorBoundary (often HMR-poisoned "Invalid hook call"), NOT a screenshot-tool limitation.
---

# A "missing"/blank component in the dev preview is a runtime throw, not a screenshot quirk

Symptom seen with `SprintScheduleDay` (landing METHOD section): the inline-SVG
wave arcs were **genuinely absent** in the user's real browser, even though the
code was correct and the SSR/marketing prerender HTML contained all 12 valid
wave `<path>`s.

**The wrong conclusion (do not repeat):** "the app_preview screenshot tool
doesn't capture React-`.map()`-generated SVG children." That was a
MISDIAGNOSIS. The user — looking at their real browser — confirmed the waves
were truly missing, which a mere screenshot artifact could never cause.

**The real cause:** the component was throwing **"Invalid hook call. Hooks can
only be called inside the body of a function component…"** at runtime, and the
app's `ErrorBoundary` caught it and rendered its fallback → the whole schedule
(waves included) disappeared. The throw came from **react-refresh (CRA HMR)
getting poisoned** by rapidly adding/removing a hook (a temporary `useEffect`
DOM probe) in the file across many quick edits. The code itself was fine: only a
valid `useMemo`, and the SSR prerender (which also runs `useMemo`) rendered the
waves perfectly.

**Why it's HMR-only:** react-refresh runs in dev only. A fresh full page load
(clean headless browser) showed NO error; production builds don't use
react-refresh so they're unaffected. The corrupted state lived only in the
long-running dev browser session / dev server.

**Fix:** restart the dev workflow (clears HMR state) + hard-refresh the browser
(Cmd/Ctrl+Shift+R). No code change needed.

**Diagnosis order when a component looks blank/missing in dev:**
1. Read the **browser console** first (`refresh_all_logs`) — look for runtime
   throws and "The above error occurred in the <X> component… ErrorBoundary".
2. Check the **SSR/marketing prerender HTML** — if it contains the element, the
   component renders correctly given the code; the problem is a CSR runtime throw.
3. Treat the **app_preview screenshot as unreliable** for this judgement: it's
   viewport-only (below-the-fold sections never show) and can mislead. The user's
   real browser + the console are ground truth.

**Also:** heavy add/remove-hook HMR churn while debugging a hooks component will
eventually throw "Invalid hook call" until a full dev-server restart — restart
proactively after such churn instead of trusting the live-reloaded preview.

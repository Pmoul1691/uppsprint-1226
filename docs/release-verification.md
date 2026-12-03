# Release verification

Verified locally on November 22, 2026. Nothing was published.

## Results

| Check | Result |
| --- | --- |
| Complete backend suite | 2,334 passed, 0 failed, 143 skipped |
| Complete frontend unit suite | 104 suites passed, 465 tests passed, 1 snapshot passed |
| Public marketing browser suite | 80 passed |
| Stage 2 Room and signup browser release gate | 13 passed |
| Marketing prerender production build | Passed |
| Optimized app production build | Passed |
| Changed Python files and whitespace validation | Passed |
| Backend restart | Application started successfully |
| Public homepage screenshot | Rendered successfully |

## What changed

- Circle discovery no longer crashes the whole list when an incomplete legacy
  record lacks its owner, name or a valid capacity. The public directory has
  the same protection. Invalid rows are omitted with a non-identifying warning,
  not rewritten. Managed/private Circle access rules are unchanged.
- The older task planner and classifier accept the existing managed Anthropic
  transport, as the other planning services do. Missing provider configuration
  returns a clear 503 for sorting/applying a plan instead of a generic 500.
  Provider responses are mocked in tests; applying a failed plan writes nothing.
- The public activity counter returns counts only. Its compatibility `avatars`
  array stays empty, even when active members have names and profile photos.
- Historical HTTP tests now use disposable authenticated members, explicit
  Circle memberships and local directory records instead of expired sessions
  or assumptions about actual members and production sample data.
- Tests for retired password signup, demo endpoints and expired promotions
  verify those paths stay closed. Existing permanent grants and paid billing
  remain protected. The manual-creation HTTP check exercises today's active
  trial policy and idempotent retries, not the superseded daily Free cap.
- Completion checks follow the shared post-persistence event implementation,
  rather than requiring duplicate source-code snippets.
- The cognitive-status check validates the complete score-to-band contract,
  including the legitimate medium-high band.
- Preview-only duration checks simulate an unbuilt app in an isolated
  in-process fixture. Both real production signals still disable five-minute
  Sprints. Production guards were not relaxed to accommodate a local build.

The 75-minute focus / 15-minute recovery timer, pricing, guarantee, billing,
authorized free access, messaging schedules and sending gates were not changed.

## Limits

- The 143 skipped backend cases were not executed. Most depend on retired
  password-signup or old session fixtures. Other skips concern opt-in browser
  runs, unavailable LiveKit configuration, pre-existing sample data and the six
  explicitly retired BETA26 promotion checks. They are not evidence of a
  successful check.
- The browser release gate uses stateful API fixtures and an inert video
  transport. It does not prove live Google authentication, real two-person
  camera/audio connections, SMS/email delivery or real payment processing.
- Backend integration tests use an isolated loopback Mongo database, fresh
  test-only authentication and mocked external providers. No production data
  was used or changed, and no test sent a real message or payment request.
- This pass did not rerun the entire optional authenticated-browser directory.
  The selected Stage 2 publish gate and public marketing suite are the browser
  scope reported here. Older results in `docs/stage2-verification.md` are
  historical, not current verification of every other browser scenario.
- Production builds succeeded with existing non-blocking warnings, including
  third-party source maps and bundle-size warnings.
- Automated SMS must remain paused pending approval of the expanded Twilio
  registration. This cleanup did not submit a registration or enable texting.

## Commands

```sh
cd backend
python -m pytest tests -q -rs --timeout=90 --tb=short

cd ../frontend
CI=true npm test -- --watchAll=false --runInBand
npm run build:marketing
npm run build
npm run test:marketing
npm run test:stage2
```

The test harness creates disposable accounts and never enables password signup
or borrows provider credentials just to make a test pass.

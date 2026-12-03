# Personal progress on Today

## Scope

The owner chose the progress summary only, not the attachment's larger audit.
Restore point: `today-personal-progress-before`.
Workspace branch: `feature/today-personal-progress`.
No production data, configuration, secrets, billing, sign-in, Room access,
timer behavior or public marketing copy changed. Nothing published.

## What changed

- Today begins with a compact private Your progress summary: completed Sprints,
  distinct completed Commitments and recorded focus minutes.
- This week is the default. Today is a single click. Weeks start Monday in the
  member's saved timezone, falling back to America/Chicago for an absent or
  invalid saved zone. Date boundaries are civil midnights, including DST.
- View results opens personal Results with that period selected. The same
  calculation powers both views. Results contains the chronological Sprint
  history and daily totals. Older insight tools remain available on demand.
- Genuine empty periods show zero. Loading and unavailable states are explicit.
  Failure hides stale values, offers retry and leaves Sprint controls usable.
- Saved Sprint, Result and Commitment events refresh the summary. A 15-second
  refresh and window-focus refresh also pick up date rollover and remote saves.
- An optional weekly goal line appears only for an explicit positive integer
  weekly goal already stored for that member. No guessed goal or goal editor.
- The Today-only dial and spacing are smaller to keep the primary action in
  view. Removed its redundant nested Sprint heading and the older duplicate
  progress row. Full-screen Room dials and timer state are unchanged.

## Counting limits and honesty

- Owner identity comes from authentication, never a caller-supplied member ID.
- Completed Sprint identities deduplicate retries and recovery. Distinct real
  sessions are not merged just because their titles or timestamps match.
- Commitment completion timestamps determine the period, not creation dates.
  Undated historical completions are not guessed into the current period.
- Recorded focus intervals are merged and clipped to period boundaries.
  Continuous start/end spans are used only when consistent with recorded
  focus duration. Otherwise recorded minutes are retained on completion day.
- Legacy records without interval or pause metadata cannot support exact
  overlap removal. No fabricated start times, break time or scheduled time
  are added to compensate.

## Verification

- Production app build passed.
- Full frontend suite: 166 suites, 869 tests and one snapshot passed.
- Full isolated backend suite: 2,776 passed, 165 skipped.
- Focused backend run, including real local Mongo/API ownership and auth:
  27 passed across personal progress, existing Today progress and demo checks.
- Four built-app Chromium journeys passed on UpSprint and Fulton Grace
  origins at 1280px and 390px. Requests were routed to local built assets and
  local fixtures, not to production. They checked Today/Results agreement,
  selected range, live refresh, actual Start/finish/record-Result controls,
  failed dashboard requests without blocked Sprint controls, no horizontal
  overflow, and initial-viewport Commitment/Start visibility.
- Unit/API cases cover empty accounts, explicit goals, duplicate retries,
  distinct Commitment completions, local midnight/Monday boundaries, DST,
  overlap union, interval gaps, invalid records, cross-midnight clipping and
  owner-only access.
- First full backend run hit a shared demo-fixture count mismatch (89 versus
  90). The isolated demo checks and complete second run passed without changing
  application logic or that fixture.
- The initial browser review caught Start below the mobile fold. The compact
  summary and Today-only spacing were corrected, rebuilt and all four final
  journeys passed. An intermediate combined browser command hit its shell time
  limit; final new-feature and release batches were separated.

Final release results are recorded in replit.md.

Screenshots: `generated-artifacts/personal-progress/`.
Logs: `generated-artifacts/personal-progress-*.log`.
Physical phones, mobile Safari and live production sessions were not tested.

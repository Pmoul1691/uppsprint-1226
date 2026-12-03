# Retention report

Open **Admin Dashboard > Retention**. Nothing has been published as part of
this change. Preview numbers are local test data, not production results.

## Scope and privacy

All report, exclusion-list, exclusion-update, and CSV endpoints use the same
admin authorization rule as the Free-to-Pro funnel report. Responses are
marked `Cache-Control: no-store`. The CSV includes account names and emails
for interview recruitment and is not available to ordinary members.

The report reads existing records using MongoDB aggregations. It does not
send messages, call billing services, or write Sprint or Commitment records.
The only write is an explicit admin update of a user's optional
`exclude_from_metrics` boolean. Missing or false means included. Admin accounts
and normalized addresses in `ADMIN_EMAILS` are always excluded. Including an
admin through the exclusion editor is not allowed. Unknown email addresses
do not create accounts.

The report includes real members regardless of subscription or complimentary
access. It does not reuse the Free-to-Pro funnel's narrower population.

## Dates and definitions

- The selected UTC day is included. The default is today UTC.
- This week is that day plus the preceding six days. Previous week is the
  seven days before that.
- Only `sprint_logs` rows with `completed: true` and a valid `date` count.
  Valid ISO timestamps and BSON dates are normalized to UTC calendar days.
  Missing or invalid dates are not guessed.
- Activation is the first completed Sprint's date on or before the selected
  day, not the signup date.
- Regular: 3 or more distinct active days this week.
- Occasional: 1 or 2 distinct active days this week.
- Slipping: none this week, but at least one in the previous week.
- Lapsed: completed before, but none in either seven-day window.
- Never started: no dated completed Sprint on or before the selected day.
- Start-week rows begin Monday. Week 1 is the activation calendar week.
  Each cell counts people with at least one completed Sprint and people
  with at least three active days in that calendar week. The current week
  is marked partial until its Sunday has ended.
- Week 4: activation must be at least 28 days before the selected date.
  Qualifying means 3 or more completed Sprints across 3 or more distinct days
  during days 21 through 27 after activation. Activation day is day 0.
- Percentages are shown only beside nonzero counts with denominators of
  at least 20.

## Room and team comparisons

A Room user has a recorded join within the 28 UTC days ending on the selected
day, using the union of:

1. `live_room_joins.user_id`, dated by `joined_at`.
2. `sprint_rooms.joined_user_ids`, dated by the room's `date`, falling back to
   `created_at` when no usable date exists.
3. `scheduled_room_sessions.identities`, dated by `session_start`, falling back
   to `created_at` when necessary.

Bookings, invitations, and Room ownership alone do not count. Guest identities
do not become member accounts. Join records mean recorded admission or token
issuance, not verified LiveKit attendance or time spent. Some logging is
best-effort; missing joins can undercount Room use. Legacy shared-session records
do not store each person's exact join time. "Solo users" means no recorded Room
join in that window, not proof they have never used a Room. These comparisons
do not establish causation.

Teams use the existing `teams` collection: a user's `team_id`, team member
roster, and team ownership. Counts exclude excluded accounts. A person in
multiple teams appears in each team's table row but only once in the overall
team-member versus individual split. CSV team names are separated by semicolons.
Circles and organization containers are not inferred to be paid teams.

Account exclusions and team membership are current records, even for a past
report date. Historical views are not historical snapshots of membership or
account permissions. Accounts with a known signup after the selected day do
not enter that historical view.

## Written results and reminder timing

Three additional lines live only inside the existing collapsed Details section:
written results among this week's completed Sprints, active person-days after a
recorded automated message versus without one, and the stricter week-4 result.
The headline counts and original week-4 metric are unchanged. CSV adds written
results, reminder-driven active days, and own active days for each included user.

Optional private post-Sprint notes now retain the originating Commitment ID
when it belongs to the same member. Missing, deleted or invalid links do not
prevent saving a note. Existing note/skip UI is unchanged.

Matching rules, reused logs, newly measured message types, and historical timing
limitations are documented in [the message inventory](retention-message-inventory.md).
Measurement does not send messages or alter recipients, consent, scheduling,
provider parameters or send retries. TwiML response handoffs are recorded as
unconfirmed and are not counted as confirmed reminder sends.

## Verification and existing test limitations

The fixed-date MongoDB tests cover group boundaries, distinct days, totals,
cohort offsets, week-4 eligibility, Room sources, team membership, exclusions,
empty data, and timestamp normalization. Local HTTP tests cover authorization,
CSV export, spreadsheet-formula escaping, and reversible flag-only updates.
The expanded Retention and message-measurement backend run passed all 56 tests.
This covers fixed attribution boundaries, unfinished first starts, exact and
legacy note matching, strict week 4, successful-send logging, failure isolation,
unchanged provider payloads, Commitment ownership, and the added CSV fields.

Desktop and mobile browser checks exercise the real report component with
explicitly local fixture responses. They verify its default collapsed state,
tables, date selection, exclusion changes, authenticated CSV, and absence of
unrelated admin cards. All 15 selected browser checks passed, including the two
Retention viewport checks and the existing Today/Room/organization entry checks.

The full frontend run had 420 passing tests and 12 failures. All 12 failing
test suites also fail against the unchanged source baseline.

The full backend command cannot collect five legacy Follow Up Boss modules
because they require `/app/frontend/.env`. A separate broader Retention,
messaging, calendar and deletion run had 329 passed, 21 failed and 20 errors.
The exact same failing/error cases were reproduced against the unchanged
backend source: legacy async-loop fixtures and old application expectations.
This is not a clean full-suite sign-off. Unrelated behavior was not changed to
make tests pass.

The production frontend build passed with the existing missing MediaPipe source
map warning. Changed Python modules compiled, and both development servers
restarted successfully.

The report's real production numbers have not been queried. They will be read
by the published app after the owner reviews and publishes.

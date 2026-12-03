# Outreach and private notes delivery

## Scope

Implemented the owner's supplied brief in `docs/phase4-outreach-approved.md`.
The earlier missing-spec block is resolved. Accessibility was completed first.
Nothing was published.

Restore points: `phase4-before-approved` before implementation, `phase4-after`
after the verified delivery. The older `phase4-before` remains intact.

### Contact plan and today's contacts

- Today can reuse existing contacts or the existing CSV/Google Contacts imports.
  Tag selection selects that list directly. Manual selection remains available.
- One active monthly plan, list order or oldest last-touched order, member-local
  weekdays, observed US federal holidays and editable excluded working dates.
- Goals larger than the list are capped visibly. Daily quotas round up and
  never exceed the rounded-up 1.5-times base cap.
- Done counts a contact once per month. Concurrent clicks/retries cannot
  duplicate that completion. Notes append without replacing older notes.
- Skip moves to the next eligible working day. Unfinished work goes first;
  future assignments rebalance within the cap and overflow stays visible.
- A leader-owned daily runner and lazy read repair keep assignments current.
  Partial initial date writes can be repaired from the saved plan.
- Month-end shows a summary and stops. It does not carry contacts into a new
  month automatically.

### Call block and notes

- Call blocks reuse the existing Start flow, with 30/45/60/75-minute choices.
  They retain that flow's normal Commitment persistence. During a call block,
  What's next cycles today's contacts and immediately updates the local timer
  title without marking anyone Done. Existing timer internals were not changed.
- The account menu and Today Notes link open the same private side sheet.
  Search, contact/Commitment/date filters, pagination, in-place source details
  and additional private notes are available.
- The read-side aggregator includes stored Sprint reflections, Commitment
  notes/descriptions, Sprint log notes, contact notes/activities, Room-session
  note records and additional private notes. No old notes were migrated or
  rewritten. Contact and Commitment rows on Today have inline note counts.
- Sources, counts, links and writes are author-scoped. Contact access also
  respects the existing People setting. No leader access was widened.
- Outreach is a restricted, fresh server-authorized `outreach_notes` preview.
  Development enrolls only the original approved Pete account. Default is OFF.
  Production Outreach configuration has not been changed.

## Final verification

| Check | Result |
| --- | --- |
| Full frontend | 164 suites, 856 tests, 1 snapshot passed |
| Full isolated backend | 2,763 passed, 165 skipped |
| Marketing production build | Passed |
| App production build | Passed |
| Stable-build release/accessibility browser run | 42 passed, including 26 release and 16 accessibility cases |
| Cross-tab timer browser checks | 8 passed |
| Marketing browser checks | 96 passed |
| Real-data outreach journeys | 4 passed: UpSprint/Fulton Grace, 1280px/390px |

The outreach journeys use the compiled application, the real isolated local API
and MongoDB, actual saves and reloads, and valid synthetic members. They cover
tag selection and goal cap, starting a 30-minute block, contact cycling, Done
persistence, activity notes, Skip, legacy Sprint/Room notes, source context,
the account-menu entry, a valid flag-OFF member and no horizontal overflow.

Backend coverage additionally checks holidays, excluded dates, list ordering,
oldest-touch ordering, rollover, caps, unique monthly counting, concurrent Done,
partial-write repair, month-end history, note filtering and cross-account access.

Early browser attempts exposed test setup problems: preview environment
configuration happened after server startup, assertions ran before Start
acknowledgment, and closing a browser disposed in-flight proxy responses. Those
fixtures were corrected, not production authentication. The flag-OFF Fulton
Grace fixture also needed an actual verified Fulton Grace-domain member.

One accessibility batch overlapped a rebuild of its served assets. The final
42-case run used a stable completed build and passed. No app change was made
to hide those failures.

Evidence: `generated-artifacts/outreach-*.log`,
`generated-artifacts/outreach-final-release-a11y.log` and
`generated-artifacts/outreach/{upsprint,fultongrace}-{1280,390}/`.
The running public app and authenticated screenshots were reviewed.

## Limits

- These are local browser-origin simulations, not tests against production.
  Real owner Google login, live Google Contacts import, physical phones and
  screen-reader behavior were not certified.
- No provider messages, SMS, bulk mail or new paid API calls were introduced.
- The separate Today redesign and mentor-booking review remain parked.
- GitHub pushing remains held for the documented historical-credential review.

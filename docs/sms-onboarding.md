# Optional text-message onboarding

The in-app step is separate from the public `/sms` permission form.
The owner approved aligning that form, Terms, Privacy and search descriptions
with the ten-per-week limit and the current text types. The public form remains
permission capture only: it does not change account preferences or send a text.
Its action is "Save text permission", and the confirmation directs members to
choose text types in Preferences. The visible checkbox and stored public proof
now match exactly. Earlier accepted proof is never rewritten.
It follows the existing first-login question. Existing guards defer it during
walkthroughs, active Sprints and Do Not Disturb. “Not now” always continues,
including when the network is unavailable.

## Member chooses text types

The in-app permission step offers four unchecked choices: Morning plan,
Booked Sprint reminders, Live Room nudges and Evening check-in. At least one
choice, a valid phone number and explicit consent are required to turn on texts.
"Not now" skips without enrolling. No category is silently enabled.

All four true/false choices are saved through the shared Preferences validation
and frozen in the consent proof. Unselected categories stay off, including
legacy-on-by-default morning and session reminders. Preferences uses the same
fields for later changes. Retries cannot replace the recorded choices or send
another confirmation. Old pending all-types invitations refresh without
consuming another attempt; historical accepted consent remains unchanged.

The permission wording describes "the reminders, nudges and check-ins I select";
the confirmation says "you're signed up for the texts you selected." This does
not add a new summary message or change any message schedules.

## Enforced weekly limit

At most **10 automated texts per member in the preceding seven days**, across
all categories combined, including the opt-in confirmation. This counts logical
messages accepted by Twilio, not carrier billing segments or confirmed delivery.
Morning reminders, evening check-ins, live-room nudges, booked-session reminders,
Attio-triggered texts and account-linked owner alerts use the shared sender guard.
The manual Preferences test text is user-triggered, not an automated campaign.
STOP/START/HELP, check-in and coach replies use TwiML and never enter this cap.

Existing quiet hours, live-nudge one-per-day and three-per-week limits remain.
The new cap sits on top of these rules and does not queue skipped texts for later.
The budget uses atomic per-account reservations to cover concurrent categories
and multiple server workers. Ambiguous provider outcomes retain their slot for
seven days, so the system may conservatively send fewer than ten, never extra.
If history or budget storage is unavailable, automated delivery fails closed.

Successful history comes from `sms_reminder_log`, SMS entries with provider IDs
in `cowork_reminder_log`, SMS entries in `automated_message_sends`, past
`sms_onboarding_confirmations`, and the new `sms_automated_send_log`. Provider
IDs deduplicate overlapping logs. The legacy confirmation claim ID joins its
status row to its measurement row. Emails and inbound replies are excluded.
New outcomes, including skipped sends with reasons such as
`weekly_sms_cap_reached`, are recorded in `sms_automated_send_log`.

Consent and confirmation wording have one runtime source:
`backend/services/sms_onboarding.py`. The copy shown is frozen on each prompt and
stored with the member's chosen, normalized number when they explicitly opt in.

## Registration conflict: resolve before rollout

The provider registration previously described by the owner covers appointment
reminders, session confirmations and scheduling notifications, up to **6 per
month**. The site now discloses reminders, nudges and check-ins at a higher
frequency. Matching registration/provider approval still needs owner review
before rollout. Updating site copy does not update Twilio registration,
`SMS_AUTOMATED_ENABLED`, production gates, schedules, quiet hours or caps.
The confirmation now requires the existing production/automated-texting switches
and the weekly budget. An authoritative published-deployment marker is also
required, so a leftover local build cannot enable preview texting. No switch
values were changed. Its consent and confirmation copy both say
"Up to 10 messages per week". Existing historical consent evidence is preserved;
an unaccepted old invitation cannot save the previous frequency wording.

### Applied site wording

The in-app checkbox reflects the member's selected categories:

> Text me the reminders, nudges and check-ins I select from UpSprint (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.

Before broader texting goes live, align the provider registration's use cases,
opt-in evidence and sample messages with this scope and frequency. A read-only
provider review confirmed that the current campaign is verified but still
describes the narrower scheduling program. Twilio does not allow editing a
verified campaign in place. The owner approved the replacement's $15 vetting
fee and $10 monthly MIXED-campaign fee on November 21, 2026. Do not delete the working campaign
or move its sender before the replacement is approved. No provider registration
or sender was changed.

Provider references:
- https://help.twilio.com/articles/4402888955163
- https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/troubleshooting-a2p-brands/troubleshooting-and-rectifying-a2p-campaigns

The public checkbox records broader program permission without claiming the
visitor has already selected account categories:

> Text me Sprint reminders, nudges and check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.io.

Terms and Privacy describe Sprint reminders, live Room nudges and evening
check-ins chosen in Preferences, and the same ten-per-week limit. Rates,
STOP/HELP, support contacts, carrier disclaimers and privacy protections remain.
The component metadata, marketing metadata and backend metadata use the same
SMS description. Historical scheduling-only permission is not converted into
agreement to broader categories. No provider approval or publishing happened.

### Replacement registration package

Use the existing approved STANDARD brand, 1691 Inc, and the STANDARD MIXED
campaign use case. Do not create another brand. The existing campaign remains
billed during any overlap. Fee approval does not authorize deleting it or
migrating its sender before the replacement is approved.

**Submission prerequisite:** a November 21 live-site check still found
"6 messages per month" at `https://upsprint.io/sms`. The reviewed disclosures
must be public before submitting a registration that describes ten per week.
The owner approved pausing automated texts until provider approval;
`SMS_AUTOMATED_ENABLED=false` is configured for the next production publish.
That setting does not change the already-running published process.

**Campaign description**

UpSprint is a focus and execution application operated by 1691 Inc. Members
request the account texts they select: morning Sprint reminders, scheduled
session reminders, live Room nudges and evening check-ins. A confirmation
acknowledges their selections. These are account messages, not purchased-list
or promotional messages. Automated texts are limited to ten per member in a
rolling seven-day window.

**Message flow**

Members sign in at https://upsprint.io and can choose the optional text-reminder
step or use Preferences. They enter a mobile number, choose their text types
and check an initially unchecked consent box. The consent wording is the
account wording quoted above. "Turn on texts" requires a valid number and
checked consent. "Not now" continues without texting. The application records
the exact wording, phone, member, time, source and selected categories.
Members can change selections in Preferences or reply STOP to opt out and HELP
for help. Consent is not a condition of using UpSprint. Public program
information is at https://upsprint.io/sms, with links to Terms and Privacy.

**Representative registration samples**

These samples do not change the application's send schedule:

- UpSprint: you're signed up for the texts you selected. Up to 10 messages per week. Msg & data rates may apply. Reply HELP for help, STOP to stop.
- UpSprint: your scheduled Sprint starts soon. Join at https://upsprint.io/app. Reply STOP to stop.
- UpSprint: your Room is live. Join at https://upsprint.io/app. Reply STOP to stop.
- UpSprint: did you finish today's Commitments? Reply with the numbers you finished. Reply STOP to stop.

**Release order**

1. Publish the reviewed disclosures with automated texts paused. The owner
   performs publishing.
2. Verify the public `/sms`, Terms and Privacy pages, then submit the replacement
   registration using the approved brand and fees.
3. Wait for provider approval. Preserve the working sender and old campaign.
4. Obtain confirmation before migrating the sender, retiring the old campaign
   and resuming the approved program.

Provider fee reference:
https://help.twilio.com/hc/en-us/articles/1260803965530-A2P-10DLC-Pricing-and-Fees

## Persistence and failure handling

- Prompt attempts are stored on the account, not just this browser. First
  presentation consumes an attempt. A second is eligible after 30 days from
  dismissal (or presentation if the browser was closed). There is no third.
- Consented and STOP users are ineligible. A STOP racing with opt-in wins.
- Existing accounts predate the fixed rollout boundary; newer accounts are
  labeled `onboarding`. Any second prompt is labeled `existing-member prompt`.
- The optional step uses the existing SMS preference validation with the member's
  explicit choices for all four category fields. Preferences reads those same
  fields on its next mount.
- The private `sms_optins` ledger records user, phone, exact displayed wording,
  source and consent time before enrolling the account.
- Confirmation delivery reserves a deterministic record before contacting Twilio.
  Duplicate requests do not send again. An uncertain/crashed provider call is
  not automatically retried, to avoid duplicate confirmation texts.
- Provider-accepted confirmations are best-effort logged to
  `automated_message_sends` as `sms-onboarding-confirmation`, so existing Retention
  attribution reads them. Failed or disabled attempts are not counted as sends.
- Three best-effort analytics events carry the source and attempt:
  `sms_onboarding_step_shown`, `sms_onboarding_texts_turned_on`,
  `sms_onboarding_not_now`. Analytics failure never blocks the member.

## Where the screen appears

`AppShell.jsx` mounts the standalone `SmsOnboardingStep` through
`useSmsOnboarding`. For both new and eligible existing members it follows the
existing `FocusPriceInterestPrompt`, once that question is answered, skipped or
unavailable. It is not a field added to Preferences. Existing guards defer it
while a first-run/walkthrough screen, active Sprint, room launch or Do Not Disturb
takes priority. New members do not have to give consent to reach Today.
Existing members still receive at most two invitations, separated by 30 days.

## Verification

- The public-copy revision passed 83 backend checks covering SMS, stored proof,
  outbound branding and SEO, plus four browser checks. Three vocabulary checks
  failed on unchanged Sprint and welcome-email copy outside this request.
  The marketing prerender build passed. The browser checks used its actual
  `/sms` artifact to verify unchecked consent and native form submission with
  JavaScript disabled. Backend tests verified exact stored wording, rejection
  without consent, unchanged existing account/STOP settings and historical
  proof, and no provider send. The full backend suite remains blocked as below.
- The subsequent text-choice revision passed 175 focused backend checks, 19
  interface tests and both onboarding browser journeys. These verify each
  category alone, a mixed selection, no-selection rejection, stored choices,
  retry conflicts, old pending invitation refresh and later Preferences edits.
  The mobile journey preserved two enabled and two disabled types after reload.
  All provider sends were mocked. Public `/sms` and provider settings were not
  changed. The signed-in screen was verified with browser API fixtures, not a
  real member sign-in.
- The release follow-up passed 194 backend checks across SMS, consent,
  Retention, branding, reminder delivery, account deletion and SEO. The
  rate-limit fixture now supplies both the Pro trial tier and a future expiry,
  so it reaches and verifies HTTP 429. No billing rules changed.
- 14 interface unit checks and both authenticated browser journeys passed.
  Browser checks use stateful local API fixtures, not production accounts or
  live Twilio sends. They cover question-to-SMS ordering, skipping to Today,
  opt-in on a phone and all four categories reflected in Preferences.
- New backend checks cover Preferences PUT responses for true and false
  consent, mixed historical logs and duplicate records, rolling expiry,
  concurrent categories, the eleventh-send skip reason, confirmation gates,
  historical wording refresh and unblocked HELP/STOP/START at the cap.
- All 13 Stage 2 browser release checks passed. Marketing prerender and the
  optimized app production build completed; the app build reported warnings.
  The app output was placed outside `frontend/build`, avoiding the local
  production-detection trap.
- The former collection blockers in five Follow Up Boss suites were repaired:
  the CRM router remains retired, and tests now assert that it is unmounted.
  No CRM functionality was restored. The harness strips provider credentials
  and connector identity, blocks external test-process networking, and keeps
  in-process application shutdown from closing another test's shared client.
- Frontend release verification: all 104 frontend unit suites passed (465 tests).
  The latest stable-preview run passed all 80 public browser checks in one run.
  An earlier concurrent run lost its temporary preview server and was not a
  valid page-regression result. Their no-JavaScript checks use the actual generated public
  HTML, not the API-only development server's nonexistent SPA routes. Sitemap
  and AI-index requests still exercise the backend.
- An earlier expanded targeted backend run passed 311 checks with one skipped.
  It covers SMS, seven-day access, free OneDay access, authentication, billing,
  SEO, Sprint Plan concurrency and urgency, retired CRM routes, harness safety
  and two repaired alpha HTTP suites. Sprint Plans was missing its `Literal`
  import; the import and its model-validation regressions now pass.
- The latest complete backend run finished with **2,334 passed, 0 failed,
  143 skipped and no setup errors**. All 48 previously failing checks were
  resolved without reopening password signup, expired promotions or permanent
  Free access. Skipped checks are not passes: most still use retired
  password-signup or old session setup; others require optional browser/provider
  configuration or pre-existing sample data. See `docs/release-verification.md`
  for the final verification scope and remaining limitations.
- The next cleanup batch passed 96 focused checks and then the full-suite rerun:
  Google Tasks import/direction fixtures now represent entitled members and mock
  the missing-task confirmation request; calendar fencing keeps real access
  checks with paid-member fixtures; the team checkout test mocks Stripe's async
  subscription retrieval; program tests fix their calendar inside the sample
  program window. OneDay tests preserve authoritative membership checks and
  verify that retired promo redemption cannot restore inactive staff access.
  Funnel tests isolate unrelated signup timestamps only in an explicitly
  disposable database and restore them afterward. Random demo-history checks
  no longer require a current streak or seven consecutive sample days.
- Bulk import now authenticates before importing optional file parsers. The
  signed-out HTTP regression returns 401 rather than failing with a parser
  import error. This does not verify authenticated CSV parsing when the optional
  parser is unavailable.
- The cleanup uses real disposable database members and a fresh signing key
  shared only by pytest and its local server. Tests never inherit the workspace
  signing key. OAuth URL tests use a dummy client ID. Missing providers are not
  replaced with real credentials, and no retired feature or expired promotion
  was reopened.
- Updated sign-in, trial, referral and calendar checks passed together (39
  checks), and passed again in the full suite. The signup check consumes a real
  one-use local email token and verifies that the first authenticated profile
  request starts exactly one seven-day trial. Calendar routes use real local
  member authentication and a mocked Google API, including import, export,
  duplicate prevention and reconnect errors. This does not verify live Google
  authorization or email delivery.
- The legacy publishing tests now use the harness's fresh API key and the
  current full-article contract: required body, canonical `/blog` links, unique
  slugs and an authenticated article list. They no longer assume the retired
  source-link upsert API or pre-existing production posts.
- Runtime fixes verified in that run: Sprint preferences persist fixed 75/15
  durations with Mongo-compatible text keys; Room phase changes check identity
  and admin permission before video configuration; fetched RSS is parsed from
  byte streams, avoiding a fatal oversized-path lookup. All three RSS paths
  have large-response regression checks with mocked upstream responses.
- The coaching capacity grid now derives its focus spans from the timer's
  shared schedule instead of retaining 45-minute blocks. Its boundary,
  recovery, chronotype and intention-context checks passed in the full run.
  The timer remains 75 minutes of focus and 15 minutes of recovery.
- The 13 Stage 2 Room/signup release checks passed.
- Both the marketing prerender and optimized app production builds passed.
  The owner reconfirmed subscription-required access after seven days;
  authorized complimentary access, paid seats and free OneDay access remain.
  Signed-in browser checks used controlled API fixtures, not a real member
  session. The screenshot tool reached the sign-in page, not the signed-in
  subscription screen. The public SMS preview was also checked after the
  backend restart. Nothing was published. With owner approval, production
  `SMS_AUTOMATED_ENABLED` is now configured as `false` for the next publish;
  the already-running live process is unchanged. Replacement registration fees
  are approved, but no registration was submitted or charged because the
  matching public disclosures have not been published yet.

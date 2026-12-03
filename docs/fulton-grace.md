# Fulton Grace Focus launch notes

## Product name

The product/site name is **Fulton Grace Focus**. The brokerage is still Fulton
Grace. Its logo, colors, subdomain and Room/Circle/Sprint feature names are
unchanged. The organization display name is updated idempotently on startup,
including existing records. Other branding fields are preserved.

The name is used in the public program and demo, app headers and navigation,
authentication and email-link screens, loading/error/return screens,
onboarding, footer links, browser titles, OG/Twitter metadata, and PWA manifest.
Individual transactional emails and SMS for active Fulton Grace work-email
members use the new product identity; explicit Fulton Grace notifications also
cover Leadership recipients with external email addresses. Other partner
notices and mixed platform-wide bulk messages keep their existing identity.
Magic-link emails requested from the Fulton Grace origin are branded before a
membership exists. URLs, sender email addresses, legal sender/consent wording,
and the linked **Powered by UpSprint.io** attribution are preserved.

Carrier-generated STOP confirmations and installed-app names cached by a
device cannot be changed retroactively by this code. Existing emails, SMS and
saved consent records are not rewritten. No provider messages were sent to
verify the rename.

## Pre-publish checklist: Wednesday, November 25

- [x] No-code access, refusals, roles, removal, Pro access and seat alerts tested;
  existing branding and other partner access rules preserved.
- [x] Automated checks below passed, including both desktop/mobile journeys.
  The coach answered a real provider request using Sonnet 5.5.
- [ ] Owner reviews the preview and approves publishing.
- [x] Domain registered on this deployment and HTTPS returned 200. The owner
  confirmed Google Console setup; real agent Google sign-in remains a live
  rehearsal requirement, not an independently verified provider result.
- [ ] Check production database/secrets. Keep other partners, billing and
  messaging switches unchanged.
- [x] Production `FULTON_GRACE_SUBDOMAIN_LIVE=true` configured after HTTPS
  verification. Fallback redirects take effect with the next publish.
- [ ] Confirm the production owner is Leadership and the invoice agreement,
  staff roles and placeholder Office Hours schedule are accepted.
- [ ] Record the checkpoint name/time for the currently healthy published
  version in the release approval note. Confirm the production database has
  its normal backup before publishing.

**After publishing:** test real Google/email sign-in, reload persistence,
eligible/refused access, Leadership progress and a two-person audio/video Room.
Local tests do not verify those external services.

**Rollback:** in Agent history/checkpoints, open the recorded last known-good
live checkpoint and choose rollback for code only. Do not restore or delete the
production MongoDB database or its membership/removal records. Review the
production settings, then republish the restored code. A workspace rollback
alone does **not** change the live site. Recheck Fulton Grace access, OneDay and
Sober Founders after the republish. Code rollback does not undo persisted data.
See [Replit's rollback guide](https://docs.replit.com/features/version-control/checkpoints-and-rollbacks).

This uses the existing Partner Programs system, not the sample demo.
Nothing in this change publishes the site.

## Fulton Grace Rooms

These Room changes are preview-only until the owner approves and publishes.
The currently published Fulton Grace site is not changed by this work.

### What members see

- **Fulton Grace Focus** is the one always-open Room, open 24 hours, members
  only. No booking, host or invitation is needed. Rooms shows it first with a
  single **Join now** button. Today and the program workspace offer
  **Join Fulton Grace Focus**.
- It reuses the existing always-open LiveKit catalogue, 25-person capacity and
  overflow instances. Instances are created when needed. The catalogue entry is
  recorded idempotently at startup. Cameras and microphones start off. The
  existing personal 75-minute focus and 15-minute recovery clock is unchanged.
- **Office hours** shows **Pete's Office Hours: Mondays and Wednesdays,
  8:30–9:30 AM Central**, plus any extra sessions Leadership adds. Each row
  gives the schedule in plain words and the next time. **Join now** turns on
  only while a session is open. Members join on video in the browser, with no
  outside link.
- **Your rooms** lists Private rooms the member created or was invited to,
  and every Team room. **Create a room** first asks **Private or Team?**:
  Private is the creator plus invited agents; Team is open to every active
  Fulton Grace member. The type cannot be changed after creation.
  Leadership does not get an exception to this rule. Private Room intentions
  are not exposed to non-invitees through Circle boards or Circle notifications.
  This does not change existing account-level Commitment reporting.

The dedicated Fulton Grace host shows no ordinary public, marketplace,
OneDay, Sober Founders or other organizations' Rooms. The same restriction
applies to Fulton Grace-only members on the main site. Members of multiple
spaces, including the platform owner, keep their other access on the main
UpSprint site, but the Fulton Grace host remains isolated.

Authorization is enforced for Room lists, details, calendar downloads, rituals
and video-token issuance, not just by hiding buttons. An active organization
membership and verified work-email access are required. Removed members cannot
rejoin with an old Room URL. Private Room invitation lists contain member IDs;
outside email invitations and public sharing controls are unavailable.

### How Leadership schedules Office Hours

1. Sign in on the Fulton Grace site as Leadership.
2. Open the existing Fulton Grace Leadership workspace
   (`/program/fulton-grace`).
3. In **Office hours**, choose **Schedule**.
4. Enter a name, date, Central start time and duration (30 to 180 minutes).
   Leave **Repeat weekly** unchecked for a one-time session.
5. Choose **Schedule office hours**.

All active Fulton Grace members can see the saved session in Rooms and join
in its scheduled window. Agents and Team Leads cannot create Office Hours.
The creator can use the edit control to change the session, or **Cancel**
followed by **Confirm cancellation**. Startup preserves schedules edited by
Leadership and does not reactivate cancelled sessions.

### How an Agent creates a private Room

1. Open **Rooms**, then **Create a room** under **Private rooms**.
2. Name the Room. It starts now by default. To book ahead, choose
   **Schedule this room** and enter a Central date and time.
3. Pick invitees from the Fulton Grace member list. No outside addresses or
   public share link is offered.
4. Choose **Create room**.

The creator can edit the name, schedule or selected invitees, or cancel the Room.
Removing an invitee revokes their subsequent detail, ritual and video access.
Closing the form with the top-right close button does not create a Room.

### Room verification

Automated local checks cover member-only catalogue visibility; outsiders and
removed members; private creator/invitee permissions, including Leadership
refusal; Office Hours creation/edit/cancellation; outsider-invite refusal;
Circle-board privacy; ordinary main-site room lists; and multi-space host
isolation. Browser checks use the existing disposable database and real local
API at desktop and 375px. They do not send live email or SMS, or verify an
external two-person LiveKit audio/video connection.

Latest local results for the Room changes:

- Backend: 2,592 passed, 145 skipped, 2 expected failures.
- Frontend: 122 suites, 540 tests and 1 snapshot passed.
- Optimized production build: passed with the existing MediaPipe source-map
  warning. Output was written outside `frontend/build` so development does not
  accidentally enable production-only behavior.
- Fulton Grace browser scenarios: both path-entry and dedicated-host scenarios
  passed, each covering desktop and 375px, private Room creation, saved
  Commitments, Leadership access, refusal and OneDay code compatibility.
- Broader Room/Today/partner browser run: 14 of 15 passed in the combined run.
  The solo reload check timed out, then passed on its own without a code change.
  Sober Founders, RG Group, two-member intentions/results and new-signup checks
  passed. This is not a claim that all 15 passed together.
- The joined video-screen regression caught during verification was fixed and
  now has focused tests for both Fulton Grace and ordinary Rooms.

No production deployment or production data update was performed.

## Access and billing

- The dedicated address is `https://fultongrace.upsprint.io`.
- `/fulton-grace` and `/program/fulton-grace` remain working fallbacks. They
  redirect to the dedicated root only when the operator sets
  `FULTON_GRACE_SUBDOMAIN_LIVE=true` after domain verification.
- There are no Fulton Grace codes or public role choices. A verified exact
  `@fultongrace.com` address automatically joins as Agent, on first and later
  sign-ins. Case is ignored; subdomains and look-alike domains are refused.
- Verification comes only from Google's verified-email response or a clicked,
  one-use magic link, never a typed address or editable profile flag.
- Existing sessions from before this policy may need one fresh sign-out and
  Google/email-link sign-in. An old code or session is not verification proof.
- Other domains see the Fulton Grace work-email message and a sign-out action.
  This host never starts a personal UpSprint trial or presents pricing.
- Monthly codes are disabled for Fulton Grace only. Other partners keep their
  existing access rules and code support.
- Leadership sees the organization's agents. Team Leads see assigned agents.
- The designated owner is bootstrapped as active Leadership.
- Pro access depends on active organization membership. Personal Stripe
  subscriptions are left alone.
- Leadership and platform admins can change roles, remove or restore members
  in the existing Leadership workspace under **Agent access > Details**.
  Removal is retained as a block against automatic rejoining. Restoring requires
  a verified eligible address. The designated owner's role cannot be changed.
- Removal also ends an old FGR-only personal grant, if present. Stripe-backed
  subscriptions and independent administrative permanent grants are preserved.
- The agreement is 50 agents at $5 per agent per month, invoiced outside Stripe.
  No invoice is automatically sent or charged by this change.
- Fifty is a reporting threshold, not a gate: Agent 51 can join. The Leadership
  workspace shows seat usage; the platform white-label list shows it above 50.
  Peter receives one email per new highest count above 50, not repeated alerts
  when a previously reached count is crossed again. Team Leads and Leadership
  do not consume Agent seats.
- Seat emails use a durable outbox with production-only delivery and a stable
  provider idempotency key. Interrupted sends retry within the provider's
  idempotency window. An uncertain delivery older than that window is marked
  `needs_review` rather than risking a duplicate. Development never sends them.

## Office Hours

`OFFICE_HOURS` in `backend/services/brokerage_programs.py` is the single
configuration for the schedule: Mondays and Wednesdays, 8:30 AM Central, 60
minutes, named "Pete's Office Hours" (agreed with Pete on 2026-11-25). Change its weekday numbers,
local start time and duration together when the actual schedule is agreed.
Startup refreshes this managed room and its public schedule label from that
configuration. It does not reset the organization's editable branding.

The scheduled room is organization-private. Its details, calendar download
and LiveKit join endpoint require active membership, including for the host.

## Leadership reporting

The existing partner Leadership and Team Lead workspaces contain the report.
There is no second Teams roster to keep synchronized.

Today uses the organization's timezone. It shows all open Commitments and
Commitments completed that day. The weekly summary starts on Monday and counts
completed Sprints and completed Commitments. Open backlog is included in the
daily list so work is not hidden just because it was created earlier.

## Verification

Verified November 24, 2026:

- Backend after the startup fix: 2,586 passed, 145 skipped, two expected failures. The existing
  expired-trial gaps are deletion preview and disabling Google Tasks sync;
  these account controls remain unresolved, not passing.
  Frontend after the Sprint-finish merge: 531 passed in 120 suites.
- App production build and marketing prerender build passed.
- Both Fulton Grace real-API browser scenarios passed at desktop and 375px.
- Full marketing browser suite: 86 passed, including 9 OneDay checks.
- Stage 2 release browser suite: 15 passed, including both Room result states,
  new-signup entry, Sober Founders, RG privacy and desktop/mobile Today controls.
- Sprint-finish browser suite after the merge: 18 passed, covering confirmed
  saves, Commitment completion, delayed responses, retries, reloads and
  desktop/mobile feedback. The app production build passed again.
- Production-only Fulton Grace worker startup and shutdown: both production
  and preview regression cases passed without database or messaging access.
  This reproduces and guards the missing runtime import that prevented startup
  after the publishing build had succeeded.
- Admin inventory: 5 browser checks passed; Sober Founders: 5 passed.
  Both Fulton Grace scenarios also redeemed
  an actual local OneDay monthly member code.
- All remaining Sonnet 4.5 defaults now use `claude-sonnet-5-5`. Existing
  Sonnet 4.5 environment overrides are translated by the shared client.
  A real provider call through the coach service returned an answer and first
  step with Sonnet 5.5. No production member data was used.
  Anthropic lists Sonnet 4.5 retirement on November 30 and recommends Sonnet 5.5:
  [model deprecations](https://platform.claude.com/docs/en/about-claude/model-deprecations).

Run the standard backend suite and frontend tests. With the frontend running,
the additional real-API browser check is:

```sh
cd backend
RUN_FG_BROWSER=1 python -m pytest tests/test_fulton_grace_browser.py -q -s
```

It uses a disposable local database and signing key. It consumes a valid
one-use test email link rather than sending real email. It checks desktop and
375px automatic verified-email enrollment, branding, Commitment/Sprint creation,
Office Hours discovery, Leadership visibility and the unchanged standard app.
It also checks Gmail refusal, removed-member refusal, no personal trial for a
refused user on the dedicated host, and real OneDay monthly-code redemption.
It does not prove external Google OAuth, inbox delivery or live video.

The browser check exercises both fallback entry and dedicated-host simulation,
each at desktop and 375px, against the real disposable backend.
The Google provider exchange is mocked in backend tests. A real external
Google sign-in, inbox delivery and video call still require live verification.

The platform admin home has one read-only white-label inventory, with links to
each existing management screen. The local preview currently shows OneDay with
24 active members, Fulton Grace with 1, and Sober Founders with 0; all three have
0 members active in the last seven days. Fulton Grace's sole active member is
Leadership, so Agent usage is 0 of 50 seats. These are development database
figures, not production adoption or billing numbers.

## Dedicated host review

In the development preview, open `/?host=fultongrace`. The override exists only
in a development build and stays in that tab's session storage through
navigation and reloads. It is not a production host override or an access
bypass. A fresh tab without it still shows the ordinary UpSprint experience.

On the actual host, `/` is the public program page for signed-out visitors.
Active Fulton Grace members enter Today. Signed-in nonmembers see the branded
work-email message; removed members must be restored by Leadership.
Email and Google callbacks store sessions on the current browser origin,
not in the canonical site's local storage. Server HTML has Fulton Grace title,
social image, icon and noindex metadata before JavaScript runs.

The browser test runs both the fallback entry and the development host mode
against a real disposable API/database through a same-origin HTTP reverse proxy.
It checks code-free enrollment, reload persistence, the timer, private Office Hours
and Leadership visibility. External provider consent remains a separate live
check after the operator configures the origin.

## Operator setup before an approved publish

No domain, Google Console or publishing settings were changed by this build.

1. Open the existing deployment's **Publishing > Domains**, choose the option
   to link a custom domain and enter `fultongrace.upsprint.io`. Use the existing
   deployment, just as OneDay does, not a separate app.
2. At the DNS provider for `upsprint.io`, create the records below with the
   name `fultongrace`. These values were read from the working
   `oneday.upsprint.io` DNS on 2026-11-24. Confirm that the new domain dialog
   shows these same values; if Replit supplies different values, use the
   newly supplied values rather than copying OneDay.

   | Type | Name | Existing OneDay value for this deployment |
   | --- | --- | --- |
   | A | fultongrace | 34.111.179.208 |
   | TXT | fultongrace | replit-verify=a288d4b6-d93d-414c-ac38-096d5d504c2a |

   Keep the TXT record for future certificate renewal. Leave the existing
   root, OneDay and Sober Founders records unchanged. No CNAME is required.
3. In <https://console.cloud.google.com/apis/credentials>, edit the existing
   OAuth **Web application** client used by UpSprint. Add, without removing
   current entries:
   - Authorized JavaScript origin: `https://fultongrace.upsprint.io`
   - Authorized redirect URI:
     `https://fultongrace.upsprint.io/api/auth/google/callback`

   The callback value comes from the current backend Google-start handler:
   it uses the originating server's base URL plus `/api/auth/google/callback`.
   Do not use `/auth/callback` in Google Console; that is the app's final
   browser handoff, not Google's provider callback.
4. Wait for domain verification and TLS readiness in Publishing. Once the owner
   approves publishing, set the production environment variable
   `FULTON_GRACE_SUBDOMAIN_LIVE=true` and publish the reviewed build. Until then,
   the fallback URLs intentionally do not redirect to an unready hostname.
5. Verify a real email link and Google sign-in on the live subdomain, reload
   Today, and confirm a signed-in nonmember sees the work-email refusal with
   no code entry, personal trial or pricing.

The exact new HTTPS origin is included in the fixed CORS allowlist alongside
OneDay; no wildcard credentialed origin or host reflection was added. Existing
Google client credentials are reused.

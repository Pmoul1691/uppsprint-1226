# Fulton Grace Focus

Fulton Grace reuses the existing Partner Programs organization, memberships,
verified-email admission and organization-funded Pro access. It is not a separate
authentication system or a parallel demo.

## Dedicated address

The dedicated address is **https://fultongrace.upsprint.io**.
`/fulton-grace` and `/program/fulton-grace` remain fallback paths.

Signed-out visitors see the Fulton Grace public program page. Active members
land on Today. Signing in with a verified exact `@fultongrace.com` address
automatically joins as Agent, without a code or role picker. Google must report
the email as verified, or the person must consume their one-use email link.
Other domains see the branded work-email message and a sign-out action.
Removed memberships stay blocked until Leadership restores them. Visiting the
host alone never grants membership, staff permissions or access to agent work.

Leadership and platform admins assign Agent, Team Lead and Leadership roles
in the existing admin workspace. The owner remains Leadership. Agent seats
are reported against 50 without blocking additional agents; Peter receives
one production email for each new highest count above 50. See
`fulton-grace.md` for removal, entitlement and delivery safeguards.

The header, authentication, joining and loading screens use the Fulton Grace
logo and navy accent, with a small Powered by UpSprint.io attribution.
The host has Fulton Grace metadata and noindex directives.

### Shared host and authentication mechanism

`services/partner_hosts.py` holds the exact trusted partner-host registry used
by production homepage routing and the existing Google and email destination
allowlists: OneDay, Sober Founders and Fulton Grace. Lookalike suffixes are not
trusted. The production server uses the existing shared app-shell fallback,
not a second Fulton Grace homepage-serving implementation.

Fulton Grace and Sober Founders use the same email-consumption branch to deliver
the session to the approved HTTPS origin through `/auth/callback#...`.
The callback clears the fragment, and browser storage stays origin-specific.
Sober Founders keeps its fixed configured email-link origin. Fulton Grace keeps
its fixed approved email origin; arbitrary forwarded hosts are never reflected
into outgoing email links.

Google uses the existing per-subdomain `/api/auth/google/callback` endpoint.
OneDay's email completion and Sober Founders' Google completion behavior are
unchanged. Fulton Grace retains its fragment-based Google browser handoff.
Fulton Grace's branding, favicon and noindex handling are host-specific
presentation, not a separate authentication flow.

### Operator setup

1. In the existing app's **Publishing > Domains**, connect
   `fultongrace.upsprint.io`. Do not create another application.
2. At the DNS provider for `upsprint.io`, add the exact **A** and **TXT**
   records supplied by Replit, with record name `fultongrace`.
   The working OneDay records checked on November 24, 2026 used A
   `34.111.179.208` and TXT
   `replit-verify=a288d4b6-d93d-414c-ac38-096d5d504c2a`.
   These are a reference, not a newly issued Fulton Grace verification value:
   use the new-domain panel's values if different. Leave existing partner DNS
   records alone and wait for domain/TLS verification.
3. In the existing [Google OAuth Web client](https://console.cloud.google.com/apis/credentials),
   add the authorized JavaScript origin `https://fultongrace.upsprint.io`
   and this exact authorized redirect URI:
   `https://fultongrace.upsprint.io/api/auth/google/callback`.
   Keep all current OneDay, Sober Founders and main-site entries.
   `/auth/callback` is the browser handoff, not Google's provider callback.
4. After domain/TLS verification and owner approval, enable the production
   setting `FULTON_GRACE_SUBDOMAIN_LIVE=true` for the approved release.
   This enables fallback-path redirects. It was configured after HTTPS
   verification on November 24, 2026, for the next owner-approved publish.
5. The owner publishes only after review. Then test fresh email and Google
   signup, automatic Agent enrollment without codes, Today, reload persistence and a real
   multi-person Room.

No DNS, Google Console, environment or publishing settings were changed by
this consolidation.

### Subdomain checks

Regression coverage includes exact partner-host homepage selection, lookalike
rejection, Sober Founders and Fulton Grace one-use email fragment handoffs,
OneDay OAuth destinations, and Fulton Grace OAuth and host metadata.
Sober Founders browser checks exercise phone email and desktop Google entry,
automatic joining, branded Room entry, complimentary access and reload.
These use local fixtures, not real provider authentication or video transport.

Verified on November 24, 2026:

- Full backend suite after the production-startup fix: 2,586 passed,
  145 skipped, two expected failures. The known expired-trial deletion-preview
  and Google Tasks sync-disable gaps remain unresolved.
- Full frontend unit suite after the Sprint-finish merge: 531 passed in 120
  suites; app production build passed again.
- Full marketing browser suite: 86 passed; marketing prerender build passed.
- Stage 2 release browser suite: 15 passed, including the shared Room ritual,
  first signup, Sober Founders, RG privacy and desktop/mobile Today controls.
- Sprint-finish browser suite: 18 passed, including confirmed saves, delayed
  responses, retries, reloads, Commitment completion and desktop/mobile feedback.
- Production/preview worker lifecycle: two safe regression cases passed.
  Publishing had reached server startup before the missing `asyncio` import
  crashed the production-only worker launcher; the import is now present.
- Fulton Grace real-API browser scenarios: 2 passed, each covering desktop and
  375px, no-code enrollment, Gmail refusal, removed-member refusal and OneDay
  monthly-code redemption.
- Platform admin inventory browser checks: 5 passed.
- Sober Founders browser regressions: 5 passed, including the phone email
  and desktop Google subdomain journeys.
- OneDay marketing and entry regressions: 9 passed.
- Older Sober Founders test expectations were aligned with the existing signup
  wording and visible Sprint button. Sober Founders product copy and behavior
  were not changed.

## Member experience

- Sign in with Google or an email link.
- Verified exact Fulton Grace work emails automatically join as Agent.
- Leadership assigns staff roles; there are no public role choices or codes.
- Active members use the existing Today, Commitment, Sprint, Rooms and Progress
  workflow with the unchanged 75-minute focus / 15-minute recovery timer.
- Private Office Hours are Tuesday and Thursday at 8:00 AM America/Chicago.
- Leadership sees organization agent progress. Team Leads retain assigned-agent
  scope. Existing personal Stripe subscriptions are not rewritten.

## Applying the change

The existing startup bootstrap provisions Fulton Grace idempotently. Membership
funds Pro through the organization, invoiced for the initial 50 agents at $5
per agent per month. Domain selection does not grant access.

Fulton Grace's extra page metadata is applied at the shared app-shell rendering
point. Sober Founders and OneDay retain their previous root selection and
non-root marketing behavior.

## Verification

The development-only `/?host=fultongrace` override remains available for review.
It is disabled in production builds and is not an authorization bypass.
Real external email delivery, Google consent and live video still need an
operator rehearsal after approved publishing.

See [the full Fulton Grace implementation notes](fulton-grace.md) for the
existing real-API desktop/mobile verification command and build results.
Nothing was published or deployed.

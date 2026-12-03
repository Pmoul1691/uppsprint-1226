# Post-demo sign-in reliability

Workspace only. Nothing published. Restore point: `auth-fix-before`.

## Changes

- The sign-in check now recognizes existing `auth_token` JWT cookies as well
  as existing database `session_token` cookies and explicit Bearer tokens.
- A successful explicit credential or valid database session keeps its identity
  precedence. A rejected explicit Bearer does not silently become another
  account through the sign-in check.
- Cookie-only JWT checks tell the browser that recovery is needed. The browser
  then uses an exact-trusted-origin POST to restore that same original JWT into
  its existing API credential storage. Recovery is available on every approved
  host, not just Fulton Grace.
- Normal writes have not acquired new JWT-cookie authority. Recovery rejects
  cross-origin requests and explicit Bearer credentials.
- Password login, enabled password registration, legacy Google session exchange,
  Google/email-link handoff, legacy magic-link login, new team-invite account
  acceptance and paid guest registration use the same secure backup-cookie
  writer. Existing session cookie formats remain accepted. No billing logic
  or Google scopes changed.
- Backup cookies are Secure, HttpOnly, host-only and SameSite=Lax. Their lifetime
  matches the token's remaining original expiry. Standard seven-day and existing
  team-invite token lifetimes are not changed.
- A database lookup failure in Bearer authentication no longer becomes an
  invalid-session 401. It remains a server error, so the frontend retains its
  saved credential. Network failures, rate limits and server errors also retain
  the saved browser credential.
- One pre-existing Settings demo-description wording mismatch was corrected
  to the existing vocabulary test contract: "sample Sprints, Commitments, and
  analytics". This was the only unrelated product-copy correction.

## November 30 production investigation

A read-only production investigation examined 9:50 to 9:58am Central
(15:50 to 15:58 UTC). It confirmed 21 auth/me requests, all returning 4xx
(401 in the logs), and no auth/me 5xx responses in that interval.

The revision started at about 9:51:53, served its root successfully at 9:51:58,
and reported successful deployment around 9:52. The first observed 401 in the
requested window occurred at 9:50:03, before deployment completion. Earlier
logs already showed mixed 200 and 401 responses. Mixed 200 and 401 responses
also continued after 9:58.

The logs do not contain auth rejection reasons or stable caller identities.
Twenty-one requests are not twenty-one distinct members. The investigation
cannot establish which additional members, if any, were affected, and cannot
prove the incident was caused by a changed secret, database failure, or the
cookie mismatch. No signing-secret rotation history was available. Presence of
the configured production signing secrets was verified without reading values.

Current startup requires a configured nonblank JWT signing secret. It does not
generate one per publish. Database session records are persisted, not held only
in server memory, and tokens do not contain a build-revision binding.

The cookie mismatch and the database-error-to-401 bug are confirmed code
defects, but neither is proven to be the historical incident's trigger.

## Verification scope

Automated restart verification starts a separate API process, authenticates
with a pre-existing JWT, JWT cookie and database session, stops that process,
then repeats against a new process and a concurrent instance using the same
test database and signing key. It also checks expired-token rejection and
blank-key startup failure. It does not renew or replace the test sessions.

Built-app browser checks use explicit provider/API fixtures on the exact
UpSprint and Fulton Grace origins, at 1280px and 390px. These are not real
Google consent flows or verification of Pete's production browser.

Changing the signing key, deleting the database, actual expiry, explicit
logout or account removal can still invalidate a session. A publish alone
must not do so when persistent configuration and session storage are retained.

Final check results are recorded in `replit.md` after verification finishes.

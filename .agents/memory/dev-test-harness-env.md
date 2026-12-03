---
name: Dev test-harness safety
description: Why backend tests need their own local database, signing key and server.
---

Use a disposable loopback database and a fresh test-only signing key shared
between pytest and its own HTTP server. Never target the main development
workflow, inherit production API URLs, or sign test sessions with the workspace
signing secret.

**Why:** Workspace shells can inherit production database and signing secrets.
Even with a local database, historical fixtures can reuse actual account IDs.
Signing those fixtures with the workspace key can create production-valid
sessions. Concurrent validations also delete each other's temporary members if
they share a database.

**How to apply:** Establish test configuration before importing application
modules, share it explicitly with child servers, strip provider credentials and
connector identity, and discard the database after the run. Missing runtime
secrets must still fail closed in the application. A disposable test key is
explicit test configuration, not an application fallback.

Strip managed AI gateway base URLs as well as API keys from isolated tests.

**Why:** The local managed gateway accepted a placeholder key after its real
key was removed, so a supposedly isolated browser run still reached a paid
model. A loopback address alone does not make that service a test double.

**How to apply:** Remove both key and base URL for each managed AI provider
from the parent test environment and child services. Keep the application's
honest unavailable response when no model is configured; never seed a fake
successful model response to bypass this check.

Require the database constraints needed by the tested writers before declaring
the local HTTP server ready. Drain startup output or write it to a file.

**Why:** A health endpoint once responded while an unread subprocess output pipe
blocked index initialization. The resulting absent indexes produced misleading
authentication and idempotency failures.

**How to apply:** Treat dependency readiness separately from HTTP liveness.
Do not solve runner coupling by changing production's database lifecycle.
See [legacy HTTP test modernization](legacy-http-test-modernization.md) for
shared-client and event-loop constraints.

Register the disposable API's exact loopback origin with OAuth's trusted-origin
configuration in both the test process and its child server.

**Why:** Exact-origin security must not trust a random test port merely because
it appears in a request header. The HTTP-only local harness also cannot satisfy
an assertion that every callback uses HTTPS, even though public callbacks must.

**How to apply:** Assert the configured local callback's exact scheme, host,
port and path. Keep public HTTPS and hostile-origin rejection checks separate;
never weaken the application's production trust rules to accommodate a fixture.

A generic authentication failure can mean either an invalid signature or a
missing database member. Check both axes before changing authentication.

See [development secret refresh](dev-secret-refresh-staleness.md) for workspace
secret updates that have not reached an already-running process.

Budget test setup as well as the request being tested.

**Why:** A per-test timeout also interrupts the first test's shared session
fixture. Under concurrent service startup, health can respond before mandatory
indexes are ready. Interrupting that one fixture produces hundreds of inherited
setup errors, not hundreds of independent application regressions.

**How to apply:** Serialize managed service restarts and harness startup. Allow
the combined health and index-readiness budget in the test timeout; retain both
readiness checks and diagnose the first fixture error before the cascade.

# Opt-in real local member journeys

Run from `backend/` while the local MongoDB workflow is running:

```sh
RUN_LOCAL_BROWSER_JOURNEY=1 python -m pytest tests/test_member_journey_browser.py -q -s
```

This is a manual integration check, not part of `test:stage2` or a release gate.
It runs the desktop (1280px) and phone (390px) journey three times each. Each
case has its own account, a historical completed Sprint outside the current
week, and a fresh browser context.

The journey checks real API authentication, Commitment editing, daily Sprint
choice, starting and completing a Sprint and its Commitment, fresh weekly
Progress after first loading the empty scoreboard, reload persistence, and
confirmed deletion through the UI. Python also verifies final database state.
The API is never mocked.

## Isolation and lifecycle

- The shared pytest harness creates a disposable `ultradia_test_*` database,
  local API, and throwaway signing key. It requires the writer safety indexes
  before handing over the API.
- Provider credentials, connector identity, and managed AI gateway base URLs
  are stripped from subprocess environments. The managed loopback gateway can
  accept a placeholder key, so stripping keys alone is insufficient.
- Playwright starts a separate frontend on an available loopback port with an
  explicitly empty backend URL. It does not reuse a workspace frontend that
  could have been compiled with a different API target.
- A test-only Node HTTP proxy binds to loopback and pins `/api` to the
  disposable API and other paths to that frontend. Browser connections are
  constrained to this origin with a test-only `connect-src` policy.
- Native HTTP streaming handles browser navigation cancellation. A downstream
  disconnect cancels its upstream; an upstream reset with a live downstream
  remains a failure. There are no request retries, including for writes.
- Each browser context closes before the test asserts that proxy requests have
  settled and that no upstream transport failures or unexpected API 5xx responses occurred.
  The only expected failure is the real GET `/api/coach/results-narration` 503
  with its unavailable-note JSON contract, checked explicitly because model
  access is disabled. It is recorded, not replaced with a successful response.
  Proxy diagnostics contain method, path without query, and status/error code,
  never headers or response bodies.
- The proxy outlives the browser process. The API and database outlive the
  proxy. A timed-out browser runner and its child frontend are terminated as
  a process group before fixture teardown.
- Credential-bearing network traces stay disabled. Temporary tokens and auth
  header lines are redacted from captured failure output.

The former `page.route` / `route.fetch` bridge tied upstream requests to
Playwright's request context. Navigation could cancel the browser request while
the forwarding callback remained active, and teardown could dispose that
callback's transport. Waiting for routing cleanup or retrying reads did not
remove this ownership mismatch. The local proxy removes browser-test callbacks
from the transport path rather than treating socket errors as success.

Run the transport fault checks without starting any application services:

```sh
node --test frontend/tests/authenticated/local-journey-proxy.test.cjs
```

These distinguish deliberate GET/POST cancellation from a genuine upstream
reset, verify writes are sent once, preserve real 401/500 responses, and reject
remote upstream configuration.

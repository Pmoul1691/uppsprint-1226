---
name: Legacy HTTP test modernization
description: Why older backend HTTP tests cannot yet serve as authenticated release checks.
---

Keep backend test processes pointed at the local harness URL rather than inheriting a shell-provided production URL. Do not make the local Uvicorn harness globally autouse: several in-process ASGI suites have their own lifecycle and authentication setup.

**Why:** Legacy HTTP suites include fake session-token assumptions and retired route expectations. Starting a global harness makes these failures visible but also interferes with in-process fixtures; allowing an inherited API URL risks unsafe production calls.

**How to apply:** New authenticated regressions should explicitly request the local harness, seed local users, and mint valid JWTs. Modernize or retire legacy fake-token tests individually before adding them to a required release command.

Keep shared Mongo client lifetime and event-loop isolation in the test harness,
not in the application's production lifecycle.

**Why:** A full run can fail after individually passing suites because an
in-process application shutdown closes another suite's shared client, or a
client remains bound to a loop a previous suite closed. Fixing the first issue
can expose the second. These failures do not justify changing production's
single-client ownership or weakening authentication.

**How to apply:** Exercise consecutive application contexts and independent
async loops in harness regressions. Keep test-provider calls mocked; remove
connector identity as well as static credentials, since a connector can fetch
fresh credentials after an API key has been stripped.

Keep dormant Free-cap service compatibility tests separate from current member
journeys. A direct service call can exercise the old cap without proving that
an expired member can reach that service through HTTP or the browser.

**Why:** The seven-day trial supersedes indefinite Free access, but legacy cap
arithmetic remains useful compatibility coverage. Mixing these layers can make
an obsolete test look like a reason to weaken current access enforcement.

**How to apply:** Exercise real trial and entitlement resolution in member
journeys. During test-only work, preserve discovered product defects as explicit
expected-failure contracts and queue fixes separately, rather than changing
product behavior or silently accepting a broken account-control response.

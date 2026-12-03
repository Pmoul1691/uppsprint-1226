---
name: Frontend build/lint quirks
description: Non-obvious frontend CRA/CRACO build, lint, and security-upgrade constraints.
---

# Frontend build / lint quirks

`frontend/.env` (gitignored) sets `DISABLE_ESLINT_PLUGIN=true` and
`ESLINT_NO_DEV_ERRORS=true`. eslint therefore runs in neither `craco start` nor
`craco build`.

**Why it matters:** unused vars / dead imports / orphaned state setters will NOT
fail the build (and won't even warn). Safe to leave inert code after removing a
feature's call sites — but it also means lint won't catch real mistakes for you,
so reason about correctness yourself. Don't assume a green build means lint-clean.

**How to apply:** when removing code that orphans a `useState` setter or import,
no cleanup is strictly required for the build to pass — prioritize correctness/
risk over silencing (absent) lint warnings.

## `process` global is absent in the browser bundle (use `process.env.NODE_ENV`)

`process.env.NODE_ENV` (and `process.env.REACT_APP_*`) are **statically replaced
at build time** by both CRA-webpack and the Vite marketing island — so reading
them in frontend code is fine in dev and prod. But the bare `process` *global
object* is **not defined** in the CRA browser build (webpack 5 dropped node
polyfills). So a guard like `typeof process !== "undefined" && process.env...`
evaluates **false at runtime in the browser**, silently disabling whatever it
gates (e.g. a dev-only preview branch that then never renders).

**Why:** caught this when a dev-only popup-preview path never triggered in the
canvas preview — the `typeof process` guard short-circuited even though
`process.env.NODE_ENV` would have been `"development"`.

**How to apply:** to branch on dev-vs-prod in shared frontend components
(remember marketing pages are dual-rendered by CRA *and* the Vite SSG island),
just use `process.env.NODE_ENV !== "production"` directly. Don't wrap it in a
`typeof process` existence check.

## CRA 5 dependency-security upgrades

CRA 5 is obsolete but still owns the authenticated app's development and
production build. Some patched transitive packages have no release inside
CRA's declared ranges. Security remediation must preserve each parent
package's runtime contract even when an override necessarily crosses its
declared range; a zero-finding audit is not sufficient evidence.

**Why:** blindly applying newest-version overrides can produce a clean audit
while leaving an invalid peer graph or a subtly incompatible development
server. CRA has no maintained release that resolves these chains for us.

**How to apply:** prefer the newest version accepted by the parent. When no
patched in-range release exists, verify dependency resolution and the affected
runtime behavior, including both positive and negative routing cases for
development-server middleware.

## Router unit tests under legacy Jest

CRA's Jest resolver can reject the installed router's `react-router/dom` export
even though the development server and production browser build work.

**Why:** importing the real router into a new unit test exposed this resolver
incompatibility. Changing router versions would also affect the marketing island.

**How to apply:** reuse the existing native React `act`/DOM test pattern and
small router mocks for isolated components. Exercise actual navigation in
Playwright rather than changing application dependencies for a unit test.

## Stage 2 release browser suite timing
- The first test in `test:stage2` (two-member Room, two browser contexts) can hit the 45s test timeout on a cold dev server, then pass when warm. Rerun warm before treating it as a code failure; do not raise timeouts or skip it.
- **Why:** first compile and browser launch can consume most of the budget in this container.
- **How to apply:** rerun only that test once the server is warm, then run the full suite.

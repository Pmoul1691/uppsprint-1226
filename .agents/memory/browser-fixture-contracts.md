---
name: Browser fixture contracts
description: Keep navigation fixtures distinct from persistence and live-service verification.
---

Pair dedicated-host checks with main-host workspace-alias checks.

**Why:** A dedicated hostname can preserve identity and Sprint scope even when
panel navigation incorrectly leaves the workspace path. Host-only tests can
therefore hide a real context-loss bug.

**How to apply:** Open panels and sheets, close them, refresh, then assert the
workspace route, identity, authorized controls and scope of the next write on
both entry paths.

Stateful browser checks must model genuine save acknowledgments and failure responses. A generic successful HTTP response is not proof that a Sprint or Commitment was saved.

**Why:** During member-experience simplification, an incomplete entry fixture produced apparent completion failures while dedicated persistence checks passed. Updating the fixture to honor the save contract resolved the discrepancy.

**How to apply:** Use dedicated stateful fixtures for save, retry, and completion behavior, complemented by isolated real-API/database checks for actual persistence. Keep entry and navigation checks focused on those responsibilities. Describe fixture-based UI verification separately from live authentication or LiveKit connectivity.

Wait for the actual candidate rows before testing selection from asynchronously loaded lists.

**Why:** Today can mount its controls before the real Commitment feed arrives. Clicking during that gap correctly exercises empty-list entry, not cycling.

**How to apply:** Assert the expected candidate rows are visible before the first selection click. Test empty/loading behavior separately rather than adding arbitrary sleeps.

Assert a fixed-position phone bar itself, not its normal-flow region wrapper.

**Why:** a wrapper can have a zero-sized box while its fixed-position child is visible and usable. A visibility assertion on the wrapper can report a false failure.

**How to apply:** target the visible bar and its real controls; do not change product positioning just to give the wrapper a measurable box.

Measure related layout rectangles in a single browser evaluation.

**Why:** asynchronous Circle or prompt responses can move both columns between
separate rectangle reads, falsely reporting misalignment.

**How to apply:** read all compared bounds in the same frame and keep the actual
alignment and overflow assertions strict.

Check entry-screen layout on a fresh visit, before opening any lazy-loaded flow.

**Why:** Layout guards loaded only with Sprint setup appeared correct after starting once but were missing on the first Today visit.

**How to apply:** Keep a fresh-entry browser assertion separate from full-loop checks. Global visibility rules must be available before the flow they govern is opened.

A real-API browser bridge must preserve cancellation and teardown behavior. Do not hide its failures with fake successful responses or blind retries of writes.

**Why:** Navigation and context disposal cancel background requests. A forwarding bridge can turn that cancellation into an unhandled test error even after all journey assertions pass. Treating every bridge failure as an application defect leads to unnecessary product changes.

**How to apply:** Identify which request failed and distinguish customer-visible failures from unsettled test infrastructure. Prefer a local same-origin reverse proxy for full real-API journeys when browser forwarding mishandles navigation cancellations; preserve real responses and cancellation rather than retrying writes. If interception is used, match cleanup to its page or context registration. Stop new traffic before removing the proxy, then explicitly cancel or settle pending handlers before disposing contexts. Keep integration claims explicitly unverified until the real-API suite is repeatable. Redact temporary auth credentials from failure output and avoid recording credential-bearing network traces.

For authenticated navigation checks, assert the actual destination, including its empty state, rather than an optional statistic or a heading guessed from the menu label.

**Why:** A legitimate empty list hid a scoreboard, and another destination used a different heading from its menu label. Both made working links look broken in the browser check.

**How to apply:** Exercise each member-menu item at desktop and phone widths with a local account fixture. Verify destination-specific content and restricted-role visibility, not just that the menu closed or the URL stayed in the app. Read current accessible labels and control identities before reusing historical selectors; use visible member navigation instead of guessing query-string shortcuts.

Distinguish a missing destination from a test that never reached that destination.

**Why:** Generic successful API fallbacks made returning-member checks stop at profile completion. Correcting a navigation label alone did not reach the intended page, and exposing the next rendering failure still did not prove the journey worked.

**How to apply:** Model account setup and feature-access context explicitly for returning-member fixtures, including a real completed Sprint when returning behavior depends on it. Inspect the rendered gate before changing app navigation. An immediate visibility probe can miss an asynchronous prompt, and a visible header does not prove a delayed Room welcome has finished. Dismiss optional welcomes normally during setup, then remove temporary dismissal handlers before testing Start Sprint so they cannot hide launch regressions. Keep new-signup fixtures incomplete where appropriate, never disable real gates to make tests pass, and leave downstream behavior unverified until the intended interaction actually runs.

Do not assume conditional sections are direct children in development browser checks.

**Why:** The development visual editor can insert a span around conditional JSX. A direct-child section count then reports missing content even though the section is rendered.

**How to apply:** Prefer stable section identities and relative ordering. Where an exact top-level section count is intentional, allow the development wrapper without counting nested content sections.

Compare invitation billing preservation against the state after normal authentication, not a raw pre-login fixture.

**Why:** Authentication can initialize a legitimate card-free trial before a new member redeems organization access. Expecting the original Free label produced false billing failures even while complimentary access worked.

**How to apply:** Capture the authenticated billing baseline before redemption, verify the invitation preserves it and Stripe identifiers, and separately expire the personal trial to prove organization access survives.

Host-rewritten browser fixtures must keep provider returns inside the local app.

**Why:** Browser HTTP redirect chains can escape request routing and load the
real published host, silently mixing deployed HTML with local assets. This
produces misleading chunk errors rather than testing the intended build.

**How to apply:** Stub only the external provider, make its return a fresh
navigation that is intercepted, and keep the real application callback under
test. Verify that the loaded shell and chunks belong to the same environment.
For a real one-use email return, preserve the server's exact destination and
validate its origin before adapting it to a fresh navigation. Still exercise
the real application code exchange.

Freeze browser time only after the lazy-loaded route is ready.

**Why:** A frozen clock can prevent React's Suspense retry from committing a
loaded module, leaving a host-rewritten Room test on the loading screen even
though the chunk requests succeeded.

**How to apply:** Wait for the route's real entry control before pausing time.
Then drive Room polling explicitly. Keep external sockets and service workers
isolated so a host-rewrite fixture cannot escape to the published site.

Set rollout modes explicitly before reusing lifecycle browser checks.

**Why:** An omitted feature answer can hide an error surface or select a
different recovery lifecycle, creating a false green or a false failure.

**How to apply:** Exercise the production default explicitly. Keep separate
legacy-mode cases where the contract differs, and assert the actual confirmed
state rather than mechanically replacing old selectors.

Exercise nested popups with real pointer gestures and chained focus changes.

**Why:** Opening a portalled select can move a scrolling modal between pointer
down and pointer up. An extra backdrop click handler can then dismiss the parent.
Delayed focus return can also dismiss the next popup after the first closes.

**How to apply:** Prefer the modal primitive's outside-press handling. Test a
dropdown inside a scrolled dialog, Escape closing only the dropdown first, and
opening another popup immediately afterward. Native DOM tests must focus their
trigger and dispatch keyboard events from the focused element, not `window`.

Feature-flag control accounts must retain the enabled account's host-entry
eligibility and organization membership.

**Why:** An outside-domain control account was correctly denied Fulton Grace
entry, which looked like a missing flag-OFF Today screen even though the enabled
journey passed. That tested authorization, not flag isolation.

**How to apply:** Vary only preview enrollment when comparing ON and OFF. Keep
separate negative tests for unauthorized domains and missing membership.

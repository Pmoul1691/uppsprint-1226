---
name: Marketing browser smoke tests
description: Replit-specific browser runtime requirement for the public marketing smoke suite.
---

Use the Nix-provided Chromium executable for browser smoke tests in this Replit project. Do not rely on Playwright's downloaded Chromium binary.

**Why:** Playwright's downloaded browser assumes a conventional FHS library layout and cannot discover Nix runtime libraries here. The Nix Chromium wrapper carries the correct paths and launches reliably.

**How to apply:** Keep Chromium declared as a project system dependency. Set Playwright's `executablePath` from the `chromium` command when adding or running browser tests.

Do not change application code solely because a browser check reports an empty DOM or a closed browser session. Confirm the failure with focused, low-concurrency checks first.

**Why:** Public-page browser runs have shown transient empty-DOM and session-closed failures that disappeared on focused reruns without application changes.

**How to apply:** Reduce browser-test concurrency when diagnosing these symptoms. Keep real copy mismatches and application errors distinct from browser-harness failures.

Concurrent browser suites must keep separate output directories.

**Why:** Playwright clears its output directory at startup. A second suite sharing the directory can erase the first suite's traces and screenshots while it is still running.

**How to apply:** Isolate output for marketing, authenticated fixtures, and real-API checks when running them simultaneously.

Do not overlap high-concurrency browser runs with production minification.

**Why:** Chromium threads plus Terser workers can exhaust the workspace process
limit even when memory is available. This produced Terser EAGAIN and browser
connection/response-binding failures, not application compilation defects.

**How to apply:** Build separately, then run browsers with one or two workers
when diagnosing. Avoid starting an additional publish-gate run beside a full
browser suite. Keep the successful standalone build as the valid result.

Freeze frontend source edits as well as compiled assets during browser batches.

**Why:** Some public/signup journeys use the live development app while other
checks use frozen build files. A temporary hot-reload compilation error can
invalidate the public batch even when the compiled test server is unchanged.

**How to apply:** Finish coherent edits first, then run browser verification.
If a frontend edit is necessary during a run, repeat the affected browser batch
after the application compiles cleanly; do not combine partial results.

Keep no-JavaScript public-page checks separate from production-mode activation.

**Why:** The development API can omit the production SPA catch-all even while
its sitemap works. Enabling production routing just to satisfy a browser check
can also change automated-message safety gates.

**How to apply:** Build first, then test the generated public HTML in an isolated
static server. Check backend-generated crawler endpoints separately. Never
create a production build marker or change the workspace's messaging switches
to make a test pass. Artifact checks do not replace testing actual published
HTTP routing.

Check search-preview metadata against the built marketing HTML, separately from browser checks of the CRA development page.

**Why:** The development shell has its own static head and does not consume the marketing island's route metadata. Its title can remain stale even when the built and backend-served public head are correct.

**How to apply:** Build the island before metadata checks, inspect its unhydrated head, and verify the backend-served HTML. Do not expand a narrowly scoped metadata edit into development-shell changes just to make a browser assertion pass.

The testing skill's presence does not guarantee that its delegated tester is available.

**Why:** On 2026-11-29 this workspace rejected the documented `testing` subagent kind as unknown, although the skill file was installed.

**How to apply:** If that rejection occurs, do not keep trying unsupported kinds. Run the existing Playwright suites directly with the Nix Chromium wrapper and report the checks actually performed.

Finish the marketing build before starting backend suites or a backend revision
that may serve public pages.

**Why:** The marketing build temporarily removes its client directory. The API
captures static-route availability when imported. A concurrent test import can
therefore lose redirects and the HTML fallback for that whole process, producing
false 404/405 retirement-test failures even after the build finishes.

**How to apply:** Serialize that build before backend startup/test imports. Do
not change production detection or relax retired-route assertions to hide the
race.

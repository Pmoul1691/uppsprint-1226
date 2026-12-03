---
name: Prod static 500 — corrupt build artifact vs middleware
description: Same symptom as the BaseHTTPMiddleware static-500 incident (blank app, /static/js/main.*.js 500) but a DIFFERENT root cause — a single unreadable file on the prod deploy disk. How to disambiguate before touching code.
---

# Prod "page does not load" / large-bundle 500 — disambiguate BEFORE assuming gzip/middleware/size

The single-port prod deploy serves the CRA build via FastAPI StaticFiles behind the
Replit mTLS proxy. A blank app where `GET /static/js/main.<hash>.js` returns 500 has
(at least) TWO unrelated causes that look identical at first:

1. **Stream-wrapping middleware** (see `prod-basehttpmiddleware-static-500.md`) — a
   BaseHTTPMiddleware buffering/re-raising mid-stream; affects large multi-chunk
   responses behind the proxy.
2. **A corrupt/unreadable build artifact on the prod disk** — one specific file's
   data blocks are unreadable while its inode/stat is intact.

**Why:** I burned a long session chasing GZip/`pathsend`/chunked-vs-Content-Length/
size-limit theories for case 2. None applied. The decisive evidence came from probing
LIVE prod with curl, not from reading library source or local repro (the proxy is not
locally reproducible, and the CRA build can't be built in dev — that flips backend to
prod-serving mode).

**How to apply — run these read-only probes against the live prod URL first:**
- `curl -I <file>` (HEAD) vs `curl <file>` (GET). **HEAD 200 with correct
  `content-length` but GET 500** ⇒ stat works, reading the bytes fails.
- `curl -H 'Range: bytes=0-100' <file>`. **Range 500 too** ⇒ even a 100-byte read
  fails ⇒ it's the file's data, not size/streaming/chunking.
- `curl -H 'Accept-Encoding: identity'` vs `gzip`. **Both 500** ⇒ NOT gzip/chunked
  (rules out the selective-GZip / disable-pathsend fixes).
- Compare a **larger sibling** file. Here `main.css` (156KB) and other `/static/js/*`
  chunks served 200 while the *smaller* `main.js` (145KB) 500'd ⇒ kills every
  size/limit/proxy theory; it's that one file.
- Deployment-log traceback bottoms out at `starlette/responses.py` `_handle_single_range`
  / `_handle_simple` on `chunk = await file.read(...)` ⇒ the read itself raises (I/O
  error). The exception's final line is usually truncated by the log tool; the
  `file.read` frame is enough.

**Fix for case 2:** there is NO code bug — **rebuild + redeploy**. A fresh build writes
a clean, readable copy (and a new content hash). Do NOT add gzip/streaming/middleware
changes; they are the wrong fix and add risk to the hot static path. Corruption of a
single file (others in the same dir fine, not size-correlated) is a transient infra/
image-snapshot issue, so a redeploy resolves it.

**Recurrence (2026-06-18, marketing island /assets/**):** same signature, but it hit
MULTIPLE files in one deploy at once — `root-*.css` (the stylesheet, so the public
marketing pages render fully UNSTYLED: run-together text, giant logo), plus `proxy-*`,
`manifest-*`, `root-*.js` 500'd while smaller siblings (`seo-*.js`, `users-*.js`) 200'd.
So "only one file" is NOT a reliable disambiguator — multi-file corruption looks the
same. Confirm with: local artifacts all readable + their hashes IDENTICAL to the
deployed ones (build is fine) + live prod HEAD 200 / GET 500 / identity-encoding 500.
Fix was again redeploy. User reported it as "can't log in" but it was the unstyled
landing page (broken before they ever reached a login form).

**Recurrence (2026-06-19, "site not loading"):** widest manifestation yet — the ENTIRE
`/assets/*` (js+css) AND `/static/js/main.*.js` build-output dirs 500'd, while public-root
files (`/bloom-logo.svg`, `/sitemap.xml`) and the HTML shell (`GET / 200`) served fine.
So the corruption can take out a whole build-output directory, not just one/a-few files —
"some siblings still 200" is NOT guaranteed; the reliable tell is public-root assets up +
`/assets` + `/static/js` all down. Also CONSISTENT, not intermittent: same asset 500'd 4/4
curl retries (earlier cases sometimes flapped). Deployment log had the decisive
`OSError: [Errno 5] Input/output error`. Dev was 100% healthy (every asset 200, build
passed, tests green) and prod was running an OLDER build (different manifest hash), so the
dev-vs-prod hash compare didn't apply — didn't need it; live HTML-200 / assets-500 +
Errno 5 was enough. Fix = redeploy (suggest_deploy). No code touched.

**Recurrence (2026-06-24, corrupt prerendered ISLAND *.html, not /assets):** new variant —
the corrupt files were the prerendered marketing-island `<route>/index.html` pages
themselves (read by `serve_spa` via `_read_html(island)` strict `encoding="utf-8"`), not
hashed `/assets`. Signature shifted accordingly: a STABLE subset of public routes
(`/pricing`, `/privacy`, `/terms`, `/method` + several SEO pages) returned HARD 500s
(HEAD *and* GET 500 = pre-response handler exception, body "Internal Server Error";
`UnicodeDecodeError` when the bytes won't decode), while `/`, `/about`, `/blog`, `/faq`,
`/app` served 200. A republish fixed some files (`/about` recovered) but left a different
corrupt subset — so redeploy alone is NOT reliable for HTML islands. Disambiguation that
worked: render path is pure (`render_index_html`/`get_page_json_ld` raise for NO route
in-process) + a fresh LOCAL build produces VALID utf-8 for every failing route ⇒ build
healthy, corruption is deploy-write-side.

**Recurrence (2026-06-27, "can't log in → blank screen" = corrupt /static JS bundle, 502 at edge):**
user-facing symptom was "click log in, blank screen"; live `/auth` HTML 200 but BLANK because
`/static/js/main.*.js` + `/static/css/*` returned **502 "The deployment could not be reached"
(text/plain, 35 bytes)** — NOT 500 this time. The deployment logs show the server logging the
static request as `200 OK` then immediately throwing: the 200 header is sent, the read fails
MID-STREAM, so the edge proxy can't complete the body and returns 502. So the disambiguator is
**502 at the edge on /static/* while HTML/API still 200** (curl shows it; same file 502'd 4/4).
Decisive log frame: `starlette/routing.py:680 in app` (StaticFiles) → `anyio/_core/_fileio.py:93
in read`. **Early-warning sign I should have read first:** ~17h of `server - WARNING - Marketing
island render failed for /<route> (OSError); falling back to SPA shell` preceded the JS-bundle
failure — disk corruption was spreading file-by-file before it reached the unfallback-able
bundle. **Rabbit hole to avoid:** the interleaved ASGI traceback's top frames are all middleware
PASSTHROUGH (`SessionMiddleware sessions.py:88`, custom `server.py:500 _RetiredEndpointGate`,
cors:88) — those are `await self.app(...)` lines, NOT the cause; scroll to the deepest non-`__call__`
frame (`anyio _fileio read`). Fix = redeploy (suggest_deploy), no code touched.
**Verifying recovery — DON'T trust the `external_url` screenshot of `/auth`:** after the
republish it STILL screenshotted blank even though the site was fully healthy, because the
Firecrawl `external_url` shot doesn't wait for client-side React to mount on SPA-only routes
(no SSR body). The SSR marketing `/` shot fine, which is the calibration tell. Verify recovery
the reliable way: `curl` each `/static/js|css/*` 3x → all 200, stable size, valid content-type,
real minified JS (`(()=>{"use strict"...`); confirm the OLD `main.<hash>.js` now 404s and the
NEW index references only existing hashes. If the user still sees blank after a healthy redeploy,
it's their browser holding the stale `index.html` (→ 404'd old bundle) — hard-refresh / incognito.

**Recurrence (2026-06-29, identical signature on a fresh publish):** same "login page blank"
report; `GET /auth?mode=login` 200 + shell loads, but `GET /static/js/main.<hash>.js` = 502
(35-byte edge body) 3/3 while `HEAD` = 200 with correct `content-length`, and SIBLINGS in the
SAME `/static` mount served 200 (incl. a 1.1MB chunk + main.css) — re-confirming it is NOT
size/middleware/`_ImmutableStaticFiles`-related, just that one corrupt file. Homepage looked
fine only because it's the prerendered island (`/assets/*`), a different file set. Fix =
redeploy. This flake recurs across deploys; treat HEAD-200 / GET-502-on-`/static/js/main.*`
as an instant corrupt-artifact verdict and go straight to republish, no code.

**Recurrence (2026-06-30, next-day on the very next publish):** same instant verdict. New
wrinkle: corruption straddled BOTH mounts in one deploy — `/static/js/main.*.js` 502 (HEAD 200,
full+range both 502) AND a STABLE subset of island `/assets/*.js` 502 (e.g. analytics, arrow-right)
while OTHER `/assets/*` (chunk, createLucideIcon) + `/`, `/focus`, `/api/health` all served 200.
Not size-correlated (tiny lucide icon 502'd, larger chunk 200'd). Homepage stayed up only because
it's the prerendered island + SPA-degrade. Confirms frequency is climbing (≥2 consecutive publishes)
— if it keeps recurring per-publish, flag it to the user as an ongoing Replit deploy-disk incident,
not a one-off. Fix = republish, no code touched.

**Recurrence (2026-07-01, next publish AGAIN — 4th in 5 days):** identical instant verdict.
This time the corrupt files were CRA **lazy route chunks**, not `main.*.js`: `/static/js/8740.*.chunk.js`
(the `AuthPage` lazy chunk) + `/static/js/628.*.chunk.js` = 502 while `main.*.js` + `main.css` = 200.
User-facing symptom therefore = "click Sign in → 'Something went wrong'": the `/auth` HTML + main bundle
load 200, but React's lazy `import()` of the AuthPage chunk 502s → `ChunkLoadError` → `lazyWithRetry`
reloads once → same corrupt chunk → app-level `SentryErrorBoundary` ("Something went wrong / Refresh
Page"). So a corrupt LAZY chunk takes down only the route(s) that chunk backs (here: sign-in), not the
whole app — a narrower blast radius than a corrupt `main.*`. Same early-warning `Marketing island render
failed … (OSError)` preceded it. Bumped `window.__BUILD__` (index.js) as a fresh-main-hash safeguard, but
that does NOT rename the corrupt lazy chunk (content-hashed independently) — so the real fix is still
republish. Frequency is now unmistakably per-publish; told the user this is an ongoing Replit deploy-disk
incident worth raising with Replit support if it persists, not something a repo change can fix.

**Recurrence (2026-07-01, same-day next publish — UNSTYLED HOMEPAGE variant):** user reported ultradia.io
rendering as raw unstyled HTML in incognito. Signature: island `/` HTML served 200 (its read had cached
early) referencing `<link href="/assets/root-<hash>.css">`, but that stylesheet 502'd at the edge (35-byte
text/plain body) → home page paints with zero CSS. Meanwhile a STABLE subset of island `<route>/index.html`
(`/method`, `/pricing`, `/team-accountability-software`, …) hit `OSError: [Errno 5] Input/output error` on
`_read_html` → the graceful SPA-shell fallback fired (those routes 200 but client-rendered, no prerender).
Decisive log line: `OSError: [Errno 5] Input/output error`; deployment log shows the asset logged `200 OK`
then throwing in `starlette/responses.py` `_handle_simple` (`send_pathsend`) — the 200 header sends, the
disk read fails mid-body, edge returns 502. Local files 100% readable (correct sizes + md5). NOTE: the
`send_pathsend` frame is a red herring — disabling pathsend does NOT help; `[Errno 5]` is a hard disk read
error that buffered reads hit too. Emergent-cleanup deploy was coincidental, not causal. Fix = redeploy.

**Durable mitigation (code, this time):** unlike the /assets cases (no code fix, just
redeploy), the HTML-shell path now DEGRADES GRACEFULLY — `serve_spa`'s island branch (and
the `/blog` island branch) wrap the read+render in try/except, log a warning (route +
exception TYPE only, never content), and FALL THROUGH to the SPA shell (step 3,
`render_index_html(_read_html(_INDEX_HTML), route)`, enabled in prod via `_CRA_ENABLED`).
So a corrupt island artifact now serves a client-rendered 200 with correct per-route
`<head>` meta instead of a 500. Still redeploy to restore the prerendered bodies (SEO),
but the site no longer goes down. **Residual risk:** a corrupt `_INDEX_HTML` (the core
CRA shell) is still an UNGUARDED public-surface 500 — there is no further fallback below
step 3; if that recurs, redeploy is the only recovery.

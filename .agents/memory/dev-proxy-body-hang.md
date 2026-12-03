---
name: Dev proxy hangs on body-reading requests
description: Why PUT/PATCH (and body-reading POST) hang in the Replit dev preview but work in prod — craco proxy + visual-edits express.json body consumption.
---

# Dev preview: body-carrying requests hang (PUT/PATCH/body-reading POST)

**Symptom:** In the DEV preview, any request whose backend handler actually reads
the JSON body hangs forever (browser fetch never settles → UI stuck on
"Saving…"). GET, body-less handlers, and method-mismatch 405s work fine.
Curl straight to the backend (`localhost:8000`) is instant 200 — only the
proxied path (`localhost:5000` craco, or the public `*.replit.dev` domain)
hangs. Production is unaffected (no craco proxy there; single-port).

**Root cause:** The visual-edits dev-server setup
(`frontend/plugins/visual-edits/dev-server-setup.js`) registers a GLOBAL
`express.json()` body parser on the webpack-dev-server express app. It consumes
the request body stream of every `application/json` request — including proxied
`/api` calls. The craco proxy (`http-proxy-middleware` v2, configured in
`frontend/craco.config.js`) then forwards the headers (incl. `Content-Length`)
but no body bytes, so FastAPI's `await request.json()` blocks waiting for a body
that never arrives.

Why method-mismatch/body-less requests survive: a 405 is returned at routing
BEFORE the handler reads the body; body-less handlers never await the body. So
the bug is "handler-reads-body", not strictly "PUT method".

**Fix:** Add `onProxyReq: fixRequestBody` (from `http-proxy-middleware`) to the
craco proxy entry. `fixRequestBody` re-serializes the already-parsed `req.body`
back onto the proxied request with a corrected Content-Length. It is a safe
no-op when the body wasn't consumed (`req.readableLength !== 0`), when there's no
`req.body`, or for non-JSON/non-form content types — so GET and body-less
requests are unaffected.

**Why this matters / how to apply:** If a future report is "saving/editing hangs
only in the dev preview" (profile, settings, any PUT/PATCH), suspect this proxy
body interaction first. Reproduce by curling the SAME endpoint three ways:
direct `localhost:8000` (fast), craco `localhost:5000` (hangs), public domain
(hangs). Don't be misled by a fast 405 from a POST to a PUT-only route — that
short-circuits before the body read. The fix lives in the proxy layer
(`craco.config.js`), not in the vendored visual-edits plugin.

---
name: Marketing SSG island (prerendered public routes alongside CRA)
description: How Ultradia's public marketing routes are prerendered by a React Router 7 + Vite SSG island served by FastAPI, separate from the authed CRA app.
---

# Marketing SSG island

The public marketing pages are prerendered to static HTML by a **React Router 7 +
Vite SSG "island"** that lives in `frontend/marketing/` and builds to
`frontend/marketing-build/` (NOT `frontend/build/`). It runs ALONGSIDE the
existing CRA/craco app — the large authenticated app was deliberately NOT
migrated.

**Why:** the public routes needed real server-rendered HTML (instant first
paint + native SEO for non-JS bots / AI fetchers) but a full CRA→Vite migration of
the authed app was too risky. The island gives prerendered marketing pages with a
small, contained surface.

## Builds (two separate ones)
- `npm run build:marketing` → island, `ssr:false` + prerender, outputs
  `marketing-build/`.
- `npm run build` → the CRA app (craco), outputs `frontend/build/`.
- Deploy build runs **`build:marketing` then `build`** (different output dirs, so
  order is not load-bearing, but keep island first).

## Serving (FastAPI, feature-gated)
- If `marketing-build/` exists AND the path ∈ `PUBLIC_PAGES` → serve the island's
  prerendered HTML + its hashed assets.
- Else → fall back to the CRA build + `seo_meta` head injection.
- Backend caches index HTML in memory: after `build:marketing` you MUST restart
  the **Backend API** workflow to serve the fresh prerender.

## `seo_meta.py` is now HEAD-ONLY
- The old hidden-text body injection (`render_seo_body` / `PAGE_CONTENT` /
  `display:none` `#root` mirror) is RETIRED. The island ships real visible body
  HTML, so there is no crawler-only mirror anymore.
- `seo_meta.py` keeps: per-route `<head>` swap (title/desc/OG/Twitter/canonical +
  robots-noindex) and `sitemap.xml` / `robots.txt`. Its head injection now only
  matters for the **CRA-shell fallback**; island routes get their `<head>` (incl.
  JSON-LD) from the prerendered HTML.

## Lockstep rule (adding a public page)
`PUBLIC_PAGES` (`backend/seo_meta.py`) drives the sitemap AND the FastAPI island
gate; the island's `seo.ts` drives the prerendered per-route `<head>`. A new public
page needs ALL of: `PUBLIC_PAGES` entry + island `seo.ts` entry + an island route
module + a `routes.ts` `route()` owning the path + a concrete entry in the
`react-router.config.ts` prerender list. Miss one and the page either won't be
gated/sitemapped or won't prerender. The `seo-lockstep` validation
(`backend/tests/test_seo_lockstep.py`) asserts these four lists stay EXACTLY equal
(concrete paths); `routes.ts` ownership may use `:slug` wildcards (e.g.
`blog/:slug`, comparison pages) but every prerendered concrete path must still be
enumerated in `react-router.config.ts` + `seo.ts` + `seo_meta.py`.

For SPA parity also add the matching CRA `<Route>` in `frontend/src/App.js` (lazy via
`lazyWithRetry`) — same shared component, before the catch-all. Shared page
components (`ComparisonPage`, `blog/BlogIndex`, `blog/ArticleLayout`) are
data-driven from `src/data/*` and render in BOTH targets: island wrappers pass a
fixed `slug` prop, CRA reads it via `useParams` (component supports both). Per-route
schema goes through `<JsonLd>` (works in both); leave the site-wide schema in
`root.tsx` alone. It emits one marker-tagged entity graph: WebSite, Organization,
and Person everywhere, plus SoftwareApplication only on `/` and `/pricing`.
`seo_meta.render_index_html()` detects that marker and skips fallback JSON-LD;
otherwise FastAPI duplicates the island graph and component breadcrumbs.

## "/" home + auth handoff
- `/` prerenders the ANONYMOUS `LandingPage` (`user={null}`); the authed AppShell
  stays client-side in CRA.
- A custom host that owns a distinct client-rendered homepage must bypass the
  island at `/`; otherwise the generic prerendered homepage renders before the
  CRA host-aware route can run. Keep the bypass host-specific so Upsprint.io
  retains its SSG homepage.
- `root.tsx` has a pre-paint inline script: on `pathname === "/"` with a
  `localStorage` `ultradia-token`, `location.replace("/app")` BEFORE paint (so
  logged-in users don't see the landing flash). `/app` with a null user is the CRA
  AuthPage, so the redirect is loop-safe.
- A catch-all route (`route("*")`) does `window.location.replace` to hand non-island
  paths back to CRA.
- **Client-fetch widgets on the anonymous `LandingPage` prerender their PRE-fetch
  state.** Anything you add to `LandingPage.jsx` that fetches on mount (e.g. the
  room-reminder email capture hitting `/api/rooms/discover`) renders its initial,
  data-less state into the static HTML; the effect only runs after hydrate. Keep
  that initial state hydration-stable AND gate any fetch-dependent action (e.g.
  disable submit until the request settles) so the prerendered control is never
  shown enabled-but-nonfunctional to a visitor who interacts before JS loads.

## Gotchas
- **Copy greps against `frontend/marketing/` find NOTHING** — island route modules
  (e.g. `routes/pricing.tsx`) just import the shared CRA components, so all
  user-visible copy lives in `frontend/src/`. After ANY copy change to a shared
  public-page component you must (1) re-run the `marketing-build` workflow and
  (2) restart **Backend API** (in-memory HTML cache), then verify by grepping
  `marketing-build/client/**` (or curling :8000) for the old string — the
  committed/served prerender otherwise keeps shipping stale copy to logged-out
  visitors indefinitely (bit us on the teams "Start a team trial" CTA, July 2026).
- **`entry.server.tsx` MUST use a STREAMING renderer** (`renderToReadableStream` +
  `await body.allReady`), NEVER `renderToString`. RR7 injects the client hydration
  payload into `window.__reactRouterContext.stream` only via React's streaming
  script injection (`streamController.enqueue(...)` / `.close()`). With
  `renderToString` the page prerenders fine (visible HTML + SEO correct) but the
  stream is opened and never fed/closed, so `HydratedRouter` awaits it forever:
  hydration never completes, **zero React fibers attach anywhere**, and every island
  page is fully non-interactive (all `<button>` CTAs dead) — with NO console error,
  NO pageerror, NO unhandled rejection. Native `<a href>` links still work, which
  masks it. Diagnose by checking the prerendered HTML for `streamController.close(`
  (absent = broken) and by probing for `__react*` keys on `document.body`.
- **No sonner `Toaster` in the island** — `frontend/marketing/root.tsx` mounts no
  `Toaster`, yet island routes render the SAME shared CRA components (e.g.
  `LandingPage`, `ultradia/PricingPage`). So `toast()` from those components SILENTLY
  no-ops for island-served public-page visitors (works only in the CRA tree where
  `App.js` mounts `<Toaster>`). Don't "upgrade" a public-page `alert()` to a toast
  unless you also mount a Toaster in `root.tsx`; `alert()` works in both trees.
- **NEVER run or register craco `npm run build` in dev** — it creates
  `frontend/build`, which flips the backend into production mode (serves the CRA
  build + disables dev-only behavior). Validation uses `build:marketing` only.
- **Hydration:** any prerendered component using `Math.random` / `Date.now` will
  mismatch on hydrate. `LandingPage.jsx` was fixed with a deterministic init value +
  a `useEffect` that randomizes after mount. Do the same for any new island
  component. **`Number.toLocaleString()` is the same hazard** (Node prerender vs
  browser can format thousands separators differently) — format numbers with a
  deterministic manual regex (`String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",")`),
  not `toLocaleString`, for any value shown in island HTML.
- **`user`-conditional rendering on `/` is hydration-SAFE**: the island prerenders
  anonymous (`user={null}`) and the CRA client's FIRST render also has `user` null
  (auth resolves async post-mount), so `{!user && …}` blocks (e.g. landing
  reassurance microcopy, nav) match the prerender on hydrate and only change after
  the auth fetch — no mismatch.
- `@/*` alias → `src/*` is configured in BOTH `jsconfig.json` and
  `vite.config.ts`.
- **Dev vs prod:** in dev the island IS served for public routes (from
  `marketing-build/` if built) on the backend (:8000); non-island routes like
  `/app` 404 on :8000 (served by craco on :5000). `marketing-build/` and
  `frontend/build/` are gitignored; deploy rebuilds both.
- **A "finished" marketing-build in the log STATUS panel can be STALE relative to a
  later `root.tsx`/head-shell edit.** The log filename timestamp is the
  refresh/snapshot time, not the build time. After editing `root.tsx` (or any head
  shell), don't trust the status line: compare `stat -c %y` of the source vs
  `marketing-build/client/index.html`, or grep the built `index.html` for the exact
  tag you added, BEFORE restarting Backend API. The build clears its output dir
  first, so mid-build the prerender files briefly vanish.
- **Stale-deploy signature (≠ corrupt artifact, ≠ gzip-on-big-files):** if LIVE
  `/` returns 200 but EVERY prerendered public sub-page (`/privacy`,`/terms`,
  `/method`,`/pricing`,…) returns a 500 whose traceback runs through
  `GZipMiddleware`, the cause is almost always that **prod is still running an
  OLD build** (the newly-added island routes simply aren't deployed yet, or the
  old serving code streamed sub-pages in a gzip-unsafe way). Current `serve_spa`
  serves ALL island pages as ONE buffered `HTMLResponse` (gzip-safe — the working
  homepage proves buffered+gzip is fine in prod), so the new routes go live only
  on the next deploy. Distinguish from the corrupt-artifact memory (random files,
  HEAD 200/GET 500) by the pattern: ALL-subpages-but-not-root failing
  systematically = stale deploy. Verify by (a) `curl`ing the live URLs and (b)
  restarting **Backend API** locally with `marketing-build/` present and confirming
  every sub-page returns 200 — then the fix is simply **redeploy**, NOT a
  gzip/middleware code change.

## Retired-route redirect map can shadow new routes
`server.py` keeps a `_RETIRED_REDIRECTS` dict (301/410 for retired public paths) that is checked BEFORE island HTML is served. When reviving or adding a public route, grep server.py for the path — a stale entry there silently 301s a new page away. Also mirror any revived path in App.js, which may still hold a client-side <Navigate> for it.

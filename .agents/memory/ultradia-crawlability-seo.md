---
name: Ultradia crawlability / SEO
description: How per-route SEO meta, sitemap, and robots are served for the FastAPI-served React SPA; the convention for adding new public routes.
---

# Crawlability / SEO architecture

The production app is single-port: FastAPI serves the CRA build and its catch-all
SPA route. The catch-all used to return an unmodified `index.html` for every
route, so all pages served the **homepage** `<head>` (title/description/OG) to
crawlers and non-JS social/link-preview bots. Per-route meta existed only
client-side (JS in `useEffect`), invisible to non-JS bots.

**Fix:** server-side per-route `<head>` injection in `backend/seo_meta.py`
(`render_index_html`), called from the SPA catch-all in `server.py`. This — not
the client-side `MetaDescription.jsx` / `JsonLd.jsx` components — is the source of
truth for what crawlers and social scrapers see.

## Convention (do this for any new public page)
- Add the route to `PUBLIC_PAGES` in `backend/seo_meta.py`. That single dict
  drives **both** the sitemap **and** the per-page `<title>/description/OG/Twitter/
  canonical`. Forgetting it means the page gets generic homepage meta and is absent
  from the sitemap.
- Private/app routes go in `NOINDEX_PREFIXES` → they get `robots: noindex,nofollow`
  (prefix match is exact or `prefix + "/"`, so `/app/settings` matches but
  `/applications` does not).

## Non-obvious constraints
- **Why the regex injection is safe:** it does whole-tag replacement keyed on
  `name="..."`/`property="..."`, tolerant of CRA minification *because CRA's
  minifier preserves attribute quotes and does not reorder attributes*. If the
  frontend build tool ever changes (e.g. away from CRA/craco), re-verify the
  injection still matches one tag each.
- **Dev vs prod:** in dev there is **no `frontend/build`**, so the injecting
  `serve_spa` route does not register — the SPA is served by craco on :5000 and
  hitting page routes on the backend (:8000) returns 404 (expected). The
  `/sitemap.xml` and `/robots.txt` endpoints register unconditionally, so they work
  in both dev and prod. `frontend/build` is gitignored; deploy rebuilds it.
- **`lastmod` is emitted ONLY where a real date exists** — blog posts only.
  Dynamic DB posts use their stored timestamp; the 3 static blog *pillars* use
  `seo_meta._PILLAR_DATES` (slug→ISO date) which **must stay in lockstep with
  `frontend/src/data/articles.js`** (the visible-article date source of truth).
  Static marketing pages (`/pricing`, `/method`, …) intentionally OMIT lastmod —
  there is no honest modified date and a "today on every request" value erodes
  crawler trust. Don't add lastmod anywhere without a real timestamp source.
- The SPA catch-all accepts **GET and HEAD** (FastAPI's `@app.get` registers GET
  only → HEAD 405; some SEO/link-preview tools probe with HEAD first).

## Body content: served by the SSG island (body injection RETIRED)

The old hidden-text body injection (`render_seo_body` + `PAGE_CONTENT` + a
`display:none` `#root` mirror) is GONE. Public marketing routes now ship real
prerendered body HTML from the **marketing SSG island** (see
`marketing-ssg-island.md`), so non-JS crawlers / AI fetchers (ChatGPT, Claude,
social unfurlers) get genuine VISIBLE content, not a hidden mirror.

- `seo_meta.py` is **head-only** now: per-route `<title>/description/OG/Twitter/
  canonical` + robots-noindex, plus `sitemap.xml` / `robots.txt`. It no longer
  touches the `<body>`/root div.
- For island-served routes the authoritative `<head>` (incl. JSON-LD) comes from
  the **prerendered HTML** (island `seo.ts` + `root.tsx`), NOT `seo_meta`.
  `render_index_html` head injection now only matters for the **CRA-shell
  fallback** (a public route not served by the island).
- `PUBLIC_PAGES` still drives the sitemap AND the FastAPI island gate, so adding a
  public page still means editing `PUBLIC_PAGES` — plus adding the route + meta in
  the island (`seo.ts`); keep them in lockstep.
- The authoritative `robots.txt`/`sitemap.xml` are FastAPI routes; the stale
  `frontend/public/` copies were deleted to kill drift.
- Verify after a republish, e.g. `curl https://ultradia.io/pricing | grep '<h1>'`
  (the island HTML, not a hidden mirror).

## Structured data, IndexNow, llms-full (AEO/GEO tier-1 adds)

- **Homepage Review + AggregateRating is injected at SERVE time, not prerendered.**
  The island home renders the CRA `LandingPage` which **client-fetches**
  `/api/testimonials` (featured-6 set) after hydration — the island prerender has
  **no DB access at build time**, so the JSON-LD can't live in the island HTML.
  `server.py` builds it via `seo_meta.build_review_ld(testimonials)` (cached ~300s,
  best-effort) and string-`.replace("</head>", …)`s it into the homepage `<head>`
  for route `/` in BOTH the island branch AND the CRA-shell fallback. React 19
  `hydrateRoot(document)` tolerates the extra server-injected head script. The
  replace is on an immutable copy — it does NOT mutate `_HTML_CACHE`.
- **AggregateRating honesty rule (don't fabricate):** `build_review_ld` emits a
  Review item per usable testimonial (needs name+content), but only adds
  `aggregateRating` when ≥1 testimonial has a real **numeric 1–5** rating
  (`ratingCount` = count of rated, `ratingValue` = true avg, 1dp); returns `""`
  when nothing is usable. **Why it's policy-compliant:** the visible testimonial
  cards DO render star ratings (`LandingPage.jsx`, `t.rating || 5`), and the DB
  `Testimonial` model defaults `rating=5`, so markup matches visible stars.
- **IndexNow is production-gated.** `services/indexnow.py::notify_urls` is a no-op
  unless `_is_production()` (REPLIT_DEPLOYMENT env OR a `frontend/build` dir).
  Wired into `routes/posts.py` create/update via FastAPI `BackgroundTasks`, pinging
  `["/blog/<slug>","/blog"]` on publish. The key-auth (BLOG_API_KEY) path returns a
  raw `JSONResponse`, so it passes `background=background_tasks` EXPLICITLY (don't
  rely on FastAPI auto-attaching to a raw Response).
- **`/llms-full.txt`** (full method + FAQ + stats + pages) is a FastAPI route built
  by `seo_meta.build_llms_full_txt()`; `/llms.txt` carries a pointer line to it.

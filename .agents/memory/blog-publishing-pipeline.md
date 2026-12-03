---
name: Blog publishing pipeline (unified /blog)
description: How the unified blog (static pillar guides + dynamic DB posts) and the key-protected headless publishing API fit together, and the non-obvious traps.
---

# Unified /blog: static pillars + dynamic DB posts

`/blog` is ONE index merging two sources:
- **Static pillar guides** — hand-authored React (`articles.js` + blog components),
  whose slugs live in the static lockstep (`seo_meta.PUBLIC_PAGES`, frontend
  `seo.ts` PUBLIC_PAGES, prerender list, `routes.ts`) and are prerendered by the
  marketing SSG island. A pillar's CONTENT also lives in `articles.js`, and its
  date+title are duplicated into backend `seo_meta._PILLAR_DATES` (sitemap lastmod)
  and `_STATIC_BLOG_POSTS` (/blog noscript list + ItemList JSON-LD).
  `test_seo_lockstep` now ALSO asserts `articles.js` (path/title/dateISO) ==
  `_PILLAR_DATES` == `_STATIC_BLOG_POSTS`, so those three can't silently drift —
  no need to hand-verify date/title duplication anymore.
- Article template (`ArticleLayout.jsx` StaticArticle) renders an optional
  `keyTakeaways: string[]` box + a gated "On this page" TOC (>=3 sections) +
  `related: [{to,label}]` internal links; all are additive/SSR-safe.
- **Dynamic posts** — `db.posts` (`type:"blog"`), published at runtime via the API.

## Dynamic posts are served OUTSIDE the static lockstep
A dynamic `/blog/<slug>` is rendered by the `serve_spa` route handler in
`server.py` (a normal async handler — DB lookups OK; NOT BaseHTTPMiddleware),
which calls `seo_meta.render_post_html` to swap `<head>` meta + inject JSON-LD +
fill the crawler body. **Never** add dynamic slugs to the 4-file static lockstep
(`test_seo_lockstep` guards it) — that lockstep is for static pages only.

## Trap: dynamic slug can shadow a static pillar
Slug uniqueness must check BOTH `db.posts` AND the reserved static `/blog/*`
slugs. Otherwise a title that slugifies onto an existing pillar (e.g. "Body
Doubling for Focus") returns a public URL that actually serves the static page
and is hidden by index de-dupe.
**How to apply:** `unique_slug` rejects `RESERVED_BLOG_SLUGS`, derived from
`seo_meta.PUBLIC_PAGES` keys starting `/blog/` (stays in lockstep automatically).

## Trap: JSON-LD in <script> is a stored-XSS sink
`json.dumps(...)` (or JS `JSON.stringify`) dropped raw into
`<script type="application/ld+json">` lets a title/excerpt containing
`</script><script>...` break out and execute.
**How to apply:** escape `<`,`>`,`&` → `\u003c \u003e \u0026` before embedding.
Done in `seo_meta._ld_json` (backend) and `JsonLd.jsx` (frontend SSG island).
This is SEPARATE from markdown body escaping.

## Trap: markdown-it-py enables raw HTML by default
`MarkdownIt("commonmark")` renders raw `<script>`/`<iframe>` in the body. Bodies
are `dangerouslySetInnerHTML`'d (and SSR-injected), so construct with
`{"html": False}` so raw tags are escaped.

## Auth + contract
- Auth: `Authorization: Bearer <BLOG_API_KEY>`; fallback name
  `EXTERNAL_PUBLISH_TOKEN`; read from env at call time (`request_has_blog_key`).
- `POST /api/external/posts` (alias of key-auth `POST /api/posts`) shares
  `build_post_doc`; 201 `{id,slug,public_url,status}`; bad/missing key → 401.
- `build_post_doc` rejects empty body for `type=="blog"` (the "full article"
  contract); embed types (youtube/podcast) stay exempt.
- Published posts auto-appear in `/blog`, `/blog/<slug>`, and `/sitemap.xml`;
  drafts excluded from all public reads + sitemap but visible to keyed GET.
- **No autonomous cron** — a post exists only when something calls the API.
  Daily-posting directions for the human/Claude live in `docs/blog-publishing.md`.

## Testing
Use the dev harness (see dev-test-harness-env): `env -u MONGO_URL
BLOG_API_KEY=__test_blog_key__ pytest tests/test_blog_publishing.py`. The running
dev Backend API connects to PROD Atlas — NEVER publish test posts through it.

## Brand + display normalization decisions
- Blog index/article pages share the marketing nav/footer components, which render in BOTH CRA and the SSG island — brand edits propagate to prerendered pillars automatically; never fork blog-only chrome.
- Legacy post metadata (byline/tags) is normalized at DISPLAY time, never via DB migration — the dev backend points at PROD Atlas, so data migrations from dev are off-limits.
- Some auth pages are marketing-THEMED but not prerendered: theme scope membership ≠ prerender/lockstep membership; keep theme-only routes out of the SSG lockstep.

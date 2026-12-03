"""
Lockstep guard for the marketing SSG island's public-route definitions.

A public marketing route is currently declared in FOUR independent places that
MUST agree, or the island silently misbehaves (a route prerendered but missing
from the backend gate falls back to the CRA shell; a route in the gate but not
prerendered 404s; head metadata / sitemap drift):

  1. backend/seo_meta.py            PUBLIC_PAGES        (serving gate + sitemap)
  2. frontend/marketing/seo.ts      PUBLIC_PAGES        (per-route <head> meta)
  3. frontend/react-router.config.ts prerender()        (what gets built to HTML)
  4. frontend/marketing/routes.ts   route()/index()     (route modules that render)

This test asserts (1) == (2) == (3) exactly, and that every concrete path is
matched by a non-catch-all route module in (4). It needs no running server.
"""
import os
import re
import sys

import pytest

_HERE = os.path.dirname(os.path.abspath(__file__))
_BACKEND = os.path.dirname(_HERE)
_REPO = os.path.dirname(_BACKEND)
_FRONTEND = os.path.join(_REPO, "frontend")

sys.path.insert(0, _BACKEND)
import seo_meta as s  # noqa: E402


def _read(*parts):
    with open(os.path.join(_FRONTEND, *parts), "r", encoding="utf-8") as f:
        return f.read()


def _seo_ts_paths():
    """Top-level keys of PUBLIC_PAGES in seo.ts (quoted "/..." immediately
    followed by `: {`). Nested descriptor keys (name:, property:, ...) never
    start with '/', so this only ever matches the route keys."""
    text = _read("marketing", "seo.ts")
    return set(re.findall(r'"(/[^"]*)"\s*:\s*\{', text))


def _prerender_paths():
    """Concrete paths returned by react-router.config.ts prerender()."""
    text = _read("react-router.config.ts")
    m = re.search(r"return\s*\[(.*?)\]", text, re.DOTALL)
    assert m, "could not locate prerender() return array in react-router.config.ts"
    return set(re.findall(r'"(/[^"]*)"', m.group(1)))


def _route_patterns():
    """Route patterns declared in routes.ts. index() -> '/', route('x') -> '/x',
    route('blog/:slug') -> '/blog/:slug'. The catch-all '*' is excluded."""
    text = _read("marketing", "routes.ts")
    patterns = set()
    if re.search(r"\bindex\(", text):
        patterns.add("/")
    for raw in re.findall(r'\broute\(\s*"([^"]+)"', text):
        if raw == "*":
            continue
        patterns.add("/" + raw.strip("/"))
    return patterns


def _matches(pattern: str, path: str) -> bool:
    if pattern == "/" or path == "/":
        return pattern == path
    pseg = pattern.strip("/").split("/")
    aseg = path.strip("/").split("/")
    if len(pseg) != len(aseg):
        return False
    return all(p.startswith(":") or p == a for p, a in zip(pseg, aseg))


def test_seo_meta_matches_seo_ts():
    assert set(s.PUBLIC_PAGES.keys()) == _seo_ts_paths(), (
        "backend/seo_meta.py PUBLIC_PAGES and frontend/marketing/seo.ts "
        "PUBLIC_PAGES have drifted"
    )


def test_seo_meta_matches_prerender():
    assert set(s.PUBLIC_PAGES.keys()) == _prerender_paths(), (
        "backend/seo_meta.py PUBLIC_PAGES and react-router.config.ts prerender() "
        "have drifted"
    )


def test_every_public_path_has_a_route_module():
    patterns = _route_patterns()
    unmatched = [
        p for p in s.PUBLIC_PAGES if not any(_matches(pat, p) for pat in patterns)
    ]
    assert not unmatched, (
        f"public paths with no matching route() in routes.ts: {unmatched}"
    )


def _articles_js_posts():
    """(path, title, dateISO) for each static blog post in frontend's
    articles.js. Splitting on the per-object `slug:` field scopes each match to
    one article; the 4-space-indented `title:` is matched explicitly so it never
    captures `metaTitle:`."""
    text = _read("src", "data", "articles.js")
    posts = []
    for seg in text.split("\n    slug:")[1:]:
        path = re.search(r'path:\s*"(/blog/[^"]+)"', seg)
        if not path:
            continue
        title = re.search(r'\n    title:\s*"([^"]+)"', seg)
        date = re.search(r'dateISO:\s*"([^"]+)"', seg)
        posts.append(
            (path.group(1), title.group(1) if title else None, date.group(1) if date else None)
        )
    return posts


def test_articles_js_blog_posts_in_public_pages():
    paths = {p for p, _, _ in _articles_js_posts()}
    assert paths, "no /blog/* posts parsed from articles.js"
    missing = sorted(paths - set(s.PUBLIC_PAGES.keys()))
    assert not missing, (
        f"articles.js blog posts missing from seo_meta.py PUBLIC_PAGES: {missing}"
    )


def test_articles_js_matches_pillar_dates():
    """_PILLAR_DATES drives sitemap <lastmod>; its keys+dates must equal the
    static posts authored in articles.js."""
    by_date = {p: d for p, _, d in _articles_js_posts()}
    assert by_date == dict(s._PILLAR_DATES), (
        "articles.js blog posts/dates and seo_meta.py _PILLAR_DATES have drifted"
    )


def test_articles_js_matches_static_blog_posts():
    """_STATIC_BLOG_POSTS drives the /blog index noscript list + ItemList JSON-LD;
    its (path, title) pairs must equal the static posts authored in articles.js."""
    pairs = {(p, t) for p, t, _ in _articles_js_posts()}
    assert pairs == set(s._STATIC_BLOG_POSTS), (
        "articles.js (path, title) and seo_meta.py _STATIC_BLOG_POSTS have drifted"
    )


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))

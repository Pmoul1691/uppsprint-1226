"""
Unit tests for seo_meta: per-route <head> metadata injection into the SPA shell
so non-JS crawlers / social link-preview bots get correct per-page title,
description, canonical, and Open Graph / Twitter tags.

Body content for public marketing routes is now served as real prerendered HTML
by the marketing SSG island (frontend/marketing-build/), NOT injected here — so
seo_meta is head-only and never touches the <body>/root div.

Pure unit tests — no running server required (imports the module directly).
"""
import json
import os
import re
import sys
from html import escape
from html.parser import HTMLParser

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import seo_meta as s  # noqa: E402


def test_home_description_is_standalone_and_short():
    description = s.PUBLIC_PAGES["/"]["description"]
    assert description == "Do focused work in timed Sprints with others, share Commitments and see your progress."
    assert len(description) < 155


SHELL = (
    "<!doctype html><html><head>"
    "<title>UpSprint.io</title>"
    '<meta name="description" content="default">'
    '<meta property="og:title" content="default">'
    '<meta property="og:description" content="default">'
    '<meta property="og:url" content="default">'
    '<meta name="twitter:title" content="default">'
    '<meta name="twitter:description" content="default">'
    '<meta name="twitter:url" content="default">'
    '<meta name="robots" content="index">'
    '<link rel="canonical" href="https://upsprint.io">'
    "</head><body>"
    '<div id="root"></div>'
    '<script src="/static/js/main.js"></script>'
    "</body></html>"
)


def test_per_route_head_swapped():
    out = s.render_index_html(SHELL, "/")
    head = out.split("</head>")[0]
    # Title swapped to the home title.
    title = "Focus & Follow-Through for Real Estate Teams | UpSprint.io"
    description = "Do focused work in timed Sprints with others, share Commitments and see your progress."
    assert s.PUBLIC_PAGES["/"]["title"] == title
    assert s.PUBLIC_PAGES["/"]["description"] == description
    assert f"<title>{escape(title)}</title>" in head
    for attr in ('property="og:title"', 'name="twitter:title"'):
        assert f'{attr} content="{escape(title)}"' in head
    # Replaced attributes and newly injected tags may use different valid
    # apostrophe encodings. Compare the decoded values crawlers receive.
    descriptions = {}
    class MetaParser(HTMLParser):
        def handle_starttag(self, tag, attrs):
            values = dict(attrs)
            key = values.get("name") or values.get("property")
            if tag == "meta" and key in {"description", "og:description", "twitter:description"}:
                descriptions[key] = values.get("content")
    MetaParser().feed(head)
    for key in ("description", "og:description", "twitter:description"):
        assert descriptions[key] == description
    # All default head meta swapped (description/og/twitter/canonical).
    assert 'content="default"' not in head


def test_per_route_title_and_description():
    out = s.render_index_html(SHELL, "/pricing")
    head = out.split("</head>")[0]
    assert "<title>" in out and "Pricing" in head
    assert 'content="default"' not in head  # all meta swapped


def test_canonical_per_route():
    # Home canonical keeps a trailing slash; other routes do not.
    home = s.render_index_html(SHELL, "/")
    assert '<link rel="canonical" href="https://upsprint.io/">' in home
    pricing = s.render_index_html(SHELL, "/pricing")
    assert '<link rel="canonical" href="https://upsprint.io/pricing">' in pricing


def test_no_body_injection():
    # seo_meta is head-only now: the empty root placeholder must be left intact
    # (the SSG island owns the real body), and no hidden crawler mirror exists.
    out = s.render_index_html(SHELL, "/")
    assert '<div id="root"></div>' in out
    assert "seo-prerender" not in out


def test_noindex_route_gets_noindex_only():
    out = s.render_index_html(SHELL, "/app/dashboard")
    assert 'content="noindex, nofollow"' in out
    # Only robots is touched on noindex routes — body + other meta untouched.
    assert "seo-prerender" not in out
    assert '<div id="root"></div>' in out


def test_unknown_public_path_unchanged():
    # Real client routes like /login fall through here — must not 404 or inject.
    out = s.render_index_html(SHELL, "/login")
    assert out == SHELL


def test_html_is_escaped():
    # FAQ title contains "&" which must be escaped in the <head>.
    out = s.render_index_html(SHELL, "/faq")
    assert "&amp;" in out.split("</head>")[0]


def test_sitemap_and_robots():
    sitemap = s.build_sitemap_xml()
    for path in s.PUBLIC_PAGES:
        assert s._canonical(path) in sitemap
    robots = s.build_robots_txt()
    assert "Sitemap:" in robots and "Disallow: /api/" in robots


def test_method_howto_jsonld():
    # HowTo schema appears on /method only (deterministic, no DB).
    method = s.get_page_json_ld("/method")
    assert '"@type": "HowTo"' in method
    assert method.count('"HowToStep"') == 4
    assert '"@type": "HowTo"' not in s.get_page_json_ld("/faq")
    assert '"@type": "HowTo"' not in s.get_page_json_ld("/")


def test_fallback_entity_graph_uses_stable_ids_and_current_logo():
    scripts = re.findall(
        r'<script type="application/ld\+json">(.*?)</script>',
        s.get_page_json_ld("/"),
    )
    graph_payload = next(json.loads(script) for script in scripts if "@graph" in script)
    entities = {item["@type"]: item for item in graph_payload["@graph"]}

    website = entities["WebSite"]
    organization = entities["Organization"]
    founder = entities["Person"]
    software = entities["SoftwareApplication"]

    assert website["@id"] == s.WEBSITE_ID
    assert website["publisher"] == {"@id": s.ORGANIZATION_ID}
    assert organization["logo"] == "https://upsprint.io/upsprint-logo-red-dots.svg"
    assert organization["founder"] == {"@id": s.FOUNDER_ID}
    assert founder["worksFor"] == {"@id": s.ORGANIZATION_ID}
    assert software["provider"] == {"@id": s.ORGANIZATION_ID}
    assert software["creator"] == {"@id": s.FOUNDER_ID}
    assert software["isPartOf"] == {"@id": s.WEBSITE_ID}
    offers = {offer["name"]: offer for offer in software["offers"]}
    assert offers["7-day Pro trial"]["price"] == "0"
    assert "no card required" in offers["7-day Pro trial"]["description"]
    assert "Subscribe after the trial" in offers["7-day Pro trial"]["description"]
    assert "OneDay membership stays free" in offers["7-day Pro trial"]["description"]
    assert "Free" not in offers
    assert offers["Pro Monthly"]["price"] == "29"
    assert offers["Pro Annual"]["price"] == "265"
    assert "Google Calendar and Google Tasks" in offers["Pro Monthly"]["description"]
    assert "CRM" not in offers["Pro Monthly"]["description"]
    assert "gold-bloom.svg" not in s.get_page_json_ld("/")

    # The fallback only advertises commercial application data where it applies.
    interior_scripts = re.findall(
        r'<script type="application/ld\+json">(.*?)</script>',
        s.get_page_json_ld("/method"),
    )
    interior_graph = next(json.loads(script) for script in interior_scripts if "@graph" in script)
    assert "SoftwareApplication" not in {item["@type"] for item in interior_graph["@graph"]}


def test_render_index_does_not_duplicate_prerendered_entity_graph():
    prerendered = SHELL.replace(
        "</head>",
        '<script id="upsprint-entity-graph" type="application/ld+json">'
        '{"@context":"https://schema.org","@graph":[]}'
        "</script></head>",
    )
    rendered = s.render_index_html(prerendered, "/method")

    assert rendered.count('id="upsprint-entity-graph"') == 1
    assert '"@type": "HowTo"' not in rendered
    assert '"@type": "BreadcrumbList"' not in rendered


def test_review_ld_honesty():
    # Numeric ratings -> Review items + AggregateRating with a TRUE average.
    block = s.build_review_ld([
        {"name": "Ann", "content": "Great app", "rating": 5},
        {"name": "Bob", "content": "Pretty good", "rating": 4},
        {"name": "NoRate", "content": "Solid", "rating": None},
        {"name": "", "content": "skip: no name", "rating": 5},
        {"name": "NoBody", "content": "", "rating": 5},
    ])
    payload = json.loads(
        block.replace('<script type="application/ld+json">', "").replace("</script>", "")
    )
    assert payload["@id"] == s.SOFTWARE_ID
    assert len(payload["review"]) == 3  # Ann, Bob, NoRate (empty name/body dropped)
    assert payload["aggregateRating"]["ratingCount"] == "2"  # only Ann + Bob are rated
    assert payload["aggregateRating"]["ratingValue"] == "4.5"

    # No numeric ratings -> Review items but NO fabricated AggregateRating.
    block2 = s.build_review_ld([{"name": "Cy", "content": "Nice", "rating": None}])
    payload2 = json.loads(
        block2.replace('<script type="application/ld+json">', "").replace("</script>", "")
    )
    assert "aggregateRating" not in payload2 and len(payload2["review"]) == 1

    # Nothing usable -> empty string (no markup at all).
    assert s.build_review_ld([]) == ""
    assert s.build_review_ld([{"name": "", "content": ""}]) == ""


def test_sitemap_pillar_lastmod():
    sitemap = s.build_sitemap_xml()
    # Static pillar blog posts carry a real <lastmod>.
    for path, date in s._PILLAR_DATES.items():
        assert s._canonical(path) in sitemap
        assert f"<lastmod>{date}</lastmod>" in sitemap
    # Static marketing pages (e.g. the homepage) intentionally omit <lastmod>.
    home_block = sitemap.split("<loc>https://upsprint.io/</loc>")[1].split("</url>")[0]
    assert "<lastmod>" not in home_block


def test_sitemap_appends_extra_rows():
    # Dynamic blog posts are appended via extra_rows; default output is unchanged.
    base = s.build_sitemap_xml()
    extra = (
        "  <url>\n"
        "    <loc>https://upsprint.io/blog/a-new-post</loc>\n"
        "    <changefreq>monthly</changefreq>\n"
        "    <priority>0.7</priority>\n"
        "  </url>"
    )
    out = s.build_sitemap_xml(extra)
    assert "https://upsprint.io/blog/a-new-post" in out
    assert out.endswith("</urlset>\n")
    # All static pages still present.
    for path in s.PUBLIC_PAGES:
        assert s._canonical(path) in out
    # Empty extra_rows must not change the static-only output.
    assert s.build_sitemap_xml("") == base
    assert s.build_sitemap_xml("   ") == base


POST = {
    "slug": "the-afternoon-slump",
    "title": "Beat the Afternoon Slump",
    "excerpt": "A short, answer-first summary of how to beat the 3pm crash.",
    "thumbnail_url": "https://upsprint.io/img/slump.png",
    "author_name": "Pete Moulton",
    "published_at": "2026-06-18T12:00:00+00:00",
    "updated_at": "2026-06-18T12:00:00+00:00",
}


def test_render_post_head_and_canonical():
    out = s.render_post_html(SHELL, POST, "<p>Body paragraph one.</p>")
    head = out.split("</head>")[0]
    assert "Beat the Afternoon Slump | UpSprint.io" in head
    assert 'content="default"' not in head  # all default meta swapped
    assert '<link rel="canonical" href="https://upsprint.io/blog/the-afternoon-slump">' in head
    # OG image comes from the featured image.
    assert "https://upsprint.io/img/slump.png" in head


def test_render_post_injects_jsonld_and_body():
    out = s.render_post_html(SHELL, POST, "<p>Body paragraph one.</p>")
    # BlogPosting + Breadcrumb JSON-LD before </head>.
    head = out.split("</head>")[0]
    assert '"@type": "BlogPosting"' in head
    assert '"@type": "BreadcrumbList"' in head
    # Crawler-visible body replaces the empty root placeholder.
    assert '<div id="root"></div>' not in out
    assert "Body paragraph one." in out
    assert "<h1>Beat the Afternoon Slump</h1>" in out


def test_render_post_description_falls_back_to_body():
    no_excerpt = dict(POST)
    no_excerpt["excerpt"] = ""
    out = s.render_post_html(SHELL, no_excerpt, "<p>Fallback description text here.</p>")
    head = out.split("</head>")[0]
    assert "Fallback description text here." in head


def test_render_post_jsonld_escapes_script_breakout():
    # A title containing </script> must NOT be able to break out of the JSON-LD
    # <script> element (stored-XSS hardening).
    evil = dict(POST)
    evil["title"] = 'Pwned</script><script>alert(1)</script>'
    out = s.render_post_html(SHELL, evil, "<p>Body.</p>")
    assert "<script>alert(1)</script>" not in out
    # The raw closing tag is escaped to its \\u003c/script\\u003e form inside JSON-LD.
    assert "\\u003c/script\\u003e" in out


OG_SHELL = SHELL.replace(
    '<meta property="og:url" content="default">',
    '<meta property="og:url" content="default">'
    '<meta property="og:image" content="https://upsprint.io/og-image.png">'
    '<meta property="og:image:alt" content="default alt">'
    '<meta name="twitter:image" content="https://upsprint.io/og-image.png">'
    '<meta name="twitter:image:alt" content="default alt">',
)


def test_route_specific_og_images():
    # New marketing pages must ship their bespoke share cards, never the
    # generic site-wide og-image.png (task: social previews per route).
    for path, img in (
        ("/", "og-home.png?v=2026-12-04"),
        ("/science", "og-science.png"),
        ("/how-it-works", "og-how-it-works.png"),
    ):
        head = s.render_index_html(OG_SHELL, path).split("</head>")[0]
        assert f'property="og:image" content="https://upsprint.io/{img}"' in head
        assert f'name="twitter:image" content="https://upsprint.io/{img}"' in head
        assert "og-image.png" not in head
        # Alt text swapped to the page title, not the generic coworking line.
        assert 'content="default alt"' not in head


def test_default_og_image_for_unlisted_route():
    head = s.render_index_html(OG_SHELL, "/about").split("</head>")[0]
    assert 'property="og:image" content="https://upsprint.io/og-image.png"' in head


def test_home_snapshot_alt_and_single_image_tags():
    head = s.render_index_html(OG_SHELL, "/").split("</head>")[0]
    assert head.count('property="og:image"') == 1
    assert head.count('name="twitter:image"') == 1
    alt = "UpSprint.io homepage showing the focused work headline and shared Sprint Room preview."
    assert f'property="og:image:alt" content="{alt}"' in head
    assert f'name="twitter:image:alt" content="{alt}"' in head

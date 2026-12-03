"""
End-to-end tests for the key-protected blog publishing API + public read path.

Self-contained: drives the FastAPI app in-process via httpx.ASGITransport (no
lifespan, so the background loops/index creation don't run) against the local
dev Mongo. All requests share ONE module-scoped event loop so the global motor
client binds to a single loop (a per-request loop closes mid-suite). Run with
the dev harness so it never touches prod:

    env -u MONGO_URL BLOG_API_KEY=__test_blog_key__ \
        python -m pytest tests/test_blog_publishing.py -q

Cleanup: every post created here is tagged with _MARKER and removed via a direct
pymongo connection in the module teardown.
"""
import os

import httpx
import pytest
import pytest_asyncio
from pymongo import MongoClient

TEST_KEY = os.environ["BLOG_API_KEY"]

from server import app  # noqa: E402
from db import MONGO_URL, DB_NAME  # noqa: E402

_MARKER = "__e2e_blog_test__"

pytestmark = pytest.mark.asyncio(loop_scope="module")


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture(scope="module", autouse=True)
def _cleanup():
    yield
    mc = MongoClient(MONGO_URL)
    try:
        mc[DB_NAME].posts.delete_many({"tags": _MARKER})
    finally:
        mc.close()


async def _publish(client, **overrides):
    payload = {
        "title": "Beating the Afternoon Slump With Ultradian Breaks",
        "body": (
            "## Why the slump happens\n\n"
            "Your body runs on ~90-minute **ultradian** cycles.\n\n"
            "- Take a real break\n"
            "- Step away from the screen\n\n"
            "> Rest is part of the work.\n"
        ),
        "excerpt": "A short, answer-first take on the 3pm energy crash.",
        "tags": f"focus, energy, {_MARKER}",
        "featured_image_url": "https://upsprint.io/img/slump.png",
    }
    payload.update(overrides)
    return await client.post(
        "/api/external/posts",
        json=payload,
        headers={"Authorization": f"Bearer {TEST_KEY}"},
    )


async def test_publish_requires_key(client):
    r = await client.post("/api/external/posts", json={"title": "x", "body": "y"})
    assert r.status_code == 401
    r2 = await client.post(
        "/api/external/posts",
        json={"title": "x", "body": "y"},
        headers={"Authorization": "Bearer wrong"},
    )
    assert r2.status_code == 401


async def test_publish_returns_slug_and_public_url(client):
    r = await _publish(client)
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["id"]
    assert data["slug"]
    assert data["status"] == "published"
    assert data["public_url"] == f"https://upsprint.io/blog/{data['slug']}"


async def test_public_list_includes_published_post(client):
    r = await _publish(client, title="A Listed Ultradian Post")
    slug = r.json()["slug"]
    listing = await client.get("/api/posts?type=blog&limit=100")
    assert listing.status_code == 200
    slugs = [p.get("slug") for p in listing.json()["posts"]]
    assert slug in slugs


async def test_by_slug_renders_markdown_body_html(client):
    r = await _publish(client, title="A Rendered Ultradian Post")
    slug = r.json()["slug"]
    detail = await client.get(f"/api/posts/by-slug/{slug}")
    assert detail.status_code == 200, detail.text
    post = detail.json()
    assert post["published"] is True
    assert post["status"] == "published"
    html = post["body_html"]
    assert "<h2>Why the slump happens</h2>" in html
    assert "<strong>ultradian</strong>" in html
    assert "<ul>" in html and "<blockquote>" in html
    # html is disabled in the renderer: raw tags in source must be escaped.
    raw = await _publish(client, title="Raw HTML Safety Check", body="<script>alert(1)</script>\n")
    raw_slug = raw.json()["slug"]
    raw_detail = await client.get(f"/api/posts/by-slug/{raw_slug}")
    assert "<script>" not in raw_detail.json()["body_html"]


async def test_draft_status_excluded_from_public_read(client):
    r = await _publish(client, title="A Drafted Ultradian Post", status="draft")
    assert r.status_code == 201
    data = r.json()
    assert data["status"] == "draft"
    slug = data["slug"]
    # Public by-slug only returns published posts.
    assert (await client.get(f"/api/posts/by-slug/{slug}")).status_code == 404
    # Public list excludes it...
    public = (await client.get("/api/posts?type=blog&limit=100")).json()["posts"]
    assert slug not in [p.get("slug") for p in public]
    # ...but a keyed list includes drafts so the publisher can confirm.
    keyed = (
        await client.get(
            "/api/posts?type=blog&limit=100",
            headers={"Authorization": f"Bearer {TEST_KEY}"},
        )
    ).json()["posts"]
    assert slug in [p.get("slug") for p in keyed]


async def test_sitemap_includes_published_post(client):
    r = await _publish(client, title="A Sitemapped Ultradian Post")
    slug = r.json()["slug"]
    sm = await client.get("/sitemap.xml")
    assert sm.status_code == 200
    assert f"https://upsprint.io/blog/{slug}" in sm.text


async def test_empty_body_rejected(client):
    r = await _publish(client, title="An Empty Ultradian Post", body="   ")
    assert r.status_code == 400, r.text


async def test_slug_never_shadows_static_pillar(client):
    # The static pillar "Body Doubling for Focus" already owns
    # /blog/body-doubling-for-focus. A dynamic post that slugifies to the same
    # base must be suffixed, never returned as the reserved static slug.
    from routes.posts import RESERVED_BLOG_SLUGS

    assert "body-doubling-for-focus" in RESERVED_BLOG_SLUGS
    r = await _publish(client, title="Body Doubling for Focus")
    assert r.status_code == 201, r.text
    slug = r.json()["slug"]
    assert slug not in RESERVED_BLOG_SLUGS
    assert slug.startswith("body-doubling-for-focus-")

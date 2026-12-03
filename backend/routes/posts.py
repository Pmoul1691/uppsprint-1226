"""
Media/Blog Posts API endpoints
CRUD operations for blog posts and podcast RSS feed parsing
"""
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel
from typing import Optional, List, Union
from datetime import datetime, timezone
import uuid
import os
import re
import time
import asyncio
import logging
from io import BytesIO
import feedparser
import httpx
from markdown_it import MarkdownIt

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/posts", tags=["posts"])

# DB connection (shared single client/pool, see backend/db.py)
from db import db

# Canonical production origin used to build the public URL returned by the
# publishing API (the post is reachable at SITE/blog/<slug>).
SITE = "https://upsprint.io"

# Static pillar blog slugs (served by the SSG island / static article components)
# are reserved so a dynamically-published post can never slugify onto one of them
# and shadow the static page. Derived from seo_meta.PUBLIC_PAGES to stay in
# lockstep with the static /blog/* routes.
try:
    from seo_meta import PUBLIC_PAGES as _PUBLIC_PAGES
    RESERVED_BLOG_SLUGS = {
        k[len("/blog/"):] for k in _PUBLIC_PAGES if k.startswith("/blog/")
    }
except Exception:  # pragma: no cover - defensive: never block publishing on this
    RESERVED_BLOG_SLUGS = set()

# Markdown -> HTML for blog bodies. CommonMark preset has raw-HTML rendering
# DISABLED, so author markdown cannot inject <script>/<iframe> etc., bodies are
# written only by the trusted admin/API-key holder, but we keep html off anyway.
_MD = MarkdownIt("commonmark", {"html": False})


def render_markdown(text: str) -> str:
    """Render a markdown body to safe HTML (raw HTML escaped)."""
    return _MD.render(text or "")


# A prose line whose visible content is just a short lead-in ("Read the full
# piece here:") plus a bare URL. These read as raw URLs in the article body,
# brand rule: pull them out and render a designed SOURCE citation block at the
# article footer instead.
_SOURCE_LINE_RE = re.compile(r"^(?P<lead>[^\n]*?)(?P<url>https?://[^\s<>()\"\]]+)\s*$")


def extract_sources(text: str):
    """Split raw-URL citation lines out of a markdown body.

    Returns (clean_markdown, sources) where sources is a list of
    {url, label, domain}. Only lines that are a bare URL, or a short lead-in
    phrase ending in ':'/'-' followed by a URL, are treated as citations,
    markdown links, list items, headings and quotes are left untouched.
    """
    from urllib.parse import urlparse

    sources, kept = [], []
    for line in (text or "").split("\n"):
        stripped = line.strip()
        m = _SOURCE_LINE_RE.match(stripped)
        if m and "](" not in stripped and not stripped.startswith(("#", ">", "-", "*", "+", "|", "!")):
            lead = m.group("lead").strip()
            if not lead or (len(lead) <= 60 and lead.endswith((":", "-", "\u2013", "\u2014"))):
                url = m.group("url").rstrip(".,);")
                try:
                    domain = (urlparse(url).netloc or "").replace("www.", "", 1)
                except Exception:
                    domain = ""
                if domain:
                    sources.append({
                        "url": url,
                        "label": lead.rstrip(":-\u2013\u2014 ").strip() or "Read the full piece",
                        "domain": domain,
                    })
                    continue
        kept.append(line)
    clean = re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip("\n")
    return clean, sources


def sources_footer_html(sources) -> str:
    """Escaped HTML source-citation block appended to crawler-rendered bodies."""
    import html as _html

    if not sources:
        return ""
    items = "".join(
        '<p class="blog-source-item">SOURCE · {domain} · <a href="{url}" rel="noopener nofollow">{url}</a></p>'.format(
            domain=_html.escape(s["domain"]), url=_html.escape(s["url"], quote=True)
        )
        for s in sources
    )
    return f'<section class="blog-sources">{items}</section>'


def slugify(text: str) -> str:
    s = (text or "").lower().strip()
    s = re.sub(r"[^\w\s-]", "", s)
    s = re.sub(r"[\s_]+", "-", s)
    s = re.sub(r"-+", "-", s)
    return s.strip("-")[:120] or "post"


async def unique_slug(base: str) -> str:
    """Return `base`, suffixing -1, -2, ... until it is unused in db.posts AND
    not a reserved static pillar slug (so a dynamic post never shadows a static
    /blog/* page)."""
    base = base or "post"
    slug = base
    n = 1
    while slug in RESERVED_BLOG_SLUGS or await db.posts.find_one({"slug": slug}, {"_id": 1}):
        slug = f"{base}-{n}"
        n += 1
    return slug


def _normalize_tag(t: str) -> str:
    """Brand convention: lowercase hyphenated tags ("DeepWork" -> "deep-work")."""
    t = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "-", str(t).strip())
    return re.sub(r"[\s_]+", "-", t).lower().strip("-")


def _normalize_tags(tags) -> List[str]:
    """Accept a list of tags OR a comma-separated string; return a clean list of
    lowercase-hyphenated tags, capped at four per post (brand metadata rule)."""
    if tags is None:
        return []
    raw = tags.split(",") if isinstance(tags, str) else tags
    out = []
    for t in raw:
        norm = _normalize_tag(t)
        if norm and norm not in out:
            out.append(norm)
    return out[:4]


def _blog_api_key() -> str:
    """The publishing API key. Primary name BLOG_API_KEY; EXTERNAL_PUBLISH_TOKEN
    kept as a backward-compatible fallback."""
    return (os.environ.get("BLOG_API_KEY") or os.environ.get("EXTERNAL_PUBLISH_TOKEN") or "").strip()


def request_has_blog_key(request: Request) -> bool:
    key = _blog_api_key()
    if not key:
        return False
    auth = request.headers.get("authorization", "")
    return auth.startswith("Bearer ") and auth[7:].strip() == key


async def build_post_doc(post: "PostCreate", author_name: str, author_id: str) -> dict:
    """Build a db.posts document from a PostCreate payload, reconciling the
    full-article contract (body/status/featured_image_url) with the legacy CMS
    contract (content/published/thumbnail_url). Generates a unique slug. Does NOT
    insert, the caller does, so it can shape its own response."""
    title = (post.title or "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="title is required")

    # status is authoritative when provided; otherwise derive from `published`.
    if post.status:
        status = post.status.strip().lower()
        if status not in ("draft", "published"):
            raise HTTPException(status_code=400, detail="status must be 'draft' or 'published'")
    elif post.published is not None:
        status = "published" if post.published else "draft"
    else:
        status = "published"
    published = status == "published"

    content = post.body if post.body is not None else (post.content or "")
    post_type = post.type or "blog"
    if post_type == "blog" and not content.strip():
        raise HTTPException(status_code=400, detail="body is required for a blog post")
    thumb = post.featured_image_url if post.featured_image_url is not None else (post.thumbnail_url or "")
    now = datetime.now(timezone.utc).isoformat()
    slug = await unique_slug(slugify(title))

    return {
        "post_id": str(uuid.uuid4())[:8],
        "slug": slug,
        "title": title,
        "excerpt": (post.excerpt or "").strip(),
        "content": content,
        "type": post.type or "blog",
        "embed_url": post.embed_url or "",
        "embed_type": post.embed_type or "",
        "thumbnail_url": thumb,
        "tags": _normalize_tags(post.tags),
        "source_name": post.source_name or "",
        "status": status,
        "published": published,
        "author_id": author_id,
        "author_name": author_name,
        "published_at": post.published_at or now,
        "created_at": now,
        "updated_at": now,
    }

PODCAST_RSS_FEEDS = [
    "https://api.riverside.fm/hosting/jmqEdPom.rss",
]

SUBSTACK_FEED_URL = "https://peterrmoulton.substack.com/feed"

PODCAST_SUBSCRIBE_LINKS = {
    "substack": "https://peterrmoulton.substack.com/podcast",
    "rss": "https://api.riverside.fm/hosting/jmqEdPom.rss",
}


# ---- In-process RSS cache --------------------------------------------------
# The feed endpoints below are read by the /media page. Without caching, every
# visitor triggers a live 15s-timeout fetch to Substack/Riverside, under a
# traffic spike that ties up the event loop and can hit upstream rate limits.
# We cache successful payloads for _RSS_TTL seconds, collapse concurrent misses
# behind a per-key lock (no stampede), and serve the last good payload if a
# refresh fails (stale-on-error).
_RSS_TTL = 600  # seconds (10 minutes)
_rss_cache: dict = {}   # key -> {"data": <payload>, "ts": <monotonic seconds>}
_rss_locks: dict = {}   # key -> asyncio.Lock


def _rss_lock(key: str) -> asyncio.Lock:
    lock = _rss_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _rss_locks[key] = lock
    return lock


async def _cached_rss(key: str, builder):
    """Return a cached payload if fresh; otherwise rebuild it under a per-key
    lock. On rebuild failure, serve the last good payload (stale-on-error) and
    only propagate the error when there is nothing cached to fall back to."""
    entry = _rss_cache.get(key)
    if entry is not None and (time.monotonic() - entry["ts"]) < _RSS_TTL:
        return entry["data"]

    async with _rss_lock(key):
        # Another request may have refreshed while we waited for the lock.
        entry = _rss_cache.get(key)
        if entry is not None and (time.monotonic() - entry["ts"]) < _RSS_TTL:
            return entry["data"]
        try:
            data = await builder()
            _rss_cache[key] = {"data": data, "ts": time.monotonic()}
            return data
        except Exception as e:
            if entry is not None:
                logger.warning(
                    f"RSS refresh for '{key}' failed ({e}); serving stale cache"
                )
                return entry["data"]
            raise


class PostCreate(BaseModel):
    title: str
    excerpt: str = ""
    content: str = ""
    type: str = "blog"  # blog, media, podcast, video
    embed_url: str = ""
    embed_type: str = ""  # youtube, spotify, podcast, article
    thumbnail_url: str = ""
    tags: Union[List[str], str] = []  # list OR comma-separated string
    source_name: str = ""
    published: Optional[bool] = None  # None => derive from `status` (default published)
    # Full-article publishing contract (unified /blog + headless API). These are
    # reconciled with the legacy CMS fields above in build_post_doc().
    body: Optional[str] = None              # markdown body (alias for content)
    status: Optional[str] = None           # "draft" | "published" (authoritative)
    featured_image_url: Optional[str] = None  # alias for thumbnail_url
    author: Optional[str] = None           # author display name
    published_at: Optional[str] = None     # ISO timestamp override


class PostUpdate(BaseModel):
    title: Optional[str] = None
    excerpt: Optional[str] = None
    content: Optional[str] = None
    type: Optional[str] = None
    embed_url: Optional[str] = None
    embed_type: Optional[str] = None
    thumbnail_url: Optional[str] = None
    tags: Optional[List[str]] = None
    source_name: Optional[str] = None
    published: Optional[bool] = None


# ---- Podcast RSS Endpoints ----

def _parse_episode(entry, fallback_image):
    """Parse a single RSS entry into an episode dict."""
    ep = {
        "guid": entry.get("id", ""),
        "title": entry.get("title", ""),
        "description": entry.get("summary", ""),
        "published": entry.get("published", ""),
        "duration": "",
        "season": entry.get("itunes_season", ""),
        "episode_number": entry.get("itunes_episode", ""),
        "episode_type": entry.get("itunes_episodetype", "full"),
        "link": entry.get("link", ""),
        "image": "",
        "audio_url": "",
        "audio_type": "",
    }

    # Duration, may be seconds (int/str) or HH:MM:SS
    raw_dur = entry.get("itunes_duration", "")
    if raw_dur:
        raw_dur = str(raw_dur)
        if ":" in raw_dur:
            ep["duration"] = raw_dur
        else:
            try:
                total = int(raw_dur)
                h, m, s = total // 3600, (total % 3600) // 60, total % 60
                ep["duration"] = f"{h:02}:{m:02}:{s:02}" if h else f"{m:02}:{s:02}"
            except ValueError:
                ep["duration"] = raw_dur

    # Episode image
    ep_img = entry.get("itunes_image", {})
    if isinstance(ep_img, dict) and ep_img.get("href"):
        ep["image"] = ep_img["href"]
    if not ep["image"]:
        ep["image"] = fallback_image

    # Audio enclosure
    for link in entry.get("links", []):
        if link.get("type", "").startswith("audio/"):
            ep["audio_url"] = link.get("href", "")
            ep["audio_type"] = link.get("type", "")
            break
    if not ep["audio_url"]:
        for enc in entry.get("enclosures", []):
            ep["audio_url"] = enc.get("href", enc.get("url", ""))
            ep["audio_type"] = enc.get("type", "")
            break

    return ep


@router.get("/podcast/episodes")
async def get_podcast_episodes():
    """Fetch and parse podcast episodes from multiple RSS feeds, deduplicated.
    Cached in-process so a traffic spike doesn't hammer the upstream feeds."""
    try:
        return await _cached_rss("podcast_episodes", _build_podcast_episodes)
    except Exception as e:
        logger.error(f"Failed to fetch podcast episodes: {e}")
        raise HTTPException(status_code=502, detail="Could not fetch podcast feed")


async def _build_podcast_episodes():
    podcast_info = {
        "title": "The Ultradian Podcast",
        "description": "",
        "author": "Peter Moulton",
        "image": "",
        "link": "",
        "categories": [],
        "subscribe_links": PODCAST_SUBSCRIBE_LINKS,
    }

    all_episodes = {}  # guid -> episode (dedup)

    async with httpx.AsyncClient(timeout=15) as http_client:
        for feed_url in PODCAST_RSS_FEEDS:
            try:
                resp = await http_client.get(feed_url)
                resp.raise_for_status()
            except Exception as e:
                logger.warning(f"Failed to fetch RSS feed {feed_url}: {e}")
                continue

            feed = feedparser.parse(BytesIO(resp.text.encode("utf-8")))
            channel = feed.feed

            # Use first successful feed for podcast-level info
            if not podcast_info["description"]:
                podcast_info["description"] = channel.get("summary", "")
                podcast_info["author"] = channel.get("author", podcast_info["author"])
                podcast_info["link"] = channel.get("link", "")

            # Channel image (prefer highest quality)
            itunes_img = channel.get("itunes_image", {})
            if isinstance(itunes_img, dict) and itunes_img.get("href"):
                podcast_info["image"] = itunes_img["href"]
            elif hasattr(channel, "image") and hasattr(channel.image, "href"):
                if not podcast_info["image"]:
                    podcast_info["image"] = channel.image.href

            # Categories (deduplicated)
            seen_cats = set(podcast_info["categories"])
            for t in channel.get("tags", []):
                term = t.get("term", "")
                if term and term not in seen_cats:
                    podcast_info["categories"].append(term)
                    seen_cats.add(term)

            # Episodes
            for entry in feed.entries:
                ep = _parse_episode(entry, podcast_info["image"])
                guid = ep["guid"]
                if guid and guid in all_episodes:
                    # Keep version with longer audio or more metadata
                    existing = all_episodes[guid]
                    if not existing["audio_url"] and ep["audio_url"]:
                        all_episodes[guid] = ep
                    if not existing["link"] and ep["link"]:
                        existing["link"] = ep["link"]
                else:
                    all_episodes[guid or f"_no_guid_{len(all_episodes)}"] = ep

    # Nothing fetched (all feeds failed). Raise so the cache serves the last
    # good payload (stale-on-error) instead of caching an empty list for the TTL.
    if not all_episodes:
        raise RuntimeError("no podcast episodes fetched from any RSS feed")

    # Sort by published date descending
    from email.utils import parsedate_to_datetime
    def _parse_pub_date(ep):
        try:
            return parsedate_to_datetime(ep.get("published", ""))
        except Exception:
            return datetime(2000, 1, 1, tzinfo=timezone.utc)

    episodes = sorted(
        all_episodes.values(),
        key=_parse_pub_date,
        reverse=True,
    )

    return {"podcast": podcast_info, "episodes": episodes}


@router.get("/substack/articles")
async def get_substack_articles():
    """Fetch written articles from the Substack RSS feed (excludes podcast
    episodes). Cached in-process with stale-on-error fallback."""
    try:
        return await _cached_rss("substack_articles", _build_substack_articles)
    except Exception as e:
        logger.error(f"Failed to fetch Substack feed: {e}")
        raise HTTPException(status_code=502, detail="Could not fetch Substack feed")


async def _build_substack_articles():
    async with httpx.AsyncClient(timeout=15) as http_client:
        resp = await http_client.get(SUBSTACK_FEED_URL)
        resp.raise_for_status()

    feed = feedparser.parse(BytesIO(resp.text.encode("utf-8")))

    articles = []
    for entry in feed.entries:
        # Skip podcast episodes (audio enclosures)
        is_audio = False
        image_url = ""
        for link in entry.get("links", []):
            if link.get("type", "").startswith("audio/"):
                is_audio = True
                break
            if link.get("type", "").startswith("image/"):
                image_url = link.get("href", "")
        if is_audio:
            continue

        # Also check enclosures
        for enc in entry.get("enclosures", []):
            enc_type = enc.get("type", "")
            if enc_type.startswith("audio/"):
                is_audio = True
                break
            if enc_type.startswith("image/") and not image_url:
                image_url = enc.get("href", enc.get("url", ""))
        if is_audio:
            continue

        # Extract first paragraph as excerpt from description
        import html as html_mod
        desc = entry.get("summary", entry.get("description", ""))
        excerpt = desc.replace("<p>", "").replace("</p>", "").strip() if desc else ""
        excerpt = html_mod.unescape(excerpt)

        title = html_mod.unescape(entry.get("title", ""))

        articles.append({
            "title": title,
            "excerpt": excerpt,
            "link": entry.get("link", ""),
            "published": entry.get("published", ""),
            "author": entry.get("author", "Peter Moulton"),
            "image": image_url,
        })

    # Sort newest first
    from email.utils import parsedate_to_datetime
    def _sort_key(a):
        try:
            return parsedate_to_datetime(a.get("published", ""))
        except Exception:
            return datetime(2000, 1, 1, tzinfo=timezone.utc)

    articles.sort(key=_sort_key, reverse=True)

    return {
        "articles": articles,
        "substack_url": "https://peterrmoulton.substack.com",
    }


@router.post("/substack/sync")
async def sync_substack_to_blog():
    """Sync Substack articles to the blog posts collection. Idempotent on URL."""
    import html as html_mod
    from email.utils import parsedate_to_datetime
    
    try:
        async with httpx.AsyncClient(timeout=15) as http_client:
            resp = await http_client.get(SUBSTACK_FEED_URL)
            resp.raise_for_status()
    except Exception as e:
        logger.error(f"Substack sync failed to fetch feed: {e}")
        raise HTTPException(status_code=502, detail="Could not fetch Substack feed")

    feed = feedparser.parse(BytesIO(resp.text.encode("utf-8")))
    created = 0
    skipped = 0

    for entry in feed.entries:
        is_audio = False
        image_url = ""
        for link in entry.get("links", []):
            if link.get("type", "").startswith("audio/"):
                is_audio = True
                break
            if link.get("type", "").startswith("image/"):
                image_url = link.get("href", "")
        if is_audio:
            continue
        for enc in entry.get("enclosures", []):
            if enc.get("type", "").startswith("audio/"):
                is_audio = True
                break
            if enc.get("type", "").startswith("image/") and not image_url:
                image_url = enc.get("href", enc.get("url", ""))
        if is_audio:
            continue

        source_url = entry.get("link", "")
        if not source_url:
            continue

        existing = await db.posts.find_one({"embed_url": source_url})
        if existing:
            skipped += 1
            continue

        title = html_mod.unescape(entry.get("title", ""))
        desc = entry.get("summary", entry.get("description", ""))
        excerpt = desc.replace("<p>", "").replace("</p>", "").strip() if desc else ""
        excerpt = html_mod.unescape(excerpt)
        if len(excerpt) > 500:
            excerpt = excerpt[:497] + "..."

        slug = title.lower().strip()
        import re
        slug = re.sub(r'[^\w\s-]', '', slug)
        slug = re.sub(r'[\s_]+', '-', slug)
        slug = re.sub(r'-+', '-', slug).strip('-')[:120]

        base_slug = slug
        counter = 1
        while await db.posts.find_one({"slug": slug}):
            slug = f"{base_slug}-{counter}"
            counter += 1

        try:
            pub_date = parsedate_to_datetime(entry.get("published", "")).isoformat()
        except Exception:
            pub_date = datetime.now(timezone.utc).isoformat()

        post_doc = {
            "post_id": str(uuid.uuid4())[:8],
            "slug": slug,
            "title": title,
            "excerpt": excerpt,
            "content": "",
            "type": "article",
            "embed_url": source_url,
            "embed_type": "article",
            "thumbnail_url": image_url,
            "tags": ["substack"],
            "source_name": "Substack",
            "published": True,
            "author_id": "substack_sync",
            "author_name": entry.get("author", "Peter Moulton"),
            "published_at": pub_date,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        await db.posts.insert_one(post_doc)
        created += 1

    return {"synced": created, "skipped_existing": skipped, "total_feed_entries": len(feed.entries)}



# ---- CMS Blog Post Endpoints ----

@router.get("")
async def list_posts(request: Request, type: str = None, tag: str = None, limit: int = 50, skip: int = 0):
    """List posts. Public by default (published only); a valid BLOG_API_KEY
    bearer token includes drafts so the publisher can confirm what is live."""
    query = {} if request_has_blog_key(request) else {"published": True}
    if type:
        query["type"] = type
    if tag:
        query["tags"] = tag

    cursor = db.posts.find(query, {"_id": 0}).sort("published_at", -1).skip(skip).limit(limit)
    posts = await cursor.to_list(length=limit)
    total = await db.posts.count_documents(query)
    return {"posts": posts, "total": total}


@router.get("/single/{post_id}")
async def get_post(post_id: str):
    """Get a single post by ID (public)."""
    post = await db.posts.find_one({"post_id": post_id, "published": True}, {"_id": 0})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    return post


@router.get("/by-slug/{slug}")
async def get_post_by_slug(slug: str):
    """Get a single published post by slug (public), with the markdown body
    rendered to HTML (body_html) for the unified-blog article page."""
    post = await db.posts.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    clean_md, sources = extract_sources(post.get("content", ""))
    post["body_html"] = render_markdown(clean_md)
    post["sources"] = sources
    if post.get("tags"):
        post["tags"] = _normalize_tags(post["tags"])
    return post


@router.get("/admin/all")
async def list_all_posts(request: Request):
    """List all posts including drafts (admin only)."""
    from server import get_user_from_request
    user = await get_user_from_request(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    cursor = db.posts.find({}, {"_id": 0}).sort("published_at", -1)
    posts = await cursor.to_list(length=200)
    return {"posts": posts}


@router.post("")
async def create_post(post: PostCreate, request: Request, background_tasks: BackgroundTasks):
    """Create a post. Authenticates EITHER with a BLOG_API_KEY bearer token
    (programmatic / unified-blog publishing) OR an admin session (CMS). Both
    share build_post_doc so slug, status/published sync, and field aliasing are
    identical. Key auth returns 201 {id, slug, public_url, status}; admin auth
    returns the full document (unchanged CMS behavior)."""
    if request_has_blog_key(request):
        author_name = (post.author or "Pete Moulton").strip() or "Pete Moulton"
        author_id = "blog_api"
        key_auth = True
    else:
        from server import get_user_from_request
        user = await get_user_from_request(request)
        if not user.get("is_admin"):
            raise HTTPException(status_code=403, detail="Admin access required")
        author_name = (post.author or "").strip() or user.get("name") or "UpSprint.io Team"
        author_id = user["user_id"]
        key_auth = False

    post_doc = await build_post_doc(post, author_name, author_id)
    await db.posts.insert_one(post_doc)
    post_doc.pop("_id", None)

    # On publish, ping IndexNow (Bing/Yandex) for the new post URL and the blog
    # index that now lists it. Best-effort, production-only, non-blocking.
    if post_doc.get("published") and post_doc.get("slug"):
        from services.indexnow import notify_urls
        background_tasks.add_task(
            notify_urls, [f"/blog/{post_doc['slug']}", "/blog"]
        )

    if key_auth:
        from starlette.responses import JSONResponse
        return JSONResponse(
            status_code=201,
            content={
                "id": post_doc["post_id"],
                "slug": post_doc["slug"],
                "public_url": f"{SITE}/blog/{post_doc['slug']}",
                "status": post_doc["status"],
            },
            # Attach the IndexNow ping explicitly: this is the primary programmatic
            # (BLOG_API_KEY) publishing path, and returning a raw Response means we
            # cannot rely on FastAPI auto-attaching the request's BackgroundTasks.
            background=background_tasks,
        )
    return post_doc


@router.put("/{post_id}")
async def update_post(post_id: str, post: PostUpdate, request: Request, background_tasks: BackgroundTasks):
    """Update a post (admin only)."""
    from server import get_user_from_request
    user = await get_user_from_request(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    update_data = {k: v for k, v in post.dict().items() if v is not None}
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()

    result = await db.posts.update_one(
        {"post_id": post_id},
        {"$set": update_data}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Post not found")

    updated = await db.posts.find_one({"post_id": post_id}, {"_id": 0})

    # If the post is published after this update (newly published or edited while
    # live), ping IndexNow so the change is picked up promptly. Best-effort,
    # production-only, non-blocking.
    if updated and updated.get("published") and updated.get("slug"):
        from services.indexnow import notify_urls
        background_tasks.add_task(
            notify_urls, [f"/blog/{updated['slug']}", "/blog"]
        )

    return updated


@router.delete("/{post_id}")
async def delete_post(post_id: str, request: Request):
    """Delete a post (admin only)."""
    from server import get_user_from_request
    user = await get_user_from_request(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    result = await db.posts.delete_one({"post_id": post_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Post not found")
    return {"success": True}



@router.get("/sitemap.xml")
async def dynamic_sitemap():
    """Generate dynamic sitemap including all published blog post slugs."""
    from starlette.responses import Response

    base = "https://upsprint.io"

    static_pages = [
        {"loc": "/", "freq": "weekly", "priority": "1.0"},
        {"loc": "/media", "freq": "daily", "priority": "0.9"},
        {"loc": "/auth", "freq": "monthly", "priority": "0.7"},
        {"loc": "/collaborative-accountability", "freq": "monthly", "priority": "0.9"},
        {"loc": "/ultradian-rhythm-productivity", "freq": "monthly", "priority": "0.9"},
        {"loc": "/team-accountability-software", "freq": "monthly", "priority": "0.9"},
        {"loc": "/why-ultradia", "freq": "monthly", "priority": "0.8"},
        {"loc": "/features", "freq": "monthly", "priority": "0.9"},
        {"loc": "/faq", "freq": "monthly", "priority": "0.7"},
        {"loc": "/about", "freq": "monthly", "priority": "0.8"},
        {"loc": "/community", "freq": "monthly", "priority": "0.8"},
        {"loc": "/privacy", "freq": "yearly", "priority": "0.3"},
        {"loc": "/terms", "freq": "yearly", "priority": "0.3"},
    ]

    urls = ""
    for p in static_pages:
        urls += f"""  <url>
    <loc>{base}{p["loc"]}</loc>
    <changefreq>{p["freq"]}</changefreq>
    <priority>{p["priority"]}</priority>
  </url>\n"""

    # Add all published blog posts with slugs (live at /blog/<slug>).
    posts = await db.posts.find(
        {"published": True, "type": "blog", "slug": {"$exists": True, "$ne": ""}},
        {"_id": 0, "slug": 1, "updated_at": 1, "published_at": 1}
    ).to_list(length=500)

    for post in posts:
        lastmod = post.get("updated_at") or post.get("published_at") or ""
        lastmod_tag = f"\n    <lastmod>{lastmod[:10]}</lastmod>" if lastmod else ""
        urls += f"""  <url>
    <loc>{base}/blog/{post["slug"]}</loc>{lastmod_tag}
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>\n"""

    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
{urls}</urlset>"""

    return Response(content=xml, media_type="application/xml")

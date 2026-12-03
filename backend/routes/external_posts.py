"""
External Blog Post API, headless endpoint for programmatic publishing.

Authenticates with BLOG_API_KEY (Authorization: Bearer <key>). Falls back to the
legacy EXTERNAL_PUBLISH_TOKEN name. Shares PostCreate + build_post_doc with
routes/posts.py so the stored document, slug uniqueness, and status/published
sync are identical to the dual-auth /api/posts endpoint. This /api/external/posts
alias is kept for back-compat; new clients can use either path.
"""
from fastapi import APIRouter, HTTPException, Request
from starlette.responses import JSONResponse
import logging

from db import db
from routes.posts import (
    PostCreate,
    build_post_doc,
    request_has_blog_key,
    SITE,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/external", tags=["external"])


def verify_key(request: Request):
    if not request_has_blog_key(request):
        raise HTTPException(status_code=401, detail="Missing or invalid API key")


@router.post("/posts", status_code=201)
async def create_external_post(post: PostCreate, request: Request):
    """Publish a full article. Body: title, body (markdown), excerpt, tags
    (list or comma string), featured_image_url?, status?(draft|published, default
    published), published_at?, author?(default "Pete Moulton"). Returns 201
    {id, slug, public_url}."""
    verify_key(request)

    author_name = (post.author or "Pete Moulton").strip() or "Pete Moulton"
    post_doc = await build_post_doc(post, author_name, "blog_api")
    await db.posts.insert_one(post_doc)
    post_doc.pop("_id", None)

    logger.info(f"Blog post published via API: {post_doc['post_id']} - {post_doc['title']}")
    return JSONResponse(
        status_code=201,
        content={
            "id": post_doc["post_id"],
            "slug": post_doc["slug"],
            "public_url": f"{SITE}/blog/{post_doc['slug']}",
            "status": post_doc["status"],
        },
    )


@router.get("/posts")
async def list_external_posts(request: Request, limit: int = 25):
    """Return recent blog posts (including drafts) so the publisher can confirm
    what is live. Requires the API key."""
    verify_key(request)
    cursor = db.posts.find({"type": "blog"}, {"_id": 0}).sort("published_at", -1).limit(limit)
    posts = await cursor.to_list(length=limit)
    return {"posts": posts, "total": len(posts)}

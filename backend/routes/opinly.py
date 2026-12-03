import asyncio
import json
import logging
import os
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query


logger = logging.getLogger("opinly")
router = APIRouter(prefix="/api/opinly/v1/content", tags=["opinly"])
_BRIDGE = Path(__file__).resolve().parent.parent / "opinly_sdk_bridge.mjs"


async def _call_opinly(operation: str, payload: dict):
    if not os.environ.get("OPINLY"):
        raise HTTPException(status_code=503, detail="Blog provider is not configured")

    process = await asyncio.create_subprocess_exec(
        "node",
        str(_BRIDGE),
        operation,
        json.dumps(payload),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=os.environ.copy(),
    )
    try:
        stdout, _stderr = await asyncio.wait_for(process.communicate(), timeout=15)
    except asyncio.TimeoutError:
        process.kill()
        await process.communicate()
        logger.warning("Opinly SDK bridge timed out")
        raise HTTPException(status_code=504, detail="Blog provider timed out")

    if process.returncode != 0:
        logger.warning("Opinly SDK bridge failed with status %s", process.returncode)
        raise HTTPException(status_code=502, detail="Blog provider request failed")

    try:
        return json.loads(stdout)
    except json.JSONDecodeError:
        logger.warning("Opinly SDK bridge returned invalid JSON")
        raise HTTPException(status_code=502, detail="Blog provider returned an invalid response")


@router.get("/posts")
async def list_opinly_posts(
    limit: int = Query(default=12, ge=1, le=100),
    cursor: Optional[str] = None,
    category: Optional[str] = None,
    author: Optional[str] = None,
    tag: Optional[str] = None,
    sort: Optional[str] = Query(default=None, pattern="^(newest|oldest)$"),
):
    payload = {
        key: value
        for key, value in {
            "limit": limit,
            "cursor": cursor,
            "category": category,
            "author": author,
            "tag": tag,
            "sort": sort,
        }.items()
        if value is not None
    }
    return await _call_opinly("posts", payload)


@router.get("/post")
async def get_opinly_post(slug: str = Query(min_length=1, max_length=240)):
    post = await _call_opinly("post", {"slug": slug})
    if post is None:
        raise HTTPException(status_code=404, detail="Article not found")
    return post
"""IndexNow: push URL changes to Bing and Yandex immediately on publish/update.

Usage:
    from services.indexnow import notify_urls, notify_path

    # notify one path (fire-and-forget, never raises)
    await notify_path("/blog/new-article")

    # notify multiple URLs at once
    await notify_urls(["/focusmate-alternative", "/for-real-estate-agents"])

The key verification file must be reachable at:
    https://upsprint.io/6aae4f658f28461e8ad8b61130b19a6a.txt
In development, CRA serves frontend/public/ at root so the file is reachable
automatically. In production, FastAPI StaticFiles serves frontend/build/ which
includes the copied public/ directory.
"""
import logging
import os

import httpx

logger = logging.getLogger(__name__)

SITE_URL = "https://upsprint.io"
INDEXNOW_KEY = "6aae4f658f28461e8ad8b61130b19a6a"
INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow"
KEY_LOCATION = f"{SITE_URL}/{INDEXNOW_KEY}.txt"


def _is_production() -> bool:
    """IndexNow only fires in production (the key file is only reachable at the
    real upsprint.io origin, and pinging from dev/preview would be noise or get
    rejected). Two independent signals, either of which means production:
      - REPLIT_DEPLOYMENT env var (set in the deployed VM), or
      - the built CRA frontend (frontend/build) exists, it is created only in
        the deployed image, never in dev.
    Fails safe to dev (no-op) when neither is present."""
    if os.environ.get("REPLIT_DEPLOYMENT"):
        return True
    build_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "build")
    )
    return os.path.isdir(build_dir)


async def notify_urls(paths: list[str]) -> None:
    """Submit a list of site paths to IndexNow. Best-effort: never raises, and
    is a no-op outside production.

    paths should be URL paths starting with '/', e.g. ["/blog/my-post"].
    Deduplicates and caps at 10,000 URLs per IndexNow spec.
    """
    if not paths:
        return
    if not _is_production():
        logger.debug("IndexNow: skipped (non-production environment)")
        return
    urls = list(dict.fromkeys(f"{SITE_URL}{p}" for p in paths))[:10_000]
    payload = {
        "host": "upsprint.io",
        "key": INDEXNOW_KEY,
        "keyLocation": KEY_LOCATION,
        "urlList": urls,
    }
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(INDEXNOW_ENDPOINT, json=payload)
            if resp.status_code in (200, 202):
                logger.info("IndexNow: submitted %d URL(s), status %s", len(urls), resp.status_code)
            else:
                logger.warning("IndexNow: unexpected status %s for %d URL(s)", resp.status_code, len(urls))
    except Exception as exc:
        logger.warning("IndexNow: submission failed (non-fatal): %s", exc)


async def notify_path(path: str) -> None:
    """Submit a single path to IndexNow. Convenience wrapper."""
    await notify_urls([path])

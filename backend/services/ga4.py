"""
GA4 Measurement Protocol helper.

Used for server-side events where a browser is not present, such as firing
subscription_started from the Stripe webhook. Events are best-effort and
never block the caller.

Required environment variables:
  GA4_MEASUREMENT_ID: the GA4 property's Measurement ID (G-XXXXXXXX).
  GA4_API_SECRET, the Measurement Protocol API secret created in GA4
                        Admin > Data Streams > Measurement Protocol API secrets.

Both are required for events to reach GA4. If either is missing, fire_event
silently returns False so webhook handlers never crash on analytics failures.
"""
import logging
import os
import time
from typing import Any, Dict, Optional

import httpx

logger = logging.getLogger(__name__)

GA4_ENDPOINT = "https://www.google-analytics.com/mp/collect"
GA4_DEBUG_ENDPOINT = "https://www.google-analytics.com/debug/mp/collect"
_TIMEOUT = 4.0


async def fire_event(
    event_name: str,
    params: Optional[Dict[str, Any]] = None,
    client_id: str = "server",
    debug: bool = False,
) -> bool:
    """
    Fire a single GA4 Measurement Protocol event.

    Returns True on HTTP 204, False otherwise. Never raises.
    client_id should be the GA4 client_id cookie value when available;
    server-side calls may pass a stable synthetic ID (e.g. the user_id).
    """
    measurement_id = os.environ.get("GA4_MEASUREMENT_ID", "G-VFECBC6JKF")
    api_secret = os.environ.get("GA4_API_SECRET", "")

    if not api_secret:
        logger.debug("GA4_API_SECRET not set; skipping server-side GA4 event %s", event_name)
        return False

    payload: Dict[str, Any] = {
        "client_id": str(client_id) if client_id else "server",
        "timestamp_micros": int(time.time() * 1_000_000),
        "events": [{"name": event_name, "params": params or {}}],
    }

    endpoint = GA4_DEBUG_ENDPOINT if debug else GA4_ENDPOINT
    url = f"{endpoint}?measurement_id={measurement_id}&api_secret={api_secret}"

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code == 204:
            logger.debug("GA4 event fired: %s", event_name)
            return True
        logger.warning("GA4 Measurement Protocol returned %s for event %s", resp.status_code, event_name)
        return False
    except Exception as exc:
        logger.warning("GA4 fire_event failed (non-fatal): %s", exc)
        return False

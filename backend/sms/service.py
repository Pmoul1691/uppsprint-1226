"""
Twilio SMS sender for UpSprint.io.

Credentials come from the Replit Twilio connector and are fetched at runtime
from the connectors credential proxy (never committed, cached only briefly).
The connection exposes four settings, named by their INTENDED semantics:

    account_sid     -> Twilio Account SID   (AC...)
    api_key         -> Twilio API Key SID   (SK...)
    api_key_secret  -> Twilio API Key Secret
    phone_number    -> the Twilio sender number (E.164)

We authenticate with the API Key, i.e. ``Client(api_key_sid, api_key_secret,
account_sid)``. If the stored connection values are filled into the wrong
fields, Twilio returns 401 — re-enter them in the integration pane so each
field matches the semantics above.

Alternatively, set ``TWILIO_ACCOUNT_SID`` + ``TWILIO_AUTH_TOKEN`` (and
optionally ``TWILIO_PHONE_NUMBER``) as secrets to authenticate with Account
SID + Auth Token instead, i.e. ``Client(account_sid, auth_token)``. When those
env values are present they take precedence over the connector; the sender
number still falls back to the connector's ``phone_number`` if
``TWILIO_PHONE_NUMBER`` is unset.

All sends are best-effort: a failure logs and returns a status dict rather than
raising, so a misconfigured Twilio account never takes down a request handler
or the background reminder loop.
"""
import asyncio
import logging
import os
import re
import time
from typing import Any, Dict, Optional

import httpx

logger = logging.getLogger(__name__)
SMS_BRAND = "UpSprint.io"
SMS_LOGO_URL = "https://upsprint.io/upsprint-logo-red-dots.png"

_CONNECTOR_NAME = "twilio"
_CREDS_CACHE: Dict[str, Any] = {"data": None, "exp": 0.0}
_CACHE_TTL_SECONDS = 300  # API keys are static; a short cache avoids hammering the proxy


def brand_sms_body(body: str) -> str:
    """Ensure every customer-visible SMS identifies the canonical product brand."""
    clean = str(body or "").strip()
    if not clean:
        return clean
    clean = re.sub(
        r"https?://(?:www\.)?ultradia\.io",
        "https://upsprint.io",
        clean,
        flags=re.IGNORECASE,
    )
    clean = re.sub(
        r"\bultradia(?:\.io)?\b",
        SMS_BRAND,
        clean,
        flags=re.IGNORECASE,
    )
    clean = re.sub(r"\bUpsprint(?:\.io)?\b", SMS_BRAND, clean)
    if SMS_BRAND in clean:
        return clean
    return f"{SMS_BRAND}: {clean}"


def _x_replit_token() -> Optional[str]:
    """Build the X_REPLIT_TOKEN value for the connectors proxy.

    In a running repl we authenticate with REPL_IDENTITY; in a published
    deployment with WEB_REPL_RENEWAL.
    """
    repl_identity = os.environ.get("REPL_IDENTITY")
    if repl_identity:
        return "repl " + repl_identity
    renewal = os.environ.get("WEB_REPL_RENEWAL")
    if renewal:
        return "depl " + renewal
    return None


def get_twilio_credentials(force: bool = False) -> Dict[str, Any]:
    """Fetch Twilio credentials from the Replit connector (cached ~5 min)."""
    now = time.time()
    if not force and _CREDS_CACHE["data"] and _CREDS_CACHE["exp"] > now:
        return _CREDS_CACHE["data"]

    host = os.environ.get("REPLIT_CONNECTORS_HOSTNAME")
    token = _x_replit_token()
    if not host or not token:
        raise RuntimeError(
            "Replit connector environment unavailable "
            "(REPLIT_CONNECTORS_HOSTNAME / REPL_IDENTITY not set)"
        )

    url = (
        f"https://{host}/api/v2/connection"
        f"?include_secrets=true&connector_names={_CONNECTOR_NAME}"
    )
    resp = httpx.get(
        url,
        headers={"Accept": "application/json", "X_REPLIT_TOKEN": token},
        timeout=15,
    )
    resp.raise_for_status()
    items = resp.json().get("items") or []
    if not items:
        raise RuntimeError(
            "Twilio connection not found — connect Twilio in the integrations pane"
        )
    settings = items[0].get("settings") or {}
    data = {
        "account_sid": settings.get("account_sid"),
        "api_key": settings.get("api_key"),
        "api_key_secret": settings.get("api_key_secret"),
        "from_number": settings.get("phone_number"),
    }
    _CREDS_CACHE["data"] = data
    _CREDS_CACHE["exp"] = now + _CACHE_TTL_SECONDS
    return data


def _get_connector_creds() -> Dict[str, Any]:
    """Best-effort connector fetch — returns {} instead of raising."""
    try:
        return get_twilio_credentials()
    except Exception as e:  # noqa: BLE001 — fall back to env creds when connector is absent
        logger.info(f"Twilio connector unavailable; relying on env credentials: {e}")
        return {}


def _get_client():
    """Return (twilio.rest.Client, from_number). Raises if creds are incomplete.

    Auth methods, in priority order:
      1. Account SID + Auth Token from env (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN).
      2. API-Key auth from the Replit Twilio connector.
    Sender number is TWILIO_PHONE_NUMBER, else the connector's phone_number.
    """
    from twilio.rest import Client

    env_account_sid = os.environ.get("TWILIO_ACCOUNT_SID")
    env_auth_token = os.environ.get("TWILIO_AUTH_TOKEN")
    env_from = os.environ.get("TWILIO_PHONE_NUMBER")

    # Only hit the connector if env vars don't fully cover what we need.
    conn: Dict[str, Any] = {}
    if not (env_account_sid and env_auth_token and env_from):
        conn = _get_connector_creds()

    from_number = env_from or conn.get("from_number")

    # 1) Account SID + Auth Token (env) takes precedence — require BOTH from env
    #    so a stray token can't pair with a connector-derived Account SID.
    if env_account_sid and env_auth_token:
        return Client(env_account_sid, env_auth_token), from_number

    # 2) Fall back to API-Key auth from the connector.
    if conn.get("api_key") and conn.get("api_key_secret") and conn.get("account_sid"):
        client = Client(conn["api_key"], conn["api_key_secret"], conn["account_sid"])
        return client, from_number

    raise RuntimeError("Twilio credentials incomplete")


def send_sms(
    to: str,
    body: str,
    media_url: Optional[str] = None,
    *,
    preserve_body: bool = False,
) -> Dict[str, Any]:
    """Send one SMS or, when media_url is supplied, MMS.

    Best-effort: returns a status dict, never raises.

    Returns one of:
        {"sid": str,  "status": "queued"|"sent"|...}     # accepted by Twilio
        {"sid": None, "status": "disabled", "error": ...} # Twilio not configured
        {"sid": None, "status": "error",    "error": ...} # send failed
    """
    if not to:
        return {"sid": None, "status": "error", "error": "no recipient"}
    try:
        client, from_number = _get_client()
    except Exception as e:  # noqa: BLE001 — config problems must not raise to callers
        logger.warning(f"SMS not sent — Twilio not configured: {e}")
        return {"sid": None, "status": "disabled", "error": str(e)}
    if not from_number:
        return {"sid": None, "status": "disabled", "error": "no Twilio sender number"}
    try:
        from services.fulton_grace_brand import (
            PRODUCT_NAME, is_fulton_grace_message_recipient, is_other_partner_message, rename_message_product,
        )
        rendered_body = body if preserve_body else brand_sms_body(body)
        if not is_other_partner_message(body) and (
            PRODUCT_NAME in body or is_fulton_grace_message_recipient(phone=to)
        ):
            rendered_body = rename_message_product(rendered_body)
        params: Dict[str, Any] = {
            "to": to,
            "from_": from_number,
            # Only used for the new, fixed, owner-specified confirmation copy.
            # All existing callers retain the same central branding behavior.
            "body": rendered_body,
        }
        if media_url:
            params["media_url"] = [media_url]
        msg = client.messages.create(**params)
        logger.info(f"SMS sent to {to[:5]}…: sid={msg.sid} status={msg.status}")
        return {"sid": msg.sid, "status": msg.status}
    except Exception as e:  # noqa: BLE001
        logger.error(f"Failed to send SMS to {to[:5]}…: {e}")
        return {"sid": None, "status": "error", "error": str(e)}


async def send_sms_async(
    to: str,
    body: str,
    media_url: Optional[str] = None,
    *,
    preserve_body: bool = False,
    automated_type: Optional[str] = None,
    user_id: Optional[str] = None,
    database=None,
) -> Dict[str, Any]:
    """Async wrapper — runs the blocking Twilio SDK call in a worker thread."""
    if automated_type:
        from services.sms_budget import send_with_budget
        if database is None:
            from db import db
            database = db
        async def deliver():
            return await asyncio.to_thread(
                send_sms, to, body, media_url, preserve_body=preserve_body,
            )
        return await send_with_budget(database, user_id, to, automated_type, deliver)
    if preserve_body:
        return await asyncio.to_thread(send_sms, to, body, media_url, preserve_body=True)
    return await asyncio.to_thread(send_sms, to, body, media_url)

"""
Attio integration endpoints (top-level, NOT under /api):

    POST /hooks/attio/sms, webhook Attio calls to trigger an outbound SMS.
    POST /sync  +  GET /sync, manual "push Upsprint contacts into Attio" sync.

Both are server-to-server and are protected by a single shared secret
(`ATTIO_WEBHOOK_SECRET`) rather than the app's user JWT auth. The secret is
sent as the header ``X-Attio-Webhook-Secret`` (this is the header you configure
Attio to send). For convenience, the read-only ``GET /sync`` preview also
accepts the secret as a ``?key=`` query parameter, but every write path
(webhook + ``POST /sync``) requires the header so the secret never travels in
a URL.

Fail-closed: if `ATTIO_WEBHOOK_SECRET` is not configured the endpoints return
503 (never run unauthenticated); a missing/incorrect secret returns 401.

The SMS is sent through the app's existing Twilio sender (`sms.send_sms_async`).
The contact sync writes People records to Attio via the Attio REST API and
requires `ATTIO_API_KEY`.
"""
import hmac
import logging
import os
import re
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from db import db
from sms import send_sms_async

logger = logging.getLogger(__name__)
router = APIRouter()

# Header Attio should send. Also accepted: ?key=... query param.
SECRET_HEADER = "X-Attio-Webhook-Secret"

# E.164: leading +, country digit 1-9, then up to 14 more digits.
_E164 = re.compile(r"^\+[1-9]\d{7,14}$")

_ATTIO_API_BASE = "https://api.attio.com/v2"


# ---------------------------------------------------------------------------
# Shared-secret auth
# ---------------------------------------------------------------------------
def _check_secret(request: Request, allow_query: bool = False) -> Optional[JSONResponse]:
    """Return a JSONResponse to short-circuit with on failure, else None.

    Auth is header-based (``X-Attio-Webhook-Secret`` / ``X-Webhook-Secret``).
    A ``?key=`` query parameter is only honoured when ``allow_query`` is set,
    which we restrict to read-only (dry-run) requests, secrets in URLs leak
    into browser history, access logs and proxies, so any write requires the
    header.
    """
    expected = os.environ.get("ATTIO_WEBHOOK_SECRET", "").strip()
    if not expected:
        logger.error("Attio endpoint hit but ATTIO_WEBHOOK_SECRET is not configured")
        return JSONResponse(
            status_code=503,
            content={"ok": False, "detail": "ATTIO_WEBHOOK_SECRET not configured"},
        )
    provided = (
        request.headers.get(SECRET_HEADER)
        or request.headers.get("X-Webhook-Secret")
        or ""
    ).strip()
    if not provided and allow_query:
        provided = (request.query_params.get("key") or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        logger.warning("Rejected Attio request: missing/invalid shared secret")
        return JSONResponse(
            status_code=401,
            content={"ok": False, "detail": "Invalid or missing shared secret"},
        )
    return None


def _first(payload: Dict[str, Any], *keys: str) -> Optional[str]:
    """Return the first non-empty string value among ``keys``.

    Looks at the top level and inside a nested ``data`` object so the endpoint
    tolerates whatever envelope an Attio automation is configured to send.
    """
    scopes: List[Dict[str, Any]] = [payload]
    nested = payload.get("data")
    if isinstance(nested, dict):
        scopes.append(nested)
    for scope in scopes:
        for k in keys:
            v = scope.get(k)
            if isinstance(v, (str, int)) and str(v).strip():
                return str(v).strip()
    return None


# ---------------------------------------------------------------------------
# POST /hooks/attio/sms, Attio triggers an outbound SMS
# ---------------------------------------------------------------------------
@router.post("/hooks/attio/sms")
async def attio_sms_webhook(request: Request):
    """Attio automation webhook → send an SMS via Twilio.

    Configure Attio to POST JSON containing a destination phone number and a
    message body. Accepted field names (top level or under ``data``):
        to | phone | phone_number | recipient        -> destination (E.164)
        body | message | text                          -> message text
    """
    blocked = _check_secret(request)
    if blocked is not None:
        return blocked

    try:
        payload = await request.json()
    except Exception:  # noqa: BLE001, bad/empty body
        payload = {}
    if not isinstance(payload, dict):
        payload = {}

    to = _first(payload, "to", "phone", "phone_number", "phoneNumber", "recipient")
    body = _first(payload, "body", "message", "text")

    if not to or not body:
        return JSONResponse(
            status_code=422,
            content={
                "ok": False,
                "detail": "Payload must include a phone number (to/phone) and a message (body/message).",
            },
        )
    if not _E164.match(to):
        return JSONResponse(
            status_code=422,
            content={"ok": False, "detail": "Recipient is not a valid E.164 phone number."},
        )

    result = await send_sms_async(to, body, automated_type="attio-sms")
    status = result.get("status")
    if status in ("disabled", "error"):
        # 502: we received the webhook fine, but the downstream SMS send failed.
        # Report status only, don't echo the provider's error body.
        return JSONResponse(
            status_code=502,
            content={"ok": False, "detail": "SMS send failed", "status": status},
        )
    return {"ok": status != "skipped", "sid": result.get("sid"), "status": status,
            **({"reason": result["reason"]} if result.get("reason") else {})}


@router.get("/hooks/attio/sms")
async def attio_sms_webhook_get():
    return JSONResponse(
        status_code=405,
        content={"ok": False, "detail": "Use POST to deliver an Attio SMS webhook."},
    )


# ---------------------------------------------------------------------------
# /sync, manual push of Upsprint contacts into Attio People
# ---------------------------------------------------------------------------
def _attio_person_values(user: Dict[str, Any]) -> Dict[str, Any]:
    values: Dict[str, Any] = {}
    name = (user.get("name") or "").strip()
    if name:
        parts = name.split()
        name_obj: Dict[str, str] = {"full_name": name}
        if parts:
            name_obj["first_name"] = parts[0]
            if len(parts) > 1:
                name_obj["last_name"] = " ".join(parts[1:])
        values["name"] = [name_obj]
    email = (user.get("email") or "").strip()
    if email:
        # Attio accepts email_addresses as an array of plain strings.
        values["email_addresses"] = [email]
    phone = (user.get("phone") or "").strip()
    if phone and _E164.match(phone):
        # Attio expects phone_numbers as objects; the country is derived from
        # the E.164 prefix when country_code is omitted.
        values["phone_numbers"] = [{"original_phone_number": phone}]
    return values


async def _run_sync(request: Request, write_allowed: bool):
    # Reads (dry-run preview) may authenticate via ?key=; writes require the
    # header so the secret never has to travel in a URL.
    blocked = _check_secret(request, allow_query=not write_allowed)
    if blocked is not None:
        return blocked

    # Bounds + dry-run so a manual trigger can never accidentally fan out
    # thousands of writes or push data before you've previewed it.
    try:
        limit = int(request.query_params.get("limit", "200"))
    except ValueError:
        limit = 200
    limit = max(1, min(limit, 1000))
    # GET is always a no-write preview; POST writes unless ?dry_run=1 is given.
    dry_run = (not write_allowed) or request.query_params.get("dry_run", "").strip() in ("1", "true", "yes")

    cursor = db.users.find(
        {"email": {"$exists": True, "$nin": [None, ""]}},
        {
            "_id": 0,
            "user_id": 1,
            "email": 1,
            "name": 1,
            "phone": 1,
            "subscription_tier": 1,
            "subscription_status": 1,
            "trial_expires_at": 1,
            "stripe_subscription_id": 1,
            "subscription_cancel_at_period_end": 1,
            "subscription_cancel_at": 1,
            "is_permanent_pro": 1,
            "is_permanent_member": 1,
            "coaching_entitlement": 1,
            "coaching_client_active": 1,
            "coaching_status": 1,
            "coach_id": 1,
            "team_id": 1,
            "oneday_cohort_member": 1,
        },
    ).limit(limit)
    users = await cursor.to_list(length=limit)

    from services.freemium import has_pro_access
    eligible = []
    for user in users:
        if (
            _attio_person_values(user).get("email_addresses")
            and await has_pro_access(user, db)
        ):
            eligible.append(user)

    # A dry run never writes, so it only needs the shared secret, handy for
    # previewing how many contacts would sync before you configure Attio.
    if dry_run:
        return {
            "ok": True,
            "dry_run": True,
            "would_sync": len(eligible),
            "scanned": len(users),
            "limit": limit,
        }

    api_key = os.environ.get("ATTIO_API_KEY", "").strip()
    if not api_key:
        return JSONResponse(
            status_code=503,
            content={"ok": False, "detail": "ATTIO_API_KEY not configured"},
        )

    synced = 0
    failed = 0
    errors: List[str] = []
    url = f"{_ATTIO_API_BASE}/objects/people/records"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=20) as client:
        for u in eligible:
            values = _attio_person_values(u)
            try:
                # Assert (upsert) on the unique email attribute: create the
                # person if new, update the matching record otherwise.
                resp = await client.put(
                    url,
                    params={"matching_attribute": "email_addresses"},
                    headers=headers,
                    json={"data": {"values": values}},
                )
                if resp.status_code in (200, 201):
                    synced += 1
                else:
                    failed += 1
                    # Status only, never echo Attio's body (it may contain the
                    # submitted email/phone/name).
                    if len(errors) < 5:
                        errors.append(f"Attio returned HTTP {resp.status_code}")
            except Exception as e:  # noqa: BLE001
                failed += 1
                if len(errors) < 5:
                    errors.append(type(e).__name__)

    logger.info(f"Attio /sync complete: synced={synced} failed={failed} scanned={len(users)}")
    return {
        "ok": failed == 0,
        "synced": synced,
        "failed": failed,
        "scanned": len(users),
        "limit": limit,
        "errors": errors,
    }


@router.post("/sync")
async def attio_sync_post(request: Request):
    """Run the real sync (writes to Attio). Requires the secret header."""
    return await _run_sync(request, write_allowed=True)


@router.get("/sync")
async def attio_sync_get(request: Request):
    """No-write preview of how many contacts would sync. Accepts ?key=."""
    return await _run_sync(request, write_allowed=False)

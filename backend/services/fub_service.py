"""
Follow Up Boss CRM Integration Service
- Per-user encrypted API key storage (Fernet AES-128)
- Thin async wrapper over the FUB v1 REST API (HTTP Basic Auth)
- Helpers for: identity verification, task fetch, hot-lead fetch, note posting,
  event posting, webhook registration, and HMAC-SHA256 webhook verification.

The FUB API key is stored encrypted on `users.fub_api_key_encrypted` (string).
Decryption is on-the-fly per request, keys never leave the backend in plain text.
"""
from __future__ import annotations

import os
import base64
import hmac
import hashlib
import logging
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone

import httpx
from cryptography.fernet import Fernet, InvalidToken

logger = logging.getLogger(__name__)

FUB_BASE_URL = "https://api.followupboss.com/v1"
FUB_SYSTEM_NAME = "Upsprint"

# Stage values that count as "hot", case-sensitive in FUB. We try a few.
HOT_LEAD_STAGES = ["Hot Lead", "Hot Prospect", "Active Client", "Hot"]


def _fernet() -> Fernet:
    key = os.environ.get("FUB_ENCRYPTION_KEY")
    if not key:
        raise RuntimeError("FUB_ENCRYPTION_KEY is not set in backend/.env")
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt_api_key(api_key: str) -> str:
    """Fernet-encrypt the FUB API key. Returns a string ciphertext."""
    return _fernet().encrypt(api_key.encode()).decode()


def decrypt_api_key(ciphertext: str) -> Optional[str]:
    """Decrypt a stored FUB API key. Returns None on failure."""
    if not ciphertext:
        return None
    try:
        return _fernet().decrypt(ciphertext.encode()).decode()
    except (InvalidToken, ValueError, AttributeError) as e:
        logger.warning(f"FUB key decryption failed: {e}")
        return None


def mask_key(api_key: str) -> str:
    """fka_14Cu8z...j9B3Me1ls -> 'fka_14...e1ls' (safe to surface in UI)."""
    if not api_key or len(api_key) < 10:
        return "***"
    return f"{api_key[:6]}...{api_key[-4:]}"


# ============================================================================
# Async client helpers (each call constructs its own httpx.AsyncClient, these
# are short-lived per HTTP request handler in FastAPI; pooling is fine)
# ============================================================================

def _auth_tuple(api_key: str) -> tuple:
    """FUB uses HTTP Basic with API key as username, empty password."""
    return (api_key, "")


def _system_headers() -> Dict[str, str]:
    h = {"X-System": FUB_SYSTEM_NAME}
    sys_key = os.environ.get("FUB_SYSTEM_KEY")
    if sys_key:
        h["X-System-Key"] = sys_key
    return h


async def verify_identity(api_key: str) -> Dict[str, Any]:
    """
    GET /v1/identity. Returns FUB identity payload on success, raises httpx
    HTTPStatusError on auth failure.
    """
    async with httpx.AsyncClient(
        base_url=FUB_BASE_URL,
        auth=_auth_tuple(api_key),
        headers=_system_headers(),
        timeout=15.0,
    ) as client:
        r = await client.get("/identity")
        r.raise_for_status()
        return r.json()


async def fetch_tasks(api_key: str, limit: int = 5) -> List[Dict[str, Any]]:
    """
    GET /v1/tasks, incomplete tasks due overdue/today, ordered for the morning
    briefing. Best-effort; returns [] on any error so we never block briefings.
    """
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.get(
                "/tasks",
                params={
                    "status": "incomplete",
                    "due": "overdue,today",
                    "limit": limit,
                    "sort": "dueDate",
                },
            )
            r.raise_for_status()
            data = r.json()
            return data.get("tasks", data.get("data", []))[:limit]
    except Exception as e:
        logger.warning(f"FUB fetch_tasks failed: {e}")
        return []


async def fetch_hot_leads(api_key: str, limit: int = 5) -> List[Dict[str, Any]]:
    """
    GET /v1/people filtered to hot stages. Returns [] on any error.
    """
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.get(
                "/people",
                params={
                    "stage": ",".join(HOT_LEAD_STAGES),
                    "limit": limit,
                    "sort": "-updated",
                    "fields": "id,firstName,lastName,name,emails,phones,stage,tags,updated",
                },
            )
            r.raise_for_status()
            data = r.json()
            return data.get("people", data.get("data", []))[:limit]
    except Exception as e:
        logger.warning(f"FUB fetch_hot_leads failed: {e}")
        return []


async def post_note(
    api_key: str,
    person_id: int,
    body: str,
    subject: Optional[str] = None,
    is_html: bool = False,
) -> Optional[Dict[str, Any]]:
    """
    POST /v1/notes, attach a note to a person record. Best-effort.
    """
    payload: Dict[str, Any] = {
        "personId": int(person_id),
        "body": body,
        "isHtml": is_html,
    }
    if subject:
        payload["subject"] = subject
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.post("/notes", json=payload)
            r.raise_for_status()
            return r.json()
    except Exception as e:
        logger.warning(f"FUB post_note failed: {e}")
        return None


async def list_webhooks(api_key: str) -> List[Dict[str, Any]]:
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.get("/webhooks")
            r.raise_for_status()
            data = r.json()
            return data.get("webhooks", data.get("data", []))
    except Exception as e:
        logger.warning(f"FUB list_webhooks failed: {e}")
        return []


async def register_webhook(
    api_key: str, event: str, callback_url: str
) -> Optional[Dict[str, Any]]:
    """POST /v1/webhooks for a given event type (e.g. peopleCreated)."""
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.post(
                "/webhooks",
                json={"event": event, "url": callback_url},
            )
            r.raise_for_status()
            return r.json()
    except Exception as e:
        logger.warning(f"FUB register_webhook ({event}) failed: {e}")
        return None


async def delete_webhook(api_key: str, webhook_id: int) -> bool:
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.delete(f"/webhooks/{webhook_id}")
            return r.status_code in (200, 204)
    except Exception as e:
        logger.warning(f"FUB delete_webhook({webhook_id}) failed: {e}")
        return False


def verify_webhook_signature(body: bytes, signature_header: str, secret: str) -> bool:
    """
    HMAC-SHA256 verification (base64). FUB sends signature in `FUB-Signature`
    or `X-Signature` header depending on configuration.
    """
    if not signature_header or not secret:
        return False
    expected = base64.b64encode(
        hmac.new(secret.encode(), body, hashlib.sha256).digest()
    ).decode()
    return hmac.compare_digest(expected, signature_header)


# ============================================================================
# Lead helpers
# ============================================================================

async def fetch_people_by_tag(
    api_key: str,
    tag: str,
    sort: str = "lastName",
    offset: int = 0,
    limit: int = 100,
) -> Dict[str, Any]:
    """
    GET /v1/people filtered by a tag, alphabetized by lastName.
    Returns { total, people } where total is FUB's reported total count.
    """
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=20.0,
        ) as client:
            r = await client.get(
                "/people",
                params={
                    "tags": tag,
                    "sort": sort,
                    "offset": offset,
                    "limit": limit,
                    "fields": "id,firstName,lastName,name,emails,phones,stage,tags,lastCommunication",
                },
            )
            r.raise_for_status()
            data = r.json()
            people = data.get("people", data.get("data", []))
            metadata = data.get("_metadata") or {}
            total = metadata.get("total", len(people))
            return {"total": int(total or 0), "people": people}
    except Exception as e:
        logger.warning(f"FUB fetch_people_by_tag({tag}) failed: {e}")
        return {"total": 0, "people": []}


async def fetch_person(api_key: str, person_id: int) -> Optional[Dict[str, Any]]:
    """GET /v1/people/{id}, fetch a single person record."""
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=10.0,
        ) as client:
            r = await client.get(f"/people/{int(person_id)}")
            r.raise_for_status()
            return r.json()
    except Exception as e:
        logger.warning(f"FUB fetch_person({person_id}) failed: {e}")
        return None


async def fetch_text_messages(
    api_key: str, person_id: int, limit: int = 25
) -> List[Dict[str, Any]]:
    """GET /v1/textMessages?personId=…: all texts tied to a FUB contact.
    Returns [] on any error (never raises; callers fall back to empty state).
    """
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=12.0,
        ) as client:
            r = await client.get(
                "/textMessages",
                params={
                    "personId": int(person_id),
                    "limit": min(100, limit),
                    "sort": "-created",
                },
            )
            r.raise_for_status()
            data = r.json()
            return data.get("textmessages", data.get("textMessages", data.get("data", []))) or []
    except Exception as e:
        logger.warning(f"FUB fetch_text_messages({person_id}) failed: {e}")
        return []


async def fetch_calls(
    api_key: str, person_id: int, limit: int = 25
) -> List[Dict[str, Any]]:
    """GET /v1/calls?personId=…: call log tied to a FUB contact."""
    try:
        async with httpx.AsyncClient(
            base_url=FUB_BASE_URL,
            auth=_auth_tuple(api_key),
            headers=_system_headers(),
            timeout=12.0,
        ) as client:
            r = await client.get(
                "/calls",
                params={
                    "personId": int(person_id),
                    "limit": min(100, limit),
                    "sort": "-created",
                },
            )
            r.raise_for_status()
            data = r.json()
            return data.get("calls", data.get("data", [])) or []
    except Exception as e:
        logger.warning(f"FUB fetch_calls({person_id}) failed: {e}")
        return []


def lead_display_name(person: Dict[str, Any]) -> str:
    """Best-effort person display name from FUB person object."""
    name = (person.get("name") or "").strip()
    if name:
        return name
    first = person.get("firstName") or ""
    last = person.get("lastName") or ""
    full = f"{first} {last}".strip()
    return full or "Unnamed lead"


def lead_primary_email(person: Dict[str, Any]) -> Optional[str]:
    emails = person.get("emails") or []
    for e in emails:
        if isinstance(e, dict) and e.get("value"):
            return e["value"]
        if isinstance(e, str):
            return e
    return None


def lead_primary_phone(person: Dict[str, Any]) -> Optional[str]:
    phones = person.get("phones") or []
    for p in phones:
        if isinstance(p, dict) and p.get("value"):
            return p["value"]
        if isinstance(p, str):
            return p
    return None

"""
Follow Up Boss CRM Integration routes
- Connect / Disconnect / Status / Preview
- Webhook receiver  (peopleCreated / peopleStageChanged → fub_hot_leads)
- Auto-registration of webhooks on connect
- Hot Leads inbox  (GET /api/integrations/fub/hot-leads)
- Relationship Management daily outreach
    - Tag-based roster from FUB → divided into N business-day buckets
    - Today's slice fetched + presented in alphabetical (lastName) order
    - Touch logging back to FUB as Notes + analytics tracking
"""
from __future__ import annotations

import os
import hmac
import json
import math
import logging
from datetime import datetime, timezone, timedelta, date
from typing import Optional, List, Dict, Any

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from services import fub_service

logger = logging.getLogger(__name__)

router = APIRouter(tags=["fub-integration"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"


# ============================================
# Auth helper
# ============================================
async def _get_user(request: Request) -> dict:
    """Resolve the authenticated user across all supported auth methods:
    1) Authorization: Bearer <JWT>  (tolerates literal 'null'/'undefined' strings)
    2) session_token cookie         (Google OAuth, looked up in user_sessions)
    3) auth_token cookie            (JWT)
    """
    auth = request.headers.get("Authorization", "")
    bearer = None
    if auth.startswith("Bearer "):
        candidate = auth.split(" ", 1)[1].strip()
        if candidate and candidate.lower() not in ("null", "undefined"):
            bearer = candidate

    # 1) Bearer JWT
    if bearer:
        try:
            payload = jwt.decode(bearer, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("user_id")
            if user_id:
                user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass

    # 2) session_token cookie (Google OAuth, DB-backed session)
    session_token = request.cookies.get("session_token")
    if session_token:
        session_doc = await db.user_sessions.find_one(
            {"session_token": session_token}, {"_id": 0}
        )
        if session_doc:
            try:
                expires_at = datetime.fromisoformat(
                    session_doc["expires_at"].replace("Z", "+00:00")
                )
                if expires_at > datetime.now(timezone.utc):
                    user = await db.users.find_one(
                        {"user_id": session_doc["user_id"]}, {"_id": 0}
                    )
                    if user:
                        return user
            except (ValueError, KeyError):
                pass

    # 3) auth_token cookie (JWT)
    auth_token = request.cookies.get("auth_token")
    if auth_token:
        try:
            payload = jwt.decode(auth_token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("user_id")
            if user_id:
                user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass

    raise HTTPException(status_code=401, detail="Not authenticated")


# ============================================
# Schemas
# ============================================
class FUBConnectRequest(BaseModel):
    api_key: str = Field(min_length=10, max_length=200)


class OutreachConfig(BaseModel):
    tag: str = Field(min_length=1, max_length=80)
    cycle_days: int = Field(default=30)  # 30 or 60 (legacy simple mode)
    smart_resort: bool = Field(default=False)
    method: str = Field(default="simple", pattern="^(simple|six-touch)$")
    cycle_months: int = Field(default=6)  # 6 or 12 (six-touch mode)
    use_tiers: bool = Field(default=False)


class TouchLogRequest(BaseModel):
    person_id: int
    # Legacy generic actions (simple mode) + six-touch channels + skipped
    action: str = Field(
        pattern="^(called|texted|emailed|noted|skipped|text|fb_dm|ig_dm|linkedin|call|note)$"
    )
    note: Optional[str] = Field(default=None, max_length=500)
    touch_type: Optional[str] = Field(
        default=None,
        pattern="^(text|fb_dm|ig_dm|linkedin|call|note)$",
    )


# Webhook events we auto-subscribe to on connect
AUTO_WEBHOOK_EVENTS = ["peopleCreated", "peopleStageUpdated", "peopleUpdated"]


def _public_webhook_url() -> str:
    """Public callback URL FUB will POST events to."""
    base = os.environ.get("PUBLIC_BACKEND_URL") or ""
    if not base:
        # Derive from CORS_ORIGINS first non-localhost entry
        for o in (os.environ.get("CORS_ORIGINS") or "").split(","):
            o = o.strip()
            if o and "localhost" not in o and "127.0.0.1" not in o:
                base = o
                break
    url = f"{base.rstrip('/')}/api/webhooks/fub"
    secret = os.environ.get("FUB_WEBHOOK_SECRET")
    if secret:
        from urllib.parse import quote
        url += f"?secret={quote(secret, safe='')}"
    return url


# ============================================
# Endpoints
# ============================================
@router.post("/api/integrations/fub/connect")
async def connect_fub(payload: FUBConnectRequest, request: Request):
    """Verify the FUB API key, encrypt it, and save it on the user record."""
    user = await _get_user(request)
    api_key = payload.api_key.strip()

    # 1. Verify with FUB
    try:
        identity = await fub_service.verify_identity(api_key)
    except Exception as e:
        logger.info(f"FUB connect failed verify for {user['email']}: {e}")
        raise HTTPException(
            status_code=400,
            detail="Could not verify Follow Up Boss API key. Double-check it in FUB → Admin → API.",
        )

    # 2. Encrypt + persist (any failure here surfaces a clean JSON 500 to the client)
    try:
        encrypted = fub_service.encrypt_api_key(api_key)
    except Exception as e:
        logger.exception(f"FUB connect: encryption failed for {user.get('email')}")
        raise HTTPException(
            status_code=500,
            detail=f"Server misconfigured: FUB encryption key unavailable ({type(e).__name__}). Contact support.",
        )
    fub_user = (identity or {}).get("user") or {}
    fub_account = (identity or {}).get("account") or {}
    fub_meta = {
        "fub_user_id": fub_user.get("id"),
        "fub_user_name": fub_user.get("name"),
        "fub_account_id": fub_account.get("id"),
        "fub_account_name": fub_account.get("name"),
        "fub_connected_at": datetime.now(timezone.utc).isoformat(),
        "fub_key_masked": fub_service.mask_key(api_key),
    }

    # 3. Auto-register webhooks (best-effort, if FUB rejects, user can still
    #    manually configure them; we surface the failure list back).
    callback_url = _public_webhook_url()
    registered_webhooks: List[Dict[str, Any]] = []
    if callback_url and callback_url.startswith("http"):
        for event in AUTO_WEBHOOK_EVENTS:
            try:
                res = await fub_service.register_webhook(api_key, event, callback_url)
            except Exception as e:
                logger.warning(f"FUB webhook register failed ({event}): {e}")
                res = None
            if res:
                registered_webhooks.append(
                    {"event": event, "id": res.get("id"), "url": callback_url}
                )
    fub_meta["webhooks"] = registered_webhooks

    # Preserve any existing outreach config on reconnect (don't blow away
    # the user's six-touch / simple settings just because they re-saved their key).
    existing_outreach = (user.get("fub") or {}).get("outreach")
    if existing_outreach:
        fub_meta["outreach"] = existing_outreach

    try:
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"fub_api_key_encrypted": encrypted, "fub": fub_meta}},
        )
    except Exception as e:
        logger.exception(f"FUB connect: mongo update failed for {user.get('email')}")
        raise HTTPException(
            status_code=500,
            detail=f"Database write failed ({type(e).__name__}). Try again in a moment.",
        )

    return {
        "connected": True,
        "fub": fub_meta,
    }


@router.post("/api/integrations/fub/disconnect")
async def disconnect_fub(request: Request):
    user = await _get_user(request)
    # Best-effort: deregister webhooks we previously created
    enc = user.get("fub_api_key_encrypted")
    api_key = fub_service.decrypt_api_key(enc) if enc else None
    if api_key:
        for w in (user.get("fub") or {}).get("webhooks", []) or []:
            wid = w.get("id")
            if wid:
                await fub_service.delete_webhook(api_key, int(wid))
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$unset": {"fub_api_key_encrypted": "", "fub": ""}},
    )
    return {"connected": False}


@router.get("/api/integrations/fub/status")
async def fub_status(request: Request):
    user = await _get_user(request)
    enc = user.get("fub_api_key_encrypted")
    if not enc:
        return {"connected": False}
    return {
        "connected": True,
        "fub": user.get("fub") or {},
    }


@router.get("/api/integrations/fub/preview")
async def fub_preview(request: Request):
    """Live pull from FUB for the Settings → Integrations preview panel."""
    user = await _get_user(request)
    enc = user.get("fub_api_key_encrypted")
    if not enc:
        raise HTTPException(status_code=400, detail="Follow Up Boss is not connected")
    api_key = fub_service.decrypt_api_key(enc)
    if not api_key:
        raise HTTPException(status_code=500, detail="Stored FUB key could not be decrypted")

    tasks = await fub_service.fetch_tasks(api_key, limit=5)
    leads = await fub_service.fetch_hot_leads(api_key, limit=5)

    return {
        "tasks": [
            {
                "id": t.get("id"),
                "type": t.get("type"),
                "description": t.get("description") or t.get("name"),
                "due_date": t.get("dueDate"),
                "person_id": t.get("personId"),
            }
            for t in tasks
        ],
        "hot_leads": [
            {
                "id": p.get("id"),
                "name": fub_service.lead_display_name(p),
                "stage": p.get("stage"),
                "email": fub_service.lead_primary_email(p),
                "phone": fub_service.lead_primary_phone(p),
                "tags": p.get("tags") or [],
            }
            for p in leads
        ],
    }


@router.get("/api/integrations/fub/contacts/{person_id}/messages")
async def fub_contact_messages(person_id: int, request: Request, limit: int = 25):
    """Return a contact's text + call history from FUB, sorted newest-first.
    Powers the Six-Touch "recent conversation" panel. Never raises on upstream
    failure: returns an empty history so the UI degrades gracefully.
    """
    user = await _get_user(request)
    enc = user.get("fub_api_key_encrypted")
    if not enc:
        raise HTTPException(status_code=400, detail="Follow Up Boss is not connected")
    api_key = fub_service.decrypt_api_key(enc)
    if not api_key:
        raise HTTPException(status_code=500, detail="Stored FUB key could not be decrypted")

    limit = max(1, min(int(limit or 25), 100))

    import asyncio as _asyncio
    texts, calls = await _asyncio.gather(
        fub_service.fetch_text_messages(api_key, person_id, limit=limit),
        fub_service.fetch_calls(api_key, person_id, limit=limit),
    )

    def _norm_text(t: Dict[str, Any]) -> Dict[str, Any]:
        # FUB text message shape: id, message, isIncoming, fromNumber,
        # toNumber, created, personId. FUB redacts message bodies by default
        # unless the user has granted "Show in API" permission in FUB settings.
        is_incoming = t.get("isIncoming")
        if is_incoming is None:
            d = (t.get("direction") or "").lower()
            is_incoming = d in ("incoming", "inbound", "in")
        raw_body = (t.get("message") or t.get("body") or "").strip()
        body_redacted = (
            "hidden for privacy" in raw_body.lower()
            or raw_body.startswith("*") and raw_body.endswith("*") and "privacy" in raw_body.lower()
        )
        return {
            "id": t.get("id"),
            "kind": "text",
            "direction": "in" if is_incoming else "out",
            "body": raw_body if not body_redacted else "",
            "body_redacted": body_redacted,
            "from_number": t.get("fromNumber") or t.get("from"),
            "to_number": t.get("toNumber") or t.get("to"),
            "status": t.get("status"),
            "created": t.get("created") or t.get("createdAt"),
        }

    def _norm_call(c: Dict[str, Any]) -> Dict[str, Any]:
        is_incoming = c.get("isIncoming")
        if is_incoming is None:
            d = (c.get("direction") or "").lower()
            is_incoming = d in ("incoming", "inbound", "in")
        outcome = c.get("outcome") or c.get("disposition") or ""
        duration = c.get("duration") or c.get("durationSeconds") or 0
        note = c.get("note") or ""
        return {
            "id": c.get("id"),
            "kind": "call",
            "direction": "in" if is_incoming else "out",
            "body": (note or (f"{outcome}, {duration}s" if outcome else f"{duration}s call")).strip(),
            "outcome": outcome,
            "duration_seconds": duration,
            "created": c.get("created") or c.get("createdAt"),
        }

    items = [_norm_text(t) for t in texts] + [_norm_call(c) for c in calls]
    items.sort(key=lambda x: x.get("created") or "", reverse=True)
    items = items[:limit]

    last_text = next((i for i in items if i["kind"] == "text"), None)
    last_outbound_text = next(
        (i for i in items if i["kind"] == "text" and i["direction"] == "out"), None
    )

    # Detect FUB privacy redaction (all text bodies empty/hidden)
    any_text_redacted = any(i.get("body_redacted") for i in items if i["kind"] == "text")

    return {
        "person_id": person_id,
        "count": len(items),
        "text_count": sum(1 for i in items if i["kind"] == "text"),
        "call_count": sum(1 for i in items if i["kind"] == "call"),
        "items": items,
        "last_text": last_text,
        "last_outbound_text": last_outbound_text,
        "bodies_redacted_by_fub": any_text_redacted,
    }


# ============================================
# Webhook receiver (public, shared-secret when configured)
# ============================================
FUB_WEBHOOK_MAX_BODY = 256 * 1024
_fub_secret_warned = False


def _check_fub_webhook_secret(request: Request) -> None:
    """If FUB_WEBHOOK_SECRET is set, require it via header or ?secret=.
    If unset, accept (legacy integrations) but warn once."""
    global _fub_secret_warned
    expected = os.environ.get("FUB_WEBHOOK_SECRET")
    if not expected:
        if not _fub_secret_warned:
            logger.warning(
                "FUB_WEBHOOK_SECRET is not set; /api/webhooks/fub is accepting "
                "unauthenticated requests"
            )
            _fub_secret_warned = True
        return
    provided = (
        request.headers.get("X-UpSprint-Webhook-Secret")
        or request.query_params.get("secret")
        or ""
    )
    if not hmac.compare_digest(provided.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Invalid webhook secret")


def _normalize_fub_id(value):
    """Accept only an int or a numeric string; return int. Raise 400 otherwise."""
    if isinstance(value, bool):
        raise HTTPException(status_code=400, detail="Invalid id")
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    raise HTTPException(status_code=400, detail="Invalid id")


@router.post("/api/webhooks/fub")
async def fub_webhook(request: Request):
    """
    Public webhook receiver for Follow Up Boss.
    FUB sends: { event, eventId, eventCreated, resourceIds, uri, accountId? }

    We map webhooks to Upsprint users via `fub.fub_account_id`. If we can't
    match an account, we still 200 OK to acknowledge (FUB will not retry).
    """
    _check_fub_webhook_secret(request)

    try:
        declared_len = int(request.headers.get("content-length") or 0)
    except ValueError:
        declared_len = 0
    if declared_len > FUB_WEBHOOK_MAX_BODY:
        raise HTTPException(status_code=413, detail="Payload too large")
    body = await request.body()
    if len(body) > FUB_WEBHOOK_MAX_BODY:
        raise HTTPException(status_code=413, detail="Payload too large")
    try:
        payload = json.loads(body) if body else {}
    except json.JSONDecodeError:
        logger.warning("FUB webhook: invalid JSON body")
        return {"status": "ignored", "reason": "invalid_json"}
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid payload")

    event = payload.get("event") or payload.get("eventType")
    resource_ids = payload.get("resourceIds") or []
    if not isinstance(resource_ids, list):
        raise HTTPException(status_code=400, detail="Invalid resourceIds")
    resource_ids = [_normalize_fub_id(rid) for rid in resource_ids]
    fub_account_id = payload.get("accountId") or payload.get("account_id")
    if fub_account_id is not None:
        fub_account_id = _normalize_fub_id(fub_account_id)

    logger.info(f"FUB webhook: event={event} ids={resource_ids} acct={fub_account_id}")

    # Try to find the matching Upsprint user
    user = None
    if fub_account_id is not None:
        user = await db.users.find_one(
            {"fub.fub_account_id": fub_account_id}, {"_id": 0}
        )

    if not user:
        # No-op acknowledge, webhook may be testing or from an unmatched account
        return {"status": "received", "matched_user": False}

    # Persist a hot-lead row for any people event (created or stage-changed)
    if event in (
        "peopleCreated",
        "peopleStageChanged",
        "peopleStageUpdated",
        "peopleUpdated",
    ):
        for rid in resource_ids:
            await db.fub_hot_leads.update_one(
                {"user_id": user["user_id"], "fub_person_id": rid},
                {
                    "$set": {
                        "user_id": user["user_id"],
                        "fub_person_id": rid,
                        "event": event,
                        "received_at": datetime.now(timezone.utc).isoformat(),
                        "raw": payload,
                    }
                },
                upsert=True,
            )

    return {"status": "received", "matched_user": True, "ids": resource_ids}


# ============================================
# Helpers used by other modules (sprint completion, briefings)
# ============================================
async def get_user_fub_key(user_id: str) -> Optional[str]:
    """Look up + decrypt the user's FUB API key. Returns None if not connected."""
    user = await db.users.find_one(
        {"user_id": user_id}, {"_id": 0, "fub_api_key_encrypted": 1}
    )
    if not user or not user.get("fub_api_key_encrypted"):
        return None
    return fub_service.decrypt_api_key(user["fub_api_key_encrypted"])


async def log_sprint_completion_to_fub(
    user_id: str,
    sprint_number: int,
    duration_minutes: int,
    commitment_title: Optional[str] = None,
    fub_person_id: Optional[int] = None,
) -> None:
    """
    Best-effort: post a Note on a FUB person record when an Upsprint user
    completes a sprint. Only fires if (a) FUB is connected AND (b) we have a
    person_id to attach the note to (otherwise FUB notes have no anchor).
    """
    if not fub_person_id:
        return
    api_key = await get_user_fub_key(user_id)
    if not api_key:
        return

    body_lines = [
        f"UpSprint.io sprint #{sprint_number} completed ({duration_minutes} min).",
    ]
    if commitment_title:
        body_lines.append(f"Focus: {commitment_title}")
    body_lines.append(
        f"Logged at {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}."
    )

    await fub_service.post_note(
        api_key=api_key,
        person_id=int(fub_person_id),
        body="\n".join(body_lines),
        subject="UpSprint.io sprint completed",
        is_html=False,
    )



# ============================================
# Hot Leads inbox  (webhook-fed)
# ============================================
@router.get("/api/integrations/fub/hot-leads")
async def get_hot_leads_inbox(request: Request, limit: int = 25):
    """List the most recent webhook-delivered hot leads for this user, hydrated
    with current FUB person details so the UI can show name/stage/contact."""
    user = await _get_user(request)
    api_key = await get_user_fub_key(user["user_id"])
    rows = await db.fub_hot_leads.find(
        {"user_id": user["user_id"]},
        {"_id": 0, "raw": 0},
    ).sort("received_at", -1).limit(int(limit)).to_list(int(limit))

    hydrated = []
    for r in rows:
        person = None
        if api_key and r.get("fub_person_id"):
            person = await fub_service.fetch_person(api_key, r["fub_person_id"])
        if person:
            hydrated.append({
                "fub_person_id": r["fub_person_id"],
                "event": r.get("event"),
                "received_at": r.get("received_at"),
                "dismissed": bool(r.get("dismissed")),
                "name": fub_service.lead_display_name(person),
                "email": fub_service.lead_primary_email(person),
                "phone": fub_service.lead_primary_phone(person),
                "stage": person.get("stage"),
                "tags": person.get("tags") or [],
            })
        else:
            hydrated.append({
                "fub_person_id": r["fub_person_id"],
                "event": r.get("event"),
                "received_at": r.get("received_at"),
                "dismissed": bool(r.get("dismissed")),
                "name": "Lead unavailable",
                "email": None,
                "phone": None,
                "stage": None,
                "tags": [],
            })
    return {"hot_leads": hydrated}


@router.post("/api/integrations/fub/hot-leads/{person_id}/dismiss")
async def dismiss_hot_lead(person_id: int, request: Request):
    user = await _get_user(request)
    await db.fub_hot_leads.update_one(
        {"user_id": user["user_id"], "fub_person_id": person_id},
        {"$set": {"dismissed": True, "dismissed_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"dismissed": True}


# ============================================
# Relationship Management, daily outreach roster
# ============================================
def _today_iso(tz_str: str = "UTC") -> str:
    """User-local date, but for slicing we always compute against UTC days."""
    return datetime.now(timezone.utc).date().isoformat()


def _business_days_between(start: date, end: date) -> int:
    """Calendar days strictly between start and end (inclusive of end, exclusive of start).
    Outreach now runs 7 days a week, every day counts toward cycle progress."""
    if end <= start:
        return 0
    return (end - start).days


def _business_days_in_cycle(cycle_days: int) -> int:
    """Outreach runs 7 days a week. Every calendar day in the cycle is a working day."""
    return max(1, int(cycle_days))


# ----- Six-Touch helpers -----
SIX_TOUCH_ORDER = ["text", "fb_dm", "ig_dm", "linkedin", "call", "note"]

SIX_TOUCH_LABELS = {
    "text": "Text",
    "fb_dm": "Facebook DM",
    "ig_dm": "Instagram DM",
    "linkedin": "LinkedIn",
    "call": "Phone Call",
    "note": "Handwritten Note",
}

# Tier multiplier for the per-contact cycle length. Lower tiers = faster cycle = more frequent.
TIER_MULTIPLIER = {1: 0.5, 2: 1.0, 3: 1.5, 4: 2.0}


def _person_tier(p: dict, use_tiers: bool) -> int:
    """Read tier 1-4 from FUB tags ('Tier 1' / 'tier 1' / 'TIER 1'). Default 2."""
    if not use_tiers:
        return 2
    tags = p.get("tags") or []
    for t in tags:
        s = str(t).strip().lower()
        if s.startswith("tier "):
            try:
                n = int(s.split(" ", 1)[1])
                if 1 <= n <= 4:
                    return n
            except (ValueError, IndexError):
                continue
    return 2


def _cycle_id(anchor: date, cycle_days: int, today: date) -> str:
    """Stable id for the current cycle window starting at anchor."""
    diff = max(0, (today - anchor).days)
    idx = diff // max(1, cycle_days)
    return f"{anchor.isoformat()}_c{idx}"


def _cycle_window(anchor: date, cycle_days: int, today: date) -> tuple[date, date]:
    """Start and end (inclusive) of the cycle window today belongs to."""
    diff = max(0, (today - anchor).days)
    idx = diff // max(1, cycle_days)
    start = anchor + timedelta(days=idx * cycle_days)
    end = start + timedelta(days=cycle_days - 1)
    return start, end


# ----- Google Contacts birthday cross-match -----
def _normalize_phone(s: Optional[str]) -> str:
    """Strip everything except digits. Used to match FUB ↔ Google contacts when
    formatting differs ('(555) 123-4567' vs '+15551234567')."""
    if not s:
        return ""
    digits = "".join(ch for ch in s if ch.isdigit())
    # Drop leading '1' for US numbers so '+15551234567' matches '5551234567'
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    return digits


async def _build_birthday_lookup(user_id: str, today: date, window_days: int = 30) -> Dict[str, Dict[str, Any]]:
    """Build a {email_or_phone → {days_away, month, day, turning_age, name}} map
    from google_contacts whose next birthday falls within `window_days`.
    Returns empty dict if user has no synced contacts (silent-fail)."""
    cur = db.google_contacts.find(
        {"user_id": user_id, "birthday": {"$exists": True, "$ne": None}},
        {"_id": 0, "name": 1, "given_name": 1, "emails": 1, "phones": 1, "birthday": 1, "photo_url": 1},
    )
    lookup: Dict[str, Dict[str, Any]] = {}
    async for c in cur:
        bd = c.get("birthday") or {}
        m = bd.get("month")
        d = bd.get("day")
        if not m or not d:
            continue
        try:
            candidate = date(today.year, int(m), int(d))
        except ValueError:
            continue
        if candidate < today:
            try:
                candidate = date(today.year + 1, int(m), int(d))
            except ValueError:
                continue
        delta = (candidate - today).days
        if delta < 0 or delta > window_days:
            continue
        turning_age = None
        if bd.get("year"):
            try:
                turning_age = candidate.year - int(bd["year"])
            except (TypeError, ValueError):
                pass
        meta = {
            "days_away": delta,
            "month": int(m),
            "day": int(d),
            "turning_age": turning_age,
            "google_name": c.get("name") or c.get("given_name"),
        }
        for e in c.get("emails") or []:
            v = (e.get("email") or "").strip().lower()
            if v:
                lookup[f"e:{v}"] = meta
        for p in c.get("phones") or []:
            v = _normalize_phone(p.get("phone"))
            if v:
                lookup[f"p:{v}"] = meta
    return lookup


def _attach_birthday(contact: Dict[str, Any], lookup: Dict[str, Dict[str, Any]]) -> None:
    """Mutate `contact` in place with birthday_in_days / birthday_label / birthday_turning_age
    when its email or phone matches a synced Google contact's upcoming birthday."""
    if not lookup:
        return
    email = (contact.get("email") or "").strip().lower()
    phone = _normalize_phone(contact.get("phone"))
    hit = None
    if email and f"e:{email}" in lookup:
        hit = lookup[f"e:{email}"]
    elif phone and f"p:{phone}" in lookup:
        hit = lookup[f"p:{phone}"]
    if not hit:
        return
    days = hit["days_away"]
    if days == 0:
        label = "Birthday today"
    elif days == 1:
        label = "Birthday tomorrow"
    else:
        label = f"Birthday in {days} days"
    contact["birthday_in_days"] = days
    contact["birthday_label"] = label
    contact["birthday_month"] = hit["month"]
    contact["birthday_day"] = hit["day"]
    contact["birthday_turning_age"] = hit["turning_age"]


@router.post("/api/integrations/fub/outreach/config")
async def set_outreach_config(payload: OutreachConfig, request: Request):
    """Save which FUB tag drives the user's daily relationship-management roster
    and the chosen method (simple cycle or six-touch nurturing)."""
    user = await _get_user(request)
    if user.get("fub_api_key_encrypted") is None:
        raise HTTPException(status_code=400, detail="Connect Follow Up Boss first")

    method = payload.method or "simple"
    if method not in ("simple", "six-touch"):
        raise HTTPException(status_code=400, detail="method must be 'simple' or 'six-touch'")

    if method == "simple" and payload.cycle_days not in (30, 60):
        raise HTTPException(status_code=400, detail="cycle_days must be 30 or 60")
    if method == "six-touch" and payload.cycle_months not in (6, 12):
        raise HTTPException(status_code=400, detail="cycle_months must be 6 or 12")

    api_key = fub_service.decrypt_api_key(user["fub_api_key_encrypted"])
    if not api_key:
        raise HTTPException(status_code=500, detail="FUB key could not be decrypted")

    # Verify the tag exists by fetching count
    probe = await fub_service.fetch_people_by_tag(api_key, payload.tag, limit=1)
    if probe["total"] == 0:
        raise HTTPException(
            status_code=400,
            detail=f"No FUB contacts found with tag \"{payload.tag}\". Tag your top contacts in FUB and try again.",
        )

    # If anchor not yet set OR config changes meaningfully, reset anchor to today
    existing = (user.get("fub") or {}).get("outreach") or {}
    same_tag = existing.get("tag") == payload.tag
    same_method = existing.get("method", "simple") == method
    if method == "simple":
        same_cycle = existing.get("cycle_days") == payload.cycle_days
    else:
        same_cycle = existing.get("cycle_months") == payload.cycle_months
    anchor_date = (
        existing.get("anchor_date")
        if (same_tag and same_cycle and same_method)
        else _today_iso()
    )

    outreach = {
        "tag": payload.tag,
        "method": method,
        "cycle_days": payload.cycle_days,
        "cycle_months": payload.cycle_months,
        "use_tiers": bool(payload.use_tiers),
        "smart_resort": bool(payload.smart_resort),
        "anchor_date": anchor_date,
        "roster_count": probe["total"],
        "synced_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"fub.outreach": outreach}},
    )
    return {"outreach": outreach}


@router.delete("/api/integrations/fub/outreach/config")
async def clear_outreach_config(request: Request):
    user = await _get_user(request)
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$unset": {"fub.outreach": ""}},
    )
    return {"cleared": True}


@router.get("/api/integrations/fub/outreach/today")
async def outreach_today(request: Request, batches: int = 0):
    """Return today's slice of contacts to reach out to.
    For 'simple' method: alphabetical slice across the cycle.
    For 'six-touch' method: contacts with overdue next-touch, ordered by overdue.

    `batches` (>=0) extends today's prescribed slice by N additional batches of
    the same size. batches=0 returns the standard prescribed slice; batches=1
    returns ~2x; batches=2 returns ~3x; etc. Resets to 0 each new day on the
    frontend (state-only, never persisted server-side).
    """
    user = await _get_user(request)
    enc = user.get("fub_api_key_encrypted")
    if not enc:
        raise HTTPException(status_code=400, detail="Follow Up Boss is not connected")
    api_key = fub_service.decrypt_api_key(enc)
    if not api_key:
        raise HTTPException(status_code=500, detail="FUB key could not be decrypted")

    config = (user.get("fub") or {}).get("outreach")
    if not config or not config.get("tag"):
        raise HTTPException(status_code=400, detail="Outreach roster not configured")

    extra_batches = max(0, min(50, int(batches)))  # safety: cap at 50 batches

    method = config.get("method") or "simple"
    if method == "six-touch":
        return await _outreach_today_six_touch(user, api_key, config, extra_batches=extra_batches)
    return await _outreach_today_simple(user, api_key, config, extra_batches=extra_batches)


async def _outreach_today_simple(user: dict, api_key: str, config: dict, extra_batches: int = 0) -> dict:
    """Original alphabetical-slice cycling logic.
    `extra_batches` extends the slice by N additional batches of slice_size."""
    tag = config["tag"]
    cycle_days = int(config.get("cycle_days") or 30)
    anchor_iso = config.get("anchor_date") or _today_iso()
    anchor = date.fromisoformat(anchor_iso)
    today = datetime.now(timezone.utc).date()

    # Refresh total count (cheap; limit=1) so the slice math reflects current roster
    head = await fub_service.fetch_people_by_tag(api_key, tag, limit=1)
    total = head["total"]
    if total <= 0:
        return {
            "tag": tag,
            "cycle_days": cycle_days,
            "anchor_date": anchor_iso,
            "today_date": today.isoformat(),
            "roster_count": 0,
            "is_business_day": True,
            "day_of_cycle": 0,
            "business_days_in_cycle": _business_days_in_cycle(cycle_days),
            "slice_size": 0,
            "contacts": [],
            "touched_today_count": 0,
        }

    bd_total = _business_days_in_cycle(cycle_days)
    slice_size = max(1, math.ceil(total / bd_total))

    is_business_day = True

    # Outreach runs 7 days a week. Day index = number of calendar days since anchor.
    bdays_since_anchor = _business_days_between(anchor, today)
    if anchor == today:
        day_index = 0
    else:
        day_index = bdays_since_anchor % bd_total
    offset = day_index * slice_size
    # Extra batches extend today's slice by N additional batches of slice_size.
    fetch_limit = slice_size * (1 + max(0, extra_batches))
    # Cap so we don't try to fetch past the end of the roster
    fetch_limit = min(fetch_limit, max(1, total - offset))
    page = await fub_service.fetch_people_by_tag(
        api_key, tag, sort="lastName", offset=offset, limit=fetch_limit
    )
    contacts_raw = page["people"]

    # Determine which person_ids the user has already touched today
    today_iso = today.isoformat()
    touched_rows = await db.relationship_touches.find(
        {
            "user_id": user["user_id"],
            "date": today_iso,
            "action": {"$ne": "skipped"},
        },
        {"_id": 0, "fub_person_id": 1},
    ).to_list(500)
    ultradia_touched_ids = {r["fub_person_id"] for r in touched_rows}

    # Skipped contacts today, also hide from the roster (user said "skip
    # means I'm done with them today; stop showing me this card").
    skipped_rows = await db.relationship_touches.find(
        {
            "user_id": user["user_id"],
            "date": today_iso,
            "action": "skipped",
        },
        {"_id": 0, "fub_person_id": 1},
    ).to_list(500)
    skipped_today_ids = {r["fub_person_id"] for r in skipped_rows}

    smart_resort = bool(config.get("smart_resort"))

    def _last_comm_ts(p):
        """Sortable timestamp from lastCommunication.date, None becomes oldest."""
        lc = p.get("lastCommunication") or {}
        d = lc.get("date") or ""
        return d  # ISO strings sort alphabetically; '' floats to top

    if smart_resort and contacts_raw:
        contacts_raw = sorted(contacts_raw, key=_last_comm_ts)

    # Cross-match Google Contacts birthdays once for this slice
    bday_lookup = await _build_birthday_lookup(user["user_id"], today, window_days=30)

    contacts = []
    fub_touched_count = 0
    for p in contacts_raw:
        pid = p.get("id")
        # Detect FUB-side touch today: lastCommunication.date in today's UTC date AND direction outgoing
        lc = p.get("lastCommunication") or {}
        lc_date = (lc.get("date") or "")[:10]
        lc_direction = (lc.get("direction") or "").lower()
        fub_touched_today = (
            lc_date == today_iso and lc_direction in ("outgoing", "out", "outbound")
        )
        ultradia_touched = pid in ultradia_touched_ids
        skipped_today = pid in skipped_today_ids

        # Combined source flag
        if ultradia_touched and fub_touched_today:
            touch_source = "both"
        elif ultradia_touched:
            touch_source = "ultradia"
        elif fub_touched_today:
            touch_source = "fub"
            fub_touched_count += 1
        elif skipped_today:
            touch_source = "skipped"
        else:
            touch_source = None

        contact_row = {
            "id": pid,
            "name": fub_service.lead_display_name(p),
            "email": fub_service.lead_primary_email(p),
            "phone": fub_service.lead_primary_phone(p),
            "stage": p.get("stage"),
            "tags": p.get("tags") or [],
            "last_communication": p.get("lastCommunication"),
            "touched_today": ultradia_touched or fub_touched_today or skipped_today,
            "touch_source": touch_source,
        }
        _attach_birthday(contact_row, bday_lookup)
        contacts.append(contact_row)

    return {
        "tag": tag,
        "method": "simple",
        "cycle_days": cycle_days,
        "smart_resort": smart_resort,
        "anchor_date": anchor_iso,
        "today_date": today.isoformat(),
        "roster_count": total,
        "is_business_day": is_business_day,
        "day_of_cycle": (day_index + 1) if day_index >= 0 else 0,
        "business_days_in_cycle": bd_total,
        "slice_size": slice_size,
        "batch_size": slice_size,
        "loaded_batches": 1 + extra_batches,
        "has_more": (offset + fetch_limit) < total,
        "contacts": contacts,
        "touched_today_count": len(ultradia_touched_ids) + fub_touched_count,
        "touched_via_fub_count": fub_touched_count,
    }


async def _outreach_today_six_touch(user: dict, api_key: str, config: dict, extra_batches: int = 0) -> dict:
    """Six-touch nurturing: each contact gets 6 channel-rotated touches per cycle.
    The daily slice surfaces contacts whose next touch is overdue, sorted by overdue.
    """
    tag = config["tag"]
    cycle_months = int(config.get("cycle_months") or 6)
    cycle_days = cycle_months * 30  # approximate
    use_tiers = bool(config.get("use_tiers"))
    anchor_iso = config.get("anchor_date") or _today_iso()
    anchor = date.fromisoformat(anchor_iso)
    today = datetime.now(timezone.utc).date()
    today_iso = today.isoformat()

    # Window for the current cycle iteration
    window_start, window_end = _cycle_window(anchor, cycle_days, today)
    cycle_id = _cycle_id(anchor, cycle_days, today)

    # Pull the FULL roster (we paginate through pages of 100)
    all_people: List[Dict[str, Any]] = []
    offset = 0
    page_size = 100
    while True:
        page = await fub_service.fetch_people_by_tag(
            api_key, tag, sort="lastName", offset=offset, limit=page_size
        )
        people = page["people"]
        all_people.extend(people)
        if len(people) < page_size or len(all_people) >= 2000:  # safety cap
            break
        offset += page_size

    total = len(all_people)
    if total == 0:
        return {
            "tag": tag,
            "method": "six-touch",
            "cycle_months": cycle_months,
            "cycle_days": cycle_days,
            "use_tiers": use_tiers,
            "anchor_date": anchor_iso,
            "today_date": today_iso,
            "cycle_id": cycle_id,
            "cycle_start": window_start.isoformat(),
            "cycle_end": window_end.isoformat(),
            "roster_count": 0,
            "is_business_day": True,
            "slice_size": 0,
            "contacts": [],
            "touched_today_count": 0,
            "touch_type_breakdown": {t: 0 for t in SIX_TOUCH_ORDER},
        }

    # Pull all this-cycle touches for this user (one query)
    cycle_rows = await db.relationship_touches.find(
        {
            "user_id": user["user_id"],
            "cycle_id": cycle_id,
            "action": {"$ne": "skipped"},
        },
        {"_id": 0, "fub_person_id": 1, "touch_type": 1, "date": 1},
    ).to_list(20000)

    # Skipped today (excluded from cycle progress, but used to hide contacts
    # from today's slice, user said "skip means stop showing me this card").
    skipped_today_rows = await db.relationship_touches.find(
        {
            "user_id": user["user_id"],
            "date": today_iso,
            "action": "skipped",
        },
        {"_id": 0, "fub_person_id": 1},
    ).to_list(500)
    skipped_today_ids = {r["fub_person_id"] for r in skipped_today_rows}

    # Map: person_id -> { completed: {touch_types}, last_touch_date: iso, last_touch_type, today_count }
    from collections import defaultdict
    progress: Dict[int, Dict[str, Any]] = defaultdict(lambda: {
        "completed": set(),
        "last_touch_date": None,
        "last_touch_type": None,
        "touched_today": False,
        "touched_today_type": None,
    })
    today_touch_count = 0
    breakdown = {t: 0 for t in SIX_TOUCH_ORDER}
    for r in cycle_rows:
        pid = r.get("fub_person_id")
        ttype = r.get("touch_type")
        rdate = r.get("date") or ""
        if not pid or not ttype:
            continue
        prog = progress[pid]
        prog["completed"].add(ttype)
        if rdate > (prog["last_touch_date"] or ""):
            prog["last_touch_date"] = rdate
            prog["last_touch_type"] = ttype
        if rdate == today_iso:
            prog["touched_today"] = True
            prog["touched_today_type"] = ttype
            today_touch_count += 1
        if ttype in breakdown:
            breakdown[ttype] += 1

    # Build per-contact view + compute "overdue days" for sorting
    contacts: List[Dict[str, Any]] = []
    cycle_total_days = max(1, (window_end - window_start).days + 1)
    # Cross-match Google Contacts birthdays once for the full roster
    bday_lookup = await _build_birthday_lookup(user["user_id"], today, window_days=30)
    for p in all_people:
        pid = p.get("id")
        prog = progress.get(pid) or {
            "completed": set(),
            "last_touch_date": None,
            "last_touch_type": None,
            "touched_today": False,
            "touched_today_type": None,
        }
        completed = list(prog["completed"]) if isinstance(prog["completed"], set) else list(prog["completed"])
        completed_ordered = [t for t in SIX_TOUCH_ORDER if t in completed]
        next_remaining = [t for t in SIX_TOUCH_ORDER if t not in completed]
        next_touch = next_remaining[0] if next_remaining else None

        tier = _person_tier(p, use_tiers)
        tier_mult = TIER_MULTIPLIER.get(tier, 1.0)
        # Personal cycle length in days for this contact
        personal_cycle_days = max(30, int(round(cycle_total_days * tier_mult)))
        # Touches per cycle = 6, so spacing between touches:
        spacing_days = max(7, int(round(personal_cycle_days / 6)))

        # When is next touch due?
        last_iso = prog["last_touch_date"]
        if last_iso:
            try:
                last_dt = date.fromisoformat(last_iso)
                next_due = last_dt + timedelta(days=spacing_days)
            except ValueError:
                next_due = today
        else:
            # Never touched in this cycle: due on cycle start (so all are immediately due at cycle reset)
            next_due = window_start

        days_overdue = (today - next_due).days  # negative => not yet due
        is_due = days_overdue >= 0
        is_complete = next_touch is None
        skipped_today = pid in skipped_today_ids

        contact_row = {
            "id": pid,
            "name": fub_service.lead_display_name(p),
            "email": fub_service.lead_primary_email(p),
            "phone": fub_service.lead_primary_phone(p),
            "stage": p.get("stage"),
            "tags": p.get("tags") or [],
            "tier": tier,
            "completed_touches": completed_ordered,
            "completed_count": len(completed_ordered),
            "next_touch_type": next_touch,
            "is_cycle_complete": is_complete,
            "last_touch_date": last_iso,
            "last_touch_type": prog["last_touch_type"],
            "next_due_date": next_due.isoformat(),
            "days_overdue": days_overdue,
            "is_due": is_due,
            "touched_today": bool(prog["touched_today"]) or skipped_today,
            "touched_today_type": prog["touched_today_type"],
            "skipped_today": skipped_today,
        }
        _attach_birthday(contact_row, bday_lookup)
        contacts.append(contact_row)

    # Sort: due-today first by overdue desc, then not-yet-due by ascending due-date.
    # Completed-cycle contacts go last.
    def _sort_key(c):
        if c["is_cycle_complete"]:
            return (2, 0, c["name"].lower() if c.get("name") else "")
        if c["is_due"]:
            return (0, -c["days_overdue"], c["name"].lower() if c.get("name") else "")
        return (1, c["next_due_date"], c["name"].lower() if c.get("name") else "")

    contacts.sort(key=_sort_key)

    # Daily slice: contacts that are DUE today (cap at the per-day target × loaded_batches).
    # Skipped-today contacts are excluded from the slice (user said "stop showing
    # me this card after I skip"), but still counted in `due_count`.
    # Outreach runs 7 days a week, slice across all calendar days in the cycle.
    bd_total = max(1, cycle_total_days)
    daily_target = max(5, math.ceil((total * 6) / bd_total))  # 6 touches per cycle
    due_contacts = [
        c for c in contacts
        if c["is_due"] and not c["is_cycle_complete"] and not c.get("skipped_today")
    ]
    loaded_batches = 1 + max(0, extra_batches)
    extended_target = daily_target * loaded_batches
    today_slice = due_contacts[:extended_target]

    return {
        "tag": tag,
        "method": "six-touch",
        "cycle_months": cycle_months,
        "cycle_days": cycle_total_days,
        "use_tiers": use_tiers,
        "anchor_date": anchor_iso,
        "today_date": today_iso,
        "cycle_id": cycle_id,
        "cycle_start": window_start.isoformat(),
        "cycle_end": window_end.isoformat(),
        "roster_count": total,
        "is_business_day": True,
        "slice_size": len(today_slice),
        "daily_target": daily_target,
        "batch_size": daily_target,
        "loaded_batches": loaded_batches,
        "has_more": len(today_slice) < len(due_contacts),
        "due_count": len(due_contacts),
        "contacts": today_slice,
        "all_contacts_count": len(contacts),
        "touched_today_count": today_touch_count,
        "touch_type_breakdown": breakdown,
    }


@router.post("/api/integrations/fub/outreach/log")
async def log_outreach_touch(payload: TouchLogRequest, request: Request):
    """Record a touch on a contact. Posts a Note back to FUB. Tracks for analytics."""
    user = await _get_user(request)
    api_key = await get_user_fub_key(user["user_id"])
    if not api_key:
        raise HTTPException(status_code=400, detail="Follow Up Boss is not connected")

    today_iso = datetime.now(timezone.utc).date().isoformat()
    now_iso = datetime.now(timezone.utc).isoformat()

    # Resolve touch_type for six-touch mode (explicit field wins, else infer from action)
    six_touch_alias = {
        "called": "call", "texted": "text", "emailed": None, "noted": "note",
        "text": "text", "fb_dm": "fb_dm", "ig_dm": "ig_dm",
        "linkedin": "linkedin", "call": "call", "note": "note",
    }
    touch_type = payload.touch_type or six_touch_alias.get(payload.action)

    # Determine current cycle id for six-touch tracking
    cfg = (user.get("fub") or {}).get("outreach") or {}
    cycle_id = None
    if cfg.get("method") == "six-touch":
        anchor_iso = cfg.get("anchor_date") or today_iso
        try:
            anchor = date.fromisoformat(anchor_iso)
        except ValueError:
            anchor = datetime.now(timezone.utc).date()
        cycle_days = int(cfg.get("cycle_months") or 6) * 30
        cycle_id = _cycle_id(anchor, cycle_days, datetime.now(timezone.utc).date())

    # Persist locally (idempotent per user+person+day+action)
    set_doc = {
        "user_id": user["user_id"],
        "fub_person_id": payload.person_id,
        "date": today_iso,
        "action": payload.action,
        "note": payload.note,
        "logged_at": now_iso,
    }
    if touch_type:
        set_doc["touch_type"] = touch_type
    if cycle_id:
        set_doc["cycle_id"] = cycle_id

    await db.relationship_touches.update_one(
        {
            "user_id": user["user_id"],
            "fub_person_id": payload.person_id,
            "date": today_iso,
            "action": payload.action,
        },
        {"$set": set_doc},
        upsert=True,
    )

    # Post a Note back to FUB (skip if user only marked it as "skipped")
    if payload.action != "skipped":
        action_label = {
            "called": "Called",
            "texted": "Texted",
            "emailed": "Emailed",
            "noted": "Touched",
            "text": "Texted",
            "fb_dm": "Sent Facebook DM",
            "ig_dm": "Sent Instagram DM",
            "linkedin": "Engaged on LinkedIn",
            "call": "Called",
            "note": "Sent handwritten note",
        }.get(payload.action, "Reached out to")
        suffix = ""
        if cycle_id and touch_type:
            # Show progress like "Touch 3 of 6 (Six-Touch nurturing)"
            order = SIX_TOUCH_ORDER.index(touch_type) + 1 if touch_type in SIX_TOUCH_ORDER else None
            if order:
                suffix = f", Touch {order} of 6 (Six-Touch nurturing)"
        body_lines = [
            f"UpSprint.io Relationship Management: {action_label}{suffix}.",
        ]
        if payload.note:
            body_lines.append("")
            body_lines.append(payload.note)
        await fub_service.post_note(
            api_key=api_key,
            person_id=payload.person_id,
            body="\n".join(body_lines),
            subject=f"{action_label} (UpSprint.io)",
            is_html=False,
        )

    return {
        "logged": True,
        "date": today_iso,
        "action": payload.action,
        "touch_type": touch_type,
        "cycle_id": cycle_id,
    }


# Verbatim guide content, exposed as a single endpoint so we don't duplicate strings on the frontend.
SIX_TOUCH_TEMPLATES = [
    {
        "type": "text",
        "order": 1,
        "label": "Authentic Text",
        "channel": "SMS / Text Message",
        "month_a": 1,
        "month_b": 7,
        "template": "Hi [Name]! I was thinking about you today and wondering how you've been. Would you be up for grabbing coffee sometime soon? I'd love to catch up and hear what's new in your world.",
        "principles": [
            "Personal and genuine opening",
            "Shows they've been on your mind",
            "Low-pressure invitation",
            "Focus on them, not you",
        ],
        "tips": [
            "Reference something specific about them when possible",
            "Adjust tone based on your relationship depth",
            "Be flexible with the meeting format (coffee, lunch, walk, etc.)",
        ],
    },
    {
        "type": "fb_dm",
        "order": 2,
        "label": "Observant Facebook DM",
        "channel": "Facebook Messenger",
        "month_a": 2,
        "month_b": 8,
        "template": "Saw your post about [specific detail], that made me smile! You always find the most interesting [places/activities/perspectives]. How did you discover that?",
        "alt_templates": [
            "Your recent photos from [location] looked incredible. I had no idea you were into [hobby/activity]. What got you started with that?",
            "That article you shared about [topic] really resonated with me. I never thought about it that way before. What drew you to that perspective?",
        ],
        "principles": [
            "Reference something specific they posted",
            "Show genuine curiosity about their interests",
            "Ask a follow-up question that invites conversation",
            "Avoid generic comments like \"Great post!\"",
        ],
        "tips": [
            "Spend 5-10 minutes weekly reviewing posts from your relationship list",
            "Look for posts that genuinely interest or surprise you",
            "Comment authentically, not just to check a box",
        ],
    },
    {
        "type": "ig_dm",
        "order": 3,
        "label": "Engaging Instagram DM",
        "channel": "Instagram Direct Message",
        "month_a": 3,
        "month_b": 9,
        "template": "Your story about [specific content] cracked me up! I can totally relate, I had a similar experience with [brief personal connection]. How do you always find the humor in these situations?",
        "alt_templates": [
            "That reel about [topic] was spot-on! You should consider a career in comedy writing. Seriously though, where do you come up with this stuff?",
            "Loved your post about [specific detail]. You have such a unique way of looking at things. I'm curious, what inspired that perspective?",
        ],
        "principles": [
            "Reference specific content (story, reel, or post)",
            "Include appropriate humor or light-heartedness",
            "Personal connection when possible",
            "Genuine curiosity about their creativity or perspective",
        ],
        "tips": [
            "Stories offer great conversation starters",
            "Reels show personality and humor",
            "Pay attention to their interests and hobbies shown in posts",
        ],
    },
    {
        "type": "linkedin",
        "order": 4,
        "label": "Strategic LinkedIn Engagement",
        "channel": "LinkedIn",
        "month_a": 4,
        "month_b": 10,
        "template": "Hi [Name], I believe we met through [mutual connection/event]. I was impressed by your insights on [specific topic]. Would love to connect and stay in touch professionally.",
        "alt_templates": [
            "[Name] brings a unique combination of [specific strength] and [specific strength] to everything they do. I've had the pleasure of knowing [him/her] for [timeframe], and I'm consistently impressed by [specific example]. Anyone would be fortunate to work with someone of [his/her] caliber.",
        ],
        "principles": [
            "Professional but warm tone",
            "Specific references to their expertise or character",
            "Adds value to their professional presence",
            "No immediate business agenda",
        ],
        "tips": [
            "Focus on their professional achievements",
            "Highlight their expertise and character",
            "Build their professional brand, not yours",
            "Options: write an unsolicited recommendation, comment thoughtfully, or share with authentic commentary",
        ],
    },
    {
        "type": "call",
        "order": 5,
        "label": "Personal Phone Call",
        "channel": "Phone",
        "month_a": 5,
        "month_b": 11,
        "template": "Hi [Name], it's [Your Name]. I hope I'm not catching you at a bad time? I was just thinking about you and wanted to hear your voice. How have you been?",
        "principles": [
            "Warm, personal approach",
            "Allow for natural conversation flow",
            "Optional event invitation (not required)",
            "Focus on reconnection, not business",
            "Be prepared to have a genuine conversation",
        ],
        "tips": [
            "Call when you have time to talk",
            "Be prepared for voicemail with a warm message",
            "Don't rush the conversation",
            "End naturally, not abruptly",
            "Optional invite ideas: networking events, charity fundraisers, concerts, seminars",
        ],
    },
    {
        "type": "note",
        "order": 6,
        "label": "Handwritten Gratitude Note",
        "channel": "Physical mail",
        "month_a": 6,
        "month_b": 12,
        "template": (
            "Dear [Name],\n\n"
            "I was reflecting recently on the people who have made a positive impact on my life, "
            "and you immediately came to mind. Your [specific quality, kindness, wisdom, sense of humor, etc.] "
            "has always stood out to me.\n\n"
            "I want you to know how grateful I am to have you in my life. Whether it's "
            "[specific example of your relationship/interaction], you've contributed to my success and happiness "
            "in ways you might not even realize.\n\n"
            "Thank you for being the wonderful person you are. I'm fortunate to call you [friend/colleague/etc.].\n\n"
            "With sincere appreciation,\n[Your signature]"
        ),
        "principles": [
            "Handwritten on quality stationery",
            "Specific gratitude and examples",
            "Personal and heartfelt tone",
            "No business agenda mentioned",
            "Mailed to their home address",
        ],
        "tips": [
            "Invest in quality stationery and a good pen",
            "Write when you're in a genuinely grateful mindset",
            "Include specific memories or qualities",
            "Mail promptly after writing",
        ],
    },
]

BUSINESS_RESPONSE_SCRIPT = (
    "My business is doing very well. The market is always evolving. However, I can thrive "
    "in every market condition because I work entirely by referral. I am so grateful for those "
    "like yourself who have supported me by referring me business over the last many years."
)


@router.get("/api/integrations/fub/outreach/templates")
async def outreach_templates(request: Request):
    """Return verbatim guide templates and the business-conversation response."""
    await _get_user(request)
    return {
        "touches": SIX_TOUCH_TEMPLATES,
        "business_response": BUSINESS_RESPONSE_SCRIPT,
        "core_values": [
            "Authenticity First: Every touch must feel genuine and personal",
            "Curiosity Over Agenda: Show real interest in their lives",
            "Humor When Appropriate: Light-heartedness builds connection",
            "Significance Bestowal: Make each person feel valued and important",
        ],
    }


@router.get("/api/integrations/fub/outreach/stats")
async def outreach_stats(request: Request, days: int = 30):
    """Daily, weekly, and cycle-to-date counts of relationship touches."""
    user = await _get_user(request)
    days = max(1, min(int(days), 365))
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=days - 1)

    rows = await db.relationship_touches.find(
        {
            "user_id": user["user_id"],
            "date": {"$gte": start.isoformat()},
            "action": {"$ne": "skipped"},
        },
        {"_id": 0, "date": 1, "action": 1, "fub_person_id": 1},
    ).to_list(5000)

    by_day: Dict[str, int] = {}
    unique_people = set()
    for r in rows:
        by_day[r["date"]] = by_day.get(r["date"], 0) + 1
        unique_people.add(r["fub_person_id"])

    today_count = by_day.get(today.isoformat(), 0)
    week_start = today - timedelta(days=today.weekday())
    this_week = sum(c for d, c in by_day.items() if d >= week_start.isoformat())

    daily_series = []
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        daily_series.append({"date": d, "count": by_day.get(d, 0)})

    return {
        "today": today_count,
        "this_week": this_week,
        "total": len(rows),
        "unique_people": len(unique_people),
        "daily_series": daily_series,
    }



# ============================================
# Public aggregate stats, used by the homepage integrations strip
# ============================================
@router.get("/api/integrations/stats")
async def public_integration_stats():
    """
    Aggregate activity counts for the public homepage. No auth, these numbers
    are intentionally low-precision (counts only, no user-identifying info).

    Returns counts for both the last 7 days AND all time. Frontend chooses
    which to display based on what reads best.
    """
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()

    # FUB: relationship_touches (Upsprint → FUB note posts + Upsprint outreach logs)
    fub_week = await db.relationship_touches.count_documents(
        {"logged_at": {"$gte": week_ago}, "action": {"$ne": "skipped"}}
    )
    fub_total = await db.relationship_touches.count_documents(
        {"action": {"$ne": "skipped"}}
    )

    # Google Calendar proxy: sprints logged (every sprint anchors against a calendar slot)
    sprints_week = await db.sprint_logs.count_documents(
        {"created_at": {"$gte": week_ago}}
    )
    sprints_total = await db.sprint_logs.estimated_document_count()

    # Google Tasks proxy: commitments created (tasks promoted into Upsprint)
    commitments_week = await db.commitments.count_documents(
        {"created_at": {"$gte": week_ago}}
    )
    commitments_total = await db.commitments.estimated_document_count()

    # Claude AI: cognitive_sessions (every Weekly Strategic Session + AI Sprint Coach hit)
    ai_week = await db.cognitive_sessions.count_documents(
        {"created_at": {"$gte": week_ago}}
    )
    ai_total = await db.cognitive_sessions.estimated_document_count()

    return {
        "fub": {"week": fub_week, "total": fub_total},
        "calendar": {"week": sprints_week, "total": sprints_total},
        "tasks": {"week": commitments_week, "total": commitments_total},
        "claude": {"week": ai_week, "total": ai_total},
    }


@router.get("/api/integrations/fub/outreach/streak")
async def outreach_streak(request: Request):
    """
    Current and longest consecutive-day streaks of relationship outreach.
    A day counts toward the streak if at least one non-skipped touch was logged
    via Upsprint. Outreach runs 7 days a week, every calendar day counts.
    """
    user = await _get_user(request)
    today = datetime.now(timezone.utc).date()

    # Pull every distinct date the user has logged a non-skipped touch
    rows = await db.relationship_touches.find(
        {"user_id": user["user_id"], "action": {"$ne": "skipped"}},
        {"_id": 0, "date": 1},
    ).to_list(5000)
    active_days = {r["date"] for r in rows}

    # CURRENT STREAK, anchor at today. If today isn't yet active, roll back
    # one calendar day so users don't "lose" their streak mid-morning while
    # today is still in progress.
    anchor = today
    if anchor.isoformat() not in active_days:
        anchor = anchor - timedelta(days=1)

    cur = 0
    cursor = anchor
    while cursor.isoformat() in active_days:
        cur += 1
        cursor = cursor - timedelta(days=1)

    # LONGEST STREAK, iterate over all active days in order
    sorted_days = sorted(active_days)
    longest = 0
    run = 0
    prev: Optional[date] = None
    for d_iso in sorted_days:
        d = date.fromisoformat(d_iso)
        if prev is None:
            run = 1
        elif (d - prev).days == 1:
            run += 1
        else:
            run = 1
        longest = max(longest, run)
        prev = d

    return {
        "current_streak": cur,
        "longest_streak": longest,
        "today_active": today.isoformat() in active_days,
        "today_is_business_day": True,
    }

"""Universal profile completion and guarded retroactive campaign endpoints."""
from __future__ import annotations

import html
import hashlib
import re
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

import pytz
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

router = APIRouter(prefix="/api", tags=["profile"])
_db = None
_get_user = None
_verify_admin = None

PROFILE_LINK = "https://upsprint.io/app?complete-profile=1"
CAMPAIGN_CONFIRMATION = "SEND PROFILE COMPLETION CAMPAIGN"
CAMPAIGN_KEY = "initial-profile-completion-2026"
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def init_profile_completion_router(db_handle, get_user, verify_admin):
    global _db, _get_user, _verify_admin
    _db, _get_user, _verify_admin = db_handle, get_user, verify_admin


class ProfileCompletionUpdate(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    timezone: str = Field(min_length=1, max_length=80)
    occupation: str = Field(min_length=1, max_length=120)

    @field_validator("first_name", "last_name", "timezone", "occupation")
    @classmethod
    def stripped(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field is required")
        return value


def _fields(user: dict) -> dict[str, Optional[str]]:
    return {
        "first_name": user.get("first_name"),
        "last_name": user.get("last_name"),
        "timezone": user.get("timezone"),
        "occupation": user.get("occupation"),
    }


def _missing(fields: dict) -> list[str]:
    return [key for key, value in fields.items() if not isinstance(value, str) or not value.strip()]


async def _google_prompt(user: dict) -> dict[str, bool]:
    """Describe the optional Google encouragement without a network refresh."""
    token_doc = await _db.google_tokens.find_one(
        {"user_id": user["user_id"]},
        {"_id": 0, "access_token": 1, "refresh_token": 1, "expires_at": 1},
    )
    def usable(access_token: Any, refresh_token: Any, expiry_value: Any) -> bool:
        if refresh_token:
            return True
        if not access_token or not expiry_value:
            return False
        try:
            expiry = datetime.fromisoformat(str(expiry_value).replace("Z", "+00:00"))
            if expiry.tzinfo is None:
                expiry = expiry.replace(tzinfo=timezone.utc)
            return expiry > datetime.now(timezone.utc)
        except (TypeError, ValueError):
            return False

    connected = usable(
        user.get("google_access_token"),
        user.get("google_refresh_token"),
        user.get("google_token_expires_at"),
    ) or usable(
        (token_doc or {}).get("access_token"),
        (token_doc or {}).get("refresh_token"),
        (token_doc or {}).get("expires_at"),
    )
    return {
        "eligible": user.get("auth_type") == "magic_link",
        "connected": connected,
    }


def _valid_email(value: Any) -> bool:
    return isinstance(value, str) and bool(_EMAIL.match(value.strip().lower()))


def _suppressed(user: dict) -> bool:
    """Honor the names used by Resend webhooks and older preference imports."""
    markers = (
        "email_suppressed", "email_suppression", "suppressed", "email_bounced",
        "bounced", "bounce", "email_complained", "complained", "complaint",
        "unsubscribed", "email_unsubscribed", "unsubscribe", "do_not_email",
        "do_not_contact", "marketing_unsubscribed",
    )
    for key in markers:
        if user.get(key) is True or (isinstance(user.get(key), str) and user[key].strip()):
            return True
    # Webhook imports commonly preserve a timestamp/status rather than a
    # boolean.  Treat only explicit delivery suppression states as blocked.
    for key, value in user.items():
        normalized = str(key).lower()
        if not any(token in normalized for token in ("bounce", "complaint", "unsubscribe", "suppression")):
            continue
        if value is not None and value is not False and value != "":
            return True
    status = str(user.get("email_status") or user.get("resend_status") or "").lower()
    if status in {"bounced", "complained", "complaint", "unsubscribed", "suppressed"}:
        return True
    prefs = user.get("notifications") or user.get("email_preferences") or {}
    return any(prefs.get(key) is False for key in (
        "email", "marketing", "email_notifications", "campaigns",
    ))


def _excluded_coaching_invite(user: dict) -> bool:
    invite_marker = user.get("coaching_invite_id") or user.get("coaching_invite")
    if not invite_marker:
        return False
    if isinstance(invite_marker, dict):
        status = str(invite_marker.get("status") or "").lower()
        if status not in {"invited", "unused", "pending"}:
            return False
    # A real account may carry the invite provenance after activation.
    return not (user.get("activated") is True or user.get("is_activated") is True or
                user.get("last_login") or user.get("coaching_client_active") or
                user.get("coaching_status") == "active")


def _campaign_html(first_name: str) -> str:
    name = html.escape(first_name or "there")
    return f"""<!DOCTYPE html><html><body style="margin:0;background:#f6f3ef;font-family:Arial,sans-serif;color:#263238">
<div style="max-width:580px;margin:0 auto;padding:32px 18px">
<div style="background:#fff;border-radius:18px;padding:32px">
<p style="margin:0 0 20px;color:#AE4F56;font-weight:700">UpSprint.io</p>
<p>Hi {name},</p>
<h1 style="font-size:24px;line-height:1.25">Help us make UpSprint more useful to you</h1>
<p>UpSprint helps you turn your priorities into clear Commitments, protect time for focused work, and keep your progress moving.</p>
<p>Please take about 30 seconds to confirm your name, role, and time zone. That helps us show the right dates, schedule, and account experience for you.</p>
<p><a href="{PROFILE_LINK}" style="display:inline-block;background:#AE4F56;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700">Complete my profile</a></p>
<p style="margin-top:24px">You will sign in securely before making any changes.</p>
<p>Peter<br>UpSprint.io</p>
</div>
<p style="color:#777;font-size:12px;text-align:center">You're receiving this because you have an UpSprint.io account. Manage email preferences in UpSprint.io settings.</p>
</div></body></html>"""


def _campaign_text(first_name: str) -> str:
    return (
        f"Hi {first_name or 'there'},\n\n"
        "UpSprint helps you turn your priorities into clear Commitments, protect time "
        "for focused work, and keep your progress moving.\n\n"
        "Please take about 30 seconds to confirm your name, role, and time zone. "
        "You will sign in securely before making any changes.\n\n"
        f"Complete your profile: {PROFILE_LINK}\n\nPeter\nUpSprint.io"
    )


@router.get("/profile/completion")
async def profile_completion(request: Request):
    user = await _get_user(request)
    fields = _fields(user)
    missing = _missing(fields)
    completed_sprint = await _db.sprint_logs.find_one(
        {"user_id": user["user_id"], "completed": True}, {"_id": 1})
    return {
        "complete": not missing,
        "has_completed_sprint": bool(completed_sprint),
        "fields": fields,
        "missing_fields": missing,
        "google_prompt": await _google_prompt(user),
    }


@router.put("/profile/completion")
async def update_profile_completion(body: ProfileCompletionUpdate, request: Request):
    user = await _get_user(request)
    try:
        pytz.timezone(body.timezone)
    except pytz.UnknownTimeZoneError as exc:
        raise HTTPException(422, "timezone must be a valid IANA timezone") from exc
    now = datetime.now(timezone.utc)
    first, last = body.first_name, body.last_name
    await _db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "first_name": first, "last_name": last,
            "name": f"{first} {last}", "timezone": body.timezone,
            "occupation": body.occupation, "profile_completed_at": now,
        }},
    )
    fields = {"first_name": first, "last_name": last, "timezone": body.timezone,
              "occupation": body.occupation}
    return {"complete": True, "fields": fields, "missing_fields": []}


@router.post("/profile/google-link-intent")
async def create_google_link_intent(request: Request):
    """Bind a short-lived Google OAuth attempt to the authenticated member."""
    user = await _get_user(request)
    prompt = await _google_prompt(user)
    if not prompt["eligible"]:
        raise HTTPException(403, "Google linking prompt is not available for this account")
    if prompt["connected"]:
        raise HTTPException(409, "Google is already connected")
    intent_id = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    await _db.google_link_intents.insert_one({
        "_id": intent_id,
        "user_id": user["user_id"],
        "email": str(user.get("email") or "").strip().lower(),
        "created_at": now,
        "expires_at": now + timedelta(minutes=10),
        "used": False,
    })
    return {
        "oauth_url": (
            f"/api/oauth/start/google?link_intent={intent_id}"
            "&include_granted_scopes=true"
        )
    }


async def _campaign_recipients() -> list[dict]:
    # Keep the query broad because suppression providers and legacy imports use
    # several marker names; none of these documents leave the server.
    docs = await _db.users.find({}, {"_id": 0}).to_list(None)
    pending_invites = await _db.coaching_client_invites.find(
        {"status": {"$ne": "activated"}}, {"_id": 0, "user_id": 1, "email": 1}
    ).to_list(None)
    invited_user_ids = {row.get("user_id") for row in pending_invites if row.get("user_id")}
    invited_emails = {
        str(row.get("email") or "").strip().lower()
        for row in pending_invites if row.get("email")
    }
    blocked_events = await _db.email_events.find(
        {
            "type": {"$in": ["email.bounced", "email.complained", "email.suppressed"]},
            "verified": {"$ne": False},
        },
        {"_id": 0, "to": 1},
    ).to_list(None)
    blocked_emails = set()
    for event in blocked_events:
        recipients = event.get("to") or []
        if isinstance(recipients, str):
            recipients = [recipients]
        blocked_emails.update(
            str(value).strip().lower() for value in recipients if _valid_email(value)
        )
    attempted = await _db.profile_completion_campaign_deliveries.find(
        {"campaign_key": CAMPAIGN_KEY}, {"_id": 0, "email": 1}
    ).to_list(None)
    attempted_emails = {
        str(row.get("email") or "").strip().lower()
        for row in attempted if row.get("email")
    }
    out = []
    for user in docs:
        fields = _fields(user)
        if not _missing(fields) or not _valid_email(user.get("email")):
            continue
        normalized_email = user["email"].strip().lower()
        if (
            _suppressed(user)
            or _excluded_coaching_invite(user)
            or user.get("user_id") in invited_user_ids
            or normalized_email in invited_emails
            or normalized_email in blocked_emails
            or normalized_email in attempted_emails
        ):
            continue
        first = (user.get("first_name") or (user.get("name") or "").split()[0] or "there").strip()
        out.append({"user_id": user.get("user_id"), "email": normalized_email,
                    "first_name": first})
    # Exact frozen set is deterministic and deduplicated by address.
    return list({row["email"]: row for row in out}.values())


async def _load_campaign(draft_id: str, admin: dict) -> dict:
    draft = await _db.profile_completion_campaigns.find_one({"draft_id": draft_id}, {"_id": 0})
    if not draft:
        raise HTTPException(404, "Campaign draft not found")
    if draft.get("created_by_id") != admin.get("user_id"):
        raise HTTPException(403, "Campaign draft belongs to another admin")
    expires = draft["expires_at"]
    if isinstance(expires, str):
        expires = datetime.fromisoformat(expires.replace("Z", "+00:00"))
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires < datetime.now(timezone.utc):
        raise HTTPException(410, "Campaign draft expired")
    return draft


@router.post("/admin/profile-completion-campaign/preview")
async def campaign_preview(request: Request):
    admin = await _verify_admin(request)
    recipients = await _campaign_recipients()
    now = datetime.now(timezone.utc)
    draft_id = f"pcomp_{uuid.uuid4().hex[:16]}"
    confirmation = f"{CAMPAIGN_CONFIRMATION} TO {len(recipients)} USERS"
    subject = "Complete your UpSprint.io profile"
    html_body = _campaign_html("there")
    await _db.profile_completion_campaigns.insert_one({
        "draft_id": draft_id, "status": "draft", "subject": subject,
        "campaign_key": CAMPAIGN_KEY,
        "html": html_body, "text": _campaign_text("there"),
        "recipients": recipients, "recipient_count": len(recipients),
        "confirmation_phrase": confirmation, "created_by_id": admin.get("user_id"),
        "created_at": now, "expires_at": now + timedelta(hours=1),
    })
    return {"draft_id": draft_id, "recipient_count": len(recipients), "subject": subject,
            "html": html_body, "confirmation": confirmation,
            "confirmation_phrase": confirmation}


@router.post("/admin/profile-completion-campaign/send-test")
async def campaign_send_test(request: Request):
    admin = await _verify_admin(request)
    payload = await request.json()
    draft = await _load_campaign((payload.get("draft_id") or "").strip(), admin)
    if not _valid_email(admin.get("email")):
        raise HTTPException(400, "Admin account has no usable email address")
    from emails.service import get_email_service, EmailRecipient
    result = await get_email_service().send_email_async(
        to=[EmailRecipient(admin["email"])], subject=f"[TEST] {draft['subject']}",
        html_content=_campaign_html(admin.get("name", "admin").split()[0]),
        text_content=_campaign_text(admin.get("name", "admin").split()[0]),
        tags=["profile-completion-campaign-test"],
    )
    if result.get("status") == "error":
        raise HTTPException(502, "Test email failed")
    return {"success": result.get("status") == "sent", "status": result.get("status")}


@router.post("/admin/profile-completion-campaign/send")
async def campaign_send(request: Request):
    admin = await _verify_admin(request)
    payload = await request.json()
    draft = await _load_campaign((payload.get("draft_id") or "").strip(), admin)
    if payload.get("confirmation", "").strip() != draft.get("confirmation_phrase"):
        raise HTTPException(400, "Confirmation phrase does not match")
    claimed = await _db.profile_completion_campaigns.find_one_and_update(
        {"draft_id": draft["draft_id"], "status": "draft"},
        {"$set": {"status": "in_progress", "send_started_at": datetime.now(timezone.utc)}},
    )
    if not claimed:
        raise HTTPException(409, "This campaign was already sent or is in progress")
    from emails.broadcast import send_personalized_registered_user_batch
    # Re-evaluate the current eligible set immediately before sending. This
    # removes members who completed their profile or became suppressed after
    # preview while preserving the exact frozen audience as an upper bound.
    currently_eligible = {
        row["email"]: row for row in await _campaign_recipients()
    }
    reserved = []
    for recipient in draft.get("recipients", []):
        normalized_email = str(recipient.get("email") or "").strip().lower()
        current = currently_eligible.get(normalized_email)
        if not current:
            continue
        delivery_id = "pcd_" + hashlib.sha256(
            f"{CAMPAIGN_KEY}:{normalized_email}".encode("utf-8")
        ).hexdigest()
        try:
            await _db.profile_completion_campaign_deliveries.insert_one({
                "_id": delivery_id,
                "campaign_key": CAMPAIGN_KEY,
                "email": normalized_email,
                "user_id": current.get("user_id"),
                "status": "reserved",
                "draft_id": draft["draft_id"],
                "reserved_at": datetime.now(timezone.utc),
            })
        except Exception as exc:
            if "duplicate key" in str(exc).lower():
                continue
            raise
        reserved.append(current)
    if not reserved:
        await _db.profile_completion_campaigns.update_one(
            {"draft_id": draft["draft_id"]},
            {"$set": {"status": "sent", "sent_count": 0, "failed_count": 0}},
        )
        return {"success": True, "sent_count": 0, "failed_count": 0, "recipient_count": 0}
    messages = [
        {
            "email": recipient["email"],
            "html": _campaign_html(recipient["first_name"]),
            "text": _campaign_text(recipient["first_name"]),
        }
        for recipient in reserved
    ]
    stats = await send_personalized_registered_user_batch(
        messages=messages,
        subject=draft["subject"],
        tags=["profile-completion-campaign"],
        idempotency_prefix=draft["draft_id"],
    )
    sent, failed = stats["sent"], stats["failed"]
    await _db.profile_completion_campaign_deliveries.update_many(
        {"campaign_key": CAMPAIGN_KEY, "draft_id": draft["draft_id"], "status": "reserved"},
        {"$set": {"status": "attempted", "attempted_at": datetime.now(timezone.utc)}},
    )
    await _db.profile_completion_campaigns.update_one(
        {"draft_id": draft["draft_id"]},
        {"$set": {"status": "sent" if not failed else "partial", "sent_count": sent,
                  "failed_count": failed, "completed_at": datetime.now(timezone.utc)}},
    )
    return {"success": not failed, "sent_count": sent, "failed_count": failed,
            "recipient_count": len(reserved)}
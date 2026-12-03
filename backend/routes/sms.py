"""
SMS endpoints: opt-in preferences, Twilio inbound webhook (STOP/HELP/START),
and a manual test send. The scheduled 7 AM weekday fan-out lives in
sms_reminders.py.
"""
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt as _pyjwt
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field

from db import db
from services.rate_limit import check_rate_limit
from sms import SMS_LOGO_URL, brand_sms_body, send_sms_async
from sms_reminders import _is_production

logger = logging.getLogger(__name__)
router = APIRouter()

JWT_SECRET = os.environ["JWT_SECRET"]

# E.164: leading +, country digit 1-9, then up to 14 more digits.
_E164 = re.compile(r"^\+[1-9]\d{7,14}$")

# Standard carrier/Twilio inbound keywords.
_STOP_WORDS = {"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"}
_START_WORDS = {"START", "YES", "UNSTOP", "RESUME", "OPTIN"}
_HELP_WORDS = {"HELP", "INFO"}

# Minimum seconds between manual test sends per user (abuse guard).
_TEST_COOLDOWN_SECONDS = 30


async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = _pyjwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except _pyjwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def _normalize_phone(raw: str) -> Optional[str]:
    """Best-effort normalize to E.164. Returns None if it can't be made valid.

    Bare 10-digit numbers are assumed US (+1); 11-digit starting with 1 get a
    leading +. Anything already starting with + is kept as-is.
    """
    if not raw:
        return None
    s = raw.strip()
    if s.startswith("+"):
        s = "+" + re.sub(r"\D", "", s[1:])
    else:
        digits = re.sub(r"\D", "", s)
        if len(digits) == 10:
            s = "+1" + digits
        elif len(digits) == 11 and digits.startswith("1"):
            s = "+" + digits
        else:
            s = "+" + digits
    return s if _E164.match(s) else None


class SmsPrefsUpdate(BaseModel):
    phone: Optional[str] = None
    sms_consent: bool = False
    # Per-category toggles (all layered under the master sms_consent). Optional
    # so a request can update phone/consent without disturbing categories.
    sms_morning_enabled: Optional[bool] = None
    sms_checkin_enabled: Optional[bool] = None
    sms_live_nudges_enabled: Optional[bool] = None
    sms_session_reminders_enabled: Optional[bool] = None


@router.get("/api/sms/preferences")
async def get_sms_preferences(request: Request):
    user = await _get_user(request)
    return {
        "phone": user.get("phone"),
        "sms_consent": bool(user.get("sms_consent")),
        "sms_opted_out": bool(user.get("sms_opted_out")),
        # Per-category toggles. Morning defaults ON (legacy opt-ins predate the
        # categories); the two newer categories are explicit opt-in.
        "sms_morning_enabled": user.get("sms_morning_enabled") is not False,
        "sms_checkin_enabled": bool(user.get("sms_checkin_enabled")),
        "sms_live_nudges_enabled": bool(user.get("sms_live_nudges_enabled")),
        "sms_session_reminders_enabled": user.get("sms_session_reminders_enabled") is not False,
    }


def build_sms_preferences_update(user: dict, payload: SmsPrefsUpdate):
    """Shared validation and category defaults for Preferences and onboarding."""
    update: Dict[str, Any] = {}

    # Resolve the phone we'll end up with after this update.
    new_phone = user.get("phone")
    if payload.phone is not None:
        raw = payload.phone.strip()
        if raw == "":
            new_phone = None
        else:
            new_phone = _normalize_phone(raw)
            if not new_phone:
                raise HTTPException(
                    status_code=400,
                    detail="Enter a valid phone number, e.g. +1 555 123 4567.",
                )
        update["phone"] = new_phone

    consent = bool(payload.sms_consent)
    if consent and not new_phone:
        raise HTTPException(
            status_code=400, detail="Add a phone number to enable text reminders."
        )

    update["sms_consent"] = consent
    if consent:
        update["sms_consent_at"] = datetime.now(timezone.utc).isoformat()
        # An explicit re-opt-in clears any prior STOP.
        update["sms_opted_out"] = False
        update["sms_opted_out_at"] = None

    # Per-category toggles, only applied when explicitly provided, so a request
    # that just updates phone/consent leaves the other categories untouched.
    for field in ("sms_morning_enabled", "sms_checkin_enabled", "sms_live_nudges_enabled",
                  "sms_session_reminders_enabled"):
        val = getattr(payload, field)
        if val is not None:
            update[field] = bool(val)

    # First-time consent enables the morning category by default (back-compat with
    # the original single-toggle behavior), unless this same request set it.
    if (
        consent
        and "sms_morning_enabled" not in update
        and user.get("sms_morning_enabled") is None
    ):
        update["sms_morning_enabled"] = True

    return update, new_phone


@router.put("/api/sms/preferences")
async def update_sms_preferences(payload: SmsPrefsUpdate, request: Request):
    user = await _get_user(request)
    update, new_phone = build_sms_preferences_update(user, payload)
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": update})

    def _resolved(field: str, default: bool) -> bool:
        if field in update:
            return bool(update[field])
        existing = user.get(field)
        return default if existing is None else bool(existing)

    return {
        "success": True,
        "phone": new_phone,
        "sms_consent": bool(update["sms_consent"]),
        "sms_morning_enabled": _resolved("sms_morning_enabled", True),
        "sms_checkin_enabled": _resolved("sms_checkin_enabled", False),
        "sms_live_nudges_enabled": _resolved("sms_live_nudges_enabled", False),
        # Default ON: booking a coworking session is the opt-in signal
        # (cowork_notifications._sms_consented uses `is not False`).
        "sms_session_reminders_enabled": _resolved("sms_session_reminders_enabled", True),
    }


class SmsPromptShown(BaseModel):
    attempt: int = Field(ge=1, le=2)


class SmsPromptChoice(BaseModel):
    prompt_id: str = Field(min_length=1, max_length=80)


class SmsPromptOptIn(SmsPromptChoice):
    phone: str = Field(min_length=1, max_length=40)
    consent: bool = False
    sms_morning_enabled: bool = False
    sms_checkin_enabled: bool = False
    sms_live_nudges_enabled: bool = False
    sms_session_reminders_enabled: bool = False


@router.get("/api/sms/onboarding")
async def sms_onboarding_status(request: Request):
    from services.sms_onboarding import prompt_status
    return prompt_status(await _get_user(request))


@router.post("/api/sms/onboarding/shown")
async def sms_onboarding_shown(payload: SmsPromptShown, request: Request):
    from services.sms_onboarding import mark_shown
    return await mark_shown(db, await _get_user(request), payload.attempt)


@router.post("/api/sms/onboarding/not-now")
async def sms_onboarding_not_now(payload: SmsPromptChoice, request: Request):
    from services.sms_onboarding import dismiss
    return await dismiss(db, await _get_user(request), payload.prompt_id)


@router.post("/api/sms/onboarding/opt-in")
async def sms_onboarding_opt_in(payload: SmsPromptOptIn, request: Request):
    from services.sms_onboarding import opt_in
    user = await _get_user(request)
    if not payload.consent:
        raise HTTPException(400, "Check the consent box to turn on texts.")
    update, phone = build_sms_preferences_update(user, SmsPrefsUpdate(
        phone=payload.phone, sms_consent=True,
        sms_morning_enabled=payload.sms_morning_enabled,
        sms_checkin_enabled=payload.sms_checkin_enabled,
        sms_live_nudges_enabled=payload.sms_live_nudges_enabled,
        sms_session_reminders_enabled=payload.sms_session_reminders_enabled,
    ))
    return await opt_in(
        db, user, payload.prompt_id, phone, update,
        lambda to, text: send_sms_async(
            to, text, preserve_body=True, automated_type="sms-onboarding-confirmation",
            user_id=user["user_id"], database=db,
        ),
    )


# ---------------------------------------------------------------------------
# Public (no-auth) SMS opt-in, A2P 10DLC compliance form on /sms.
# ---------------------------------------------------------------------------

# Exact consent language shown next to the checkbox on the /sms page. Stored
# verbatim on every opt-in record so we can prove what the subscriber agreed
# to. Keep in lockstep with frontend/src/components/SmsOptInPage.jsx.
_OPTIN_CONSENT_TEXT = (
    "Text me Sprint reminders, nudges and check-ins from UpSprint.io (1691 Inc). "
    "Up to 10 messages per week. Message and data rates may apply. "
    "Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.io."
)

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _optin_page(heading: str, body: str, status_code: int = 200) -> HTMLResponse:
    """Small server-rendered response page for the native /sms form POST, so
    the flow works end-to-end with JavaScript disabled. Never interpolate
    user-supplied input into this HTML."""
    return HTMLResponse(
        status_code=status_code,
        content=f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>{heading} | UpSprint.io</title>
<style>
  body {{ margin: 0; font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
         background: #FAF7F2; color: #1F1B16; display: flex; min-height: 100vh;
         align-items: center; justify-content: center; padding: 24px; box-sizing: border-box; }}
  .card {{ background: #fff; border: 1px solid #E7E0D8; border-radius: 16px;
           padding: 40px 32px; max-width: 480px; text-align: center; }}
  h1 {{ font-size: 1.5rem; margin: 0 0 12px; }}
  p {{ color: #6E675F; line-height: 1.6; margin: 0 0 24px; }}
  a.btn {{ display: inline-block; background: #B45309; color: #fff; text-decoration: none;
           font-weight: 600; padding: 12px 28px; border-radius: 999px; }}
  a.link {{ color: #B45309; }}
</style>
</head>
<body>
  <div class="card">
    <h1>{heading}</h1>
    <p>{body}</p>
    <p><a class="btn" href="/sms">Back to SMS notifications</a></p>
    <p><a class="link" href="/">Return to upsprint.io</a></p>
  </div>
</body>
</html>""",
    )


@router.post("/api/sms/opt-in")
async def sms_public_opt_in(request: Request):
    """Public SMS opt-in endpoint behind the server-rendered /sms page.

    Accepts a NATIVE HTML form POST (application/x-www-form-urlencoded) so the
    form works with JavaScript disabled, and replies with a server-rendered
    HTML page. Each submission is appended to the immutable db.sms_optins
    consent ledger. It deliberately does NOT modify any user account: this
    endpoint is unauthenticated, so writing account-level consent flags from
    it would let anyone alter another user's settings by email address.
    """
    # Rate-limit key: use the LAST X-Forwarded-For hop (appended by the trusted
    # edge proxy). Earlier entries are client-supplied and spoofable, which
    # would let an abuser rotate the header to bypass the limit.
    _fwd = [p.strip() for p in (request.headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    ip = (_fwd[-1] if _fwd else "") or (
        request.client.host if request.client else "unknown"
    )
    try:
        await check_rate_limit(f"ip:{ip}", "sms_public_optin", max_calls=10, window_seconds=3600)
    except HTTPException as exc:
        if exc.status_code == 429:
            return _optin_page(
                "Too many attempts",
                "Please wait a little while and try again.",
                status_code=429,
            )
        raise

    try:
        form = await request.form()
    except Exception:
        form = {}

    name = str(form.get("name") or "").strip()[:200]
    email = str(form.get("email") or "").strip().lower()[:320]
    phone_raw = str(form.get("phone") or "").strip()[:40]
    consent_given = str(form.get("consent") or "").strip().lower() in {"yes", "on", "true", "1"}

    phone = _normalize_phone(phone_raw)
    missing = []
    if not name:
        missing.append("your name")
    if not email or not _EMAIL_RE.match(email):
        missing.append("a valid email address")
    if not phone:
        missing.append("a valid mobile phone number")
    if not consent_given:
        missing.append("the consent checkbox")

    if missing:
        return _optin_page(
            "Almost there",
            "We couldn't process your opt-in. Please provide "
            + ", ".join(missing)
            + " and submit the form again.",
            status_code=400,
        )

    await db.sms_optins.insert_one(
        {
            "name": name,
            "email": email,
            "phone": phone,
            "phone_raw": phone_raw,
            "consent": True,
            "consent_text": _OPTIN_CONSENT_TEXT,
            "source": "web:/sms",
            "ip": ip,
            "user_agent": (request.headers.get("user-agent") or "")[:500],
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    )
    logger.info("sms opt-in recorded for %s", phone)

    return _optin_page(
        "Your text permission is saved.",
        "Sign in to choose which texts you receive in Preferences. "
        "Up to 10 messages per week. Reply STOP to stop or HELP for help.",
    )


@router.post("/api/sms/test")
async def send_test_sms(request: Request):
    """Send a one-off test SMS to the signed-in user's own number.

    Not production-gated, so it can verify Twilio config in any environment
    once valid credentials are in place.
    """
    user = await _get_user(request)
    to = user.get("phone")
    if not to:
        raise HTTPException(status_code=400, detail="Add a phone number first.")

    # Cooldown: prevent an authenticated user from spamming their own number.
    last = user.get("sms_last_test_at")
    if last:
        try:
            last_dt = datetime.fromisoformat(last)
            if (datetime.now(timezone.utc) - last_dt).total_seconds() < _TEST_COOLDOWN_SECONDS:
                raise HTTPException(
                    status_code=429,
                    detail="Please wait a moment before sending another test.",
                )
        except (ValueError, TypeError):
            pass  # unparseable timestamp, allow the send

    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"sms_last_test_at": datetime.now(timezone.utc).isoformat()}},
    )

    first_name = (user.get("name") or "there").split(" ")[0]
    body = (
        f"Hi {first_name}! This is a test from UpSprint.io - your morning reminders "
        "are set up. Reply STOP to opt out."
    )
    result = await send_sms_async(to, body, media_url=SMS_LOGO_URL)
    if result.get("status") in ("error", "disabled"):
        raise HTTPException(
            status_code=502,
            detail=f"Could not send: {result.get('error') or result.get('status')}",
        )
    return {"success": True, "status": result.get("status"), "sid": result.get("sid")}


def _twiml(message: Optional[str] = None, *, recipient_phone=None, inbound_sid=None, message_type=None, fulton_grace=False) -> Response:
    xml = '<?xml version="1.0" encoding="UTF-8"?><Response>'
    if message:
        message = brand_sms_body(message)
        if fulton_grace:
            from services.fulton_grace_brand import rename_message_product
            message = rename_message_product(message)
        safe = message.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        xml += f"<Message>{safe}</Message>"
    xml += "</Response>"
    if message and recipient_phone and message_type:
        try:
            from services.automated_message_measurement import record_sms_handoff
            record_sms_handoff(recipient_phone, inbound_sid, message_type)
        except Exception:
            logger.warning("SMS response measurement unavailable; response unchanged")
    return Response(content=xml, media_type="application/xml")


@router.post("/api/sms/webhook")
async def twilio_inbound(request: Request):
    """Twilio inbound-SMS webhook. Handles STOP / START / HELP keywords.

    Configure this URL as the messaging webhook for the Twilio number (or
    Messaging Service) in the Twilio console:
        https://upsprint.io/api/sms/webhook

    We can't validate the X-Twilio-Signature here because the connection uses
    API-Key auth (no Account Auth Token is available to verify against). Two
    defenses replace it:
      1. Optional shared secret, if SMS_WEBHOOK_SECRET is set, the request must
         carry it as ?key=... or an X-Webhook-Secret header (configure the Twilio
         number's webhook URL with the matching ?key=...). Recommended for prod.
      2. START never creates consent. Real consent is captured in-app (checkbox +
         timestamp); an inbound text can only LIFT a prior STOP for a user who
         already consented, so a forged START can't enroll anyone. A forged STOP
         only opts a known number out, which fails safe (stops sending).
    For STOP we update our records but return empty TwiML so we don't double up
    on Twilio/carrier mandatory opt-out confirmations.
    """
    secret = os.environ.get("SMS_WEBHOOK_SECRET", "").strip()
    if secret:
        provided = (
            request.query_params.get("key")
            or request.headers.get("X-Webhook-Secret")
            or ""
        ).strip()
        if provided != secret:
            logger.warning("Rejected SMS webhook: missing/invalid shared secret")
            return _twiml()

    try:
        form = await request.form()
    except Exception:  # noqa: BLE001
        return _twiml()

    from_number = (form.get("From") or "").strip()
    body = (form.get("Body") or "").strip()
    keyword = re.sub(r"[^A-Za-z]", "", body).upper()

    if not from_number:
        return _twiml()

    if keyword in _STOP_WORDS:
        # Opt out via the carrier-level flag; leave sms_consent (the in-app
        # consent record) intact so a later START can resume cleanly. Sending is
        # blocked by the sms_opted_out check either way.
        await db.users.update_many(
            {"phone": from_number},
            {
                "$set": {
                    "sms_opted_out": True,
                    "sms_opted_out_at": datetime.now(timezone.utc).isoformat(),
                }
            },
        )
        # Carrier/Twilio sends the mandatory opt-out confirmation; stay silent.
        return _twiml()

    from services.fulton_grace_brand import is_fulton_grace_sms_recipient
    fulton_grace = await is_fulton_grace_sms_recipient(db, from_number)

    if keyword in _START_WORDS:
        # Lift a prior STOP only. We deliberately do NOT set sms_consent here:
        # genuine consent is captured in-app, so this can't enroll a user who
        # never opted in (their sms_consent stays False and they still get nothing).
        await db.users.update_many(
            {"phone": from_number},
            {
                "$set": {
                    "sms_opted_out": False,
                    "sms_opted_out_at": None,
                }
            },
        )
        return _twiml(
            "You're resubscribed to UpSprint.io morning reminders. Reply STOP to opt out anytime.",
            recipient_phone=from_number, inbound_sid=form.get("MessageSid"), message_type="sms-start-reply", fulton_grace=fulton_grace,
        )

    if keyword in _HELP_WORDS:
        return _twiml(
            "UpSprint.io: opt-in texts - morning plan, evening check-in, live-room "
            "nudges. Reply STOP to opt out. Help at upsprint.io.",
            recipient_phone=from_number, inbound_sid=form.get("MessageSid"), message_type="sms-help-reply", fulton_grace=fulton_grace,
        )

    # Accountability check-in replies (DONE / N / numbers). Handled only AFTER
    # the reserved STOP/START/HELP keywords above so opt-out always wins. Because
    # we can't verify Twilio's signature here (API-Key auth), reply-driven
    # mutations require the shared webhook secret in production, without it we
    # never act on a reply (the keyword opt-out/HELP paths above still work).
    if _is_production() and not secret:
        logger.warning("Skipping SMS reply: SMS_WEBHOOK_SECRET not set in production")
        return _twiml()
    try:
        from sms_checkin import apply_checkin_reply

        reply = await apply_checkin_reply(
            from_number, body, message_sid=form.get("MessageSid")
        )
        if reply:
            return _twiml(reply, recipient_phone=from_number, inbound_sid=form.get("MessageSid"), message_type="sms-checkin-reply", fulton_grace=fulton_grace)
    except Exception as e:  # noqa: BLE001, a reply-handling bug must not 500 the webhook
        logger.warning(f"check-in reply handling failed: {e}")

    # AI coach: any OTHER free-form text gets one short coaching reply. Runs
    # strictly after keyword + check-in handling so opt-out and structured
    # replies always win. maybe_coach_reply enforces its own gates (production
    # + SMS_AUTOMATED_ENABLED, consent, per-sid dedupe, daily cap) and never
    # raises, silence on any failure.
    try:
        from services.sms_coach import maybe_coach_reply

        coach = await maybe_coach_reply(
            from_number, body, message_sid=form.get("MessageSid")
        )
        if coach:
            return _twiml(coach, recipient_phone=from_number, inbound_sid=form.get("MessageSid"), message_type="sms-coach-reply", fulton_grace=fulton_grace)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"SMS coach reply handling failed: {e}")

    return _twiml()

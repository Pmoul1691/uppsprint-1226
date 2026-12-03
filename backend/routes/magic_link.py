"""
Email magic link authentication.

Adds a passwordless secondary login path alongside Google OAuth.

Flow:
  1. POST /api/auth/email-link/request  {email, final_destination?}
     → Generate a one-time JWT (15-min TTL) encoding {email, nonce, magic_email: True},
       persist its nonce in `magic_email_tokens` (status=unused), send Brevo email
       with link https://<host>/api/auth/email-link/consume/<jwt>. Always 200 to
       avoid email enumeration. Rate-limited to 5 requests / 15 min / email.
  2. GET  /api/auth/email-link/consume/{token}
     → Decode JWT, validate nonce row is unused + not expired, mark consumed.
        Find user by email or create a new Free account.
       Mint real auth JWT (7-day TTL), drop into localStorage via an HTML
       bootstrap page and redirect to /app (mirrors existing magic_link consumer
       at server_legacy_routes.py:299).

Auth model:
  - New user → auth_type="magic_link", auth_methods=["magic_link"].
  - Existing Google user → auth_type unchanged, auth_methods auto-augmented with
    "magic_link" via $addToSet. They keep their Google tokens. Both methods work.
"""
from __future__ import annotations

import logging
import os
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

import jwt
from fastapi import APIRouter, Request, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, EmailStr

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth/email-link", tags=["auth-magic-link"])

# Wired by server.py, see init_email_link_router().
_db = None

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"

# Tunables
MAGIC_TTL_MIN = 15
RATE_LIMIT_PER_15MIN = 5


def init_email_link_router(db_handle):
    """Called once by server.py at startup so the routes use the shared db."""
    global _db
    _db = db_handle


# ----- Models -----
class RequestBody(BaseModel):
    email: EmailStr
    final_destination: Optional[str] = None
    utm: Optional[dict] = None
    referral_code: Optional[str] = None


class RequestResponse(BaseModel):
    ok: bool
    message: str
    # Whether an email was actually dispatched. Useful for tests; always returned
    # so the frontend can show identical UX regardless of enumeration outcome.
    dispatched: bool


# ----- Helpers -----
def _base_url_from_request(request: Request) -> str:
    """Authentication email origins come only from operator configuration."""
    from urllib.parse import urlsplit

    base = os.environ.get("PUBLIC_APP_URL", "https://upsprint.io").rstrip("/")
    parsed = urlsplit(base)
    local_http = parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
    if (
        (parsed.scheme != "https" and not local_http)
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path
        or parsed.query
        or parsed.fragment
        or any(char.isspace() for char in base)
        or any(char in base for char in ('"', "'", "<", ">", "\\"))
    ):
        raise RuntimeError("PUBLIC_APP_URL must be a trusted public origin")
    return base


def _safe_final_destination(value: str | None, base_url: str) -> str:
    """Allow a local path or an exact trusted HTTPS origin, never script URLs."""
    from urllib.parse import urlparse
    from services.partner_hosts import TRUSTED_PARTNER_HOSTS, FRAGMENT_SESSION_HOSTS

    candidate = str(value or "/app").strip()
    if (
        candidate.startswith("/")
        and not candidate.startswith("//")
        and "\\" not in candidate
        and not any(ord(char) < 32 for char in candidate)
    ):
        return candidate

    parsed = urlparse(candidate)
    base = urlparse(base_url)
    allowed_hosts = {
        "upsprint.io",
        "www.upsprint.io",
        *TRUSTED_PARTNER_HOSTS,
        "ultradia.io",
        "www.ultradia.io",
        (base.hostname or "").lower(),
    }
    if parsed.hostname in FRAGMENT_SESSION_HOSTS and parsed.netloc != parsed.hostname:
        return "/app"
    local_http = parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost"}
    if (
        parsed.scheme != "https"
        and not local_http
    ) or (
        (parsed.hostname or "").lower() not in allowed_hosts
        or parsed.username is not None
        or parsed.password is not None
    ):
        return "/app"
    if (parsed.hostname or "").lower() in {"ultradia.io", "www.ultradia.io"}:
        return parsed._replace(scheme="https", netloc="upsprint.io").geturl()
    return candidate


async def _is_rate_limited(email: str) -> bool:
    """5 active (un-expired) requests in the last 15 min per email = block."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=15)
    count = await _db.magic_email_tokens.count_documents(
        {"email": email, "created_at": {"$gt": cutoff}}
    )
    return count >= RATE_LIMIT_PER_15MIN


def _mint_request_jwt(email: str, nonce: str, ttl_minutes: int = MAGIC_TTL_MIN) -> str:
    payload = {
        "email": email,
        "nonce": nonce,
        "magic_email": True,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=ttl_minutes),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _mint_session_jwt(user_id: str, email: str) -> str:
    """Long-lived (7-day) auth token, matches existing Google OAuth shape."""
    payload = {
        "user_id": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _schedule_admin_login_alert(user: dict, request: Request) -> None:
    """Keep owner-alert import/scheduling failures outside the auth response."""
    try:
        from services.admin_login_alerts import (
            login_experience_from_request,
            schedule_admin_login_alert,
        )
        schedule_admin_login_alert(
            user.get("email", ""),
            "magic_link",
            name=user.get("name"),
            phone=user.get("phone"),
            experience=login_experience_from_request(request),
        )
    except Exception:
        logger.exception("magic_link: admin login SMS scheduling failed (non-fatal)")


async def _find_or_create_user(
    email: str,
    request_ip: Optional[str],
    utm: Optional[dict] = None,
    referral_code: Optional[str] = None,
) -> tuple:
    """Lookup by email. If found, append 'magic_link' to auth_methods. If not,
    create a new Free user matching the other signup paths.
    Returns (user_dict, is_new_user)."""
    from services.referral_service import generate_referral_code, link_referral
    from services.attribution import build_attribution

    from services.fulton_grace_access import email_lookup
    existing = await _db.users.find_one({"email": email_lookup(email)}, {"_id": 0})
    if existing:
        set_fields = {"last_login": datetime.now(timezone.utc).isoformat()}
        if not existing.get("referral_code"):
            set_fields["referral_code"] = generate_referral_code()
        await _db.users.update_one(
            {"user_id": existing["user_id"]},
            {
                "$addToSet": {"auth_methods": "magic_link"},
                "$set": set_fields,
            },
        )
        # reflect the addToSet locally for the caller without a re-read
        methods = existing.get("auth_methods") or ([existing["auth_type"]] if existing.get("auth_type") else [])
        if "magic_link" not in methods:
            methods.append("magic_link")
        existing["auth_methods"] = methods
        return existing, False

    user_id = f"user_{uuid.uuid4().hex[:12]}"
    attribution = build_attribution(utm=utm, has_referral=bool(referral_code))
    new_user = {
        "user_id": user_id,
        "email": email,
        "name": email.split("@")[0].replace(".", " ").title(),
        "picture": None,
        "auth_type": "magic_link",
        "auth_methods": ["magic_link"],
        "subscription_tier": "free",
        "subscription_status": "active",
        "signup_access_type": "free",
        "referral_code": generate_referral_code(),
        "referrals_count": 0,
        "invitations_remaining": 12,
        "referred_by": None,
        "pro_credits_months": 0,
        **attribution,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "last_login": datetime.now(timezone.utc).isoformat(),
        "signup_ip": request_ip,
    }
    await _db.users.insert_one(new_user)
    new_user.pop("_id", None)

    # Idempotently attribute this signup to its referrer (counts + reward).
    try:
        await link_referral(_db, referral_code, user_id, email)
    except Exception as e:
        logger.warning(f"magic_link: referral link failed for {user_id}: {e}")

    # Notify admins of the new signup (production-only, best-effort).
    try:
        from emails import schedule_admin_new_signup
        schedule_admin_new_signup(new_user, "magic_link")
    except Exception as e:
        logger.warning(f"magic_link: admin signup alert scheduling failed for {user_id}: {e}")

    # Best-effort: drop a circle assignment so the dashboard isn't empty on day 1.
    try:
        from services.auto_circle import assign_user_to_default_circle
        await assign_user_to_default_circle(_db, user_id, new_user["name"])
    except Exception as e:
        logger.warning(f"magic_link: auto-circle assignment failed for {user_id}: {e}")

    # One-time welcome email (idempotent, best-effort), same shared sender every
    # signup path uses, so magic-link users get the same first_name + referral
    # link personalization as Google/email signups.
    try:
        from emails.welcome_sender import maybe_send_welcome_email
        await maybe_send_welcome_email(_db, user_id, email, new_user["name"])
    except Exception as e:
        logger.warning(f"magic_link: welcome email failed for {user_id}: {e}")

    return new_user, True


def _render_email_text(magic_url: str, email: str) -> str:
    """Plain-text alternative part. HTML-only email is a classic spam-filter
    signal (especially Gmail); always send a multipart/alternative pair."""
    return f"""Here's your sign-in link.

Open this link to sign in to UpSprint.io:

{magic_url}

The link works once and expires in 15 minutes. If you didn't request this,
ignore this email. Nothing changes until you click.

Sent to {email}.

- Peter
Founder, UpSprint.io
"""


def _render_email_html(magic_url: str, email: str) -> str:
    """Brand-consistent: warm ivory background, gold accent, Georgia serif.
    First-person Pete voice."""
    return f"""<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#FDFAF4;font-family:Georgia,'Times New Roman',serif;color:#2C2410;">
  <div style="max-width:560px;margin:0 auto;padding:48px 28px;">
    <div style="text-align:center;margin-bottom:36px;">
      <p style="margin:0;font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:#C15E5F;font-weight:600;">UpSprint.io</p>
    </div>
    <h1 style="font-size:30px;line-height:1.15;margin:0 0 24px 0;color:#2C2410;font-weight:600;">
      Here's your sign-in link.
    </h1>
    <p style="font-size:17px;line-height:1.6;color:#2C2410;margin:0 0 28px 0;">
      Click the button below and you're in. The link works once and expires in 15 minutes.
      If you didn't request this, ignore the email. Nothing changes until you click.
    </p>
    <div style="text-align:center;margin:36px 0;">
      <a href="{magic_url}"
         style="display:inline-block;background:#C5392F;color:#FDFAF4;padding:16px 36px;border-radius:999px;text-decoration:none;font-weight:600;font-size:17px;font-family:Georgia,serif;">
        Sign in to UpSprint.io
      </a>
    </div>
    <p style="font-size:14px;line-height:1.6;color:#2C2410;opacity:0.7;margin:32px 0 0 0;">
      Or paste this into your browser:<br>
      <span style="word-break:break-all;color:#AD893E;">{magic_url}</span>
    </p>
    <p style="font-size:13px;line-height:1.55;color:#2C2410;opacity:0.55;margin:48px 0 0 0;border-top:1px solid #E8D4A0;padding-top:24px;">
      Sent to {email}. Two 90-minute sprints tomorrow. The room is waiting.
      <br><br>
      Peter
    </p>
  </div>
</body></html>
"""


# ----- Routes -----
@router.post("/request", response_model=RequestResponse)
async def request_magic_link(body: RequestBody, request: Request):
    email = body.email.lower().strip()
    # Behind the edge proxy request.client.host is the proxy's address, which
    # would make this a single global limit. Use the LAST X-Forwarded-For hop
    # (appended by the trusted edge proxy, same as routes/sms.py); earlier
    # entries are client-supplied and spoofable.
    import hashlib
    _fwd = [p.strip() for p in (request.headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    ip = (_fwd[-1] if _fwd else "") or (
        request.client.host if request.client else "unknown"
    )
    ip_key = hashlib.sha256(ip.encode()).hexdigest()
    window = int(datetime.now(timezone.utc).timestamp()) // (15 * 60)
    ip_limit = await _db.magic_link_ip_limits.find_one_and_update(
        {"_id": f"{ip_key}:{window}"},
        {"$inc": {"count": 1},
         "$setOnInsert": {"expires_at": datetime.now(timezone.utc) + timedelta(minutes=30)}},
        upsert=True, return_document=True,
    )
    if ip_limit["count"] > 20:
        return RequestResponse(ok=True, dispatched=False, message="If that email is valid, the link is on its way.")

    # Always log the attempt for rate-limit math (even if blocked), but blocked
    # requests do NOT generate a token row, preventing infinite-blocked-state.
    if await _is_rate_limited(email):
        logger.info(f"magic_link rate-limited: {email}")
        # Identical-shape response so the UI can't distinguish (no enumeration).
        return RequestResponse(ok=True, dispatched=False, message="If that email is valid, the link is on its way.")

    from services.partner_hosts import FULTON_GRACE_ORIGIN, is_fulton_grace_request, is_fulton_grace_destination
    base = _base_url_from_request(request)
    destination = _safe_final_destination(body.final_destination, base)
    # Tenant selection is from a fixed allowlisted constant, never a reflected
    # host. It also works if the browser posts to the canonical API origin.
    from urllib.parse import urlsplit
    parsed_destination = urlsplit(destination)
    if is_fulton_grace_request(request):
        base = FULTON_GRACE_ORIGIN
        destination = base + (parsed_destination.path or "/app")
        if parsed_destination.query:
            destination += "?" + parsed_destination.query
    elif parsed_destination.scheme == "https" and parsed_destination.netloc == "fultongrace.upsprint.io":
        base = FULTON_GRACE_ORIGIN
    nonce = secrets.token_urlsafe(24)
    token_doc = {
        "email": email,
        "nonce": nonce,
        "final_destination": destination,
        "utm": body.utm if isinstance(body.utm, dict) else None,
        "referral_code": body.referral_code or None,
        "status": "unused",
        "created_at": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=MAGIC_TTL_MIN),
        "ip": ip,
    }
    await _db.magic_email_tokens.insert_one(token_doc)

    magic_jwt = _mint_request_jwt(email, nonce)
    # Build a frontend-facing URL. The frontend route /auth/magic/:token will hit
    # the backend consume endpoint for us, so we route users via the frontend so
    # any pre-bootstrap UI (like a spinner) can render before redirect.
    magic_url = f"{base}/auth/magic/{magic_jwt}"

    # Send via Brevo. Swallow + log errors so the API never leaks failure detail
    # back to anonymous callers (anti-enumeration).
    try:
        from emails import get_email_service, EmailRecipient
        service = get_email_service()
        # Personal from-identity (same one the welcome email uses): auth emails
        # from a generic notifications@ sender are a Gmail Promotions/spam
        # signal, and the copy is in Pete's first-person voice anyway.
        service.send_email(
            to=[EmailRecipient(email=email)],
            subject="Your UpSprint.io sign-in link",
            html_content=_render_email_html(magic_url, email),
            text_content=_render_email_text(magic_url, email),
            tags=["auth", "magic-link"],
            from_email="peter@upsprint.io",
            from_name="Pete (UpSprint.io)",
            product_brand="Fulton Grace Focus" if base == FULTON_GRACE_ORIGIN or is_fulton_grace_destination(destination) else None,
        )
        logger.info(f"magic_link sent: {email}")
        return RequestResponse(ok=True, dispatched=True, message="Check your email for the sign-in link.")
    except Exception as e:
        logger.error(f"magic_link send failed for {email}: {e}")
        # Surface a non-leaking message. Token row stays so retry within 15 min
        # works without minting a new one.
        return RequestResponse(ok=True, dispatched=False, message="If that email is valid, the link is on its way.")


@router.get("/consume/{token}", include_in_schema=False)
async def consume_magic_link(token: str, request: Request):
    """Validate the magic JWT, find-or-create the user, mint a session JWT and
    bootstrap the SPA via inline HTML."""
    base = _base_url_from_request(request)

    def _fail_redirect(reason: str):
        return RedirectResponse(url=f"{base}/auth?magic_error={reason}")

    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        return _fail_redirect("expired")
    except jwt.PyJWTError:
        return _fail_redirect("invalid")

    if not payload.get("magic_email"):
        return _fail_redirect("not_a_magic_token")

    email = (payload.get("email") or "").lower().strip()
    nonce = payload.get("nonce")
    if not email or not nonce:
        return _fail_redirect("malformed")

    # One-time consumption. find_one_and_update is atomic so a double-click
    # cannot both succeed.
    consumed = await _db.magic_email_tokens.find_one_and_update(
        {"email": email, "nonce": nonce, "status": "unused", "expires_at": {"$gt": datetime.now(timezone.utc)}},
        {"$set": {"status": "consumed", "consumed_at": datetime.now(timezone.utc)}},
    )
    if not consumed:
        return _fail_redirect("already_used_or_expired")

    request_ip = request.headers.get("x-forwarded-for", request.client.host if request.client else None)
    user, _is_new_signup = await _find_or_create_user(
        email,
        request_ip,
        utm=consumed.get("utm"),
        referral_code=consumed.get("referral_code"),
    )
    from services.fulton_grace_access import record_verified_login
    await record_verified_login(_db, user, True)
    if consumed.get("coaching_invite_id"):
        await _db.coaching_client_invites.update_one(
            {"invite_id": consumed["coaching_invite_id"], "status": "invited"},
            {"$set": {
                "status": "activated",
                "activated_at": datetime.now(timezone.utc),
                "user_id": user["user_id"],
            }},
        )

    session_jwt = _mint_session_jwt(user["user_id"], email)
    _schedule_admin_login_alert(user, request)

    # Log success
    try:
        await _db.login_attempts.insert_one({
            "user_id": user["user_id"],
            "email": email,
            "auth_type": "magic_link",
            "status": "success",
            "ip_address": request_ip,
            "user_agent": request.headers.get("user-agent", "unknown"),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        pass

    import json as _json
    user_payload = {
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "picture": user.get("picture"),
    }
    user_json = _json.dumps(user_payload).replace("</", "<\\/")

    final_destination = _safe_final_destination(
        consumed.get("final_destination"), base
    )

    # Storage belongs to the destination origin, not the email sender's origin.
    # Only a one-use opaque code crosses the browser redirect, never a session.
    from services.auth_handoff import redirect_session, destination_parts, PRIVATE_HEADERS
    origin, next_path = destination_parts(final_destination, base)
    if origin != base:
        return await redirect_session(
            _db, origin, session_jwt, is_new=_is_new_signup,
            method="magic_link", next_path=next_path,
        )

    new_signup_flag = "localStorage.setItem('ultradia_new_ml_signup','1');" if _is_new_signup else ""
    from services.partner_hosts import partner_signin_attribution_html, is_fulton_grace_destination
    attribution = partner_signin_attribution_html(final_destination)
    product_name = "Fulton Grace Focus" if is_fulton_grace_destination(final_destination) else "UpSprint.io"

    html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Signing you in</title>
<style>body{{font-family:Roboto,Arial,Helvetica,sans-serif;background:#FFFFFF;color:#202124;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;}}
.b{{text-align:center;}}.s{{color:#1A73E8;letter-spacing:.22em;font-size:11px;font-weight:600;text-transform:uppercase;}}
h1{{margin:12px 0 0 0;font-size:22px;font-weight:500;}}</style>
</head><body><div class="b">
<p class="s" style="color:#C15E5F;">{product_name}</p><h1>Signing you in</h1>
</div>{attribution}<script>
(function(){{
  try {{
    {new_signup_flag}
    localStorage.setItem('ultradia-token', '{session_jwt}');
    localStorage.setItem('ultradia-user', '{user_json}');
  }} catch(e) {{}}
  window.location.replace({_json.dumps(final_destination)});
}})();
</script></body></html>"""
    return HTMLResponse(content=html, headers=PRIVATE_HEADERS)

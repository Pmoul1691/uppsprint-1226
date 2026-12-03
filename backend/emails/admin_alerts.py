"""
Admin notification emails.

Best-effort alerts sent to ADMIN_EMAILS:
- "new signup", whenever a brand-new user account is created. Wired into
  every genuine signup path (email register, Google OAuth, guest checkout,
  magic link, team invite).
- "login", whenever an existing authentication flow completes successfully.
  Background session checks and token refreshes do not call this alert.
- "paid conversion", the first time real money is charged for a user's
  subscription (Stripe invoice.payment_succeeded with amount_paid > 0,
  claimed once per user via an atomic flag in the webhook handler).
- "coaching client request", when a member creates a new pending request.

Design notes:
- PRODUCTION ONLY. We use the same dev/prod signal the rest of the backend uses
  (a built `frontend/build` exists, or REPLIT_DEPLOYMENT is set). This keeps the
  founder from being paged for every throwaway test account created in the
  Replit dev environment.
- FIRE-AND-FORGET. `schedule_admin_new_signup` returns immediately and never
  raises, so it can never add latency to, or break, the signup request. The
  actual Resend call runs in a background task.
- NO SENSITIVE FIELDS. Only a small allowlist of safe user fields is rendered;
  password hashes and OAuth tokens are never read.
"""
import os
import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Set

from .service import get_email_service, EmailRecipient

logger = logging.getLogger(__name__)

# Strong references to in-flight background tasks. Without this, asyncio may
# garbage-collect a task before it finishes (see asyncio.create_task docs).
_bg_tasks: Set[asyncio.Task] = set()

# Friendly labels for the internal `source` keys passed by each call site.
_SOURCE_LABELS = {
    "email_register": "Email + password",
    "google_oauth": "Google sign-in",
    "magic_link": "Magic link",
    "guest_checkout": "Guest checkout (paid)",
    "team_invite": "Team invite",
    "emergent_session": "Session (legacy OAuth)",
}


def _is_production() -> bool:
    """True in the published deploy, False in the Replit dev environment.

    Mirrors the signal used elsewhere in the backend: a built frontend exists
    (single-port production deploy) OR REPLIT_DEPLOYMENT is set.
    """
    build_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "build")
    )
    return os.path.isdir(build_dir) or bool(os.environ.get("REPLIT_DEPLOYMENT"))


def _alerts_enabled() -> bool:
    """Whether the signup alert should actually be sent.

    Explicit override via ADMIN_SIGNUP_ALERTS (truthy = force on, falsy = force
    off) always wins, useful to silence a noisy environment or to test in dev.
    With no override we fall back to the production signal, so dev test accounts
    never page the founder.
    """
    override = os.environ.get("ADMIN_SIGNUP_ALERTS")
    if override is not None:
        return override.strip().lower() in ("1", "true", "yes", "on")
    return _is_production()


def _admin_emails() -> List[str]:
    raw = os.environ.get("ADMIN_EMAILS", "peter@1691inc.com")
    return [e.strip() for e in raw.split(",") if e.strip()]


def _esc(value: Any) -> str:
    """Minimal HTML escaping for untrusted user-supplied strings."""
    s = "" if value is None else str(value)
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _build_html(user: Dict[str, Any], source: str) -> str:
    source_label = _SOURCE_LABELS.get(source, source)
    rows = [
        ("Name", user.get("name") or "(not provided)"),
        ("Email", user.get("email") or "(not provided)"),
        ("Signup method", source_label),
        ("Plan", user.get("subscription_tier") or "?"),
        ("Status", user.get("subscription_status") or "?"),
    ]
    # Surface a redeemed promo code if one happens to be present at creation.
    if user.get("promo_code_redeemed"):
        rows.append(("Promo code", user["promo_code_redeemed"]))
    if user.get("referred_by"):
        rows.append(("Referred by", user["referred_by"]))
    if user.get("created_at"):
        rows.append(("Created at", user["created_at"]))

    row_html = "".join(
        f"""
        <tr>
            <td style="padding:8px 16px;color:#6B7280;font-size:14px;white-space:nowrap;">{_esc(label)}</td>
            <td style="padding:8px 16px;color:#0F0F0F;font-size:14px;font-weight:600;">{_esc(value)}</td>
        </tr>"""
        for label, value in rows
    )

    return f"""
    <html>
    <body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;margin:0;padding:0;background-color:#f5f3ef;">
        <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
            <h1 style="color:#0F0F0F;font-size:20px;margin:0 0 4px 0;">New UpSprint.io signup</h1>
            <p style="color:#6B7280;font-size:14px;margin:0 0 20px 0;">Someone just created an account.</p>
            <div style="background:#ffffff;border-radius:12px;padding:8px 0;box-shadow:0 1px 4px rgba(0,0,0,0.06);">
                <table style="width:100%;border-collapse:collapse;">{row_html}
                </table>
            </div>
            <p style="color:#9CA3AF;font-size:12px;margin-top:20px;text-align:center;">
                Automated alert from UpSprint.io, sent to admins on every new signup.
            </p>
        </div>
    </body>
    </html>
    """


async def notify_admin_new_signup(user: Dict[str, Any], source: str) -> None:
    """Send the admin alert. Production-only and best-effort (never raises)."""
    try:
        if not _alerts_enabled():
            logger.debug("Skipping admin signup alert (disabled / not production)")
            return
        recipients = [EmailRecipient(e) for e in _admin_emails()]
        if not recipients:
            return
        name = user.get("name") or user.get("email") or "Unknown"
        await get_email_service().send_email_async(
            to=recipients,
            subject=f"New UpSprint.io signup: {name}",
            html_content=_build_html(user, source),
            tags=["admin-signup-alert", "ultradia"],
        )
    except Exception:
        logger.exception("notify_admin_new_signup failed (non-fatal)")


def schedule_admin_new_signup(user: Dict[str, Any], source: str) -> None:
    """Fire-and-forget wrapper. Safe to call from any async handler: returns
    immediately, never blocks the signup response, and never raises."""
    try:
        # Copy so later mutation of the caller's user dict can't affect the email.
        snapshot = dict(user)
        snapshot.pop("_id", None)
        # Call sites are always inside async request handlers, so a running loop
        # exists; get_running_loop() is the correct (non-deprecated) accessor.
        loop = asyncio.get_running_loop()
        task = loop.create_task(notify_admin_new_signup(snapshot, source))
        _bg_tasks.add(task)
        task.add_done_callback(_bg_tasks.discard)
    except Exception:
        logger.exception("Failed to schedule admin signup alert (non-fatal)")


def _login_alerts_enabled() -> bool:
    """Login emails are production-only unless explicitly overridden."""
    override = os.environ.get("ADMIN_LOGIN_EMAIL_ALERTS")
    if override is not None:
        return override.strip().lower() in ("1", "true", "yes", "on")
    return _is_production()


def _build_login_html(
    email: str,
    source: str,
    name: str = "",
    occurred_at: str = "",
) -> str:
    source_label = _SOURCE_LABELS.get(source, source or "Sign-in")
    rows = [
        ("Name", name or "(not provided)"),
        ("Email", email or "(not provided)"),
        ("Sign-in method", source_label),
        ("Signed in at", occurred_at or "(time unavailable)"),
    ]
    row_html = "".join(
        f"""
        <tr>
            <td style="padding:8px 16px;color:#6B7280;font-size:14px;white-space:nowrap;">{_esc(label)}</td>
            <td style="padding:8px 16px;color:#0F0F0F;font-size:14px;font-weight:600;">{_esc(value)}</td>
        </tr>"""
        for label, value in rows
    )
    return f"""
    <html>
    <body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;margin:0;padding:0;background-color:#f5f3ef;">
        <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
            <h1 style="color:#0F0F0F;font-size:20px;margin:0 0 4px 0;">UpSprint.io member sign-in</h1>
            <p style="color:#6B7280;font-size:14px;margin:0 0 20px 0;">A member just logged in.</p>
            <div style="background:#ffffff;border-radius:12px;padding:8px 0;box-shadow:0 1px 4px rgba(0,0,0,0.06);">
                <table style="width:100%;border-collapse:collapse;">{row_html}
                </table>
            </div>
            <p style="color:#9CA3AF;font-size:12px;margin-top:20px;text-align:center;">
                Automated alert from UpSprint.io, sent to admins after a successful sign-in.
            </p>
        </div>
    </body>
    </html>
    """


async def notify_admin_login_email(
    email: str,
    source: str,
    name: str = "",
    occurred_at: str = "",
) -> None:
    """Send one successful-login email without affecting authentication."""
    try:
        if not _login_alerts_enabled():
            logger.debug("Skipping admin login email (disabled / not production)")
            return
        recipients = [EmailRecipient(e) for e in _admin_emails()]
        if not recipients:
            return
        member_label = name or email or "Unknown member"
        login_time = occurred_at or datetime.now(timezone.utc).isoformat()
        await get_email_service().send_email_async(
            to=recipients,
            subject=f"UpSprint.io login: {member_label}",
            html_content=_build_login_html(email, source, name, login_time),
            tags=["admin-login-alert", "ultradia"],
        )
    except Exception:
        logger.exception("notify_admin_login_email failed (non-fatal)")


def schedule_admin_login_email(
    email: str,
    source: str,
    name: str = "",
) -> None:
    """Schedule a non-blocking successful-login email."""
    try:
        loop = asyncio.get_running_loop()
        task = loop.create_task(
            notify_admin_login_email(
                str(email or ""),
                source,
                name=str(name or ""),
            )
        )
        _bg_tasks.add(task)
        task.add_done_callback(_bg_tasks.discard)
    except Exception:
        logger.exception("Failed to schedule admin login email (non-fatal)")


def _format_amount(amount_cents: Any, currency: Any) -> str:
    try:
        cents = int(amount_cents)
    except (TypeError, ValueError):
        return "?"
    cur = (str(currency) if currency else "usd").upper()
    return f"${cents / 100:,.2f}" if cur == "USD" else f"{cents / 100:,.2f} {cur}"


def _build_paid_html(user: Dict[str, Any], details: Dict[str, Any]) -> str:
    rows = [
        ("Name", user.get("name") or "(not provided)"),
        ("Email", user.get("email") or "(not provided)"),
        ("Plan", details.get("tier") or user.get("subscription_tier") or "?"),
        ("First charge", _format_amount(details.get("amount_paid"), details.get("currency"))),
        ("Billing reason", details.get("billing_reason") or "?"),
    ]
    if user.get("created_at"):
        rows.append(("Signed up", user["created_at"]))

    row_html = "".join(
        f"""
        <tr>
            <td style="padding:8px 16px;color:#6B7280;font-size:14px;white-space:nowrap;">{_esc(label)}</td>
            <td style="padding:8px 16px;color:#0F0F0F;font-size:14px;font-weight:600;">{_esc(value)}</td>
        </tr>"""
        for label, value in rows
    )

    return f"""
    <html>
    <body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;margin:0;padding:0;background-color:#f5f3ef;">
        <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
            <h1 style="color:#0F0F0F;font-size:20px;margin:0 0 4px 0;">New paid subscriber</h1>
            <p style="color:#6B7280;font-size:14px;margin:0 0 20px 0;">Someone's first subscription payment just went through.</p>
            <div style="background:#ffffff;border-radius:12px;padding:8px 0;box-shadow:0 1px 4px rgba(0,0,0,0.06);">
                <table style="width:100%;border-collapse:collapse;">{row_html}
                </table>
            </div>
            <p style="color:#9CA3AF;font-size:12px;margin-top:20px;text-align:center;">
                Automated alert from UpSprint.io, sent to admins on each first successful charge.
            </p>
        </div>
    </body>
    </html>
    """


async def notify_admin_paid_conversion(user: Dict[str, Any], details: Dict[str, Any]) -> None:
    """Send the paid-conversion alert. Production-only and best-effort (never raises)."""
    try:
        if not _alerts_enabled():
            logger.debug("Skipping admin paid-conversion alert (disabled / not production)")
            return
        recipients = [EmailRecipient(e) for e in _admin_emails()]
        if not recipients:
            return
        name = user.get("name") or user.get("email") or "Unknown"
        tier = details.get("tier") or user.get("subscription_tier") or "?"
        await get_email_service().send_email_async(
            to=recipients,
            subject=f"New paid subscriber: {name} ({tier})",
            html_content=_build_paid_html(user, details),
            tags=["admin-paid-alert", "ultradia"],
        )
    except Exception:
        logger.exception("notify_admin_paid_conversion failed (non-fatal)")


def schedule_admin_paid_conversion(user: Dict[str, Any], details: Dict[str, Any]) -> None:
    """Fire-and-forget wrapper for the paid-conversion alert. Returns
    immediately, never blocks the webhook response, and never raises.

    NOTE: once-per-user dedupe is the CALLER's job (atomic claim on the user
    doc) because Stripe fires duplicate events (invoice.paid AND
    invoice.payment_succeeded) and monthly renewals reuse the same handler.
    """
    try:
        snapshot = dict(user)
        snapshot.pop("_id", None)
        loop = asyncio.get_running_loop()
        task = loop.create_task(notify_admin_paid_conversion(snapshot, dict(details)))
        _bg_tasks.add(task)
        task.add_done_callback(_bg_tasks.discard)
    except Exception:
        logger.exception("Failed to schedule admin paid-conversion alert (non-fatal)")

def _build_coaching_request_html(member: Dict[str, Any]) -> str:
    rows = [
        ("Name", member.get("name") or "(not provided)"),
        ("Email", member.get("email") or "(not provided)"),
    ]
    row_html = "".join(
        f"""
        <tr>
            <td style="padding:8px 16px;color:#6B7280;font-size:14px;white-space:nowrap;">{_esc(label)}</td>
            <td style="padding:8px 16px;color:#0F0F0F;font-size:14px;font-weight:600;">{_esc(value)}</td>
        </tr>"""
        for label, value in rows
    )
    return f"""
    <html>
    <body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;margin:0;padding:0;background-color:#f5f3ef;">
        <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
            <h1 style="color:#0F0F0F;font-size:20px;margin:0 0 4px 0;">New Coaching Client request</h1>
            <p style="color:#6B7280;font-size:14px;margin:0 0 20px 0;">A member is ready for your review in the Coaching workspace.</p>
            <div style="background:#ffffff;border-radius:12px;padding:8px 0;box-shadow:0 1px 4px rgba(0,0,0,0.06);">
                <table style="width:100%;border-collapse:collapse;">{row_html}
                </table>
            </div>
        </div>
    </body>
    </html>
    """

def schedule_admin_coaching_client_request(member: Dict[str, Any], request_id: str) -> None:
    """Schedule one alert for a newly inserted pending request without blocking it."""
    try:
        snapshot = {
            "name": member.get("name"),
            "email": member.get("email"),
        }
        loop = asyncio.get_running_loop()
        task = loop.create_task(notify_admin_coaching_client_request(snapshot, request_id))
        _bg_tasks.add(task)
        task.add_done_callback(_bg_tasks.discard)
    except Exception:
        logger.exception("Failed to schedule admin coaching request alert (non-fatal)")

async def notify_admin_coaching_client_request(member: Dict[str, Any], request_id: str) -> None:
    """Send a privacy-minimal coaching request alert, best-effort."""
    try:
        if not _alerts_enabled():
            logger.debug("Skipping admin coaching request alert (disabled / not production)")
            return
        recipients = [EmailRecipient(email) for email in _admin_emails()]
        if not recipients:
            return
        name = member.get("name") or member.get("email") or "A member"
        await get_email_service().send_email_async(
            to=recipients,
            subject=f"Coaching Client request: {name}",
            html_content=_build_coaching_request_html(member),
            tags=["admin-coaching-request-alert", "ultradia"],
            idempotency_key=f"coaching-client-request:{request_id}",
        )
    except Exception:
        logger.exception("notify_admin_coaching_client_request failed (non-fatal)")

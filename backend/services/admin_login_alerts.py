"""Best-effort owner SMS and email alerts for successful UpSprint.io sign-ins.

The destination is configured with ``ADMIN_LOGIN_ALERT_PHONE`` and is never
stored in source. Alerts run only in a published deployment unless explicitly
enabled for a controlled test with ``ADMIN_LOGIN_SMS_ALERTS=true``.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
from datetime import datetime, timezone
from typing import Optional, Set
from zoneinfo import ZoneInfo

from sms import send_sms_async

logger = logging.getLogger(__name__)

_bg_tasks: Set[asyncio.Task] = set()
_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")

_SOURCE_LABELS = {
    "email_register": "email signup",
    "email_password": "email/password",
    "google_oauth": "Google",
    "magic_link": "magic link",
    "legacy_magic_link": "magic link",
    "team_invite": "team invite",
}


def login_experience_from_request(request) -> str:
    """Classify the interactive sign-in surface without trusting user fields."""
    forwarded_host = request.headers.get("x-forwarded-host", "")
    host = (forwarded_host or request.headers.get("host", "")).split(",", 1)[0]
    host = host.strip().lower().split(":", 1)[0]
    return "oneday" if host == "oneday.upsprint.io" else "upsprint"


def _is_production() -> bool:
    """Mirror the app's existing fail-safe dev/production signal."""
    build_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "build")
    )
    return os.path.isdir(build_dir) or bool(os.environ.get("REPLIT_DEPLOYMENT"))


def _alerts_enabled() -> bool:
    """Allow an explicit override for tests; otherwise send in production only."""
    override = os.environ.get("ADMIN_LOGIN_SMS_ALERTS")
    if override is not None:
        return override.strip().lower() in ("1", "true", "yes", "on")
    return _is_production()


def _recipient() -> Optional[str]:
    raw_phone = os.environ.get("ADMIN_LOGIN_ALERT_PHONE", "").strip()
    if not raw_phone:
        return None
    # Accept the formats people commonly paste into Secrets while still sending
    # Twilio a strict E.164 destination. A bare 10-digit number is treated as US.
    digits = re.sub(r"\D", "", raw_phone)
    if raw_phone.startswith("+"):
        phone = f"+{digits}"
    elif len(digits) == 10:
        phone = f"+1{digits}"
    elif len(digits) == 11 and digits.startswith("1"):
        phone = f"+{digits}"
    else:
        phone = raw_phone
    if not _E164_RE.fullmatch(phone):
        logger.error("Admin login SMS recipient is not valid E.164 (non-fatal)")
        return None
    return phone


def _format_time(occurred_at: Optional[datetime] = None) -> str:
    moment = occurred_at or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    timezone_name = os.environ.get(
        "ADMIN_LOGIN_ALERT_TIMEZONE", "America/Chicago"
    ).strip()
    try:
        local = moment.astimezone(ZoneInfo(timezone_name))
    except Exception:
        logger.warning("Invalid admin login alert timezone; using UTC")
        local = moment.astimezone(timezone.utc)
    return local.strftime("%b %-d, %Y at %-I:%M %p %Z")


def _clean_text(value: object, fallback: str, max_length: int) -> str:
    text = " ".join(str(value or "").split()).strip()
    return text[:max_length] if text else fallback


def build_login_alert(
    email: str,
    source: str,
    occurred_at: Optional[datetime] = None,
    name: Optional[str] = None,
    phone: Optional[str] = None,
    experience: str = "upsprint",
) -> str:
    """Build a concise message from an intentionally small safe-field allowlist."""
    normalized_email = _clean_text(email, "(email unavailable)", 120).lower()
    member_name = _clean_text(name, "Member", 80)
    member_phone = _clean_text(phone, "", 24)
    method = _SOURCE_LABELS.get(source, "sign-in")
    contact = normalized_email
    if member_phone:
        contact = f"{normalized_email} / {member_phone}"
    product = "OneDay" if experience == "oneday" else "UpSprint.io"
    return (
        f"{product} sign-in: {member_name} | {contact} | via {method} "
        f"on {_format_time(occurred_at)}."
    )


async def notify_admin_login(
    email: str,
    source: str,
    occurred_at: Optional[datetime] = None,
    name: Optional[str] = None,
    phone: Optional[str] = None,
    experience: str = "upsprint",
) -> None:
    """Send one owner alert without ever raising into an authentication flow."""
    try:
        if not _alerts_enabled():
            logger.debug("Skipping admin login SMS (disabled / not production)")
            return
        recipient = _recipient()
        if not recipient:
            logger.warning("Skipping admin login SMS (recipient not configured)")
            return
        result = await send_sms_async(
            recipient,
            build_login_alert(
                email,
                source,
                occurred_at,
                name=name,
                phone=phone,
                experience=experience,
            ),
            automated_type="admin-login-alert",
        )
        status = result.get("status")
        if status in ("disabled", "error"):
            logger.warning("Admin login SMS was not accepted: status=%s", status)
    except Exception:
        logger.exception("Admin login SMS failed (non-fatal)")


def schedule_admin_login_alert(
    email: str,
    source: str,
    name: Optional[str] = None,
    phone: Optional[str] = None,
    experience: str = "upsprint",
) -> None:
    """Schedule independent non-blocking owner alerts from an auth handler."""
    try:
        from emails.admin_alerts import schedule_admin_login_email
        schedule_admin_login_email(email, source, name=name or "")
    except Exception:
        logger.exception("Failed to schedule admin login email (non-fatal)")

    try:
        loop = asyncio.get_running_loop()
        task = loop.create_task(
            notify_admin_login(
                str(email or ""),
                source,
                name=name,
                phone=phone,
                experience=experience,
            )
        )
        _bg_tasks.add(task)
        task.add_done_callback(_bg_tasks.discard)
    except Exception:
        logger.exception("Failed to schedule admin login SMS (non-fatal)")
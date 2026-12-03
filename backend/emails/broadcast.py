"""
Admin bulk-email ("Broadcast") helpers for UpSprint.io.

Two distinct send mechanisms, chosen per send by the admin:

  - REGISTERED USERS (the Mongo `users` collection): sent as TRANSACTIONAL email,
    one separate message per recipient, via the Resend Batch API (chunked). We never
    place many addresses in a single `to` array, that would CC/expose every
    recipient to each other.

  - MARKETING LIST (~14k Resend audience, e.g. "General"): sent through Resend
    BROADCASTS (create -> send), which is the mechanism Resend audiences are built
    for (managed unsubscribe + footer). Resend bills *contacts* as a separate quota,
    so `Broadcasts.send` can fail with a contacts-quota error even when email volume
    is fine, that is a billing issue, surfaced to the admin as `quota_blocked`.

Kept separate from emails/service.py (transactional product templates) so that file
doesn't grow another concern.
"""
import os
import re
import time
import asyncio
import logging
import html as html_lib
from typing import List, Dict, Any, Optional, Tuple

from emails.service import (
    brand_email_subject,
    ensure_email_html_brand,
    ensure_email_text_brand,
)

# resend is imported lazily on first use so its ~1 s cold-start cost is not
# paid at module import time. All functions that call the Resend SDK must
# obtain the module via _get_resend(), which also sets the API key once.
_resend_module = None

_RESEND_API_KEY = os.environ.get("RESEND_API_KEY")


def _get_resend():
    """Return the resend module, importing and configuring it on first call."""
    global _resend_module
    if _resend_module is None:
        import resend as _r
        if _RESEND_API_KEY:
            _r.api_key = _RESEND_API_KEY
        _resend_module = _r
    return _resend_module


logger = logging.getLogger(__name__)

SENDER_EMAIL = os.environ.get("SENDER_EMAIL", "notifications@upsprint.io")
SENDER_NAME = "UpSprint.io"
FROM_FIELD = f"{SENDER_NAME} <{SENDER_EMAIL}>"

# Marketing audience resolution: prefer an explicit env id, else match by name.
MARKETING_AUDIENCE_ID = os.environ.get("RESEND_MARKETING_AUDIENCE_ID")
MARKETING_AUDIENCE_NAME = os.environ.get("RESEND_MARKETING_AUDIENCE_NAME", "General")

# Where registered users manage notification preferences.
SETTINGS_URL = "https://upsprint.io/settings"
# Resend's managed unsubscribe token for broadcasts (triple braces, intentional).
RESEND_UNSUBSCRIBE_TOKEN = "{{{RESEND_UNSUBSCRIBE_URL}}}"

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_URL_RE = re.compile(r"(https?://[^\s<>\"]+)")


# ---------------------------------------------------------------------------
# Email list helpers
# ---------------------------------------------------------------------------
def normalize_emails(emails: List[Optional[str]]) -> List[str]:
    """Lower-case, trim, validate shape, and de-duplicate a list of emails."""
    seen = set()
    out: List[str] = []
    for raw in emails:
        if not raw or not isinstance(raw, str):
            continue
        e = raw.strip().lower()
        if not _EMAIL_RE.match(e):
            continue
        if e in seen:
            continue
        seen.add(e)
        out.append(e)
    return out


def _tag_objects(tags: Optional[List[str]]) -> List[Dict[str, str]]:
    """Resend tag shape: list of {name, value}; names sanitized to [A-Za-z0-9_-]."""
    if not tags:
        return []
    seen = set()
    objs: List[Dict[str, str]] = []
    for t in tags:
        safe = "".join(c if (c.isalnum() or c in "_-") else "_" for c in str(t))[:255]
        if safe and safe not in seen:
            seen.add(safe)
            objs.append({"name": safe, "value": "true"})
    return objs


# ---------------------------------------------------------------------------
# Content rendering
# ---------------------------------------------------------------------------
def _linkify(escaped: str) -> str:
    """Turn bare http(s) URLs in already-HTML-escaped text into anchors."""
    return _URL_RE.sub(
        lambda m: f'<a href="{m.group(1)}" style="color:#1a73e8;">{m.group(1)}</a>',
        escaped,
    )


def _simple_body_to_html(body: str) -> str:
    """Escape plain text, preserve paragraph/line breaks, linkify URLs."""
    safe = html_lib.escape(body.strip())
    paragraphs = re.split(r"\n\s*\n", safe)
    blocks = []
    for para in paragraphs:
        para = para.strip()
        if not para:
            continue
        para = _linkify(para).replace("\n", "<br>")
        blocks.append(
            f'<p style="margin:0 0 16px 0;color:#0F0F0F;font-size:16px;'
            f'line-height:1.6;">{para}</p>'
        )
    return "\n".join(blocks) if blocks else (
        '<p style="margin:0;color:#0F0F0F;font-size:16px;line-height:1.6;"></p>'
    )


def _wrap_branded(inner_html: str, *, unsubscribe_url: str) -> str:
    """Wrap rendered content in the branded UpSprint.io email shell + footer."""
    return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#faf9f7;font-family:Georgia,'Times New Roman',serif;">
  <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
    <div style="text-align:center;margin-bottom:24px;">
      <span style="font-size:22px;font-weight:bold;color:#C15E5F;letter-spacing:0.5px;">UpSprint.io</span>
    </div>
    <div style="background:#ffffff;border-radius:16px;padding:32px;box-shadow:0 2px 10px rgba(0,0,0,0.05);">
      {inner_html}
    </div>
    <div style="text-align:center;margin-top:24px;color:#9CA3AF;font-size:12px;line-height:1.6;">
      <p style="margin:0 0 6px 0;">You're receiving this because you have an UpSprint.io account.</p>
      <p style="margin:0 0 6px 0;"><a href="{unsubscribe_url}" style="color:#9CA3AF;text-decoration:underline;">Manage email preferences</a></p>
      <p style="margin:0;">&copy; 2026 UpSprint.io. All rights reserved.</p>
    </div>
  </div>
</body>
</html>"""


def _minimal_footer(unsubscribe_url: str) -> str:
    """A small, standalone preferences footer appended to raw HTML for
    registered-user sends (marketing broadcasts get Resend's managed footer)."""
    return (
        '<div style="max-width:600px;margin:24px auto 0;text-align:center;'
        'color:#9CA3AF;font-size:12px;line-height:1.6;'
        'font-family:Arial,Helvetica,sans-serif;">'
        "<p style=\"margin:0 0 6px 0;\">You're receiving this because you have an UpSprint.io account.</p>"
        f'<p style="margin:0;"><a href="{unsubscribe_url}" '
        'style="color:#9CA3AF;text-decoration:underline;">Manage email preferences</a></p>'
        "</div>"
    )


def render_broadcast(
    mode: str,
    body: str,
    *,
    is_marketing: bool,
) -> Dict[str, Optional[str]]:
    """Render the email body into {html, text}.

    mode='simple': plain text wrapped in the branded UpSprint.io shell + footer.
    mode='html':   the admin's raw HTML. For the MARKETING audience Resend appends
                   its own managed unsubscribe footer, so it is sent verbatim. For
                   REGISTERED users no managed footer exists, so we always append a
                   minimal preferences/unsubscribe footer to keep the send compliant
                   regardless of what the admin wrote.

    For the marketing audience the footer uses Resend's managed unsubscribe token;
    for registered users it links to the in-app notification settings.
    """
    unsubscribe_url = RESEND_UNSUBSCRIBE_TOKEN if is_marketing else SETTINGS_URL
    if mode == "html":
        if is_marketing:
            return {"html": ensure_email_html_brand(body), "text": None}
        return {"html": body + _minimal_footer(unsubscribe_url), "text": None}
    inner = _simple_body_to_html(body)
    html = _wrap_branded(inner, unsubscribe_url=unsubscribe_url)
    return {"html": html, "text": ensure_email_text_brand(body)}


# ---------------------------------------------------------------------------
# Registered users -> transactional Batch send
# ---------------------------------------------------------------------------
def _send_batch_sync(
    recipients: List[str],
    subject: str,
    html: str,
    text: Optional[str],
    tags: Optional[List[str]],
    chunk_size: int,
    delay_s: float,
    idempotency_prefix: Optional[str],
) -> Dict[str, Any]:
    subject = brand_email_subject(subject)
    sent = 0
    failed = 0
    errors: List[str] = []
    tag_objs = _tag_objects(tags)
    total = len(recipients)

    for start in range(0, total, chunk_size):
        chunk = recipients[start:start + chunk_size]
        params = []
        for email in chunk:
            p: Dict[str, Any] = {
                "from": FROM_FIELD,
                "to": [email],
                "subject": subject,
                "html": html,
            }
            if text:
                p["text"] = text
            if tag_objs:
                p["tags"] = tag_objs
            params.append(p)

        options = None
        if idempotency_prefix:
            options = {"idempotency_key": f"{idempotency_prefix}-{start // chunk_size}"}

        try:
            _resend = _get_resend()
            resp = _resend.Batch.send(params, options) if options else _resend.Batch.send(params)
            data = resp.get("data") if isinstance(resp, dict) else getattr(resp, "data", None)
            if data is None:
                # No structured data returned; assume the whole chunk went out.
                sent += len(chunk)
            else:
                sent += len(data)
                if len(data) < len(chunk):
                    failed += len(chunk) - len(data)
        except Exception as e:  # noqa: BLE001 - want to continue other chunks
            failed += len(chunk)
            msg = str(e)
            if msg not in errors:
                errors.append(msg)
            logger.error(f"[broadcast] batch chunk failed ({len(chunk)} recipients): {e}")

        if delay_s and (start + chunk_size) < total:
            time.sleep(delay_s)

    return {"sent": sent, "failed": failed, "total": total, "errors": errors[:5]}


async def send_registered_user_batch(
    recipients: List[str],
    subject: str,
    html: str,
    text: Optional[str] = None,
    tags: Optional[List[str]] = None,
    chunk_size: int = 100,
    delay_s: float = 0.5,
    idempotency_prefix: Optional[str] = None,
) -> Dict[str, Any]:
    """Send one transactional email per recipient via Resend Batch (chunked).

    Runs the blocking Resend SDK in a worker thread so the event loop stays free.
    Returns {sent, failed, total, errors}.
    """
    if not recipients:
        return {"sent": 0, "failed": 0, "total": 0, "errors": []}
    return await asyncio.to_thread(
        _send_batch_sync, recipients, subject, html, text, tags,
        chunk_size, delay_s, idempotency_prefix,
    )


def _send_personalized_batch_sync(
    messages: List[Dict[str, str]],
    subject: str,
    tags: Optional[List[str]],
    chunk_size: int,
    delay_s: float,
    idempotency_prefix: str,
) -> Dict[str, Any]:
    subject = brand_email_subject(subject)
    tag_objs = _tag_objects(tags)
    sent = failed = 0
    for start in range(0, len(messages), chunk_size):
        chunk = messages[start:start + chunk_size]
        params = []
        for message in chunk:
            item = {
                "from": FROM_FIELD,
                "to": [message["email"]],
                "subject": subject,
                "html": ensure_email_html_brand(message["html"]),
            }
            if message.get("text"):
                item["text"] = ensure_email_text_brand(message["text"])
            if tag_objs:
                item["tags"] = tag_objs
            params.append(item)
        try:
            options = {"idempotency_key": f"{idempotency_prefix}-{start // chunk_size}"}
            response = _get_resend().Batch.send(params, options)
            data = response.get("data") if isinstance(response, dict) else getattr(response, "data", None)
            accepted = len(chunk) if data is None else len(data)
            sent += accepted
            failed += len(chunk) - accepted
        except Exception:
            failed += len(chunk)
            logger.exception("[profile-completion-campaign] batch chunk failed")
        if delay_s and start + chunk_size < len(messages):
            time.sleep(delay_s)
    return {"sent": sent, "failed": failed, "total": len(messages)}


async def send_personalized_registered_user_batch(
    messages: List[Dict[str, str]],
    subject: str,
    tags: Optional[List[str]] = None,
    chunk_size: int = 100,
    delay_s: float = 0.5,
    idempotency_prefix: str = "profile-completion",
) -> Dict[str, Any]:
    """Send individualized registered-user messages in private Resend batches."""
    if not messages:
        return {"sent": 0, "failed": 0, "total": 0}
    return await asyncio.to_thread(
        _send_personalized_batch_sync,
        messages,
        subject,
        tags,
        chunk_size,
        delay_s,
        idempotency_prefix,
    )


# ---------------------------------------------------------------------------
# Marketing audience -> Resend Broadcast
# ---------------------------------------------------------------------------
def _resolve_audience_sync(name: str) -> Tuple[str, str]:
    if MARKETING_AUDIENCE_ID:
        return MARKETING_AUDIENCE_ID, name
    resp = _get_resend().Audiences.list()
    data = resp.get("data") if isinstance(resp, dict) else getattr(resp, "data", None)
    if not data:
        raise RuntimeError(
            "No Resend audiences found. Set RESEND_MARKETING_AUDIENCE_ID to target a specific list."
        )

    def _field(a, key):
        return a.get(key) if isinstance(a, dict) else getattr(a, key, None)

    # Exact (case-insensitive) name match first.
    for a in data:
        an = _field(a, "name")
        aid = _field(a, "id")
        if an and aid and an.strip().lower() == name.strip().lower():
            return aid, an
    # Single audience -> unambiguous, use it.
    if len(data) == 1:
        a = data[0]
        return _field(a, "id"), _field(a, "name")
    # Ambiguous: refuse rather than guess.
    available = ", ".join(str(_field(a, "name")) for a in data)
    raise RuntimeError(
        f"No Resend audience named '{name}'. Available: {available}. "
        "Set RESEND_MARKETING_AUDIENCE_ID to choose explicitly."
    )


async def resolve_resend_audience(name: Optional[str] = None) -> Tuple[str, str]:
    """Return (audience_id, audience_name) for the marketing list."""
    return await asyncio.to_thread(_resolve_audience_sync, name or MARKETING_AUDIENCE_NAME)


def _create_and_send_broadcast_sync(
    audience_id: str,
    subject: str,
    html: str,
    name: str,
    scheduled_at: Optional[str],
    existing_broadcast_id: Optional[str] = None,
) -> Dict[str, Any]:
    subject = brand_email_subject(subject)
    html = ensure_email_html_brand(html)
    # Reuse an already-created broadcast (e.g. a prior quota_blocked attempt) so a
    # retry only re-runs send(), never creating a duplicate broadcast in Resend.
    if existing_broadcast_id:
        bid = existing_broadcast_id
    else:
        create_params: Dict[str, Any] = {
            "audience_id": audience_id,
            "from": FROM_FIELD,
            "subject": subject,
            "html": html,
            "name": name,
        }
        _resend = _get_resend()
        created = _resend.Broadcasts.create(create_params)
        bid = created.get("id") if isinstance(created, dict) else getattr(created, "id", None)
        if not bid:
            raise RuntimeError(f"Broadcast create returned no id: {created}")

    send_params: Dict[str, Any] = {"broadcast_id": bid}
    if scheduled_at:
        send_params["scheduled_at"] = scheduled_at
    try:
        _resend.Broadcasts.send(send_params)
        return {
            "status": "scheduled" if scheduled_at else "sent",
            "broadcast_id": bid,
        }
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        status = "quota_blocked" if "quota" in msg.lower() else "send_failed"
        logger.error(f"[broadcast] Broadcasts.send failed ({status}) for {bid}: {e}")
        return {"status": status, "broadcast_id": bid, "message": msg}


async def create_and_send_resend_broadcast(
    audience_id: str,
    subject: str,
    html: str,
    name: str,
    scheduled_at: Optional[str] = None,
    existing_broadcast_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Create a Resend broadcast for the audience and attempt to send it.

    Returns {status, broadcast_id, message?} where status is one of
    'sent' | 'scheduled' | 'quota_blocked' | 'send_failed'. On 'quota_blocked'
    the draft exists in Resend and can be sent after upgrading the contacts plan.

    Pass `existing_broadcast_id` to retry a previously-created broadcast (skips
    create, only re-runs send) so a retry can never spawn a duplicate broadcast.
    """
    return await asyncio.to_thread(
        _create_and_send_broadcast_sync, audience_id, subject, html, name,
        scheduled_at, existing_broadcast_id,
    )

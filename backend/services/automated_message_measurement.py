"""Best-effort measurement only. Never participates in delivery or deduping.

Provider acceptance is a send, not confirmed inbox delivery. No bodies, subjects,
phone numbers, or private notes are retained here. Existing complete, durable
per-person logs remain authoritative instead of being copied into a second log.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import logging
import re
from threading import BoundedSemaphore
import uuid

logger = logging.getLogger(__name__)
_workers = ThreadPoolExecutor(max_workers=2, thread_name_prefix="message-measurement")
_slots = BoundedSemaphore(256)

# Already contain recipient, successful status and actual send timestamp.
REUSED_EMAIL_TYPES = {"room-nudge", "cowork-reminder", "circle-recap", "meeting_report", "meeting_report_digest"}
NON_AUTOMATED_TAGS = {
    "admin-broadcast", "admin-broadcast-test", "profile-completion-campaign",
    "profile-completion-campaign-test",
}


def persist_email_measurement(database, recipients, message_type, provider_id, sent_at):
    """Synchronous worker using the EXISTING Motor client's PyMongo delegate.

    Resolve account IDs without ever creating accounts. Preserve a recipient
    address for invitations sent before account creation; analytics can match
    that address later. This collection is private admin analytics data.
    """
    for email in sorted({str(value).strip().lower() for value in recipients if value}):
        user = database.users.find_one(
            {"email": {"$regex": "^" + re.escape(email) + "$", "$options": "i"}},
            {"user_id": 1},
        )
        key = hashlib.sha256(f"email:{provider_id}:{email}".encode()).hexdigest()
        database.automated_message_sends.update_one(
            {"_id": key},
            {"$setOnInsert": {
                "user_id": (user or {}).get("user_id"),
                "recipient_email": email,
                "channel": "email", "message_type": message_type,
                "status": "accepted",
                "sent_at": sent_at, "provider_id": provider_id,
            }},
            upsert=True,
        )


def record_email_send(recipients, tags, provider_id, *, message_type=None):
    """Queue metadata only after Resend acceptance; failures never escape."""
    acquired = False
    try:
        if not recipients:
            return
        tags = [str(tag) for tag in (tags or [])]
        primary = message_type or (tags[0] if tags else "unclassified-email")
        if primary in REUSED_EMAIL_TYPES or NON_AUTOMATED_TAGS.intersection(tags):
            return
        kind = message_type or ":".join(t for t in tags if t != "ultradia") or primary
        accepted_at = datetime.now(timezone.utc)
        identity = str(provider_id or uuid.uuid4())
        acquired = _slots.acquire(blocking=False)
        if not acquired:
            logger.warning("Automated message measurement queue full; delivery was unaffected")
            return

        def write():
            try:
                from db import db
                persist_email_measurement(db.delegate, recipients, kind[:200], identity, accepted_at)
            except Exception as exc:
                logger.warning("Automated message measurement unavailable: %s", type(exc).__name__)
            finally:
                _slots.release()

        _workers.submit(write)
    except Exception as exc:
        if acquired:
            _slots.release()
        logger.warning("Automated message measurement unavailable: %s", type(exc).__name__)


def record_sms_handoff(phone, inbound_sid, message_type):
    """TwiML is an instruction, NOT provider confirmation of an outbound send.

    Keep this uncertainty explicit and exclude these rows from attribution.
    Never add callbacks or change the XML to obtain a delivery receipt.
    """
    acquired = False
    try:
        now = datetime.now(timezone.utc)
        acquired = _slots.acquire(blocking=False)
        if not acquired:
            return

        def write():
            try:
                from db import db
                database = db.delegate
                user = database.users.find_one({"phone": phone}, {"user_id": 1})
                if not user:
                    return
                identity = inbound_sid or uuid.uuid4().hex
                key = hashlib.sha256(f"twiml:{identity}:{user['user_id']}:{message_type}".encode()).hexdigest()
                database.automated_message_sends.update_one({"_id": key}, {"$setOnInsert": {
                    "user_id": user["user_id"], "channel": "sms",
                    "message_type": message_type, "status": "unconfirmed",
                    "handoff_at": now,
                }}, upsert=True)
            except Exception as exc:
                logger.warning("SMS response measurement unavailable: %s", type(exc).__name__)
            finally:
                _slots.release()
        _workers.submit(write)
    except Exception as exc:
        if acquired:
            _slots.release()
        logger.warning("SMS response measurement unavailable: %s", type(exc).__name__)

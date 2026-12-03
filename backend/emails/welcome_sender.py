"""Shared, idempotent welcome-email sender used by every signup path.

`server_legacy_routes.py` is exec'd into the server namespace (not importable),
so this lives in a real module that BOTH the legacy code and
`routes/magic_link.py` can import. That guarantees every signup path,
email/password, Google (/auth/session + redirect callback), and magic link,
sends the same personalized welcome with identical reserve-before-send safety.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

logger = logging.getLogger(__name__)


async def maybe_send_welcome_email(db, user_id: str, email: str, name: str = "") -> None:
    """Send the one-time welcome email to a brand-new user, idempotently.

    Reserve-before-send: atomically claim the per-user ``welcome_email_sent``
    flag so concurrent or duplicate signup paths can never double-send. If the
    actual send doesn't succeed (disabled/error), release the claim so the email
    isn't permanently suppressed. Best-effort, never raises, so signup can't
    fail because of an email hiccup.
    """
    email = (email or "").strip().lower()
    if not email or not user_id:
        return

    # Atomically claim the send.
    try:
        claim = await db.users.update_one(
            {"user_id": user_id, "welcome_email_sent": {"$ne": True}},
            {"$set": {
                "welcome_email_sent": True,
                "welcome_email_sent_at": datetime.now(timezone.utc).isoformat(),
            }},
        )
        if claim.matched_count == 0:
            return  # already sent (or another path is sending it right now)
    except Exception as e:
        logger.warning(f"welcome email claim failed for {user_id}: {e}")
        return

    try:
        from emails import get_email_service, EmailRecipient

        # Personalization: first name + the user's permanent referral link.
        first_name = ((name or "").strip().split() or [""])[0]
        referral_link = None
        try:
            from services.referral_service import (
                referral_link as _mk_link,
                generate_referral_code,
            )
            udoc = await db.users.find_one(
                {"user_id": user_id}, {"_id": 0, "referral_code": 1, "name": 1}
            )
            if not first_name:
                first_name = (((udoc or {}).get("name") or "").strip().split() or [""])[0]
            code = (udoc or {}).get("referral_code")
            if not code:
                code = generate_referral_code()
                await db.users.update_one(
                    {"user_id": user_id}, {"$set": {"referral_code": code}}
                )
            referral_link = _mk_link(code)
        except Exception as e:
            logger.warning(f"welcome email referral link failed for {user_id}: {e}")

        if not referral_link:
            # The welcome email must carry the user's OWN invite link; never send
            # a generic one (spec: don't send until the /r/<code> link exists).
            # Release the claim so a later retry can send it with the real link.
            try:
                await db.users.update_one(
                    {"user_id": user_id},
                    {"$unset": {"welcome_email_sent": "", "welcome_email_sent_at": ""}},
                )
            except Exception:
                pass
            logger.warning(
                f"welcome email deferred for {user_id}: referral link not ready"
            )
            return

        recipient = EmailRecipient(
            email=email, name=(name or "").strip() or email.split("@")[0]
        )
        result = await asyncio.to_thread(
            get_email_service().send_welcome_email, recipient, first_name, referral_link
        )
        if (result or {}).get("status") != "sent":
            await db.users.update_one(
                {"user_id": user_id},
                {"$unset": {"welcome_email_sent": "", "welcome_email_sent_at": ""}},
            )
            logger.warning(
                f"welcome email not sent for {user_id}: {(result or {}).get('status')}"
            )
    except Exception as e:
        try:
            await db.users.update_one(
                {"user_id": user_id},
                {"$unset": {"welcome_email_sent": "", "welcome_email_sent_at": ""}},
            )
        except Exception:
            pass
        logger.warning(f"welcome email send failed for {user_id}: {e}")

"""
Process expired seed-circle join requests.

When a real agent requests to join a seed/sample Circle, we give Pete 24 hours
to manually approve (or invite into a real Circle). After 24 hours, this job:

1. Auto-declines the request (status="auto_declined_seed")
2. Emails the agent a polite "want first dibs on the next one?" message
3. Notifies admin (Pete) once with a daily summary of who got auto-declined

Hooked into the existing `digest_scheduler.run_scheduler()` hourly loop.
"""
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any
import os

logger = logging.getLogger(__name__)

MONGO_URL = os.environ.get('MONGO_URL')
DB_NAME = os.environ.get('DB_NAME')
ADMIN_EMAILS = [e.strip() for e in os.environ.get('ADMIN_EMAILS', 'peter@1691inc.com').split(',') if e.strip()]


# Shared single client/pool for the whole process (see backend/db.py).
from db import db as _db


class _SharedClientHandle:
    """No-op stand-in so existing ``client.close()`` callers never close the
    shared module-level client."""

    @staticmethod
    def close():
        return None


def _get_db():
    return _db, _SharedClientHandle()


async def find_expired_seed_requests() -> List[Dict[str, Any]]:
    """Return pending seed-circle requests where expires_at <= now."""
    db, client = _get_db()
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        cursor = db.circle_join_requests.find(
            {
                "is_seed_circle_request": True,
                "status": "pending",
                "expires_at": {"$lte": now_iso},
            },
            {"_id": 0},
        )
        return await cursor.to_list(500)
    finally:
        client.close()


async def auto_decline_expired_seed_requests() -> Dict[str, int]:
    """
    Auto-decline expired seed-circle join requests:
      - mark status='auto_declined_seed'
      - email each user a polite "we'll spin up a similar Circle" message
      - send a single daily summary to admins listing the leads
    """
    expired = await find_expired_seed_requests()
    if not expired:
        return {"processed": 0, "user_emails_sent": 0}

    db, client = _get_db()
    user_emails_sent = 0
    summary_lines = []

    try:
        # Lazy-import email service to avoid bootstrapping cost when there's nothing to do
        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()

        for req in expired:
            request_id = req.get("request_id")
            user_id = req.get("user_id")
            circle_name = req.get("seed_circle_name") or "the Circle"

            # Mark request as auto-declined
            await db.circle_join_requests.update_one(
                {"request_id": request_id},
                {"$set": {
                    "status": "auto_declined_seed",
                    "auto_declined_at": datetime.now(timezone.utc).isoformat(),
                }},
            )

            # Look up the user
            user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "email": 1, "name": 1})
            if not user or not user.get("email"):
                continue

            # Polite "first dibs on next one" email to the agent
            try:
                email_service.send_email(
                    to=[EmailRecipient(email=user["email"], name=user.get("name", ""))],
                    subject=f"{circle_name} just hit cap. Want first dibs on the next one?",
                    html_content=f"""
                    <div style="font-family: Georgia, serif; max-width: 560px; margin: 0 auto; background: #FDFAF4; padding: 32px; border: 1px solid #E8D4A0;">
                        <p style="font-size: 11px; letter-spacing: 0.25em; color: #AD893E; text-transform: uppercase; margin: 0 0 12px;">From Pete Moulton</p>
                        <h2 style="color: #2C2410; font-size: 24px; margin: 0 0 16px;">Hey {user.get('name', '').split(' ')[0] or 'there'},</h2>
                        <p style="color: #525252; line-height: 1.7; font-size: 16px;">
                            Thanks for raising your hand for <strong style="color: #2C2410;">{circle_name}</strong>.
                        </p>
                        <p style="color: #525252; line-height: 1.7; font-size: 16px;">
                            That Circle is at cap right now. The good news: we're spinning up a new Circle next month
                            for people who fit the same profile, and I want to give you first dibs before we open it publicly.
                        </p>
                        <p style="color: #525252; line-height: 1.7; font-size: 16px;">
                            Reply to this email with a one-liner about your work (what you do, how long you've been at it,
                            and what you're working toward) and I'll personally lock you in.
                        </p>
                        <p style="margin-top: 28px; color: #2C2410;">
                            — Pete
                        </p>
                    </div>
                    """,
                    tags=["seed-circle-auto-decline"]
                )
                user_emails_sent += 1
            except Exception as e:
                logger.warning(f"Failed to send seed auto-decline email to {user['email']}: {e}")

            summary_lines.append(f"  • {user.get('name', 'Unknown')} ({user['email']}) — {circle_name}")

        # Single daily summary to admin
        if summary_lines:
            try:
                summary_html = f"""
                <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
                    <h2 style="color: #C5A059;">Seed-Circle Hot Leads — Auto-Declined</h2>
                    <p>The following people requested to join seed Circles and were auto-declined after 24 hours.
                    Each got Pete's "first dibs on the next Circle" email.</p>
                    <pre style="background: #faf9f7; padding: 16px; border-radius: 6px; font-family: monospace; font-size: 13px; white-space: pre-wrap;">
{chr(10).join(summary_lines)}
                    </pre>
                    <p style="color: #6b6b6b; font-size: 13px;">Reply directly to those people from your inbox to convert.</p>
                </div>
                """
                for admin_email in ADMIN_EMAILS:
                    email_service.send_email(
                        to=[EmailRecipient(email=admin_email, name="Admin")],
                        subject=f"Seed Circle leads · {len(summary_lines)} auto-declined this hour",
                        html_content=summary_html,
                        tags=["seed-circle-summary"]
                    )
            except Exception as e:
                logger.warning(f"Failed to send seed-decline admin summary: {e}")

        return {"processed": len(expired), "user_emails_sent": user_emails_sent}
    finally:
        client.close()

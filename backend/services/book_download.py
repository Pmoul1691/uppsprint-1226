"""Book-specific delivery using the existing PDF lead collection and mailer."""
import asyncio
import html
import logging
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from pydantic import BaseModel, EmailStr, Field, ValidationError

logger = logging.getLogger(__name__)
PDF_NAME = "Your First Day With Your Other Brain"
PDF_PATH = "/downloads/your-first-day-with-your-other-brain.pdf"


class BookSignup(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr


async def capture_book_download(database, request, name, email):
    try:
        signup = BookSignup(name=name.strip(), email=email.strip().lower())
    except ValidationError:
        raise HTTPException(status_code=422, detail="Enter your first name and a valid email.")
    email = str(signup.email).lower()
    existing = await database.leads.find_one({"email": email})
    lead_id = f"lead_{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()
    await database.leads.insert_one({
        "lead_id": lead_id,
        "name": signup.name,
        "email": email,
        "source": "book-download",
        "pdf_name": PDF_NAME,
        "is_repeat": existing is not None,
        "created_at": now,
        "email_delivery_status": "pending",
        "ip_address": request.client.host if request.client else "unknown",
        "user_agent": request.headers.get("user-agent", "unknown"),
        "signup_notice": "One email with the guide. After that, an occasional note from me. Unsubscribe any time.",
    })
    # A failed email must not lose a successfully stored signup or its direct download.
    delivery = "error"
    try:
        from emails import EmailRecipient, get_email_service
        from seo_meta import SITE_URL
        download_url = f"{SITE_URL}{PDF_PATH}"
        safe_name = html.escape(signup.name)
        result = await asyncio.to_thread(
            get_email_service().send_email,
            to=[EmailRecipient(email=email, name=signup.name)],
            subject=PDF_NAME,
            html_content=(
                f"<p>Hi {safe_name},</p><h1>It's yours.</h1>"
                "<p>Print the Ten Day Proof log first. Tomorrow at 8, set a timer and start "
                "the one piece of work only you can do.</p>"
                f'<p><a href="{download_url}">Download the guide (PDF)</a></p>'
                "<p>Pete Moulton. 29 years helping owners grow.</p>"
            ),
            text_content=(
                f"Hi {signup.name},\n\nIt's yours.\n\n"
                "Print the Ten Day Proof log first. Tomorrow at 8, set a timer and start "
                f"the one piece of work only you can do.\n\nDownload the guide (PDF): {download_url}"
                "\n\nPete Moulton. 29 years helping owners grow."
            ),
            tags=["book-download"],
            idempotency_key=f"book-download-{lead_id}",
        )
        delivery = result.get("status", "error")
    except Exception:
        logger.warning("Book guide email delivery failed")
    await database.leads.update_one(
        {"lead_id": lead_id}, {"$set": {"email_delivery_status": delivery}}
    )
    return {"status": "success", "lead_id": lead_id, "email_status": delivery}

"""Fulton Grace product copy at the existing outbound message boundary."""
import logging
import re

PRODUCT_NAME = "Fulton Grace Focus"
ORGANIZATION_ID = "partner_org_fulton_grace"
ORIGIN = "https://fultongrace.upsprint.io"
_logger = logging.getLogger(__name__)


def is_fulton_grace_message_recipient(*, email=None, phone=None):
    """Resolve active brokerage agents, not other spaces a platform owner leads.

    Uses the existing Motor client's synchronous delegate in the same worker
    that already performs blocking provider I/O. No second Mongo pool.
    """
    if email and str(email).strip().lower().split("@")[-1] != "fultongrace.com":
        return False
    if not email and not phone:
        return False
    try:
        from db import db
        database = db.delegate
        query = (
            {"email": {"$regex": "^" + re.escape(str(email).strip()) + "$", "$options": "i"}}
            if email else {"$or": [{"phone": phone}, {"sms_preferences.phone": phone}]}
        )
        user = database.users.find_one(query, {"user_id": 1, "email": 1})
        if not user or str(user.get("email", "")).lower().split("@")[-1] != "fultongrace.com":
            return False
        return bool(
            database.partner_organizations.find_one({"organization_id": ORGANIZATION_ID, "status": "active"}, {"_id": 1})
            and database.partner_memberships.find_one({
                "organization_id": ORGANIZATION_ID, "user_id": user["user_id"], "status": "active",
            }, {"_id": 1})
        )
    except Exception:
        # Branding must never change delivery status or leak recipient data.
        _logger.warning("Fulton Grace message branding unavailable")
        return False


def rename_message_product(value):
    """Rename product text, preserving URLs, HTML tags and UpSprint attribution."""
    if value is None:
        return None
    protected = []

    def protect(match):
        protected.append(match.group())
        return f"\x00BRAND{len(protected) - 1}\x00"

    text = re.sub(
        r"Powered by(?:\s|<[^>]*>)*UpSprint(?:\.io)?|https?://[^\s<>\"']+",
        protect, str(value), flags=re.I,
    )
    text = re.sub(r"\b(?:UpSprint(?:\.io)?|Ultradia(?:\.io)?)\b", PRODUCT_NAME, text, flags=re.I)
    for index, original in enumerate(protected):
        text = text.replace(f"\x00BRAND{index}\x00", original)
    return text


def is_other_partner_message(value):
    """Do not rebrand another tenant's own notices to a shared member."""
    return bool(re.search(r"\b(?:OneDay|Sober Founders|The RG Group)\b", str(value), re.I))


async def is_fulton_grace_sms_recipient(database, phone):
    """Async equivalent for inbound replies; never block the webhook event loop."""
    try:
        user = await database.users.find_one({"phone": phone}, {"user_id": 1, "email": 1})
        if not user or str(user.get("email", "")).lower().split("@")[-1] != "fultongrace.com":
            return False
        return bool(
            await database.partner_organizations.find_one({"organization_id": ORGANIZATION_ID, "status": "active"}, {"_id": 1})
            and await database.partner_memberships.find_one({
                "organization_id": ORGANIZATION_ID, "user_id": user["user_id"], "status": "active",
            }, {"_id": 1})
        )
    except Exception:
        _logger.warning("Fulton Grace reply branding unavailable")
        return False


def brand_email_html(value):
    html = str(value).replace(
        "https://upsprint.io/upsprint-logo-red-dots.png",
        ORIGIN + "/brands/fulton-grace-focus-logo.png",
    )
    html = rename_message_product(html)
    if not re.search(r"Powered by(?:\s|<[^>]*>)*UpSprint", html, re.I):
        footer = '<p style="text-align:center;color:#52525b;font:12px Arial,sans-serif;">Powered by <a href="https://upsprint.io" target="_blank" rel="noopener noreferrer">UpSprint.io</a></p>'
        html = html.replace("</body>", footer + "</body>") if "</body>" in html else html + footer
    return html

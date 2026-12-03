"""Verified-email admission and invoice-seat accounting for the existing tenant."""
import asyncio
import logging
import hashlib
import re
from datetime import datetime, timedelta, timezone

from pymongo.errors import DuplicateKeyError

from services.brokerage_programs import FULTON_GRACE_ID

OWNER = "peter@1691inc.com"
DOMAIN = "fultongrace.com"
# Fulton Grace Leadership (role "admin" in this org only). Granted once per
# person, so a later role change made in the app is not undone.
LEADERSHIP = frozenset({
    "tj@fultongrace.com", "adam@fultongrace.com", "joan@fultongrace.com",
    "charlene@fultongrace.com", "jon.christens@fultongrace.com", "kim@fultongrace.com",
    "peter@fultongrace.com",
})


def leadership_email(email):
    return str(email or "").strip().lower() in LEADERSHIP


async def seed_leadership(database, user, membership):
    """Promote a listed agent's active membership once and switch on email
    (People) once; never revive removed access or undo a later change."""
    if (not membership or membership.get("status") != "active"
            or not leadership_email(user.get("email"))):
        return membership
    if not membership.get("leadership_seeded"):
        now = datetime.now(timezone.utc).isoformat()
        patch = {"role": "admin", "leadership_seeded": True, "updated_at": now}
        await database.partner_memberships.update_one(
            {"_id": membership["_id"], "status": "active", "leadership_seeded": {"$ne": True}},
            {"$set": patch})
        membership = {**membership, **patch}
    if not membership.get("people_seeded"):
        await database.users.update_one({"user_id": user["user_id"]}, {"$set": {"enable_people": True}})
        await database.partner_memberships.update_one(
            {"_id": membership["_id"]}, {"$set": {"people_seeded": True}})
        membership = {**membership, "people_seeded": True}
    return membership
logger = logging.getLogger(__name__)
_tasks = set()


def eligible_email(email):
    parts = str(email or "").strip().lower().split("@")
    return len(parts) == 2 and bool(parts[0]) and parts[1] == DOMAIN


async def verified_agent(database, user):
    email = str(user.get("email") or "").strip().lower()
    if not eligible_email(email):
        return False
    # Kept outside editable profile/preferences documents.
    return bool(await database.verified_login_emails.find_one({
        "_id": user["user_id"], "email_hash": hashlib.sha256(email.encode()).hexdigest(),
    }))


async def allowed_user(database, user):
    return str(user.get("email") or "").strip().lower() == OWNER or await verified_agent(database, user)


def email_lookup(email):
    return {"$regex": "^" + re.escape(email) + "$", "$options": "i"} if eligible_email(email) else email


async def admit(database, user):
    """An inactive membership is a durable veto, never an invitation to upsert."""
    if not await verified_agent(database, user):
        return None
    org = await database.partner_organizations.find_one(
        {"organization_id": FULTON_GRACE_ID, "status": "active"})
    if not org:
        return None
    key = {"organization_id": FULTON_GRACE_ID, "user_id": user["user_id"]}
    membership = await database.partner_memberships.find_one(key)
    if not membership:
        now = datetime.now(timezone.utc).isoformat()
        try:
            await database.partner_memberships.update_one(key, {"$setOnInsert": {
                "_id": f"fulton-domain:{user['user_id']}", **key, "role": "member",
                "status": "active", "source": "verified_email_domain",
                "joined_at": now, "updated_at": now,
            }}, upsert=True)
        except DuplicateKeyError:
            pass
        membership = await database.partner_memberships.find_one(key)
    membership = await seed_leadership(database, user, membership)
    if membership and membership.get("status") == "active":
        try:
            await track_seats(database)
        except Exception:
            logger.error("Fulton Grace seat accounting unavailable; membership retained")
    return membership


async def record_verified_login(database, user, verified):
    """Called only after Google userinfo or single-use email-link consumption."""
    email = str(user.get("email") or "").strip().lower()
    if not eligible_email(email):
        return None
    value = hashlib.sha256(email.encode()).hexdigest() if verified is True else None
    await database.verified_login_emails.update_one(
        {"_id": user["user_id"]}, {"$set": {
            "user_id": user["user_id"], "email_hash": value,
            "verified_at": datetime.now(timezone.utc).isoformat(),
        }}, upsert=True)
    return await admit(database, user)


async def resolve_access(database, user, request):
    from services.partner_hosts import is_fulton_grace_request
    from services.workspace_trial import resolve_workspace_access

    await admit(database, user)
    if is_fulton_grace_request(request):
        # This host never starts a personal UpSprint trial, even for a refused
        # account. Its organization entitlement is resolved separately.
        from services.freemium import has_pro_access
        user["requires_checkout"] = False
        user["has_pro_access"] = await has_pro_access(user, database)
        return user
    return await resolve_workspace_access(user, database)


async def seats(database):
    count = await database.partner_memberships.count_documents({
        "organization_id": FULTON_GRACE_ID, "status": "active", "role": "member"})
    return {"active_agents": count, "contract_seats": 50,
            "over_limit": count > 50, "label": f"{count} of 50 seats"}


async def revoke_legacy_grant(database, user):
    """Remove only the old FGR-derived personal entitlement, never paid/admin Pro."""
    if user.get("promo_code_redeemed") != "FGR":
        return
    now = datetime.now(timezone.utc).isoformat()
    await database.users.update_one({
        "user_id": user["user_id"], "promo_code_redeemed": "FGR",
        "stripe_subscription_id": None, "subscription_tier": "pro",
        "subscription_status": "active",
        "is_permanent_pro": {"$ne": True}, "is_permanent_member": {"$ne": True},
    }, {"$set": {
        "subscription_tier": "free", "subscription_status": "expired",
        "trial_expires_at": now, "fulton_grace_grant_revoked_at": now,
    }})


async def track_seats(database):
    """Durable, deterministic outbox entries before advancing the high-water mark."""
    usage = await seats(database)
    if not usage["over_limit"]:
        return usage
    org = await database.partner_organizations.find_one({"organization_id": FULTON_GRACE_ID})
    high = max(50, int((org or {}).get("seat_alert_high_water") or 50))
    for number in range(high + 1, usage["active_agents"] + 1):
        key = f"fulton-grace-seats:{number}"
        try:
            await database.fulton_grace_seat_alerts.update_one(
                {"_id": key}, {"$setOnInsert": {
                    "count": number, "status": "pending",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                }}, upsert=True)
        except DuplicateKeyError:
            pass
    await database.partner_organizations.update_one(
        {"organization_id": FULTON_GRACE_ID},
        {"$max": {"seat_alert_high_water": usage["active_agents"]}})
    from services.admin_login_alerts import _is_production
    if _is_production():
        task = asyncio.create_task(deliver_alerts(database))
        _tasks.add(task)
        task.add_done_callback(_alert_finished)
    return usage


def _alert_finished(task):
    _tasks.discard(task)
    if not task.cancelled() and task.exception():
        logger.error("Fulton Grace seat notification failed; outbox retained")


async def alert_worker(database):
    """Retry the durable outbox independently of future Agent sign-ins."""
    while True:
        try:
            await deliver_alerts(database)
        except Exception:
            logger.error("Fulton Grace seat outbox retry failed")
        await asyncio.sleep(60)


async def deliver_alerts(database):
    from services.admin_login_alerts import _is_production
    if not _is_production():
        return
    from emails.service import EmailRecipient, get_email_service

    now = datetime.now(timezone.utc)
    # Provider idempotency lasts 24 hours. Retry interrupted claims within that
    # window; never blindly resend an uncertain older delivery.
    await database.fulton_grace_seat_alerts.update_many({
        "status": {"$in": ["pending", "sending"]},
        "first_attempt_at": {"$lt": (now - timedelta(hours=23)).isoformat()},
    }, {"$set": {"status": "needs_review", "last_result": "delivery_window_elapsed"}})
    pending = await database.fulton_grace_seat_alerts.find({"$or": [
        {"status": "pending"},
        {"status": "sending", "attempted_at": {"$lt": (now - timedelta(minutes=5)).isoformat()}},
    ]}).sort("count", 1).to_list(length=100)
    for row in pending:
        claim = await database.fulton_grace_seat_alerts.update_one(
            {"_id": row["_id"], "status": row["status"], "attempted_at": row.get("attempted_at")},
            {"$set": {"status": "sending", "attempted_at": now.isoformat(),
                      "first_attempt_at": row.get("first_attempt_at") or now.isoformat()}})
        if not claim.modified_count:
            continue
        text = f"Fulton Grace Focus now has {row['count']} active Agents: {row['count']} of 50 seats. Access remains open. Billing is by invoice."
        try:
            result = await get_email_service().send_email_async(
                to=[EmailRecipient(email=OWNER, name="Peter Moulton")],
                subject=f"Fulton Grace Focus: {row['count']} of 50 seats",
                html_content=f"<p>{text}</p>", text_content=text,
                idempotency_key=row["_id"], product_brand="Fulton Grace Focus")
        except Exception:
            result = {"status": "error"}
        await database.fulton_grace_seat_alerts.update_one(
            {"_id": row["_id"], "status": "sending", "attempted_at": now.isoformat()}, {"$set": {
                "status": "sent" if result.get("status") == "sent" else "pending",
                "last_result": result.get("status", "error"),
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }})

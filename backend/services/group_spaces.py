"""Provision the two requested spaces without duplicating existing organizations."""
import logging
from datetime import datetime, timezone
from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)
PRESETS = (
    ("rg-group", "The RG Group", r"^(?:the )?rg group$"),
    ("sober-productivity-group", "Sober Founders", r"^(?:sober productivity group|sober founders)$"),
)

# Keep link membership provenance without requiring Sober Founders to use codes.
LINK_JOIN_SOURCE = "group_space_link"


def allows_link_join(org):
    """Only the explicitly approved Sober Founders workspace is open by link."""
    return org.get("slug") == "sober-productivity-group"


def is_link_only_membership(membership):
    """True for a plain member row that came from the open join link.

    Mentor/admin roles are only assigned through codes or administration, so
    they keep complimentary Pro even if the row was first created by link.
    """
    return bool(membership) and membership.get("source") == LINK_JOIN_SOURCE \
        and (membership.get("role") or "member") == "member"


def grants_complimentary_pro(organization, membership):
    """Sober Founders includes indefinite Pro, including authenticated link joins."""
    if not organization or organization.get("status") != "active":
        return False
    if not membership or membership.get("status") != "active":
        return False
    if organization.get("slug") == "sober-productivity-group":
        return True
    return bool(organization.get("complimentary_pro")) and not is_link_only_membership(membership)


async def ensure_group_spaces(db):
    result = []
    for slug, name, pattern in PRESETS:
        org = None
        if slug == "rg-group":
            settings = await db.coaching_week_settings.find_one({"_id": "rg-weekly-coaching-pilot"})
            if settings:
                org = await db.partner_organizations.find_one({"organization_id": settings["organization_id"]})
        if not org:
            matches = await db.partner_organizations.find({
                "$or": [{"slug": slug}, {"name": {"$regex": pattern, "$options": "i"}}],
            }).to_list(3)
            if len(matches) > 1:
                logger.warning("Group space setup needs organization deduplication for preset %s", slug)
                continue
            org = matches[0] if matches else None
        if org and org.get("status") != "active":
            # Never undo an administrator's archive decision.
            continue
        if not org:
            now = datetime.now(timezone.utc).isoformat()
            candidate = {
                "_id": f"group-space:{slug}", "organization_id": f"group_space_{slug}",
                "slug": slug, "name": name, "status": "active", "timezone": "America/Chicago",
                "branding_mode": "co_branded", "complimentary_pro": slug == "sober-productivity-group",
                "monthly_code_limits": {"member": 500, "mentor": 50, "admin": 3},
                "code_generations": {"member": 0, "mentor": 0, "admin": 0},
                "created_at": now, "updated_at": now,
            }
            try:
                await db.partner_organizations.update_one(
                    {"_id": candidate["_id"]}, {"$setOnInsert": candidate}, upsert=True)
                org = await db.partner_organizations.find_one({"_id": candidate["_id"]})
            except DuplicateKeyError:
                org = await db.partner_organizations.find_one({"slug": slug, "status": "active"})
        if not org:
            continue
        defaults = {"group_space_enabled": True}
        if slug == "sober-productivity-group":
            # Keep identifiers and all memberships/shares intact. Effective Pro
            # access is resolved from this organization, without rewriting Stripe
            # billing or adding a trial/expiration to individual accounts.
            defaults.update(name="Sober Founders", complimentary_pro=True,
                            logo_url="/brands/sober-founders.png")
        # D2: these are defaults, not enforced values. Startup and /setup only
        # fill a field that is absent, so an administrator's later change (for
        # example turning complimentary_pro off) is never overwritten.
        for field, value in defaults.items():
            await db.partner_organizations.update_one(
                {"organization_id": org["organization_id"], "status": "active",
                 field: {"$exists": False}},
                {"$set": {field: value}})
        result.append(org["organization_id"])
    return result

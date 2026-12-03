"""Read-only inventory of real branded spaces, across both existing interfaces."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlsplit

PUBLIC_ENTRIES = {
    "oneday": "https://oneday.upsprint.io",
    "fulton-grace": "https://fultongrace.upsprint.io",
    "sober-productivity-group": "https://soberfounders.upsprint.io",
}


def public_address(org):
    known = PUBLIC_ENTRIES.get(org.get("slug"))
    if known:
        return known
    candidate = org.get("public_url") or org.get("landing_url") or org.get("subdomain")
    if candidate:
        candidate = str(candidate)
        if candidate.startswith("/") and not candidate.startswith("//"):
            candidate = "https://upsprint.io" + candidate
        elif ":" not in candidate:
            candidate = "https://" + candidate
        try:
            parsed = urlsplit(candidate)
            if parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password:
                return candidate
        except ValueError:
            pass
    # Ordinary private Circles are not separately branded public spaces.
    if org.get("group_space_enabled") and not org.get("logo_url"):
        return None
    slug = org.get("slug")
    return f"https://upsprint.io/program/{quote(slug, safe='')}" if slug else None


def date_value(*fields):
    result = None
    for field in reversed(fields):
        converted = {"$convert": {"input": "$" + field, "to": "date", "onError": None, "onNull": None}}
        result = {"$ifNull": [converted, result]}
    return result


async def inventory(database, now=None):
    now = now or datetime.now(timezone.utc)
    start = now - timedelta(days=7)
    orgs = await database.partner_organizations.find(
        {"status": {"$in": ["active", "archived"]}, "is_fulton_grace_demo": {"$ne": True}},
        {"_id": 0, "organization_id": 1, "slug": 1, "name": 1, "logo_url": 1,
         "group_space_enabled": 1, "branding_mode": 1, "complimentary_pro": 1,
         "status": 1, "public_url": 1, "landing_url": 1, "subdomain": 1},
    ).to_list(length=None)
    orgs = [(org, address) for org in orgs if (address := public_address(org))]
    ids = [org["organization_id"] for org, _ in orgs]
    members = defaultdict(set)
    async for row in database.partner_memberships.aggregate([
        {"$match": {"organization_id": {"$in": ids}, "status": "active",
                    "user_id": {"$type": "string", "$ne": ""}}},
        {"$group": {"_id": {"space": "$organization_id", "user": "$user_id"}}},
    ]):
        members[row["_id"]["space"]].add(row["_id"]["user"])

    # OneDay still has canonical and pre-migration memberships. Respect an
    # explicit inactive canonical row rather than reviving a legacy user flag.
    for org, _ in orgs:
        if org.get("slug") != "oneday":
            continue
        rows = await database.oneday_memberships.find(
            {}, {"_id": 0, "user_id": 1, "status": 1},
        ).to_list(length=None)
        canonical = {r["user_id"]: r.get("status") for r in rows if r.get("user_id")}
        legacy = await database.users.distinct("user_id", {"oneday_cohort_member": True})
        members[org["organization_id"]].update(u for u in legacy if u not in canonical)
        members[org["organization_id"]].update(u for u, state in canonical.items() if state == "active")
        members[org["organization_id"]].difference_update(u for u, state in canonical.items() if state != "active")

    member_ids = list(set().union(*members.values())) if members else []
    recent = set()
    for collection, fields in (
        (database.sprint_logs, ("completed_at", "date")),
        (database.commitments, ("completed_at",)),
    ):
        async for row in collection.aggregate([
            {"$match": {"completed": True, "user_id": {"$in": member_ids}}},
            {"$set": {"_finished": date_value(*fields)}},
            {"$match": {"_finished": {"$gte": start, "$lte": now}}},
            {"$group": {"_id": "$user_id"}},
        ]):
            recent.add(row["_id"])

    spaces = []
    for org, address in orgs:
        space_id = org["organization_id"]
        group = bool(org.get("group_space_enabled"))
        spaces.append({
            "id": space_id, "slug": org.get("slug"), "name": org.get("name") or "Unnamed space",
            "logo_url": org.get("logo_url"), "type": "Group Space" if group else "Partner Program",
            "branding": "White label" if org.get("branding_mode") == "white_label" else "Co-branded",
            "public_url": address, "active_members": len(members[space_id]),
            "recent_active_members": len(members[space_id] & recent),
            "complimentary_pro": bool(org.get("complimentary_pro")),
            "status": "Archived" if org.get("status") == "archived" else "Active",
            "manage_url": f"/group-spaces/{quote(space_id, safe='')}" if group else
                          f"/admin/partner-programs?organization={quote(space_id, safe='')}",
        })
        if space_id == "partner_org_fulton_grace":
            from services.fulton_grace_access import seats
            spaces[-1]["seats"] = await seats(database)
    spaces.sort(key=lambda row: (row["status"] != "Active", -row["active_members"], row["name"].casefold(), row["id"]))
    return {"spaces": spaces, "period_start": start.isoformat(), "period_end": now.isoformat()}

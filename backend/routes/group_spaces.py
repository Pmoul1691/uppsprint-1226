"""Private, opt-in weekly Commitment sharing on existing partner memberships."""
import hashlib
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from db import db
from routes import partner_organizations as partners
from services.group_spaces import LINK_JOIN_SOURCE, allows_link_join, ensure_group_spaces

router = APIRouter(prefix="/api/group-spaces", tags=["group-spaces"])
_get_user = None
_verify_admin = None


def init_group_spaces(get_user, verify_admin):
    global _get_user, _verify_admin
    _get_user, _verify_admin = get_user, verify_admin


class ShareInput(BaseModel):
    shared: bool
    week_start: str = Field(min_length=10, max_length=10)


async def _is_platform(request):
    try:
        await _verify_admin(request)
        return True
    except HTTPException as exc:
        if exc.status_code not in (401, 403):
            raise
        return False


async def _access(space_id, request):
    user = await _get_user(request)
    org = await db.partner_organizations.find_one({
        "organization_id": space_id, "status": "active", "group_space_enabled": True,
    }, {"_id": 0})
    if not org:
        raise HTTPException(404, "This Circle was not found")
    platform = await _is_platform(request)
    member = await db.partner_memberships.find_one({
        "organization_id": space_id, "user_id": user["user_id"], "status": "active",
    }, {"_id": 0})
    if not member and not platform:
        raise HTTPException(403, "Join this space to see its shared Commitments")
    return user, org, member, platform


def _safe_space(org, member=None, platform=False):
    return {
        "space_id": org["organization_id"], "name": org["name"],
        "logo_url": org.get("logo_url"),
        "timezone": org.get("timezone") or "America/Chicago",
        "can_manage": platform or bool(member and member.get("role") == "admin"),
        "is_member": bool(member),
        "link_join_enabled": allows_link_join(org),
    }


def _week(org, requested=None):
    try:
        tz = ZoneInfo(org.get("timezone") or "America/Chicago")
    except ZoneInfoNotFoundError:
        raise HTTPException(503, "The space timezone needs to be corrected")
    today = datetime.now(tz).date()
    current = today - timedelta(days=today.weekday())
    try:
        start = date.fromisoformat(requested) if requested else current
    except (ValueError, TypeError):
        raise HTTPException(422, "Use a Monday in YYYY-MM-DD format")
    if start.weekday() != 0 or start > current or start < current - timedelta(weeks=104):
        raise HTTPException(422, "Choose this week or a Monday within the last two years")
    end = start + timedelta(days=7)
    return {"start": start.isoformat(), "end": end.isoformat(),
            "timezone": str(tz), "is_current": start == current}


def _commitment(row):
    title = row.get("title")
    title = title.strip() if isinstance(title, str) else ""
    if not title or not isinstance(row.get("id"), str) or not row["id"]:
        return None
    return {"id": row["id"], "title": title, "completed": bool(row.get("completed")),
            "completed_at": row.get("completed_at")}


@router.get("")
async def list_spaces(request: Request):
    user = await _get_user(request)
    from services.partner_hosts import is_fulton_grace_request
    # The Fulton Grace site never lists other groups, even for platform admins.
    fulton_host = is_fulton_grace_request(request)
    platform = not fulton_host and await _is_platform(request)
    memberships = await db.partner_memberships.find({
        "user_id": user["user_id"], "status": "active",
    }, {"_id": 0}).to_list(1000)
    by_org = {m["organization_id"]: m for m in memberships}
    query = {"status": "active", "group_space_enabled": True}
    if fulton_host:
        from services.brokerage_programs import FULTON_GRACE_ID
        query["organization_id"] = FULTON_GRACE_ID if FULTON_GRACE_ID in by_org else {"$in": []}
    elif not platform:
        query["organization_id"] = {"$in": list(by_org)}
    orgs = await db.partner_organizations.find(query, {"_id": 0}).sort("name", 1).to_list(1000)
    return {"spaces": [_safe_space(o, by_org.get(o["organization_id"]), platform) for o in orgs],
            "can_setup": platform}


@router.post("/setup")
async def setup_spaces(request: Request):
    user = await _get_user(request)
    await _verify_admin(request)
    space_ids = await ensure_group_spaces(db)
    for space_id in space_ids:
        # An explicit setup action joins its administrator, but never revives a
        # removed membership or downgrades an existing role.
        await db.partner_memberships.update_one(
            {"organization_id": space_id, "user_id": user["user_id"]},
            {"$setOnInsert": {"role": "admin", "status": "active",
                              "joined_at": datetime.now(timezone.utc).isoformat(),
                              "source": "group_space_setup"}}, upsert=True)
    return await list_spaces(request)


@router.post("/{space_id}/join")
async def join_space(space_id: str, request: Request):
    user = await _get_user(request)
    org = await db.partner_organizations.find_one({
        "organization_id": space_id, "status": "active", "group_space_enabled": True,
    }, {"_id": 0})
    if not org:
        raise HTTPException(404, "This Circle was not found")
    platform = await _is_platform(request)
    if not platform and not allows_link_join(org):
        raise HTTPException(403, "Use the group's member code to join")
    existing = await db.partner_memberships.find_one({
        "organization_id": space_id, "user_id": user["user_id"],
    })
    if existing and existing.get("status") != "active":
        raise HTTPException(409, "Restore your membership through organization administration first")
    await db.partner_memberships.update_one(
        {"organization_id": space_id, "user_id": user["user_id"]},
        {"$setOnInsert": {"role": "admin" if platform else "member", "status": "active",
                          "joined_at": datetime.now(timezone.utc).isoformat(),
                          # Preserve provenance; Sober Founders includes code-free Pro.
                          "source": "group_space_setup" if platform else LINK_JOIN_SOURCE}}, upsert=True)
    return {"ok": True, "space_id": org["organization_id"]}


@router.get("/{space_id}/invite")
async def member_invite(space_id: str, request: Request):
    _, org, member, platform = await _access(space_id, request)
    if not platform and (not member or member.get("role") != "admin"):
        raise HTTPException(403, "Only a group administrator can share its joining code")
    if allows_link_join(org):
        return {"joining_method": "link", "join_path": f"/group-spaces/{org['organization_id']}"}
    # Reuse quotas, expiry, rotation and redemption from Partner Programs.
    codes = await partners.monthly_codes(space_id, request)
    code = next(c for c in codes["codes"] if c["role"] == "member")
    return {"code": code["code"], "expires_at": code["expires_at"],
            "remaining_uses": code["remaining_uses"], "join_path": "/group-spaces"}


@router.get("/{space_id}/week")
async def weekly_space(space_id: str, request: Request, week_start: str | None = None):
    user, org, viewer, platform = await _access(space_id, request)
    week = _week(org, week_start)
    memberships = await db.partner_memberships.find({
        "organization_id": space_id, "status": "active",
    }, {"_id": 0, "user_id": 1}).to_list(10000)
    ids = list({m["user_id"] for m in memberships})
    people = await db.users.find({"user_id": {"$in": ids}},
                                 {"_id": 0, "user_id": 1, "name": 1}).to_list(10000)
    shares = await db.group_space_commitments.find({
        "space_id": space_id, "week_start": week["start"], "user_id": {"$in": ids},
    }, {"_id": 0}).to_list(50000)
    pairs = {(s["user_id"], s["commitment_id"]) for s in shares}
    rows = await db.commitments.find({
        "id": {"$in": list({cid for _, cid in pairs})},
        "user_id": {"$in": ids}, "archived": {"$ne": True},
    }, {"_id": 0, "id": 1, "user_id": 1, "title": 1, "completed": 1, "completed_at": 1}).to_list(50000)
    shared = {uid: [] for uid in ids}
    for row in rows:
        safe = _commitment(row)
        if safe and (row["user_id"], row["id"]) in pairs:
            shared[row["user_id"]].append(safe)
    my_shared_ids = {cid for uid, cid in pairs if uid == user["user_id"]}
    my_rows = []
    if viewer:
        my_rows = await db.commitments.find({
            "user_id": user["user_id"], "archived": {"$ne": True},
            "$or": [{"completed": {"$ne": True}}, {"id": {"$in": list(my_shared_ids)}}],
        }, {"_id": 0, "id": 1, "title": 1, "completed": 1, "completed_at": 1}
        ).sort("created_at", -1).limit(500).to_list(500)
    return {
        "space": _safe_space(org, viewer, platform), "week": week,
        "is_member": bool(viewer), "can_manage": platform or bool(viewer and viewer.get("role") == "admin"),
        "members": [{"user_id": p["user_id"], "name": p.get("name") or "Member",
                     "is_self": p["user_id"] == user["user_id"],
                     "commitments": shared.get(p["user_id"], [])}
                    for p in sorted(people, key=lambda p: (p.get("name") or "Member").lower())],
        "my_commitments": [{**safe, "shared": row["id"] in my_shared_ids}
                           for row in my_rows if (safe := _commitment(row))],
    }


@router.put("/{space_id}/commitments/{commitment_id}")
async def share_commitment(space_id: str, commitment_id: str, body: ShareInput, request: Request):
    user, org, member, _ = await _access(space_id, request)
    if not member:
        raise HTTPException(403, "Join this space before sharing a Commitment")
    week = _week(org, body.week_start)
    if not week["is_current"]:
        raise HTTPException(409, "Only this week's sharing can be changed")
    key = hashlib.sha256(f"{space_id}|{user['user_id']}|{commitment_id}|{week['start']}".encode()).hexdigest()
    if not body.shared:
        await db.group_space_commitments.delete_one({"_id": key, "user_id": user["user_id"]})
        return {"ok": True, "shared": False}
    row = await db.commitments.find_one({
        "id": commitment_id, "user_id": user["user_id"], "archived": {"$ne": True},
    }, {"_id": 0, "id": 1, "title": 1})
    if not row or not _commitment(row):
        raise HTTPException(404, "Your Commitment was not found")
    await db.group_space_commitments.update_one({"_id": key}, {"$setOnInsert": {
        "space_id": space_id, "user_id": user["user_id"], "commitment_id": commitment_id,
        "week_start": week["start"], "shared_at": datetime.now(timezone.utc).isoformat(),
    }}, upsert=True)
    return {"ok": True, "shared": True}

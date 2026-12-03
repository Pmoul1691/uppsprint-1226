"""Reusable, tenant-isolated Partner Programs.

This router intentionally uses its own collections.  OneDay remains on its
legacy collections until an explicit, audited migration is run.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from db import db
from services.oneday_membership import (
    is_open_access_only_membership,
    promote_open_access_membership,
)
from services.group_spaces import is_link_only_membership
from services.rate_limit import check_rate_limit

router = APIRouter(prefix="/api/partner-organizations", tags=["partner-organizations"])
_get_user = None
_verify_platform_admin = None
_secret = ""
ROLES = ("member", "mentor", "admin")
DEFAULT_LIMITS = {"member": 500, "mentor": 50, "admin": 3}
ROLE_RANK = {"member": 1, "mentor": 2, "admin": 3}


def init_partner_organizations_router(get_user_from_request, verify_platform_admin):
    global _get_user, _verify_platform_admin, _secret
    _get_user = get_user_from_request
    _verify_platform_admin = verify_platform_admin
    _secret = os.environ.get("PARTNER_CODE_SECRET") or os.environ["JWT_SECRET"]


class OrganizationCreate(BaseModel):
    slug: str = Field(min_length=2, max_length=64, pattern=r"^[a-z0-9][a-z0-9-]+$")
    name: str = Field(min_length=1, max_length=160)
    branding_mode: Literal["co_branded", "white_label"] = "co_branded"
    logo_url: str | None = Field(default=None, max_length=1000)
    primary_color: str | None = Field(default=None, max_length=32)
    labels: dict[str, str] = Field(default_factory=dict)
    timezone: str = "UTC"
    complimentary_pro: bool = True
    program_style: Literal["standard", "brokerage"] = "standard"
    monthly_code_limits: dict[str, int] = Field(default_factory=lambda: dict(DEFAULT_LIMITS))


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    branding_mode: Literal["co_branded", "white_label"] | None = None
    logo_url: str | None = Field(default=None, max_length=1000)
    primary_color: str | None = Field(default=None, max_length=32)
    labels: dict[str, str] | None = None
    timezone: str | None = None
    complimentary_pro: bool | None = None
    program_style: Literal["standard", "brokerage"] | None = None
    monthly_code_limits: dict[str, int] | None = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean(row):
    return {k: v for k, v in (row or {}).items() if k not in {"_id", "secret", "code_hash", "code_generations"}}


def _require_secret():
    if not _secret:
        raise HTTPException(503, "Partner codes are not configured")


def _safe_config(row: dict) -> dict:
    return {k: v for k, v in _clean(row).items() if k not in {
        "created_by", "status", "created_at", "updated_at",
        "invoice_seat_price_cents", "contract_seats", "billing_method",
    }}


def _month(org: dict, now: datetime | None = None) -> str:
    now = now or datetime.now(timezone.utc)
    try:
        local = now.astimezone(ZoneInfo(org.get("timezone") or "UTC"))
    except Exception:
        local = now
    return local.strftime("%Y-%m")


def _expiration(org: dict, month: str) -> str:
    year, mon = map(int, month.split("-"))
    if mon == 12:
        year, mon = year + 1, 1
    try:
        return datetime(year, mon, 1, tzinfo=ZoneInfo(org.get("timezone") or "UTC")).astimezone(timezone.utc).isoformat()
    except Exception:
        return datetime(year, mon, 1, tzinfo=timezone.utc).isoformat()


def _code(org: dict, role: str, month: str) -> str:
    _require_secret()
    generation = int((org.get("code_generations") or {}).get(role, 0))
    message = f"{org['organization_id']}|{org['slug']}|{role}|{month}|{generation}".encode()
    digest = hmac.new(_secret.encode(), message, hashlib.sha256).digest()
    # 11 base32 characters = 55 verification bits; the prefix is copy-friendly
    token = base64.b32encode(digest).decode().rstrip("=")[:11]
    return f"{org['slug']}-{role[:3]}-{token}"


async def _bridge_oneday(user_id: str, role: str, now: str):
    """Write canonical OneDay access. Compatibility flags are mirrored later."""
    existing = await db.oneday_memberships.find_one({"user_id": user_id}, {"_id": 0})
    if existing and existing.get("status") != "active":
        raise PermissionError("inactive OneDay membership")
    if role == "member":
        canonical = {"role": "student"}
    elif role == "mentor":
        canonical = {"role": "admin", "staff_role": "mentor"}
    else:
        canonical = {"role": "admin", "staff_role": "faculty"}
    await db.oneday_memberships.update_one(
        {"user_id": user_id},
        {"$set": {**canonical, "status": "active", "updated_at": now},
         "$setOnInsert": {"user_id": user_id, "joined_at": now, "source": "partner_monthly_code"}},
        upsert=True)
    # D1: a partner code upgrades an open-access (membership-only) row.
    await promote_open_access_membership(user_id, "partner_monthly_code")
    return existing


async def _mirror_oneday(user_id: str, role: str, now: str):
    """Best-effort legacy mirror after every authoritative write succeeds."""
    if role == "member":
        mirror = {"oneday_cohort_member": True, "oneday_role": "student", "oneday_staff_role": None}
    elif role == "mentor":
        mirror = {"oneday_cohort_member": True, "oneday_role": "admin", "oneday_staff_role": "mentor"}
    else:
        mirror = {"oneday_cohort_member": True, "oneday_role": "admin", "oneday_staff_role": "faculty"}
    try:
        await db.users.update_one({"user_id": user_id}, {"$set": {**mirror, "oneday_cohort_joined_at": now}})
    except Exception:
        pass


async def _user(request: Request) -> dict:
    if _get_user is None:
        raise HTTPException(503, "Partner organizations are unavailable")
    return await _get_user(request)


async def _platform(request: Request) -> dict:
    if _verify_platform_admin is None:
        raise HTTPException(503, "Platform administration is unavailable")
    return await _verify_platform_admin(request)


async def _membership(org_id: str, user_id: str) -> dict | None:
    if org_id == "partner_org_fulton_grace":
        from services.fulton_grace_access import allowed_user
        user = await db.users.find_one({"user_id": user_id}, {"_id": 0}) or {}
        if not await allowed_user(db, user):
            return None
    return await db.partner_memberships.find_one({"organization_id": org_id, "user_id": user_id}, {"_id": 0})


async def _oneday_admin(user_id: str) -> bool:
    row = await db.oneday_memberships.find_one(
        {"user_id": user_id, "status": "active", "role": "admin"},
        {"_id": 0, "staff_role": 1})
    return bool(row and str(row.get("staff_role") or "").lower() != "mentor")


async def _org_admin(request: Request, org_id: str, platform_ok: bool = True):
    user = await _user(request)
    if platform_ok:
        try:
            await _platform(request)
            return user, True
        except HTTPException:
            pass
    member = await _membership(org_id, user["user_id"])
    if org_id == "partner_org_oneday" and await _oneday_admin(user["user_id"]):
        return user, False
    if not member or member.get("status") != "active" or member.get("role") != "admin":
        raise HTTPException(403, "Organization administrator access is required")
    return user, False


def _validate_config(body: OrganizationCreate | OrganizationUpdate):
    if body.timezone:
        try:
            ZoneInfo(body.timezone)
        except Exception:
            raise HTTPException(422, "timezone must be a valid IANA timezone")
    if body.monthly_code_limits:
        for role, limit in body.monthly_code_limits.items():
            if role not in ROLES or limit < 1 or limit > 100000:
                raise HTTPException(422, "monthly_code_limits contains an invalid role or limit")
    if body.primary_color is not None and not re.fullmatch(r"#[0-9a-fA-F]{6}", body.primary_color):
        raise HTTPException(422, "primary_color must be a six-digit hex color")
    if body.labels:
        allowed = set(ROLES) | {"cohort"}
        if set(body.labels) - allowed or any(not isinstance(v, str) or not 0 < len(v.strip()) <= 64 for v in body.labels.values()):
            raise HTTPException(422, "labels contains an invalid key or value")


@router.post("")
async def create_organization(body: OrganizationCreate, request: Request):
    creator = await _platform(request)
    _validate_config(body)
    now = _now()
    limits = {**DEFAULT_LIMITS, **body.monthly_code_limits}
    row = {
        "organization_id": f"partner_org_{uuid.uuid4().hex}",
        "slug": body.slug.lower(), "name": body.name.strip(),
        "branding_mode": body.branding_mode, "logo_url": body.logo_url,
        "primary_color": body.primary_color, "labels": body.labels,
        "timezone": body.timezone, "status": "active",
        "complimentary_pro": body.complimentary_pro, "monthly_code_limits": limits,
        "program_style": body.program_style,
        "code_generations": {r: 0 for r in ROLES}, "created_by": creator["user_id"],
        "created_at": now, "updated_at": now,
    }
    try:
        await db.partner_organizations.insert_one(row)
    except Exception:
        raise HTTPException(409, "Organization slug already exists")
    try:
        await db.partner_memberships.insert_one({
            "organization_id": row["organization_id"], "user_id": creator["user_id"],
            "role": "admin", "status": "active", "source": "organization_creator",
            "joined_at": now, "updated_at": now,
        })
    except Exception:
        await db.partner_organizations.delete_one({"organization_id": row["organization_id"]})
        raise HTTPException(503, "Organization could not be initialized")
    return _clean(row)


@router.get("")
async def list_organizations(request: Request):
    await _platform(request)
    return {"organizations": [_clean(r) for r in await db.partner_organizations.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=500)]}


@router.get("/{organization_id}")
async def get_organization(organization_id: str, request: Request):
    if organization_id == "mine":
        return await my_organizations(request)
    if organization_id == "active-brand":
        return await active_brand(request)
    user = await _user(request)
    try:
        await _platform(request)
    except HTTPException:
        member = await _membership(organization_id, user["user_id"])
        if not member or member.get("status") != "active":
            raise HTTPException(403, "Organization access is required")
    row = await db.partner_organizations.find_one({"organization_id": organization_id, "status": "active"}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Organization not found")
    return _clean(row)


@router.get("/mine")
async def my_organizations(request: Request):
    user = await _user(request)
    memberships = await db.partner_memberships.find(
        {"user_id": user["user_id"], "status": "active"}, {"_id": 0}
    ).to_list(length=100)
    from services.fulton_grace_access import allowed_user, FULTON_GRACE_ID
    if any(m["organization_id"] == FULTON_GRACE_ID for m in memberships) and not await allowed_user(db, user):
        memberships = [m for m in memberships if m["organization_id"] != FULTON_GRACE_ID]
    ids = [m["organization_id"] for m in memberships]
    orgs = await db.partner_organizations.find(
        {"organization_id": {"$in": ids}, "status": "active"}, {"_id": 0}
    ).to_list(length=100)
    by_id = {o["organization_id"]: _safe_config(o) for o in orgs}
    return {"organizations": [{"membership": _clean(m), "organization": by_id[m["organization_id"]]}
                              for m in memberships if m["organization_id"] in by_id]}


@router.get("/slug/{slug}")
async def public_organization(slug: str):
    org = await db.partner_organizations.find_one({"slug": slug.lower(), "status": "active"}, {"_id": 0})
    if not org:
        raise HTTPException(404, "Organization not found")
    return _safe_config(org)


@router.get("/active-brand")
async def active_brand(request: Request):
    user = await _user(request)
    memberships = await db.partner_memberships.find(
        {"user_id": user["user_id"], "status": "active"}, {"_id": 0}
    ).to_list(length=100)
    by_id = {m["organization_id"]: m for m in memberships}
    from services.fulton_grace_access import allowed_user, FULTON_GRACE_ID
    if FULTON_GRACE_ID in by_id and not await allowed_user(db, user):
        by_id.pop(FULTON_GRACE_ID)
    organizations = await db.partner_organizations.find(
        {"organization_id": {"$in": list(by_id)}, "status": "active",
         "branding_mode": "white_label"}, {"_id": 0}
    ).to_list(length=100)
    preferred = user.get("active_partner_organization_id")
    organizations.sort(key=lambda org: (org["organization_id"] != preferred, org.get("slug", "")))
    org = organizations[0] if organizations else None
    return {"organization": _safe_config(org) if org else None,
            "membership": by_id[org["organization_id"]] if org else None}


@router.post("/active")
async def select_active_organization(payload: dict, request: Request):
    user = await _user(request)
    org_id = str(payload.get("organization_id") or "")
    member = await _membership(org_id, user["user_id"])
    org = await db.partner_organizations.find_one(
        {"organization_id": org_id, "status": "active"}, {"_id": 0})
    if not org or not member or member.get("status") != "active":
        raise HTTPException(403, "Active organization membership is required")
    await db.users.update_one({"user_id": user["user_id"]},
                              {"$set": {"active_partner_organization_id": org_id}})
    return {"organization": _safe_config(org), "membership": _clean(member)}


@router.patch("/{organization_id}")
async def update_organization(organization_id: str, body: OrganizationUpdate, request: Request):
    _, platform = await _org_admin(request, organization_id)
    _validate_config(body)
    patch = body.model_dump(exclude_unset=True)
    if not platform:
        patch.pop("complimentary_pro", None)
        # Organization admins may tune limits, but cannot change slug/status/identity.
    if "monthly_code_limits" in patch:
        patch["monthly_code_limits"] = {**DEFAULT_LIMITS, **patch["monthly_code_limits"]}
    patch["updated_at"] = _now()
    result = await db.partner_organizations.update_one({"organization_id": organization_id, "status": "active"}, {"$set": patch})
    if not result.matched_count:
        raise HTTPException(404, "Organization not found")
    return _clean(await db.partner_organizations.find_one({"organization_id": organization_id}, {"_id": 0}))


@router.post("/{organization_id}/archive")
async def archive_organization(organization_id: str, request: Request):
    await _platform(request)
    result = await db.partner_organizations.update_one({"organization_id": organization_id}, {"$set": {"status": "archived", "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Organization not found")
    return {"ok": True}


@router.get("/{organization_id}/members")
async def organization_members(organization_id: str, request: Request):
    if organization_id == "partner_org_fulton_grace":
        await _org_admin(request, organization_id)
    else:
        await _org_role(request, organization_id, {"admin"})
    memberships = await db.partner_memberships.find(
        {"organization_id": organization_id,
         "status": {"$in": ["active", "removed"]} if organization_id == "partner_org_fulton_grace" else "active"}, {"_id": 0}
    ).to_list(length=500)
    ids = [m["user_id"] for m in memberships]
    projection = {"_id": 0, "user_id": 1, "name": 1}
    if organization_id == "partner_org_fulton_grace":
        projection["email"] = 1
    users = await db.users.find({"user_id": {"$in": ids}}, projection).to_list(length=500)
    names = {u["user_id"]: u.get("name") or "Member" for u in users}
    people = {u["user_id"]: u for u in users}
    result = [{**_clean(m), "name": names.get(m["user_id"], "Member")} for m in memberships]
    if organization_id == "partner_org_fulton_grace":
        for row in result:
            row["email"] = people.get(row["user_id"], {}).get("email", "")
            row["owner"] = row["email"].strip().lower() == "peter@1691inc.com"
    return {"members": result}


@router.get("/{organization_id}/seats")
async def organization_seats(organization_id: str, request: Request):
    from services.fulton_grace_access import FULTON_GRACE_ID, seats
    if organization_id != FULTON_GRACE_ID:
        raise HTTPException(404, "Seat agreement not found")
    await _org_admin(request, organization_id)
    return await seats(db)


class FultonGraceMemberUpdate(BaseModel):
    role: Literal["member", "mentor", "admin"] | None = None
    status: Literal["active", "removed"] | None = None


@router.patch("/{organization_id}/members/{user_id}")
async def update_fulton_grace_member(organization_id: str, user_id: str,
                                    body: FultonGraceMemberUpdate, request: Request):
    from services.fulton_grace_access import FULTON_GRACE_ID, OWNER, verified_agent, track_seats
    if organization_id != FULTON_GRACE_ID:
        raise HTTPException(404, "Member control not found")
    actor, _ = await _org_admin(request, organization_id)
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    member = await db.partner_memberships.find_one(
        {"organization_id": organization_id, "user_id": user_id})
    if not target or not member:
        raise HTTPException(404, "Member not found")
    if str(target.get("email") or "").strip().lower() == OWNER:
        raise HTTPException(403, "Peter Moulton stays Leadership")
    if body.status == "active" and not await verified_agent(db, target):
        raise HTTPException(422, "A verified @fultongrace.com email is required")
    patch = body.model_dump(exclude_none=True)
    if not patch:
        raise HTTPException(422, "Choose a role or access change")
    patch.update(updated_at=_now(), changed_by=actor["user_id"])
    await db.partner_memberships.update_one(
        {"organization_id": organization_id, "user_id": user_id}, {"$set": patch})
    if body.status == "removed":
        from services.fulton_grace_access import revoke_legacy_grant
        await revoke_legacy_grant(db, target)
    try:
        usage = await track_seats(db)
    except Exception:
        import logging
        logging.getLogger(__name__).error("Fulton Grace seat accounting unavailable after membership change")
        usage = None
    if body.role in {"member", "mentor"}:
        await db.partner_rosters.update_many(
            {"organization_id": organization_id, "user_id": user_id, "status": "active"},
            {"$set": {"role": body.role, "updated_at": _now()}})
    return {"ok": True, "membership": _clean({**member, **patch}), "seats": usage,
            "actor_changed": actor["user_id"] == user_id}


@router.get("/{organization_id}/monthly-codes")
async def monthly_codes(organization_id: str, request: Request):
    _, _ = await _org_admin(request, organization_id)
    org = await db.partner_organizations.find_one({"organization_id": organization_id, "status": "active"}, {"_id": 0})
    if not org:
        raise HTTPException(404, "Organization not found")
    if organization_id == "partner_org_fulton_grace":
        return {"organization_id": organization_id, "codes": [], "disabled": True}
    month = _month(org)
    limits = {**DEFAULT_LIMITS, **org.get("monthly_code_limits", {})}
    result = []
    for role in ROLES:
        used = await db.partner_code_redemptions.count_documents({"organization_id": organization_id, "month": month, "role": role})
        result.append({"role": role, "label": (org.get("labels") or {}).get(role, role.title()), "month": month,
                       "expires_at": _expiration(org, month), "code": _code(org, role, month),
                       "limit": limits[role], "remaining_uses": max(0, limits[role] - used)})
    return {"organization_id": organization_id, "codes": result}


@router.post("/{organization_id}/monthly-codes/{role}/rotate")
async def rotate_code(organization_id: str, role: str, request: Request):
    if role not in ROLES:
        raise HTTPException(422, "Invalid code role")
    await _org_admin(request, organization_id)
    if organization_id == "partner_org_fulton_grace":
        raise HTTPException(403, "Fulton Grace uses verified email access, not codes")
    result = await db.partner_organizations.find_one_and_update(
        {"organization_id": organization_id, "status": "active"},
        {"$inc": {f"code_generations.{role}": 1}, "$set": {"updated_at": _now()}},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER)
    if not result:
        raise HTTPException(404, "Organization not found")
    month = _month(result)
    return {"organization_id": organization_id, "role": role, "month": month, "code": _code(result, role, month),
            "expires_at": _expiration(result, month)}


@router.post("/codes/redeem")
async def redeem_code(payload: dict, request: Request):
    user = await _user(request)
    _require_secret()
    raw = str(payload.get("code") or "").strip()
    match = re.fullmatch(r"([a-z0-9][a-z0-9-]+)-(mem|men|adm)-([A-Z2-7]{11})", raw)
    if not match:
        await check_rate_limit(user["user_id"], "partner_code_failed", 8, 300)
        raise HTTPException(400, "Invalid or expired organization code")
    slug, prefix, _ = match.groups()
    role = {"mem": "member", "men": "mentor", "adm": "admin"}[prefix]
    org = await db.partner_organizations.find_one({"slug": slug, "status": "active"}, {"_id": 0})
    if not org:
        await check_rate_limit(user["user_id"], "partner_code_failed", 8, 300)
        raise HTTPException(400, "Invalid or expired organization code")
    if org.get("organization_id") == "partner_org_fulton_grace":
        raise HTTPException(403, "Fulton Grace uses verified email access, not codes")
    membership_only = payload.get("membership_only") is True
    if membership_only and (not org.get("group_space_enabled") or role != "member"):
        raise HTTPException(400, "Use your organization's member code")
    month = _month(org)
    if not hmac.compare_digest(raw, _code(org, role, month)):
        await check_rate_limit(user["user_id"], "partner_code_failed", 8, 300)
        raise HTTPException(400, "Invalid or expired organization code")
    if role == "member" and org.get("member_email_domain"):
        if (user.get("email") or "").strip().lower().split("@")[-1] != org["member_email_domain"]:
            raise HTTPException(403, "Use your Fulton Grace email address to join as an Agent")
    if org["organization_id"] == "partner_org_oneday":
        canonical_existing = await db.oneday_memberships.find_one({"user_id": user["user_id"]}, {"_id": 0})
        if canonical_existing and canonical_existing.get("status") != "active":
            raise HTTPException(403, "Your OneDay membership is inactive")
    else:
        canonical_existing = None
    existing = await _membership(org["organization_id"], user["user_id"])
    if existing and existing.get("status") != "active":
        raise HTTPException(403, "Your organization membership is inactive")
    # A lower role is an authorization no-op and must not consume capacity.
    # D2: a link-only membership is not a code redemption, so the member code
    # still upgrades it (the $set below rewrites its source to monthly_code).
    if (
        existing
        and ROLE_RANK.get(existing.get("role"), 0) >= ROLE_RANK[role]
        and not is_link_only_membership(existing)
    ):
        if org.get("program_style") == "brokerage":
            await db.users.update_one({"user_id": user["user_id"]},
                {"$set": {"active_partner_organization_id": org["organization_id"]}})
        return {"ok": True, "already_member": True, "organization_id": org["organization_id"],
                "slug": org["slug"], "role": existing["role"],
                "program_style": org.get("program_style"), "branding_mode": org.get("branding_mode")}
    # D1: an open-access row is membership only, so it must not short-circuit
    # a member-code redemption that would grant the code's entitlements.
    if canonical_existing and not is_open_access_only_membership(canonical_existing):
        canonical_role = "member"
        if canonical_existing.get("role") == "admin":
            canonical_role = "mentor" if canonical_existing.get("staff_role") == "mentor" else "admin"
        if ROLE_RANK[canonical_role] >= ROLE_RANK[role]:
            return {"ok": True, "already_member": True, "organization_id": org["organization_id"],
                    "slug": org["slug"], "role": canonical_role}
    key = {"organization_id": org["organization_id"], "user_id": user["user_id"], "month": month, "role": role}
    try:
        await db.partner_code_redemptions.insert_one({**key, "redeemed_at": _now()})
    except Exception:
        # A duplicate redemption is a successful, idempotent retry.
        if await db.partner_code_redemptions.find_one(key, {"_id": 1}):
            return {"ok": True, "already_redeemed": True, "organization_id": org["organization_id"],
                    "slug": org["slug"], "role": role}
        raise HTTPException(400, "Code could not be redeemed")
    limit = int((org.get("monthly_code_limits") or DEFAULT_LIMITS).get(role, DEFAULT_LIMITS[role]))
    count = await db.partner_code_redemptions.count_documents({"organization_id": org["organization_id"], "month": month, "role": role})
    if count > limit:
        await db.partner_code_redemptions.delete_one(key)
        raise HTTPException(429, "This monthly code has reached its usage limit")
    now = _now()
    prior_partner = existing.copy() if existing else None
    try:
        await db.partner_memberships.update_one(
            {"organization_id": org["organization_id"], "user_id": user["user_id"]},
            {"$set": {"role": role, "status": "active", "updated_at": now, "source": "monthly_code"},
             "$setOnInsert": {"organization_id": org["organization_id"], "user_id": user["user_id"], "joined_at": now}},
            upsert=True)
        if org["organization_id"] == "partner_org_oneday":
            await _bridge_oneday(user["user_id"], role, now)
        if org.get("complimentary_pro") and org.get("program_style") != "brokerage" and not membership_only and not user.get("stripe_subscription_id"):
            result = await db.users.update_one(
                {"user_id": user["user_id"], "stripe_subscription_id": {"$in": [None, ""]}},
                {"$set": {"subscription_status": "active", "subscription_tier": "pro", "trial_expires_at": None,
                          f"partner_complimentary_grants.{org['organization_id']}": now}})
            if result.matched_count != 1:
                raise RuntimeError("complimentary grant could not be recorded")
        if org["organization_id"] == "partner_org_oneday":
            await _mirror_oneday(user["user_id"], role, now)
    except Exception:
        if prior_partner:
            await db.partner_memberships.replace_one(
                {"organization_id": org["organization_id"], "user_id": user["user_id"]}, prior_partner)
        else:
            await db.partner_memberships.delete_one(
                {"organization_id": org["organization_id"], "user_id": user["user_id"]})
        if org["organization_id"] == "partner_org_oneday":
            if canonical_existing:
                await db.oneday_memberships.replace_one({"user_id": user["user_id"]}, canonical_existing)
            else:
                await db.oneday_memberships.delete_one({"user_id": user["user_id"]})
        await db.partner_code_redemptions.delete_one(key)
        raise HTTPException(503, "Organization access could not be completed")
    if org.get("program_style") == "brokerage":
        await db.users.update_one({"user_id": user["user_id"]},
            {"$set": {"active_partner_organization_id": org["organization_id"]}})
    return {"ok": True, "already_redeemed": False, "organization_id": org["organization_id"],
            "slug": org["slug"], "role": role, "branding_mode": org.get("branding_mode"),
            "program_style": org.get("program_style")}


async def _org_role(request: Request, organization_id: str, roles: set[str]):
    user = await _user(request)
    membership = await _membership(organization_id, user["user_id"])
    if organization_id == "partner_org_oneday" and "admin" in roles and await _oneday_admin(user["user_id"]):
        return user, {"role": "admin", "status": "active", "organization_id": organization_id}
    if not membership or membership.get("status") != "active" or membership.get("role") not in roles:
        raise HTTPException(403, "Active organization membership is required")
    return user, membership


@router.get("/{organization_id}/execution-summary")
async def brokerage_execution_summary(organization_id: str, request: Request, date: str | None = None):
    user, membership = await _org_role(request, organization_id, {"admin", "mentor"})
    org = await db.partner_organizations.find_one(
        {"organization_id": organization_id, "status": "active", "program_style": "brokerage"},
        {"_id": 0})
    if not org:
        raise HTTPException(404, "Brokerage report not found")
    from services.brokerage_reporting import execution_summary
    return await execution_summary(db, org, user, membership, date)


class CohortInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class RosterInput(BaseModel):
    user_id: str = Field(min_length=1, max_length=160)
    role: Literal["member", "mentor"]


class AssignmentInput(BaseModel):
    cohort_id: str
    mentor_id: str
    member_id: str


class HelpInput(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class HelpUpdate(BaseModel):
    status: Literal["open", "in_progress", "closed"]
    response: str | None = Field(default=None, max_length=2000)


@router.get("/{organization_id}/cohorts")
async def list_cohorts(organization_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    rows = await db.partner_cohorts.find({"organization_id": organization_id}, {"_id": 0}).sort("created_at", -1).to_list(length=500)
    return {"cohorts": rows}


@router.patch("/{organization_id}/cohorts/{cohort_id}")
async def update_cohort(organization_id: str, cohort_id: str, body: CohortInput, request: Request):
    await _org_role(request, organization_id, {"admin"})
    result = await db.partner_cohorts.update_one(
        {"organization_id": organization_id, "cohort_id": cohort_id, "status": "active"},
        {"$set": {"name": body.name.strip(), "description": body.description, "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Cohort not found")
    return _clean(await db.partner_cohorts.find_one({"organization_id": organization_id, "cohort_id": cohort_id}, {"_id": 0}))


@router.delete("/{organization_id}/cohorts/{cohort_id}")
async def archive_cohort(organization_id: str, cohort_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    result = await db.partner_cohorts.update_one(
        {"organization_id": organization_id, "cohort_id": cohort_id, "status": "active"},
        {"$set": {"status": "archived", "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Cohort not found")
    return {"ok": True}


@router.post("/{organization_id}/cohorts")
async def create_cohort(organization_id: str, body: CohortInput, request: Request):
    user, _ = await _org_role(request, organization_id, {"admin"})
    now = _now()
    row = {"cohort_id": f"partner_cohort_{uuid.uuid4().hex}", "organization_id": organization_id,
           "name": body.name.strip(), "description": body.description, "status": "active",
           "created_by": user["user_id"], "created_at": now, "updated_at": now}
    await db.partner_cohorts.insert_one(row)
    return _clean(row)


@router.post("/{organization_id}/cohorts/{cohort_id}/roster")
async def add_roster(organization_id: str, cohort_id: str, body: RosterInput, request: Request):
    await _org_role(request, organization_id, {"admin"})
    if not await db.partner_cohorts.find_one({"organization_id": organization_id, "cohort_id": cohort_id, "status": "active"}):
        raise HTTPException(404, "Active cohort not found")
    member = await _membership(organization_id, body.user_id)
    if not member or member.get("status") != "active" or member.get("role") != body.role:
        raise HTTPException(422, "Roster role must match an active organization membership")
    now = _now()
    await db.partner_rosters.update_one(
        {"organization_id": organization_id, "cohort_id": cohort_id, "user_id": body.user_id},
        {"$set": {"role": body.role, "status": "active", "updated_at": now},
         "$setOnInsert": {"joined_at": now}}, upsert=True)
    return _clean(await db.partner_rosters.find_one({"organization_id": organization_id, "cohort_id": cohort_id, "user_id": body.user_id}, {"_id": 0}))


@router.get("/{organization_id}/cohorts/{cohort_id}/roster")
async def get_roster(organization_id: str, cohort_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    rows = await db.partner_rosters.find({"organization_id": organization_id, "cohort_id": cohort_id, "status": "active"}, {"_id": 0}).to_list(length=500)
    return {"members": rows}


@router.delete("/{organization_id}/cohorts/{cohort_id}/roster/{user_id}")
async def delete_roster(organization_id: str, cohort_id: str, user_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    await db.partner_rosters.update_one({"organization_id": organization_id, "cohort_id": cohort_id, "user_id": user_id}, {"$set": {"status": "inactive", "updated_at": _now()}})
    return {"ok": True}


@router.post("/{organization_id}/assignments")
async def create_assignment(organization_id: str, body: AssignmentInput, request: Request):
    await _org_role(request, organization_id, {"admin"})
    checks = [
        await db.partner_cohorts.find_one({"organization_id": organization_id, "cohort_id": body.cohort_id, "status": "active"}),
        await db.partner_rosters.find_one({"organization_id": organization_id, "cohort_id": body.cohort_id, "user_id": body.mentor_id, "role": "mentor", "status": "active"}),
        await db.partner_rosters.find_one({"organization_id": organization_id, "cohort_id": body.cohort_id, "user_id": body.member_id, "role": "member", "status": "active"}),
    ]
    if not all(checks):
        raise HTTPException(422, "Both users must be active in this cohort")
    now = _now()
    row = {"assignment_id": f"partner_assignment_{uuid.uuid4().hex}", "organization_id": organization_id,
           "cohort_id": body.cohort_id, "mentor_id": body.mentor_id, "member_id": body.member_id,
           "status": "active", "created_at": now, "updated_at": now}
    await db.partner_assignments.update_one(
        {"organization_id": organization_id, "cohort_id": body.cohort_id, "mentor_id": body.mentor_id, "member_id": body.member_id},
        {"$set": row}, upsert=True)
    return _clean(row)


@router.get("/{organization_id}/assignments")
async def list_assignments(organization_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    return {"assignments": [_clean(r) for r in await db.partner_assignments.find({"organization_id": organization_id, "status": "active"}, {"_id": 0}).to_list(length=500)]}


@router.delete("/{organization_id}/assignments/{assignment_id}")
async def delete_assignment(organization_id: str, assignment_id: str, request: Request):
    await _org_role(request, organization_id, {"admin"})
    await db.partner_assignments.update_one({"organization_id": organization_id, "assignment_id": assignment_id}, {"$set": {"status": "inactive", "updated_at": _now()}})
    return {"ok": True}


@router.post("/{organization_id}/help-requests")
async def create_help(organization_id: str, body: HelpInput, request: Request):
    user, membership = await _org_role(request, organization_id, {"member"})
    now = _now()
    row = {"request_id": f"partner_help_{uuid.uuid4().hex}", "organization_id": organization_id,
           "member_id": user["user_id"], "message": body.message, "status": "open",
           "created_at": now, "updated_at": now}
    await db.partner_help_requests.insert_one(row)
    return _clean(row)


@router.get("/{organization_id}/help-requests")
async def list_help(organization_id: str, request: Request, status: Literal["open", "in_progress", "closed", "all"] = "open"):
    user, membership = await _org_role(request, organization_id, {"member", "mentor", "admin"})
    query = {"organization_id": organization_id}
    if membership["role"] == "member":
        query["member_id"] = user["user_id"]
    elif membership["role"] == "mentor":
        ids = await db.partner_assignments.find({"organization_id": organization_id, "mentor_id": user["user_id"], "status": "active"}, {"member_id": 1}).to_list(length=500)
        query["member_id"] = {"$in": [x["member_id"] for x in ids]}
    if status != "all":
        query["status"] = status
    rows = await db.partner_help_requests.find(query, {"_id": 0}).sort("updated_at", -1).to_list(length=100)
    if membership["role"] in {"mentor", "admin"}:
        ids = list({r.get("member_id") for r in rows if r.get("member_id")})
        users = await db.users.find({"user_id": {"$in": ids}}, {"_id": 0, "user_id": 1, "name": 1}).to_list(length=500)
        names = {u["user_id"]: u.get("name") or "Member" for u in users}
        for row in rows:
            row["member"] = {"user_id": row["member_id"], "name": names.get(row["member_id"], "Member")}
    return {"requests": [_clean(r) for r in rows]}


@router.patch("/{organization_id}/help-requests/{request_id}")
async def update_help(organization_id: str, request_id: str, body: HelpUpdate, request: Request):
    user, membership = await _org_role(request, organization_id, {"member", "mentor", "admin"})
    row = await db.partner_help_requests.find_one({"organization_id": organization_id, "request_id": request_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Help request not found")
    owner = row.get("member_id") == user["user_id"]
    allowed = owner and membership["role"] == "member" and body.status == "closed"
    if membership["role"] in {"mentor", "admin"}:
        allowed = membership["role"] == "admin" or bool(await db.partner_assignments.find_one(
            {"organization_id": organization_id, "mentor_id": user["user_id"], "member_id": row.get("member_id"), "status": "active"}))
    if not allowed:
        raise HTTPException(403, "You cannot update this help request")
    patch = {"status": body.status, "updated_at": _now()}
    if body.response is not None and membership["role"] in {"mentor", "admin"}:
        patch.update({"mentor_response": body.response, "responded_by": user["user_id"]})
    await db.partner_help_requests.update_one({"organization_id": organization_id, "request_id": request_id}, {"$set": patch})
    return _clean(await db.partner_help_requests.find_one({"organization_id": organization_id, "request_id": request_id}, {"_id": 0}))


@router.get("/{organization_id}/members/{member_id}/progress")
async def member_progress(organization_id: str, member_id: str, request: Request):
    user, membership = await _org_role(request, organization_id, {"mentor", "admin"})
    org = await db.partner_organizations.find_one(
        {"organization_id": organization_id}, {"program_style": 1})
    if org and org.get("program_style") == "brokerage":
        target = await _membership(organization_id, member_id)
        if not target or target.get("status") != "active" or target.get("role") != "member":
            raise HTTPException(404, "Agent not found")
    if membership["role"] == "mentor" and not await db.partner_assignments.find_one(
        {"organization_id": organization_id, "mentor_id": user["user_id"], "member_id": member_id, "status": "active"}):
        raise HTTPException(403, "You can only view progress for assigned members")
    # A pilot leader must not bypass the narrow reporting policy through the
    # older partner progress screen. Assigned mentors retain account-wide work.
    from routes.coaching_week import pilot, review_member
    pilot_org = await pilot(require_enabled=False)
    if pilot_org and pilot_org["organization_id"] == organization_id and membership["role"] == "admin":
        review = await review_member(member_id, request)
        commitments = review["commitments"]
        return {
            "member": review["member"], "commitments": commitments, "completed_sprints": [],
            "open_help_requests": sum(
                bool(p.get("needs_help")) for w in review["weeks"] for p in w["proposals"]
            ),
            "totals": {
                "commitments": len(commitments),
                "completed_commitments": sum(bool(c.get("completed")) for c in commitments),
                "completed_sprints": 0,
            },
            "scope": "Accepted program-linked Commitments; account-wide Sprint totals are private",
        }
    commitments = await db.commitments.find(
        {"user_id": member_id}, {"_id": 0, "title": 1, "description": 1, "completed": 1, "completed_at": 1, "created_at": 1}
    ).sort("created_at", -1).to_list(length=20)
    sprints = await db.sprint_logs.find(
        {"user_id": member_id, "completed": True}, {"_id": 0, "completed_at": 1, "duration_minutes": 1}
    ).sort("completed_at", -1).to_list(length=20)
    summary = await db.users.find_one({"user_id": member_id}, {"_id": 0, "user_id": 1, "name": 1})
    return {"member": {"user_id": member_id, "name": (summary or {}).get("name") or "Member"},
            "commitments": commitments, "completed_sprints": sprints,
            "open_help_requests": await db.partner_help_requests.count_documents(
                {"organization_id": organization_id, "member_id": member_id, "status": {"$in": ["open", "in_progress"]}}),
            "totals": {
                "commitments": await db.commitments.count_documents({"user_id": member_id}),
                "completed_commitments": await db.commitments.count_documents({"user_id": member_id, "completed": True}),
                "completed_sprints": await db.sprint_logs.count_documents({"user_id": member_id, "completed": True}),
            }}


@router.get("/{organization_id}/mentor/home")
async def mentor_home(organization_id: str, request: Request):
    user, membership = await _org_role(request, organization_id, {"mentor", "admin"})
    query = {"organization_id": organization_id, "status": "active"}
    if membership["role"] == "mentor":
        query["mentor_id"] = user["user_id"]
    assignments = await db.partner_assignments.find(query, {"_id": 0}).to_list(length=500)
    ids = list({r["member_id"] for r in assignments})
    users = await db.users.find({"user_id": {"$in": ids}}, {"_id": 0, "user_id": 1, "name": 1}).to_list(length=500)
    names = {u["user_id"]: u.get("name") or "Member" for u in users}
    members = [{"user_id": i, "name": names.get(i, "Member")} for i in ids]
    return {"mentor": {"user_id": user["user_id"], "name": user.get("name")}, "members": members,
            "open_help_requests": await db.partner_help_requests.count_documents({"organization_id": organization_id, "member_id": {"$in": ids}, "status": {"$in": ["open", "in_progress"]}})}


async def bootstrap_oneday_partner():
    """Safe compatibility seam: creates config only; never migrates OneDay data."""
    now = _now()
    await db.partner_organizations.update_one(
        {"slug": "oneday"},
        {"$setOnInsert": {
            "organization_id": "partner_org_oneday", "slug": "oneday", "name": "OneDay",
            "branding_mode": "co_branded", "labels": {"member": "Student", "mentor": "Mentor", "admin": "Administrator", "cohort": "Cohort"},
            "timezone": "UTC", "status": "active", "complimentary_pro": True,
            "monthly_code_limits": dict(DEFAULT_LIMITS), "code_generations": {r: 0 for r in ROLES},
            "created_by": "system_bootstrap", "created_at": now, "updated_at": now,
        }}, upsert=True)
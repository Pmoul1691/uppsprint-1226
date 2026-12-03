"""Reusable, revocable invitations for OneDay mentors."""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from db import db
from services.oneday_membership import (
    promote_open_access_membership,
    resolve_oneday_membership,
)

router = APIRouter(prefix="/api/oneday/mentor-invites", tags=["oneday"])
_get_user = None
_verify_platform_admin = None


def init_oneday_invites_router(get_user_from_request, verify_platform_admin):
    global _get_user, _verify_platform_admin
    _get_user = get_user_from_request
    _verify_platform_admin = verify_platform_admin


class CreateMentorInviteBody(BaseModel):
    expires_days: int = Field(default=30, ge=1, le=90)
    max_uses: int = Field(default=25, ge=1, le=100)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def _require_invite_manager(request: Request) -> dict:
    if _get_user is None:
        raise HTTPException(503, "OneDay invitations are unavailable")
    user = await _get_user(request)
    membership = await resolve_oneday_membership(user)
    if membership and membership["is_admin"] and not membership.get("is_mentor"):
        return user
    # A platform admin may bootstrap the first OneDay mentor link, but this does
    # not grant that admin OneDay membership or access to the private scoreboard.
    if _verify_platform_admin is not None:
        return await _verify_platform_admin(request)
    raise HTTPException(403, "OneDay admin access is required")


def _public_status(invite: dict | None, now: datetime) -> dict:
    valid = bool(
        invite
        and invite.get("status") == "active"
        and invite.get("expires_at", "") > now.isoformat()
        and int(invite.get("remaining_uses", 0)) > 0
    )
    return {
        "valid": valid,
        "role": "mentor" if valid else None,
        "expires_at": invite.get("expires_at") if valid else None,
    }


@router.post("")
async def create_mentor_invite(body: CreateMentorInviteBody, request: Request):
    creator = await _require_invite_manager(request)
    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(32)
    invite_id = f"oneday_invite_{uuid.uuid4().hex}"
    expires_at = now + timedelta(days=body.expires_days)
    await db.oneday_invites.insert_one({
        "invite_id": invite_id,
        "token_hash": _hash_token(token),
        "kind": "mentor",
        "role": "admin",
        "staff_role": "mentor",
        "status": "active",
        "max_uses": body.max_uses,
        "remaining_uses": body.max_uses,
        "accepted_user_ids": [],
        "created_by": creator["user_id"],
        "created_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
    })
    return {
        "invite_id": invite_id,
        "url": f"https://oneday.upsprint.io/mentor/{token}",
        "expires_at": expires_at.isoformat(),
        "max_uses": body.max_uses,
    }


@router.get("")
async def list_mentor_invites(request: Request, limit: int = 50):
    """List invitation metadata without token material or accepted-user PII."""
    await _require_invite_manager(request)
    limit = max(1, min(limit, 100))
    rows = await db.oneday_invites.find(
        {"kind": "mentor"},
        {
            "_id": 0,
            "invite_id": 1,
            "kind": 1,
            "role": 1,
            "staff_role": 1,
            "status": 1,
            "max_uses": 1,
            "remaining_uses": 1,
            "created_by": 1,
            "created_at": 1,
            "expires_at": 1,
            "revoked_at": 1,
            "last_accepted_at": 1,
        },
    ).sort("created_at", -1).to_list(length=limit)
    return {"invites": rows}


@router.get("/{token}")
async def mentor_invite_status(token: str):
    invite = await db.oneday_invites.find_one(
        {"token_hash": _hash_token(token), "kind": "mentor"},
        {"_id": 0, "status": 1, "expires_at": 1, "remaining_uses": 1},
    )
    return _public_status(invite, datetime.now(timezone.utc))


@router.post("/{token}/accept")
async def accept_mentor_invite(token: str, request: Request):
    if _get_user is None:
        raise HTTPException(503, "OneDay invitations are unavailable")
    user = await _get_user(request)
    user_id = user["user_id"]
    token_hash = _hash_token(token)
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    existing_membership = await db.oneday_memberships.find_one(
        {"user_id": user_id}, {"_id": 0}
    )
    if existing_membership and existing_membership.get("status") != "active":
        raise HTTPException(
            403,
            "Your OneDay membership is inactive. Please contact a OneDay administrator.",
        )

    invite = await db.oneday_invites.find_one(
        {"token_hash": token_hash, "kind": "mentor"}, {"_id": 0}
    )
    if invite and user_id in (invite.get("accepted_user_ids") or []):
        membership = await resolve_oneday_membership(user)
        if membership and membership["is_admin"]:
            return {
                "ok": True,
                "already_accepted": True,
                "role": membership["role"],
                "staff_role": membership.get("staff_role"),
            }

    claimed = await db.oneday_invites.find_one_and_update(
        {
            "token_hash": token_hash,
            "kind": "mentor",
            "status": "active",
            "expires_at": {"$gt": now_iso},
            "remaining_uses": {"$gt": 0},
            "accepted_user_ids": {"$ne": user_id},
        },
        {
            "$inc": {"remaining_uses": -1},
            "$addToSet": {"accepted_user_ids": user_id},
            "$set": {"last_accepted_at": now_iso},
        },
        return_document=ReturnDocument.AFTER,
    )
    if not claimed:
        raise HTTPException(410, "This mentor invitation is no longer available.")

    try:
        if existing_membership:
            existing_role = existing_membership.get("role")
            existing_staff_role = existing_membership.get("staff_role")
            existing_rank = existing_membership.get("access_rank")
            if existing_rank is None:
                existing_rank = (
                    2 if existing_role == "admin" and existing_staff_role != "mentor"
                    else 1 if existing_role == "admin"
                    else 0
                )
                await db.oneday_memberships.update_one(
                    {"user_id": user_id, "access_rank": {"$exists": False}},
                    {"$set": {"access_rank": existing_rank}},
                )
            membership_update = await db.oneday_memberships.update_one(
                {
                    "user_id": user_id,
                    "status": "active",
                    "access_rank": {"$lt": 1},
                },
                {"$set": {
                    "role": "admin",
                    "staff_role": "mentor",
                    "access_rank": 1,
                    "updated_at": now_iso,
                }},
            )
            # D1: an accepted invitation turns an open-access row into a
            # normal invited membership.
            await promote_open_access_membership(user_id, "mentor_invite")
            final_membership = await db.oneday_memberships.find_one(
                {"user_id": user_id, "status": "active"}, {"_id": 0}
            )
            if not final_membership:
                raise HTTPException(
                    403,
                    "Your OneDay membership is inactive. Please contact a OneDay administrator.",
                )
        else:
            await db.oneday_memberships.update_one(
                {"user_id": user_id},
                {"$setOnInsert": {
                    "user_id": user_id,
                    "role": "admin",
                    "staff_role": "mentor",
                    "access_rank": 1,
                    "status": "active",
                    "joined_at": now_iso,
                    "source": "mentor_invite",
                    "invite_id": claimed["invite_id"],
                }},
                upsert=True,
            )
            created_membership = await db.oneday_memberships.find_one(
                {"user_id": user_id}, {"_id": 0, "status": 1, "role": 1}
            )
            if (
                not created_membership
                or created_membership.get("status") != "active"
                or created_membership.get("role") != "admin"
            ):
                raise HTTPException(
                    403,
                    "Your OneDay membership could not be activated.",
                )

        effective_membership = await resolve_oneday_membership(user)
        user_patch = {
            "oneday_cohort_member": True,
            "oneday_role": effective_membership["role"],
            "oneday_staff_role": effective_membership.get("staff_role"),
            "oneday_cohort_joined_at": user.get("oneday_cohort_joined_at") or now_iso,
        }
        # Canonical membership is the authorization source. Legacy flags are a
        # compatibility mirror only, so a mirror-write failure must not undo a
        # successfully consumed invitation or report that access was not granted.
        try:
            await db.users.update_one({"user_id": user_id}, {"$set": user_patch})
        except Exception:
            pass
    except HTTPException:
        await db.oneday_invites.update_one(
            {"invite_id": claimed["invite_id"], "accepted_user_ids": user_id},
            {"$inc": {"remaining_uses": 1}, "$pull": {"accepted_user_ids": user_id}},
        )
        raise
    except Exception:
        await db.oneday_invites.update_one(
            {"invite_id": claimed["invite_id"], "accepted_user_ids": user_id},
            {"$inc": {"remaining_uses": 1}, "$pull": {"accepted_user_ids": user_id}},
        )
        raise

    effective_membership = await resolve_oneday_membership(user)
    return {
        "ok": True,
        "already_accepted": False,
        "role": effective_membership["role"],
        "staff_role": effective_membership.get("staff_role"),
    }


@router.post("/{invite_id}/revoke")
async def revoke_mentor_invite(invite_id: str, request: Request):
    await _require_invite_manager(request)
    result = await db.oneday_invites.update_one(
        {"invite_id": invite_id, "kind": "mentor", "status": "active"},
        {"$set": {"status": "revoked", "revoked_at": datetime.now(timezone.utc).isoformat()}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Active mentor invitation not found")
    return {"ok": True}
"""Owner-visible monthly access codes for OneDay members, mentors, and admins."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from db import db
from services.oneday_membership import (
    MASTER_ACCOUNT_EMAIL,
    is_open_access_only_membership,
    promote_open_access_membership,
    resolve_oneday_membership,
)

router = APIRouter(prefix="/api/oneday/monthly-codes", tags=["oneday"])
_get_user = None

_CENTRAL = ZoneInfo("America/Chicago")
_MAX_USES = 200
_CODE_SPECS = {
    "member": {"label": "MEMBER", "role": "student", "staff_role": None, "rank": 0},
    "mentor": {"label": "MENTOR", "role": "admin", "staff_role": "mentor", "rank": 1},
    "admin": {"label": "ADMIN", "role": "admin", "staff_role": "staff", "rank": 2},
}


def init_oneday_monthly_codes_router(get_user_from_request):
    global _get_user
    _get_user = get_user_from_request


class RedeemMonthlyCodeBody(BaseModel):
    code: str = Field(min_length=8, max_length=80)


def _period_window(now: datetime | None = None) -> tuple[str, datetime, datetime]:
    current = (now or datetime.now(timezone.utc)).astimezone(_CENTRAL)
    start = current.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if start.month == 12:
        end = start.replace(year=start.year + 1, month=1)
    else:
        end = start.replace(month=start.month + 1)
    return start.strftime("%Y-%m"), start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def _code_for(period: str, kind: str) -> str:
    secret = os.environ["JWT_SECRET"]
    if not secret:
        raise HTTPException(503, "Monthly OneDay codes are unavailable")
    digest = hmac.new(
        secret.encode("utf-8"),
        f"oneday-monthly:{period}:{kind}".encode("utf-8"),
        hashlib.sha256,
    ).digest()
    suffix = base64.b32encode(digest[:6]).decode("ascii").rstrip("=")
    return f"OD-{_CODE_SPECS[kind]['label']}-{period.replace('-', '')}-{suffix}"


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode("utf-8")).hexdigest()


async def _require_owner(request: Request) -> dict:
    if _get_user is None:
        raise HTTPException(503, "Monthly OneDay codes are unavailable")
    user = await _get_user(request)
    if str(user.get("email") or "").strip().lower() != MASTER_ACCOUNT_EMAIL:
        raise HTTPException(403, "The OneDay owner account is required")
    return user


async def _ensure_current_codes() -> tuple[str, datetime, list[dict]]:
    period, starts_at, expires_at = _period_window()
    now_iso = datetime.now(timezone.utc).isoformat()
    rows = []
    for kind, spec in _CODE_SPECS.items():
        code = _code_for(period, kind)
        invite_id = f"oneday_monthly_{period}_{kind}"
        await db.oneday_invites.update_one(
            {"invite_id": invite_id},
            {
                "$set": {
                    "token_hash": _hash_code(code),
                    "access_rank": spec["rank"],
                },
                "$setOnInsert": {
                    "invite_id": invite_id,
                    "kind": "monthly_code",
                    "access_kind": kind,
                    "period": period,
                    "role": spec["role"],
                    "staff_role": spec["staff_role"],
                    "status": "active",
                    "max_uses": _MAX_USES,
                    "remaining_uses": _MAX_USES,
                    "accepted_user_ids": [],
                    "created_by": "oneday_owner_monthly_rotation",
                    "created_at": now_iso,
                    "starts_at": starts_at.isoformat(),
                    "expires_at": expires_at.isoformat(),
                },
            },
            upsert=True,
        )
        row = await db.oneday_invites.find_one({"invite_id": invite_id}, {"_id": 0})
        rows.append({**row, "code": code})
    return period, expires_at, rows


def _membership_rank(membership: dict | None) -> int:
    if not membership:
        return -1
    if not membership.get("is_admin"):
        return 0
    return 1 if membership.get("is_mentor") else 2


def _record_rank(record: dict) -> int:
    if record.get("access_rank") is not None:
        return int(record["access_rank"])
    if record.get("role") != "admin":
        return 0
    return 1 if record.get("staff_role") == "mentor" else 2


async def _grant_monotonic_membership(
    user: dict,
    claimed: dict,
    spec: dict,
    now_iso: str,
) -> tuple[dict, bool]:
    """Grant only upward, including when different role codes race each other."""
    user_id = user["user_id"]
    existing = await db.oneday_memberships.find_one({"user_id": user_id}, {"_id": 0})
    if existing and existing.get("status") != "active":
        raise HTTPException(
            403,
            "Your OneDay membership is inactive. Please contact a OneDay administrator.",
        )

    if existing and existing.get("access_rank") is None:
        await db.oneday_memberships.update_one(
            {"user_id": user_id, "access_rank": {"$exists": False}},
            {"$set": {"access_rank": _record_rank(existing)}},
        )

    if not existing:
        await db.oneday_memberships.update_one(
            {"user_id": user_id},
            {"$setOnInsert": {
                "user_id": user_id,
                "role": spec["role"],
                "staff_role": spec["staff_role"],
                "access_rank": spec["rank"],
                "status": "active",
                "setup_required": spec["role"] == "student",
                "joined_at": now_iso,
                "updated_at": now_iso,
                "source": "monthly_code",
                "invite_id": claimed["invite_id"],
            }},
            upsert=True,
        )

    update = await db.oneday_memberships.update_one(
        {
            "user_id": user_id,
            "status": "active",
            "access_rank": {"$lt": spec["rank"]},
        },
        {"$set": {
            "role": spec["role"],
            "staff_role": spec["staff_role"],
            "access_rank": spec["rank"],
            "updated_at": now_iso,
        }},
    )
    # D1: a code claim upgrades an open-access (membership-only) row to a
    # normal Pro-granting membership.
    await promote_open_access_membership(user_id, "monthly_code")
    final = await db.oneday_memberships.find_one({"user_id": user_id}, {"_id": 0})
    if not final or final.get("status") != "active":
        raise HTTPException(403, "Your OneDay membership could not be activated.")

    changed = not existing or update.modified_count == 1
    final_rank = _record_rank(final)
    if final_rank < spec["rank"]:
        raise HTTPException(409, "Your OneDay access could not be updated. Please try again.")

    try:
        user_patch = {
            "oneday_cohort_member": True,
            "oneday_role": final["role"],
            "oneday_staff_role": final.get("staff_role"),
            "oneday_cohort_joined_at": user.get("oneday_cohort_joined_at") or now_iso,
        }
        if not existing and spec["role"] == "student":
            user_patch["oneday_setup_required"] = True
        await db.users.update_one(
            {"user_id": user_id},
            {"$set": user_patch},
        )
    except Exception:
        pass
    return final, changed


@router.get("")
async def get_monthly_codes(request: Request):
    await _require_owner(request)
    period, expires_at, rows = await _ensure_current_codes()
    return {
        "period": period,
        "timezone": "America/Chicago",
        "expires_at": expires_at.isoformat(),
        "codes": [{
            "kind": row["access_kind"],
            "code": row["code"],
            "max_uses": row["max_uses"],
            "remaining_uses": row["remaining_uses"],
            "expires_at": row["expires_at"],
        } for row in rows],
    }


@router.post("/redeem")
async def redeem_monthly_code(body: RedeemMonthlyCodeBody, request: Request):
    if _get_user is None:
        raise HTTPException(503, "Monthly OneDay codes are unavailable")
    user = await _get_user(request)
    user_id = user["user_id"]
    period, _, _ = await _ensure_current_codes()
    now_iso = datetime.now(timezone.utc).isoformat()
    token_hash = _hash_code(body.code)

    code_record = await db.oneday_invites.find_one(
        {
            "token_hash": token_hash,
            "kind": "monthly_code",
            "period": period,
        },
        {"_id": 0},
    )
    if not code_record:
        raise HTTPException(410, "This OneDay code is not current.")

    existing_record = await db.oneday_memberships.find_one(
        {"user_id": user_id}, {"_id": 0}
    )
    if existing_record and existing_record.get("status") != "active":
        raise HTTPException(
            403,
            "Your OneDay membership is inactive. Please contact a OneDay administrator.",
        )

    spec = _CODE_SPECS[code_record["access_kind"]]
    membership = await resolve_oneday_membership(user)
    # D1: open-access members are not yet code holders; let them redeem a
    # student code so the claim (and its Pro entitlement) is recorded.
    if (
        _membership_rank(membership) >= spec["rank"]
        and not is_open_access_only_membership(existing_record)
    ):
        return {
            "ok": True,
            "already_member": True,
            "access_kind": code_record["access_kind"],
        }

    claimed = await db.oneday_invites.find_one_and_update(
        {
            "token_hash": token_hash,
            "kind": "monthly_code",
            "period": period,
            "status": "active",
            "starts_at": {"$lte": now_iso},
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
        current_code = await db.oneday_invites.find_one(
            {"token_hash": token_hash, "kind": "monthly_code", "period": period},
            {"_id": 0},
        )
        if current_code and user_id in (current_code.get("accepted_user_ids") or []):
            await _grant_monotonic_membership(user, current_code, spec, now_iso)
            return {
                "ok": True,
                "already_member": True,
                "access_kind": code_record["access_kind"],
            }
        raise HTTPException(410, "This OneDay code is no longer available.")

    # The accepted-user claim above is the authoritative, atomic grant ledger.
    # Canonical membership and user flags are compatibility mirrors. Never refund
    # a claimed use after an ambiguous mirror write: that could grant >200 people.
    try:
        await _grant_monotonic_membership(user, claimed, spec, now_iso)
    except HTTPException:
        raise
    except Exception:
        pass

    return {
        "ok": True,
        "already_member": False,
        "access_kind": code_record["access_kind"],
        "role": spec["role"],
        "staff_role": spec["staff_role"],
    }
"""Canonical OneDay cohort membership and role resolution."""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

from db import db

ONEDAY_ROLES = {"student", "admin"}
ONEDAY_ADMIN_STAFF_ROLES = {"faculty", "mentor", "staff"}
MASTER_ACCOUNT_EMAIL = os.environ.get(
    "MASTER_ACCOUNT_EMAIL", "peter@1691inc.com"
).strip().lower()


def _normalize_role(value: Any) -> str:
    return str(value or "").strip().lower()


def normalize_oneday_roles(role_value: Any, staff_role_value: Any) -> tuple[str, str | None]:
    """Normalize legacy direct mentor roles to the current admin/staff model."""
    role = _normalize_role(role_value)
    staff_role = _normalize_role(staff_role_value) or None
    if role == "mentor":
        return "admin", "mentor"
    if role not in ONEDAY_ROLES:
        role = "student"
    return role, staff_role


# Rows written by POST /api/oneday/join (services/oneday_open_access.py) carry
# this source marker (and an ``_id`` of ``oneday-open:<user_id>``). Open access
# grants OneDay *membership* (lounge, OneDay circles/rooms, OneDay pages) but,
# by product decision D1, never Pro on its own. Invite, monthly-code, partner
# and staff flows keep granting Pro exactly as before.
ONEDAY_OPEN_ACCESS_SOURCE = "oneday-open-access"


def is_open_access_only_membership(record: dict | None) -> bool:
    """True for an open-access row that no invite/code/staff grant has upgraded.

    A staff role (admin/mentor/faculty) on the row can only come from a staff
    grant, so such a row is treated as an ordinary grant even if its source
    marker was never rewritten (e.g. rows upgraded before this change).
    """
    if not record or record.get("source") != ONEDAY_OPEN_ACCESS_SOURCE:
        return False
    role, _ = normalize_oneday_roles(record.get("role"), record.get("staff_role"))
    return role != "admin"


async def promote_open_access_membership(user_id: str, new_source: str) -> None:
    """Re-mark an open-access row once a Pro-granting flow has enrolled the user.

    Grant flows never replace an existing canonical row (they only $setOnInsert
    or raise roles), so without this the open-access marker would keep
    withholding the Pro that the invite/code just granted.
    """
    await db.oneday_memberships.update_one(
        {"user_id": user_id, "status": "active", "source": ONEDAY_OPEN_ACCESS_SOURCE},
        {"$set": {
            "source": new_source,
            "promoted_from_source": ONEDAY_OPEN_ACCESS_SOURCE,
            "promoted_at": datetime.now(timezone.utc).isoformat(),
        }},
    )


def _access_rank(role: str, staff_role: str | None) -> int:
    if role != "admin":
        return 0
    return 1 if staff_role == "mentor" else 2


def _roles_for_rank(rank: int) -> tuple[str, str | None]:
    if rank >= 2:
        return "admin", "staff"
    if rank == 1:
        return "admin", "mentor"
    return "student", None


async def _monthly_grant_rank(user_id: str) -> int:
    """Accepted monthly-code claims are the atomic authorization ledger."""
    grants = await db.oneday_invites.find(
        {
            "kind": "monthly_code",
            "accepted_user_ids": user_id,
        },
        {"_id": 0, "access_rank": 1, "role": 1, "staff_role": 1},
    ).to_list(length=None)
    highest = -1
    for grant in grants:
        if grant.get("access_rank") is not None:
            highest = max(highest, int(grant["access_rank"]))
            continue
        role, staff_role = normalize_oneday_roles(
            grant.get("role"), grant.get("staff_role")
        )
        highest = max(highest, _access_rank(role, staff_role))
    return highest


async def resolve_oneday_membership(user: dict) -> dict | None:
    """Return an active OneDay membership, with legacy user flags as fallback."""
    user_id = user.get("user_id")
    if not user_id:
        return None
    if str(user.get("email") or "").strip().lower() == MASTER_ACCOUNT_EMAIL:
        return {
            "user_id": user_id,
            "role": "admin",
            "staff_role": "staff",
            "is_admin": True,
            "is_mentor": False,
        }
    record = await db.oneday_memberships.find_one(
        {"user_id": user_id},
        {"_id": 0},
    )
    if record:
        if record.get("status") != "active":
            return None
        role, staff_role = normalize_oneday_roles(
            record.get("role"), record.get("staff_role")
        )
        grant_rank = await _monthly_grant_rank(user_id)
        if grant_rank > _access_rank(role, staff_role):
            role, staff_role = _roles_for_rank(grant_rank)
        return {
            "user_id": user_id,
            "role": role,
            "staff_role": staff_role,
            "is_admin": role == "admin",
            "is_mentor": role == "admin" and staff_role == "mentor",
        }
    grant_rank = await _monthly_grant_rank(user_id)
    if grant_rank >= 0:
        role, staff_role = _roles_for_rank(grant_rank)
        return {
            "user_id": user_id,
            "role": role,
            "staff_role": staff_role,
            "is_admin": role == "admin",
            "is_mentor": role == "admin" and staff_role == "mentor",
        }
    if user.get("oneday_cohort_member") is True:
        role, staff_role = normalize_oneday_roles(
            user.get("oneday_role"), user.get("oneday_staff_role")
        )
        return {
            "user_id": user_id,
            "role": role,
            "staff_role": staff_role,
            "is_admin": role == "admin",
            "is_mentor": role == "admin" and staff_role == "mentor",
        }
    return None


async def list_active_oneday_members() -> list[dict]:
    """Return canonical role rows, including legacy members not migrated yet."""
    records = await db.oneday_memberships.find(
        {},
        {"_id": 0, "user_id": 1, "role": 1, "staff_role": 1, "status": 1},
    ).to_list(length=None)
    by_user: dict[str, dict] = {}
    canonical_user_ids: set[str] = set()
    for record in records:
        user_id = record.get("user_id")
        if not user_id:
            continue
        canonical_user_ids.add(user_id)
        if record.get("status") != "active":
            continue
        role, staff_role = normalize_oneday_roles(
            record.get("role"), record.get("staff_role")
        )
        by_user[user_id] = {
            "user_id": user_id,
            "role": role,
            "staff_role": staff_role,
        }
    legacy = await db.users.find(
        {"oneday_cohort_member": True},
        {"_id": 0, "user_id": 1, "oneday_role": 1, "oneday_staff_role": 1},
    ).to_list(length=None)
    for user in legacy:
        user_id = user.get("user_id")
        if not user_id or user_id in canonical_user_ids:
            continue
        role, staff_role = normalize_oneday_roles(
            user.get("oneday_role"), user.get("oneday_staff_role")
        )
        by_user[user_id] = {
            "user_id": user_id,
            "role": role,
            "staff_role": staff_role,
        }
    return list(by_user.values())
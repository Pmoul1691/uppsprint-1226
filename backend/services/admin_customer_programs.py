"""Batch resolution of the customer program shown in admin reporting.

Program affiliation is intentionally separate from access authorization and
financial classification. Canonical OneDay records remain an affiliation even
when inactive; their status still overrides legacy flags and accepted claims.
"""
from __future__ import annotations

from typing import Any

from services.oneday_membership import normalize_oneday_roles


MAX_ADMIN_PROGRAM_USERS = 20_000
MAX_ADMIN_PROGRAM_CLAIM_ROWS = 20_000


class AdminCustomerProgramResolutionLimitExceeded(Exception):
    """Raised rather than returning a partial program classification."""


async def resolve_admin_customer_programs(
    users: list[dict[str, Any]],
    database: Any,
) -> dict[str, dict[str, Any]]:
    """Resolve program/status for a user batch with bounded, shared queries."""
    if len(users) > MAX_ADMIN_PROGRAM_USERS:
        raise AdminCustomerProgramResolutionLimitExceeded(
            "Admin customer-program resolution exceeded the safe user limit."
        )

    user_by_id = {
        str(user["user_id"]): user
        for user in users
        if user.get("user_id")
    }
    user_ids = list(user_by_id)
    if not user_ids:
        return {}

    canonical_rows = await database.oneday_memberships.find(
        {"user_id": {"$in": user_ids}},
        {"_id": 0, "user_id": 1, "status": 1, "role": 1, "staff_role": 1},
    ).to_list(length=len(user_ids) + 1)
    if len(canonical_rows) > len(user_ids):
        raise AdminCustomerProgramResolutionLimitExceeded(
            "OneDay membership data exceeded the safe customer-program limit."
        )
    canonical_by_user = {
        str(row["user_id"]): row
        for row in canonical_rows
        if row.get("user_id")
    }

    claim_rows = await database.oneday_invites.find(
        {
            "kind": "monthly_code",
            "accepted_user_ids": {"$in": user_ids},
        },
        {"_id": 0, "accepted_user_ids": 1},
    ).to_list(length=MAX_ADMIN_PROGRAM_CLAIM_ROWS + 1)
    if len(claim_rows) > MAX_ADMIN_PROGRAM_CLAIM_ROWS:
        raise AdminCustomerProgramResolutionLimitExceeded(
            "OneDay claim data exceeded the safe customer-program limit."
        )
    claimed_ids = {
        str(user_id)
        for row in claim_rows
        for user_id in (row.get("accepted_user_ids") or [])
        if str(user_id) in user_by_id
    }

    result: dict[str, dict[str, Any]] = {}
    for user_id, user in user_by_id.items():
        canonical = canonical_by_user.get(user_id)
        legacy_member = user.get("oneday_cohort_member") is True
        if canonical is not None:
            # Any canonical row establishes affiliation and overrides both
            # stale claims and the denormalized legacy flag.
            membership_status = (
                "active" if canonical.get("status") == "active" else "inactive"
            )
            role = staff_role = None
            if membership_status == "active":
                role, staff_role = normalize_oneday_roles(
                    canonical.get("role"), canonical.get("staff_role")
                )
        elif user_id in claimed_ids or legacy_member:
            membership_status = "active"
            if legacy_member:
                role, staff_role = normalize_oneday_roles(
                    user.get("oneday_role"), user.get("oneday_staff_role")
                )
            else:
                role, staff_role = "student", None
        else:
            membership_status = None
            role = staff_role = None

        result[user_id] = {
            "customer_program": (
                "oneday" if membership_status is not None else "upsprint"
            ),
            "oneday_membership_status": membership_status,
            # Preserve the existing active-OneDay cohort semantics across the
            # canonical ledger, accepted claims, and valid legacy flags. A
            # canonical inactive row has already forced this status inactive.
            "is_oneday_member": membership_status == "active",
            "oneday_role": role,
            "oneday_staff_role": staff_role,
        }
    return result
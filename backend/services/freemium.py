"""Shared server-side Free/Pro entitlement checks."""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException

from db import db as shared_db
from services.group_spaces import grants_complimentary_pro


PRO_TIERS = {"pro", "student", "team", "brokerage", "coaching"}
MAX_AUTHORITATIVE_ONEDAY_CLAIM_ROWS = 250_000


class AuthoritativeOneDayResolutionLimitExceeded(RuntimeError):
    """Fail closed if a bounded aggregate read cannot resolve all claims."""


MASTER_ACCOUNT_EMAIL = os.environ.get(
    "MASTER_ACCOUNT_EMAIL", "peter@1691inc.com"
).strip().lower()


def _as_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


async def _active_team_seat(user: dict, database: Any, now: datetime) -> bool:
    team_id = user.get("team_id")
    user_id = user.get("user_id")
    if not team_id or not user_id:
        return False
    team = await database.teams.find_one(
        {"team_id": team_id},
        {
            "_id": 0,
            "member_user_ids": 1,
            "owner_user_id": 1,
            "owner_id": 1,
            "status": 1,
            "stripe_subscription_status": 1,
            "trial_expires_at": 1,
        },
    )
    if not team:
        return False
    team_status = str(team.get("status") or "").lower()
    billing_status = str(team.get("stripe_subscription_status") or "").lower()
    if team_status not in {"active", "trialing"}:
        return False
    if billing_status and billing_status not in {"active", "trialing"}:
        return False
    if "trialing" in {team_status, billing_status}:
        trial_end = _as_datetime(team.get("trial_expires_at"))
        if not trial_end or trial_end <= now:
            return False
    members = team.get("member_user_ids") or []
    return user_id in members or user_id in {
        team.get("owner_user_id"),
        team.get("owner_id"),
    }


async def _active_oneday_access(user: dict, database: Any) -> bool:
    user_id = user.get("user_id")
    if not user_id:
        return False
    if str(user.get("email") or "").strip().lower() == MASTER_ACCOUNT_EMAIL:
        return True

    canonical = await database.oneday_memberships.find_one(
        {"user_id": user_id}, {"_id": 0, "status": 1, "source": 1, "role": 1, "staff_role": 1}
    )
    if canonical:
        # A canonical inactive record overrides stale user flags and monthly codes.
        if canonical.get("status") != "active":
            return False
        # OneDay remains complimentary, including code-free member enrollment.
        return True

    # Monthly-code claims are the durable authorization ledger when a canonical
    # membership row has not yet been materialized.
    claims = await database.oneday_invites.find(
        {"kind": "monthly_code", "accepted_user_ids": user_id},
        {"_id": 0, "access_rank": 1, "role": 1},
    ).to_list(length=1)
    if claims:
        return True
    # The legacy flag is written only by invite/code/partner/promo grants;
    # open access (services/oneday_open_access.py) never sets it.
    return user.get("oneday_cohort_member") is True


async def has_authoritative_oneday_access(user: dict, database=None) -> bool:
    """Check OneDay access from its durable membership/code-claim ledger only.

    Unlike the compatibility entitlement path above, this deliberately does not
    accept the denormalized ``oneday_cohort_member`` user flag. Billing display
    must not turn that projection alone into a new access grant.
    """
    user_id = user.get("user_id") if user else None
    if not user_id:
        return False
    database = database if database is not None else shared_db

    canonical = await database.oneday_memberships.find_one(
        {"user_id": user_id}, {"_id": 0, "status": 1, "source": 1, "role": 1, "staff_role": 1}
    )
    if canonical:
        # An inactive canonical row overrides old monthly-code claims.
        if canonical.get("status") != "active":
            return False
        return True

    claims = await database.oneday_invites.find(
        {"kind": "monthly_code", "accepted_user_ids": user_id},
        {"_id": 0, "access_rank": 1, "role": 1},
    ).to_list(length=1)
    return bool(claims)


async def authoritative_oneday_user_ids(user_ids, database=None) -> set[str]:
    """Resolve OneDay access for many users using the same authoritative ledgers.

    A canonical inactive membership overrides any accepted monthly-code claim,
    matching ``has_authoritative_oneday_access`` while avoiding one query per
    account in aggregate reports.
    """
    database = database if database is not None else shared_db
    requested = {str(user_id) for user_id in user_ids if user_id}
    if not requested:
        return set()

    canonical_rows = await database.oneday_memberships.find(
        {"user_id": {"$in": list(requested)}},
        {"_id": 0, "user_id": 1, "status": 1, "source": 1, "role": 1, "staff_role": 1},
    ).to_list(length=len(requested) + 1)
    if len(canonical_rows) > len(requested):
        raise AuthoritativeOneDayResolutionLimitExceeded(
            "OneDay membership data exceeded the safe access-resolution limit."
        )
    canonical_status = {
        row["user_id"]: row.get("status")
        for row in canonical_rows
        if row.get("user_id")
    }
    claims = await database.oneday_invites.find(
        {
            "kind": "monthly_code",
            "accepted_user_ids": {"$in": list(requested)},
        },
        {"_id": 0, "accepted_user_ids": 1},
    ).to_list(length=MAX_AUTHORITATIVE_ONEDAY_CLAIM_ROWS + 1)
    if len(claims) > MAX_AUTHORITATIVE_ONEDAY_CLAIM_ROWS:
        raise AuthoritativeOneDayResolutionLimitExceeded(
            "OneDay claim data exceeded the safe access-resolution limit."
        )
    claimed_ids = {
        user_id
        for claim in claims
        for user_id in (claim.get("accepted_user_ids") or [])
        if user_id in requested
    }
    return {
        user_id
        for user_id in requested
        if (
            canonical_status.get(user_id) == "active"
            if user_id in canonical_status
            else user_id in claimed_ids
        )
    }


async def _active_partner_complimentary_access(user: dict, database: Any) -> bool:
    user_id = user.get("user_id")
    if not user_id:
        return False
    memberships = await database.partner_memberships.find(
        {"user_id": user_id, "status": "active"},
        {"_id": 0, "organization_id": 1, "source": 1, "role": 1, "status": 1},
    ).to_list(length=100)
    for membership in memberships:
        if membership.get("organization_id") == "partner_org_fulton_grace":
            from services.fulton_grace_access import allowed_user
            if not await allowed_user(database, user):
                continue
        organization = await database.partner_organizations.find_one(
            {
                "organization_id": membership.get("organization_id"),
                "status": "active",
            },
            {"_id": 0, "organization_id": 1, "slug": 1, "status": 1, "complimentary_pro": 1},
        )
        if grants_complimentary_pro(organization, membership):
            return True
    return False


async def has_pro_access(user: dict, database=None) -> bool:
    """Return whether a user currently has Pro features.

    The shared database is used by default. ``database`` is injectable for tests
    and isolated callers. A current Stripe-backed cancellation period only counts
    when the subscription id and Stripe-sourced cancellation date are present.
    """
    if not user:
        return False
    database = database if database is not None else shared_db
    now = datetime.now(timezone.utc)
    tier = str(user.get("subscription_tier") or "free").lower()
    status = str(user.get("subscription_status") or "active").lower()

    # These explicit markers are written by administrative access workflows.
    # A normal member selecting a coach is not one of them.
    if user.get("is_permanent_pro"):
        return True
    if user.get("is_permanent_member") and tier == "pro":
        return True
    if user.get("is_permanent_member") and tier == "coaching":
        if user.get("coaching_entitlement") != "complimentary":
            return True
        # The admin coaching workflow marks complimentary clients explicitly.
        # Require that authoritative client record, not merely coach_id.
        if user.get("coaching_client_active") is True or user.get("coaching_status") == "active":
            return True
    if (
        tier == "coaching"
        and user.get("coaching_entitlement") == "complimentary"
        and user.get("coaching_assignment_source") == "coach_admin"
        and user.get("coaching_client_active") is True
        and user.get("coaching_status") == "active"
    ):
        # Coach-admin assignments are an explicit invitation/grant source; a
        # self-selected coach never writes these server-controlled fields.
        return True

    # Trialing/checkout-pending subscriptions must have a future, recorded trial
    # boundary. Stripe's verified subscription webhook writes its trial_end to
    # trial_expires_at; missing or malformed dates fail closed.
    if status in {"trialing", "needs_checkout"} and not user.get("team_id"):
        if tier in PRO_TIERS | {"trial"}:
            trial_end = _as_datetime(user.get("trial_expires_at"))
            if trial_end and trial_end > now:
                return True

    # Coaching is special: a self-selected coach id (and legacy tier=coaching
    # values from that flow) are not proof of paid coaching. Paid coaching must
    # have an active Stripe subscription; admin-granted permanent coaching is
    # handled by the explicit permanent marker above.
    if tier == "coaching" and status == "active" and user.get("stripe_subscription_id"):
        return True
    if (
        tier in PRO_TIERS - {"coaching"}
        and status == "active"
        and not (tier == "team" and user.get("team_id"))
    ):
        return True

    # Stripe may report a canceled subscription while its already-paid period
    # remains valid. Honor only the cancellation boundary saved from Stripe's
    # authenticated cancellation response.
    if (
        tier in PRO_TIERS
        and status in {"canceled", "cancelled"}
        and user.get("stripe_subscription_id")
        and user.get("subscription_cancel_at_period_end") is True
    ):
        paid_through = _as_datetime(user.get("subscription_cancel_at"))
        if paid_through and paid_through > now:
            return True

    if await _active_team_seat(user, database, now):
        return True
    if await _active_oneday_access(user, database):
        return True
    if await _active_partner_complimentary_access(user, database):
        return True
    return False


async def ensure_pro_access(user: dict, database=None) -> None:
    """Raise the stable member-facing 402 response when Pro is not available."""
    if await has_pro_access(user, database):
        return
    raise HTTPException(
        status_code=402,
        detail={
            "code": "pro_required",
            "message": "Choose a subscription to continue using UpSprint after your trial.",
        },
    )
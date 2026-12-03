"""Privacy-safe, source-of-truth Free-to-Pro cohort analytics."""
from __future__ import annotations

import hashlib
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

from services.freemium import MASTER_ACCOUNT_EMAIL, authoritative_oneday_user_ids
from services.group_spaces import grants_complimentary_pro
from services.revenue_classification import (
    classify_access_cohort,
    classify_revenue_user,
)

logger = logging.getLogger(__name__)

FEATURE_KEYS = (
    "progress",
    "rooms",
    "coach",
    "integrations",
    "planning",
    "projects",
    "people",
    "commitments",
    "other",
)
SURFACES = (
    "feature_gate",
    "commitment_allowance",
    "commitment_limit",
    "billing",
)
REGISTRATION_SOURCES = (
    "google_ads",
    "organic",
    "content_site",
    "email_broadcast",
    "referral",
    "direct",
)
ADMIN_EMAILS = frozenset(
    {
        email.strip().lower()
        for email in os.environ.get(
            "ADMIN_EMAILS", "peter@1691inc.com"
        ).split(",")
        if email.strip()
    }
    | {MASTER_ACCOUNT_EMAIL.lower()}
)

# All reads are restricted to the requested signup window/cohort and capped so
# an unexpectedly large or malformed collection cannot trigger an unlimited
# application-side scan.
MAX_COHORT_USERS = 50_001
MAX_MILESTONE_ROWS = 250_001
MAX_ACCESS_ROWS = 250_000


class AccessResolutionLimitExceeded(RuntimeError):
    """Fail explicitly when a bounded read cannot resolve access completely."""


def parse_timestamp(value: Any) -> datetime | None:
    """Normalize stored BSON datetimes and ISO strings to aware UTC datetimes."""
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


def _time_clauses(field: str, start: datetime, end: datetime) -> list[dict[str, Any]]:
    """Build conservative ISO-string bounds and exact BSON-date bounds.

    Mongo compares ISO strings lexically rather than as instants. The two-day
    string guard includes legal timezone offsets; returned rows are checked
    against the exact UTC interval in Python before they count.
    """
    string_start = (start - timedelta(days=2)).date().isoformat()
    string_end = (end + timedelta(days=2)).date().isoformat()
    return [
        {field: {"$gte": string_start, "$lt": string_end}},
        {field: {"$gte": start, "$lte": end}},
    ]


def _milestone_time_match(start: datetime, end: datetime, fields: Iterable[str]) -> dict[str, Any]:
    clauses: list[dict[str, Any]] = []
    for field in fields:
        clauses.extend(_time_clauses(field, start, end))
    return {"$or": clauses}


def _as_positive_amount(value: Any) -> bool:
    try:
        return float(value) > 0
    except (TypeError, ValueError):
        return False


def _count_rate(count: int, denominator: int) -> float:
    return round((count / denominator * 100) if denominator else 0, 1)


def _first_valid_timestamp(
    candidates: Iterable[Any],
    signup_at: datetime,
    now: datetime,
) -> datetime | None:
    valid = []
    for candidate in candidates:
        timestamp = parse_timestamp(candidate)
        if timestamp and signup_at <= timestamp <= now:
            valid.append(timestamp)
    return min(valid) if valid else None


async def record_upgrade_intent(
    database: Any,
    user_id: str,
    feature_key: str,
    surface: str,
    now: datetime | None = None,
) -> bool:
    """Record one intent per user/feature/surface/UTC-day; keep first timestamp."""
    now = parse_timestamp(now) if now is not None else None
    now = now or datetime.now(timezone.utc)
    utc_day = now.date().isoformat()
    identity = f"{user_id}\0{feature_key}\0{surface}\0{utc_day}"
    document_id = hashlib.sha256(identity.encode("utf-8")).hexdigest()
    document = {
        "_id": document_id,
        "user_id": user_id,
        "feature_key": feature_key,
        "surface": surface,
        "utc_day": utc_day,
        "created_at": now,
    }
    try:
        result = await database.upgrade_intents.update_one(
            {"_id": document_id},
            {"$setOnInsert": document},
            upsert=True,
        )
        return result.upserted_id is not None
    except Exception as error:
        # A concurrent insert may win after both callers observed no row. The
        # deterministic _id makes that duplicate a successful dedupe; other
        # persistence errors stay best-effort at the API boundary.
        if "duplicate" in str(error).lower():
            return False
        raise


async def _bounded_find(collection: Any, query: dict, projection: dict, limit: int) -> list[dict]:
    return await collection.find(query, projection).to_list(length=limit)


async def _access_exclusions(
    users: list[dict],
    database: Any,
    now: datetime,
    admin_emails: Iterable[str],
    ledger_paid_ids: set[str],
) -> dict[str, str]:
    """Batch-resolve authoritative current complimentary access exclusions."""
    users_by_id = {user["user_id"]: user for user in users if user.get("user_id")}
    user_ids = list(users_by_id)
    if not user_ids:
        return {}

    oneday_ids = await authoritative_oneday_user_ids(user_ids, database)
    team_ids = list({
        user.get("team_id")
        for user in users_by_id.values()
        if user.get("team_id")
    })
    team_rows = []
    if team_ids:
        team_rows = await _bounded_find(
            database.teams,
            {"team_id": {"$in": team_ids}},
            {
                "_id": 0,
                "team_id": 1,
                "member_user_ids": 1,
                "owner_user_id": 1,
                "owner_id": 1,
                "status": 1,
                "stripe_subscription_status": 1,
                "trial_expires_at": 1,
            },
            len(team_ids) + 1,
        )
        if len(team_rows) > len(team_ids):
            raise AccessResolutionLimitExceeded(
                "Too many team records matched this cohort to resolve access safely."
            )
    teams_by_id = {team.get("team_id"): team for team in team_rows}

    memberships = await _bounded_find(
        database.partner_memberships,
        {"user_id": {"$in": user_ids}, "status": "active"},
        {"_id": 0, "user_id": 1, "organization_id": 1, "source": 1, "role": 1, "status": 1},
        MAX_ACCESS_ROWS + 1,
    )
    if len(memberships) > MAX_ACCESS_ROWS:
        raise AccessResolutionLimitExceeded(
            "Partner membership data exceeded the safe access-resolution limit."
        )
    organization_ids = list({
        row.get("organization_id")
        for row in memberships
        if row.get("organization_id")
    })
    complimentary_organizations = {}
    if organization_ids:
        organizations = await _bounded_find(
            database.partner_organizations,
            {
                "organization_id": {"$in": organization_ids},
                "status": "active",
                "$or": [{"complimentary_pro": True}, {"slug": "sober-productivity-group"}],
            },
            {"_id": 0, "organization_id": 1, "slug": 1, "status": 1, "complimentary_pro": 1},
            min(MAX_ACCESS_ROWS, len(organization_ids)) + 1,
        )
        if len(organizations) > min(MAX_ACCESS_ROWS, len(organization_ids)):
            raise AccessResolutionLimitExceeded(
                "Partner organization data exceeded the safe access-resolution limit."
            )
        complimentary_organizations = {
            row["organization_id"]: row
            for row in organizations
            if row.get("organization_id")
        }
    partner_complimentary_ids = {
        row["user_id"]
        for row in memberships
        if row.get("user_id")
        and grants_complimentary_pro(complimentary_organizations.get(row.get("organization_id")), row)
    }

    exclusions: dict[str, str] = {}
    for user_id, user in users_by_id.items():
        if user_id in oneday_ids:
            finance_user = dict(user)
            for evidence_field in (
                "first_stripe_payment_at",
                "stripe_paid_invoice_count",
                "admin_paid_alert_sent",
            ):
                finance_user.pop(evidence_field, None)
            if user_id in ledger_paid_ids:
                finance_user["first_stripe_payment_at"] = "verified-ledger-payment"
            finance = classify_revenue_user(finance_user, frozenset(admin_emails))
            access = classify_access_cohort(finance, is_oneday_member=True)
            if access["is_oneday_free_user"]:
                exclusions[user_id] = "oneday"
                continue

        team = teams_by_id.get(user.get("team_id"))
        if team:
            status = str(team.get("status") or "").lower()
            billing_status = str(team.get("stripe_subscription_status") or "").lower()
            team_access = (
                status in {"active", "trialing"}
                and (
                    not billing_status
                    or billing_status in {"active", "trialing"}
                )
            )
            if team_access and "trialing" in {status, billing_status}:
                trial_end = parse_timestamp(team.get("trial_expires_at"))
                team_access = bool(trial_end and trial_end > now)
            member_ids = team.get("member_user_ids") or []
            is_seat = (
                user_id in member_ids
                or user_id in {team.get("owner_user_id"), team.get("owner_id")}
            )
            if team_access and is_seat:
                exclusions[user_id] = "team"
                continue

        if user_id in partner_complimentary_ids:
            exclusions[user_id] = "complimentary"
            continue

        # These provenance markers are written by server-side coach and
        # permanent-access administration workflows. A Pro/coaching tier or a
        # user-selected coach alone is not proof.
        verified_coaching_grant = (
            user.get("coaching_entitlement") == "complimentary"
            and user.get("coaching_client_active") is True
            and user.get("coaching_status") == "active"
            and (
                user.get("coaching_assignment_source") == "coach_admin"
                or (
                    user.get("coaching_request_id")
                    and user.get("coaching_approved_by")
                )
                or user.get("coaching_client_access_activation_event_id")
            )
        )
        verified_permanent_grant = (
            user.get("is_permanent_pro") is True
            and bool(user.get("permanent_pro_access_activation_event_id"))
        )
        verified_coaching_invitation = (
            user.get("customer_designation") == "coaching_client"
            and user.get("coaching_status") == "active"
            and user.get("is_permanent_member") is True
        )
        if (
            verified_coaching_grant
            or verified_permanent_grant
            or verified_coaching_invitation
        ):
            exclusions[user_id] = "complimentary"
    return exclusions


async def build_free_to_pro_funnel(
    database: Any,
    days: int = 30,
    now: datetime | None = None,
    admin_emails: Iterable[str] | None = None,
) -> dict[str, Any]:
    """Build an immutable Free-at-signup cohort and independently reached stages."""
    now = parse_timestamp(now) if now is not None else None
    now = now or datetime.now(timezone.utc)
    period_start = now - timedelta(days=days)
    start_iso = period_start.isoformat()
    end_iso = now.isoformat()
    admins = frozenset(
        str(email).strip().lower()
        for email in (admin_emails if admin_emails is not None else ADMIN_EMAILS)
        if str(email).strip()
    )

    users = await _bounded_find(
        database.users,
        {"$or": _time_clauses("created_at", period_start, now)},
        {
            "_id": 0,
            "user_id": 1,
            "created_at": 1,
            "signup_access_type": 1,
            "registration_source": 1,
            "email": 1,
            "is_test_account": 1,
            "demo_mode": 1,
            "first_stripe_payment_at": 1,
            "stripe_paid_invoice_count": 1,
            "admin_paid_alert_sent": 1,
            "stripe_customer_id": 1,
            "team_id": 1,
            "customer_designation": 1,
            "is_permanent_member": 1,
            "coaching_entitlement": 1,
            "coaching_assignment_source": 1,
            "coaching_client_active": 1,
            "coaching_status": 1,
            "coaching_request_id": 1,
            "coaching_approved_by": 1,
            "coaching_client_access_activation_event_id": 1,
            "is_permanent_pro": 1,
            "permanent_pro_access_activation_event_id": 1,
        },
        MAX_COHORT_USERS,
    )
    truncated = len(users) == MAX_COHORT_USERS

    signups: dict[str, dict[str, Any]] = {}
    for user in users:
        user_id = user.get("user_id")
        created = parse_timestamp(user.get("created_at"))
        if (
            not user_id
            or not created
            or created < period_start
            or created > now
            or user_id in signups
        ):
            continue
        signups[user_id] = {**user, "_signup_at": created}

    all_ids = list(signups)
    customer_ids = list({
        user.get("stripe_customer_id")
        for user in signups.values()
        if user.get("stripe_customer_id")
    })

    excluded = {
        "oneday": 0,
        "complimentary": 0,
        "team": 0,
        "founder": 0,
        "test": 0,
        "other_signup_plan": 0,
    }
    unknown_signup_plan = 0
    free_candidates = {
        user_id: user
        for user_id, user in signups.items()
        if user.get("signup_access_type") == "free"
    }
    if all_ids:
        for user in signups.values():
            access_type = user.get("signup_access_type")
            email = str(user.get("email") or "").strip().lower()
            finance = classify_revenue_user(user, admins)
            if finance["revenue_segment"] == "test":
                excluded["test"] += 1
                free_candidates.pop(user["user_id"], None)
            elif email in admins or finance["revenue_segment"] == "founder_paid":
                excluded["founder"] += 1
                free_candidates.pop(user["user_id"], None)
            elif access_type is None:
                unknown_signup_plan += 1
            elif access_type != "free":
                excluded["other_signup_plan"] += 1

    paid_rows: list[dict[str, Any]] = []
    candidate_ids = list(free_candidates)
    candidate_customer_ids = list({
        user.get("stripe_customer_id")
        for user in free_candidates.values()
        if user.get("stripe_customer_id")
    })
    if candidate_ids and (candidate_customer_ids or candidate_ids):
        invoice_query: dict[str, Any] = {
            "amount_paid": {"$gt": 0},
            "$and": [
                {
                    "$or": [
                        {"user_id": {"$in": candidate_ids}},
                        {"stripe_customer_id": {"$in": candidate_customer_ids}},
                    ]
                },
                _milestone_time_match(period_start, now, ("paid_at",)),
            ],
        }
        paid_rows = await _bounded_find(
            database.stripe_revenue_events,
            invoice_query,
            {
                "_id": 1,
                "invoice_id": 1,
                "user_id": 1,
                "stripe_customer_id": 1,
                "amount_paid": 1,
                "paid_at": 1,
            },
            MAX_MILESTONE_ROWS,
        )
        truncated = truncated or len(paid_rows) == MAX_MILESTONE_ROWS

    user_by_customer = {
        user.get("stripe_customer_id"): user_id
        for user_id, user in free_candidates.items()
        if user.get("stripe_customer_id")
    }
    paid_timestamps: dict[str, list[Any]] = {}
    seen_invoices: set[tuple[str, str]] = set()
    for invoice in paid_rows:
        if not _as_positive_amount(invoice.get("amount_paid")):
            continue
        user_id = invoice.get("user_id")
        if user_id not in free_candidates:
            user_id = user_by_customer.get(invoice.get("stripe_customer_id"))
        user = free_candidates.get(user_id)
        if not user:
            continue
        invoice_id = invoice.get("invoice_id") or invoice.get("_id")
        if invoice_id is not None:
            dedupe_key = (user_id, str(invoice_id))
            if dedupe_key in seen_invoices:
                continue
            seen_invoices.add(dedupe_key)
        timestamp = parse_timestamp(invoice.get("paid_at"))
        if timestamp and user["_signup_at"] <= timestamp <= now:
            paid_timestamps.setdefault(user_id, []).append(timestamp)

    access_exclusions = await _access_exclusions(
        list(free_candidates.values()),
        database,
        now,
        admins,
        set(paid_timestamps),
    )
    eligible: dict[str, dict[str, Any]] = {}
    paid_members: set[str] = set()
    for user_id, user in free_candidates.items():
        first_payment = _first_valid_timestamp(
            paid_timestamps.get(user_id, []), user["_signup_at"], now
        )
        finance_user = dict(user)
        if first_payment:
            finance_user["first_stripe_payment_at"] = first_payment.isoformat()
            finance_user["stripe_paid_invoice_count"] = max(
                int(finance_user.get("stripe_paid_invoice_count") or 0), 1
            )
        finance = classify_revenue_user(finance_user, admins)
        if finance["revenue_segment"] == "test":
            excluded["test"] += 1
            continue
        if str(user.get("email") or "").strip().lower() in admins or finance["revenue_segment"] == "founder_paid":
            excluded["founder"] += 1
            continue
        if first_payment and finance["is_external_paying_customer"]:
            paid_members.add(user_id)
        else:
            access_exclusion = access_exclusions.get(user_id)
            if access_exclusion:
                excluded[access_exclusion] += 1
                continue
        eligible[user_id] = user

    cohort_ids = list(eligible)
    first_sprint_at: dict[str, datetime] = {}
    if cohort_ids:
        sprint_query = {
            "user_id": {"$in": cohort_ids},
            "completed": True,
            "$or": _milestone_time_match(
                period_start, now, ("created_at", "date", "completed_at")
            )["$or"],
        }
        sprint_rows = await _bounded_find(
            database.sprint_logs,
            sprint_query,
            {
                "_id": 0,
                "user_id": 1,
                "completed": 1,
                "created_at": 1,
                "date": 1,
                "completed_at": 1,
            },
            MAX_MILESTONE_ROWS,
        )
        truncated = truncated or len(sprint_rows) == MAX_MILESTONE_ROWS
        for row in sprint_rows:
            user_id = row.get("user_id")
            user = eligible.get(user_id)
            if not user or row.get("completed") is not True:
                continue
            timestamp = _first_valid_timestamp(
                (
                    row.get("completed_at"),
                    row.get("created_at"),
                    row.get("date"),
                ),
                user["_signup_at"],
                now,
            )
            if timestamp and (
                user_id not in first_sprint_at or timestamp < first_sprint_at[user_id]
            ):
                first_sprint_at[user_id] = timestamp

    intent_at: dict[str, datetime] = {}
    intent_features: dict[str, set[str]] = {}
    if cohort_ids:
        intent_rows = await _bounded_find(
            database.upgrade_intents,
            {
                "user_id": {"$in": cohort_ids},
                "$or": _milestone_time_match(
                    period_start, now, ("created_at",)
                )["$or"],
            },
            {
                "_id": 0,
                "user_id": 1,
                "feature_key": 1,
                "created_at": 1,
            },
            MAX_MILESTONE_ROWS,
        )
        truncated = truncated or len(intent_rows) == MAX_MILESTONE_ROWS
        for row in intent_rows:
            user_id = row.get("user_id")
            user = eligible.get(user_id)
            feature_key = row.get("feature_key")
            timestamp = parse_timestamp(row.get("created_at"))
            if (
                not user
                or feature_key not in FEATURE_KEYS
                or not timestamp
                or timestamp < user["_signup_at"]
                or timestamp > now
            ):
                continue
            if user_id not in intent_at or timestamp < intent_at[user_id]:
                intent_at[user_id] = timestamp
            intent_features.setdefault(user_id, set()).add(feature_key)

    signups_count = len(eligible)
    sprint_users = set(first_sprint_at)
    intent_users = set(intent_at)
    stages = [
        {
            "key": "signed_up",
            "label": "Free signups",
            "count": signups_count,
            "rate": _count_rate(signups_count, signups_count),
        },
        {
            "key": "first_completed_sprint",
            "label": "Completed first Sprint",
            "count": len(sprint_users),
            "rate": _count_rate(len(sprint_users), signups_count),
        },
        {
            "key": "upgrade_intent",
            "label": "Upgrade intent",
            "count": len(intent_users),
            "rate": _count_rate(len(intent_users), signups_count),
        },
        {
            "key": "first_positive_invoice",
            "label": "First positive invoice",
            "count": len(paid_members),
            "rate": _count_rate(len(paid_members), signups_count),
        },
    ]

    source_members: dict[str, set[str]] = {
        source: set() for source in (*REGISTRATION_SOURCES, "unknown")
    }
    for user_id, user in eligible.items():
        source = user.get("registration_source")
        if source not in REGISTRATION_SOURCES:
            source = "unknown"
        source_members[source].add(user_id)
    sources = []
    for source, members in source_members.items():
        sources.append({
            "source": source,
            "signups": len(members),
            "first_sprint": len(members & sprint_users),
            "upgrade_intent": len(members & intent_users),
            "paid": len(members & paid_members),
        })

    feature_members: dict[str, set[str]] = {key: set() for key in FEATURE_KEYS}
    for user_id, features in intent_features.items():
        for feature_key in features:
            feature_members[feature_key].add(user_id)
    upgrade_features = [
        {
            "feature_key": feature_key,
            "members": len(members),
            "paid_members": len(members & paid_members),
        }
        for feature_key, members in feature_members.items()
    ]

    notes = [
        "Free-at-signup is based only on immutable signup_access_type recorded at account creation; older accounts without it are reported as unknown.",
        "Sprint activation uses persisted sprint_logs rows with completed=true; browser events and user counters are not counted.",
        "Upgrade intent and first positive invoice are independent milestones within the signup cohort, not a required sequence.",
        "Paid conversion requires a positive Stripe revenue-ledger invoice after signup; founder-funded invoices are excluded.",
    ]
    if truncated:
        notes.append("A scoped data read reached its safety limit; counts may be incomplete.")

    return {
        "days": days,
        "period_start": start_iso,
        "period_end": end_iso,
        "cohort": {
            "definition": (
                "Accounts created during the requested period with immutable "
                "signup_access_type=free, excluding current authoritative "
                "complimentary/team access and founder/test accounts."
            ),
            "free_signups": signups_count,
            "unknown_signup_plan": unknown_signup_plan,
            "excluded": excluded,
        },
        "stages": stages,
        "sources": sources,
        "upgrade_features": upgrade_features,
        "notes": notes,
    }
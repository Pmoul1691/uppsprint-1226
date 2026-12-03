"""Read-only aggregate summaries for the two customer programs."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable

from services.admin_customer_programs import (
    MAX_ADMIN_PROGRAM_USERS,
    AdminCustomerProgramResolutionLimitExceeded,
    resolve_admin_customer_programs,
)
from services.free_to_pro_funnel import ADMIN_EMAILS
from services.revenue_classification import classify_revenue_user


MAX_SUMMARY_SPRINT_ROWS = 250_000
MAX_SUMMARY_LEDGER_ROWS = 250_000


class AdminCustomerProgramSummaryLimitExceeded(RuntimeError):
    """Raised when a bounded summary read cannot represent the full population."""


def parse_summary_timestamp(value: Any) -> datetime | None:
    """Parse BSON datetimes and ISO timestamps as exact aware UTC instants."""
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value.strip():
        text = value.strip()
        # A date-only value is deliberately handled as a calendar-day bucket,
        # not converted to a fabricated midnight timestamp.
        if len(text) == 10:
            return None
        try:
            parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _date_only(value: Any) -> date | None:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, str) and len(value.strip()) == 10:
        try:
            return date.fromisoformat(value.strip())
        except ValueError:
            return None
    return None


def _within_period(value: Any, start: datetime, end: datetime) -> bool:
    timestamp = parse_summary_timestamp(value)
    if timestamp is not None:
        return start <= timestamp <= end

    day = _date_only(value)
    if day is None:
        return False
    # A date-only record identifies a UTC calendar day, not a precise instant.
    # Count it when that day overlaps the rolling period, without inventing a
    # timestamp for it.
    day_start = datetime.combine(day, time.min, tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)
    return day_start <= end and day_end > start


def _sprint_is_within_period(row: dict[str, Any], start: datetime, end: datetime) -> bool:
    """Use the first authoritative available completion timestamp only."""
    for field in ("completed_at", "created_at", "ended_at", "date", "started_at"):
        value = row.get(field)
        if parse_summary_timestamp(value) is not None or _date_only(value) is not None:
            return _within_period(value, start, end)
    return False


def _time_query_clauses(field: str, start: datetime, end: datetime) -> list[dict[str, Any]]:
    """Build broad Mongo bounds; exact UTC checks are applied to returned rows."""
    string_start = (start - timedelta(days=2)).date().isoformat()
    string_end = (end + timedelta(days=2)).date().isoformat()
    return [
        {field: {"$gte": string_start, "$lt": string_end}},
        {
            field: {
                "$gte": start - timedelta(days=2),
                "$lte": end + timedelta(days=2),
            }
        },
    ]


def _positive_amount(value: Any) -> bool:
    try:
        return float(value) > 0
    except (TypeError, ValueError, OverflowError):
        return False


def _admin_email_set(admin_emails: Iterable[str] | None) -> frozenset[str]:
    return frozenset(
        str(email).strip().lower()
        for email in (admin_emails if admin_emails is not None else ADMIN_EMAILS)
        if str(email).strip()
    )


async def _bounded_find(collection: Any, query: dict, projection: dict, limit: int) -> list[dict]:
    return await collection.find(query, projection).to_list(length=limit)


async def _paid_user_ids(
    database: Any,
    users_by_id: dict[str, dict[str, Any]],
) -> set[str]:
    """Resolve positive ledger observations only through unambiguous identities."""
    customer_owners: dict[str, set[str]] = {}
    subscription_owners: dict[str, set[str]] = {}
    for user_id, user in users_by_id.items():
        customer_id = user.get("stripe_customer_id")
        subscription_id = user.get("stripe_subscription_id")
        if customer_id:
            customer_owners.setdefault(str(customer_id), set()).add(user_id)
        if subscription_id:
            subscription_owners.setdefault(str(subscription_id), set()).add(user_id)

    customer_ids = list(customer_owners)
    subscription_ids = list(subscription_owners)
    user_ids = list(users_by_id)
    if not user_ids:
        return set()

    ledger_query: dict[str, Any] = {
        "amount_paid": {"$gt": 0},
        "$or": [{"user_id": {"$in": user_ids}}],
    }
    if customer_ids:
        ledger_query["$or"].append(
            {"stripe_customer_id": {"$in": customer_ids}}
        )
    if subscription_ids:
        ledger_query["$or"].append(
            {"stripe_subscription_id": {"$in": subscription_ids}}
        )

    ledger_rows = await _bounded_find(
        database.stripe_revenue_events,
        ledger_query,
        {
            "_id": 1,
            "invoice_id": 1,
            "user_id": 1,
            "stripe_customer_id": 1,
            "stripe_subscription_id": 1,
            "amount_paid": 1,
        },
        MAX_SUMMARY_LEDGER_ROWS + 1,
    )
    if len(ledger_rows) > MAX_SUMMARY_LEDGER_ROWS:
        raise AdminCustomerProgramSummaryLimitExceeded(
            "Stripe invoice ledger exceeded the safe customer-program summary limit."
        )

    owners_by_invoice: dict[str, set[str]] = {}
    ambiguous_invoices: set[str] = set()
    for row in ledger_rows:
        if not _positive_amount(row.get("amount_paid")):
            continue
        invoice_id = row.get("invoice_id") or row.get("_id")
        if invoice_id is None:
            # Without a stable invoice identity this is an observation, not
            # proof of a distinct positive invoice.
            continue
        invoice_key = str(invoice_id)

        owners: set[str] = set()
        direct_user_id = row.get("user_id")
        if direct_user_id is not None and str(direct_user_id) in users_by_id:
            owners.add(str(direct_user_id))
        customer_id = row.get("stripe_customer_id")
        if customer_id:
            owners.update(customer_owners.get(str(customer_id), set()))
        subscription_id = row.get("stripe_subscription_id")
        if subscription_id:
            owners.update(subscription_owners.get(str(subscription_id), set()))

        # Aggregate every observation of an invoice before assigning it. A
        # single ambiguous row poisons the invoice even if another row links
        # it cleanly, and distinct rows cannot assign the same invoice twice.
        owners_by_invoice.setdefault(invoice_key, set()).update(owners)
        if len(owners) > 1:
            ambiguous_invoices.add(invoice_key)

    paid_ids: set[str] = set()
    for invoice_id, owners in owners_by_invoice.items():
        if invoice_id in ambiguous_invoices or len(owners) != 1:
            continue
        paid_ids.update(owners)
    return paid_ids


async def build_admin_customer_program_summary(
    database: Any,
    *,
    now: datetime | None = None,
    admin_emails: Iterable[str] | None = None,
) -> dict[str, Any]:
    """Build privacy-safe rolling seven-day program aggregates from stored data."""
    end = now or datetime.now(timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    end = end.astimezone(timezone.utc)
    start = end - timedelta(days=7)
    admins = _admin_email_set(admin_emails)

    users = await _bounded_find(
        database.users,
        {},
        {
            "_id": 0,
            "user_id": 1,
            "email": 1,
            "is_admin": 1,
            "is_test_account": 1,
            "demo_mode": 1,
            "created_at": 1,
            "first_stripe_payment_at": 1,
            "stripe_paid_invoice_count": 1,
            "admin_paid_alert_sent": 1,
            "stripe_customer_id": 1,
            "stripe_subscription_id": 1,
            "oneday_cohort_member": 1,
            "oneday_role": 1,
            "oneday_staff_role": 1,
        },
        MAX_ADMIN_PROGRAM_USERS + 1,
    )
    if len(users) > MAX_ADMIN_PROGRAM_USERS:
        raise AdminCustomerProgramSummaryLimitExceeded(
            "Admin user population exceeded the safe customer-program summary limit."
        )

    users_by_id: dict[str, dict[str, Any]] = {}
    for user in users:
        user_id = user.get("user_id")
        if not user_id:
            raise AdminCustomerProgramSummaryLimitExceeded(
                "A user record is missing its stable user ID; customer-program totals cannot be resolved safely."
            )
        normalized_id = str(user_id)
        if normalized_id in users_by_id:
            raise AdminCustomerProgramSummaryLimitExceeded(
                "Duplicate user IDs prevent safe customer-program summary attribution."
            )
        users_by_id[normalized_id] = user

    try:
        programs_by_user = await resolve_admin_customer_programs(users, database)
    except AdminCustomerProgramResolutionLimitExceeded as exc:
        raise AdminCustomerProgramSummaryLimitExceeded(str(exc)) from exc

    paid_ids = await _paid_user_ids(database, users_by_id)
    included_by_id: dict[str, dict[str, Any]] = {}
    excluded = {"founder": 0, "test": 0}
    for user_id, user in users_by_id.items():
        finance = classify_revenue_user(user, admins)
        if finance["revenue_segment"] == "test":
            excluded["test"] += 1
            continue
        email = str(user.get("email") or "").strip().lower()
        if (
            email in admins
            or user.get("is_admin") is True
            or finance["is_internal_payer"]
        ):
            excluded["founder"] += 1
            continue
        included_by_id[user_id] = user

    summaries: dict[str, dict[str, Any]] = {
        "oneday": {
            "customer_program": "oneday",
            "members": 0,
            "new_members": 0,
            "sprints_completed": 0,
            "members_with_completed_sprint": 0,
            "paid_members": 0,
            "active_memberships": 0,
            "inactive_memberships": 0,
        },
        "upsprint": {
            "customer_program": "upsprint",
            "members": 0,
            "new_members": 0,
            "sprints_completed": 0,
            "members_with_completed_sprint": 0,
            "paid_members": 0,
            "active_memberships": None,
            "inactive_memberships": None,
        },
    }
    for user_id, user in included_by_id.items():
        program = programs_by_user[user_id]["customer_program"]
        summary = summaries[program]
        summary["members"] += 1
        if _within_period(user.get("created_at"), start, end):
            summary["new_members"] += 1

        finance = classify_revenue_user(user, admins)
        if user_id in paid_ids or finance["is_stripe_paid"]:
            summary["paid_members"] += 1
        if program == "oneday":
            if programs_by_user[user_id]["oneday_membership_status"] == "active":
                summary["active_memberships"] += 1
            else:
                summary["inactive_memberships"] += 1

    sprint_query = {
        "user_id": {"$in": list(included_by_id)},
        "completed": True,
        "$or": [
            *_time_query_clauses("completed_at", start, end),
            *_time_query_clauses("created_at", start, end),
            *_time_query_clauses("ended_at", start, end),
            *_time_query_clauses("date", start, end),
            *_time_query_clauses("started_at", start, end),
        ],
    }
    sprint_rows = await _bounded_find(
        database.sprint_logs,
        sprint_query,
        {
            "_id": 1,
            "user_id": 1,
            "completed": 1,
            "completed_at": 1,
            "created_at": 1,
            "ended_at": 1,
            "date": 1,
            "started_at": 1,
        },
        MAX_SUMMARY_SPRINT_ROWS + 1,
    )
    if len(sprint_rows) > MAX_SUMMARY_SPRINT_ROWS:
        raise AdminCustomerProgramSummaryLimitExceeded(
            "Completed Sprint data exceeded the safe customer-program summary limit."
        )

    sprint_members: dict[str, set[str]] = {"oneday": set(), "upsprint": set()}
    for row in sprint_rows:
        if row.get("completed") is not True:
            continue
        user_id = str(row.get("user_id") or "")
        user = included_by_id.get(user_id)
        if not user:
            continue
        if not _sprint_is_within_period(row, start, end):
            continue
        program = programs_by_user[user_id]["customer_program"]
        summaries[program]["sprints_completed"] += 1
        sprint_members[program].add(user_id)

    for program in ("oneday", "upsprint"):
        summaries[program]["members_with_completed_sprint"] = len(
            sprint_members[program]
        )

    notes = [
        "Members and paid members are all-time; new members and completed Sprints use the rolling last 7 × 24 hours in UTC.",
        "Sprint counts use persisted sprint_logs rows with completed=true; completed_at and created_at are preferred, with ended_at, date, and started_at used only as available fallbacks.",
        "Date-only created_at/date values are treated as UTC calendar-day buckets and are not assigned fabricated timestamps.",
        "Paid members require positive Stripe invoice-ledger evidence or the trusted legacy positive-invoice fields used by finance classification; access tiers, trials, complimentary access, and browser checkouts do not count.",
        "OneDay membership status follows canonical membership, accepted claim, and legacy-flag resolution; UpSprint membership-status totals are intentionally null.",
        "The members_with_completed_sprint value is the distinct member count represented by the completed Sprint metric.",
    ]
    return {
        "period_start": start.isoformat().replace("+00:00", "Z"),
        "period_end": end.isoformat().replace("+00:00", "Z"),
        "days": 7,
        "programs": [summaries["oneday"], summaries["upsprint"]],
        "excluded": excluded,
        "notes": notes,
    }
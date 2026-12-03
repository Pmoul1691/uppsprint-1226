"""Finance-safe normalization and idempotent persistence for Stripe invoices.

This ledger is observational only: recording an invoice does not alter billing
or access state. ``payment_at`` is sourced only from Stripe's paid timestamp or
the verified webhook event timestamp; ``recorded_at`` is kept separately.
"""

from datetime import datetime, timezone
from typing import Any, Mapping
from services.stripe_payloads import invoice_subscription_id


def _as_mapping(value: Any) -> Mapping[str, Any]:
    if isinstance(value, Mapping):
        return value
    to_dict = getattr(value, "to_dict", None)
    if callable(to_dict):
        converted = to_dict()
        if isinstance(converted, Mapping):
            return converted
    return {}


def _get(value: Any, key: str) -> Any:
    return _as_mapping(value).get(key)


def _stripe_id(value: Any) -> str | None:
    if isinstance(value, str):
        return value or None
    identifier = _get(value, "id")
    return str(identifier) if identifier else None


def _provider_timestamp(value: Any) -> str | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        if isinstance(value, datetime):
            timestamp = value
            if timestamp.tzinfo is None:
                timestamp = timestamp.replace(tzinfo=timezone.utc)
            return timestamp.astimezone(timezone.utc).isoformat()
        return datetime.fromtimestamp(float(value), tz=timezone.utc).isoformat()
    except (OverflowError, OSError, TypeError, ValueError):
        return None


def build_invoice_analytics_record(
    invoice: Any,
    *,
    event_created: Any = None,
    recorded_at: str | None = None,
) -> dict[str, Any] | None:
    """Normalize a positive paid-invoice event without inventing payment time."""
    invoice = _as_mapping(invoice)
    invoice_id = invoice.get("id")
    try:
        amount_paid = int(invoice.get("amount_paid") or 0)
    except (TypeError, ValueError, OverflowError):
        return None
    if not invoice_id or amount_paid <= 0:
        return None

    status_transitions = _as_mapping(invoice.get("status_transitions"))
    payment_at = _provider_timestamp(status_transitions.get("paid_at"))
    payment_at_source = "invoice.status_transitions.paid_at" if payment_at else None
    if payment_at is None:
        payment_at = _provider_timestamp(event_created)
        if payment_at:
            payment_at_source = "stripe_event.created"

    currency = invoice.get("currency")
    receipt_timestamp = recorded_at or datetime.now(timezone.utc).isoformat()
    return {
        "_id": str(invoice_id),
        "invoice_id": str(invoice_id),
        "stripe_customer_id": _stripe_id(invoice.get("customer")),
        "stripe_subscription_id": invoice_subscription_id(invoice),
        "amount_paid": amount_paid,
        "currency": str(currency).lower() if currency else None,
        "billing_reason": invoice.get("billing_reason"),
        # paid_at remains for compatibility with the existing analytics report.
        "payment_at": payment_at,
        "paid_at": payment_at,
        "payment_at_source": payment_at_source or "unknown",
        "received_at": receipt_timestamp,
        "recorded_at": receipt_timestamp,
    }


def _duplicate_key_error(error: Exception) -> bool:
    return "duplicate key" in str(error).lower() or getattr(error, "code", None) == 11000


async def persist_invoice_analytics_record(
    collection: Any,
    record: Mapping[str, Any],
    *,
    user_id: str | None = None,
    users_collection: Any = None,
) -> dict[str, bool]:
    """Persist an invoice and safely resume its linked-user analytics update.

    The ledger marker is written only after an invoice-id-idempotent update to
    the user has either incremented counters or proved that a prior attempt did.
    Thus crashes between the two collections are retryable without double-counts.
    """
    row = dict(record)
    row["user_metrics_applied"] = False
    if user_id:
        if users_collection is None:
            raise ValueError("users_collection is required when linking an invoice")
        row["user_id"] = user_id

    inserted = False
    try:
        result = await collection.update_one(
            {"_id": row["_id"]},
            {"$setOnInsert": {key: value for key, value in row.items() if key != "_id"}},
            upsert=True,
        )
        inserted = result.upserted_id is not None
    except Exception as error:
        if not _duplicate_key_error(error):
            raise

    attached = False
    pending_user_metrics = inserted and bool(user_id)
    if user_id and not inserted:
        existing = await collection.find_one({"_id": row["_id"]})
        if not existing:
            raise RuntimeError(f"Invoice ledger row {row['_id']} disappeared during replay")
        existing_user_id = existing.get("user_id")
        if existing_user_id and existing_user_id != user_id:
            raise RuntimeError(f"Invoice {row['_id']} is already linked to another user")

        if not existing_user_id:
            result = await collection.update_one(
                {"_id": row["_id"], "user_id": None},
                {"$set": {"user_id": user_id}},
            )
            attached = result.modified_count == 1
            existing = await collection.find_one({"_id": row["_id"]})
            if not existing or existing.get("user_id") != user_id:
                raise RuntimeError(f"Could not attach user to invoice {row['_id']}")
            existing_user_id = existing.get("user_id")

        # A newly attached orphan or an explicit pending marker needs completion.
        # Marker-less linked rows predate this flow and already had the legacy
        # counters updated when they were first inserted.
        pending_user_metrics = (
            existing_user_id == user_id
            and existing.get("user_metrics_applied") is False
        )

    metrics_applied = False
    if pending_user_metrics and user_id:
        metrics_applied = await _apply_user_invoice_metrics(
            users_collection,
            row,
            user_id=user_id,
        )
        await _mark_invoice_metrics_complete(
            collection,
            row["_id"],
            user_id=user_id,
        )

    return {
        "inserted": inserted,
        "attached": attached,
        "apply_user_metrics": metrics_applied,
    }


async def _apply_user_invoice_metrics(
    users_collection: Any,
    record: Mapping[str, Any],
    *,
    user_id: str,
) -> bool:
    """Atomically count this invoice once on its user; return whether newly counted."""
    invoice_id = record["invoice_id"]
    update: dict[str, Any] = {
        "$addToSet": {"stripe_revenue_invoice_ids": invoice_id},
        "$inc": {
            "stripe_paid_invoice_count": 1,
            "lifetime_stripe_revenue_cents": int(record["amount_paid"]),
        },
    }
    result = await users_collection.update_one(
        {
            "user_id": user_id,
            "stripe_revenue_invoice_ids": {"$ne": invoice_id},
        },
        update,
    )
    if result.matched_count == 1:
        await _update_user_payment_dates(
            users_collection,
            user_id=user_id,
            payment_at=record.get("payment_at"),
        )
        return True

    # The conditional update did not match. Treat that as successful recovery
    # only when the user row proves this exact invoice was already counted.
    already_applied = await users_collection.find_one(
        {
            "user_id": user_id,
            "stripe_revenue_invoice_ids": invoice_id,
        },
        {"_id": 1},
    )
    if already_applied:
        await _update_user_payment_dates(
            users_collection,
            user_id=user_id,
            payment_at=record.get("payment_at"),
        )
        return False
    raise RuntimeError(
        f"Could not apply or verify invoice {invoice_id} metrics for user {user_id}"
    )


async def _update_user_payment_dates(
    users_collection: Any,
    *,
    user_id: str,
    payment_at: str | None,
) -> None:
    """Keep first/last provider timestamps monotonic, including null legacy values."""
    if not payment_at:
        return

    await users_collection.update_one(
        {
            "user_id": user_id,
            "$or": [
                {"first_stripe_payment_at": None},
                {"first_stripe_payment_at": {"$gt": payment_at}},
            ],
        },
        {"$set": {"first_stripe_payment_at": payment_at}},
    )
    await users_collection.update_one(
        {
            "user_id": user_id,
            "$or": [
                {"last_stripe_payment_at": None},
                {"last_stripe_payment_at": {"$lt": payment_at}},
            ],
        },
        {"$set": {"last_stripe_payment_at": payment_at}},
    )


async def _mark_invoice_metrics_complete(
    collection: Any,
    invoice_id: str,
    *,
    user_id: str,
) -> None:
    result = await collection.update_one(
        {"_id": invoice_id, "user_id": user_id},
        {"$set": {"user_metrics_applied": True}},
    )
    if result.matched_count == 1:
        return
    completed = await collection.find_one(
        {
            "_id": invoice_id,
            "user_id": user_id,
            "user_metrics_applied": True,
        },
        {"_id": 1},
    )
    if not completed:
        raise RuntimeError(f"Could not mark invoice {invoice_id} metrics complete")
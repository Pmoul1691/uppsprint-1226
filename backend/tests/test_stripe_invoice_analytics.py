import asyncio
import copy
from datetime import datetime, timezone
from types import SimpleNamespace

from services.stripe_invoice_analytics import (
    build_invoice_analytics_record,
    persist_invoice_analytics_record,
)


class _Collection:
    """Small async Mongo-shaped fake for pure, failure-injection tests."""

    def __init__(self, key_field="_id", rows=()):
        self.key_field = key_field
        self.rows = {row[key_field]: copy.deepcopy(row) for row in rows}
        self.fail_when = None

    async def update_one(self, query, update, upsert=False):
        await asyncio.sleep(0)
        if self.fail_when and self.fail_when(query, update):
            self.fail_when = None
            raise RuntimeError("injected update failure")

        row = next((candidate for candidate in self.rows.values() if self._matches(candidate, query)), None)
        if row is None:
            if not upsert:
                return SimpleNamespace(upserted_id=None, modified_count=0, matched_count=0)
            row = {
                key: value
                for key, value in query.items()
                if not isinstance(value, dict) or not any(str(op).startswith("$") for op in value)
            }
            row.update(update.get("$setOnInsert") or {})
            key = row[self.key_field]
            self.rows[key] = row
            return SimpleNamespace(upserted_id=key, modified_count=0, matched_count=0)

        modified = False
        for key, value in (update.get("$set") or {}).items():
            if row.get(key) != value:
                row[key] = value
                modified = True
        for key, value in (update.get("$inc") or {}).items():
            row[key] = row.get(key, 0) + value
            modified = True
        for key, value in (update.get("$addToSet") or {}).items():
            values = row.setdefault(key, [])
            if value not in values:
                values.append(value)
                modified = True
        for operator in ("$min", "$max"):
            for key, value in (update.get(operator) or {}).items():
                current = row.get(key)
                should_update = current is None or (
                    value < current if operator == "$min" else value > current
                )
                if should_update:
                    row[key] = value
                    modified = True
        return SimpleNamespace(
            upserted_id=None,
            modified_count=int(modified),
            matched_count=1,
        )

    async def find_one(self, query, projection=None):
        await asyncio.sleep(0)
        row = next((candidate for candidate in self.rows.values() if self._matches(candidate, query)), None)
        return copy.deepcopy(row) if row else None

    @staticmethod
    def _matches(row, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(_Collection._matches(row, clause) for clause in expected):
                    return False
                continue
            actual = row.get(key)
            if isinstance(expected, dict):
                if "$ne" in expected:
                    value = expected["$ne"]
                    if actual == value or isinstance(actual, list) and value in actual:
                        return False
                if "$gt" in expected and not (actual is not None and actual > expected["$gt"]):
                    return False
                if "$lt" in expected and not (actual is not None and actual < expected["$lt"]):
                    return False
            elif isinstance(actual, list):
                if expected not in actual:
                    return False
            elif actual != expected:
                return False
        return True


def _user():
    return {
        "user_id": "user_123",
        "stripe_paid_invoice_count": 0,
        "lifetime_stripe_revenue_cents": 0,
    }


def _persist(ledger, record, *, users=None, user_id=None):
    return persist_invoice_analytics_record(
        ledger,
        record,
        users_collection=users,
        user_id=user_id,
    )


def _invoice(**overrides):
    invoice = {
        "id": "in_paid_123",
        "customer": "cus_123",
        "subscription": "sub_123",
        "amount_paid": 2400,
        "currency": "usd",
        "billing_reason": "subscription_create",
        "status_transitions": {"paid_at": 1_777_000_000},
    }
    invoice.update(overrides)
    return invoice


def test_invoice_before_account_link_is_persisted_then_linked_once():
    collection = _Collection()
    users = _Collection("user_id", [_user()])
    record = build_invoice_analytics_record(
        _invoice(),
        event_created=1_777_000_050,
        recorded_at="2026-05-04T12:00:00+00:00",
    )

    first = asyncio.run(
        _persist(collection, record)
    )
    assert first == {
        "inserted": True,
        "attached": False,
        "apply_user_metrics": False,
    }
    assert "user_id" not in collection.rows["in_paid_123"]

    replay = asyncio.run(
        _persist(collection, record, users=users, user_id="user_123")
    )
    duplicate = asyncio.run(
        _persist(collection, record, users=users, user_id="user_123")
    )

    stored = collection.rows["in_paid_123"]
    assert replay == {
        "inserted": False,
        "attached": True,
        "apply_user_metrics": True,
    }
    assert duplicate == {
        "inserted": False,
        "attached": False,
        "apply_user_metrics": False,
    }
    assert stored["user_id"] == "user_123"
    assert stored["amount_paid"] == 2400
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 1
    assert users.rows["user_123"]["lifetime_stripe_revenue_cents"] == 2400
    assert users.rows["user_123"]["stripe_revenue_invoice_ids"] == ["in_paid_123"]
    assert users.rows["user_123"]["first_stripe_payment_at"] == record["payment_at"]
    assert users.rows["user_123"]["last_stripe_payment_at"] == record["payment_at"]
    assert stored["user_metrics_applied"] is True
    assert len(collection.rows) == 1


def test_attached_pending_row_retries_if_user_update_fails_before_counting():
    ledger = _Collection()
    users = _Collection("user_id", [_user()])
    record = build_invoice_analytics_record(_invoice(), recorded_at="receipt")

    asyncio.run(_persist(ledger, record))
    users.fail_when = lambda _query, _update: True
    try:
        asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))
        assert False, "injected user update failure should surface for webhook retry"
    except RuntimeError as error:
        assert "injected update failure" in str(error)

    pending = ledger.rows["in_paid_123"]
    assert pending["user_id"] == "user_123"
    assert pending["user_metrics_applied"] is False
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 0

    replay = asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))

    assert replay["apply_user_metrics"] is True
    assert ledger.rows["in_paid_123"]["user_metrics_applied"] is True
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 1


def test_retry_after_user_update_before_ledger_completion_does_not_double_count():
    ledger = _Collection()
    users = _Collection("user_id", [_user()])
    record = build_invoice_analytics_record(_invoice(), recorded_at="receipt")
    ledger.fail_when = lambda _query, update: "user_metrics_applied" in (update.get("$set") or {})

    try:
        asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))
        assert False, "injected ledger completion failure should surface for webhook retry"
    except RuntimeError as error:
        assert "injected update failure" in str(error)

    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 1
    assert ledger.rows["in_paid_123"]["user_metrics_applied"] is False

    replay = asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))

    assert replay["apply_user_metrics"] is False
    assert ledger.rows["in_paid_123"]["user_metrics_applied"] is True
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 1
    assert users.rows["user_123"]["lifetime_stripe_revenue_cents"] == 2400


def test_concurrent_invoice_replays_atomically_increment_metrics_once():
    ledger = _Collection()
    users = _Collection("user_id", [_user()])
    record = build_invoice_analytics_record(_invoice(), recorded_at="receipt")

    async def replay_twice():
        return await asyncio.gather(
            _persist(ledger, record, users=users, user_id="user_123"),
            _persist(ledger, record, users=users, user_id="user_123"),
        )

    results = asyncio.run(replay_twice())

    assert sum(result["apply_user_metrics"] for result in results) == 1
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 1
    assert users.rows["user_123"]["lifetime_stripe_revenue_cents"] == 2400
    assert users.rows["user_123"]["stripe_revenue_invoice_ids"] == ["in_paid_123"]


def test_legacy_linked_ledger_row_without_pending_marker_is_not_counted_again():
    ledger = _Collection(rows=[{
        "_id": "in_paid_123",
        "invoice_id": "in_paid_123",
        "user_id": "user_123",
        "amount_paid": 2400,
    }])
    users = _Collection("user_id", [_user()])
    record = build_invoice_analytics_record(_invoice(), recorded_at="receipt")

    result = asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))

    assert result["apply_user_metrics"] is False
    assert users.rows["user_123"]["stripe_paid_invoice_count"] == 0


def test_payment_metadata_keeps_earliest_and_latest_provider_timestamps():
    ledger = _Collection()
    user = _user()
    user["first_stripe_payment_at"] = "2026-05-01T00:00:00+00:00"
    user["last_stripe_payment_at"] = "2026-05-15T00:00:00+00:00"
    users = _Collection("user_id", [user])
    record = build_invoice_analytics_record(
        _invoice(status_transitions={"paid_at": 1_777_000_000}),
        recorded_at="receipt",
    )

    asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))

    assert users.rows["user_123"]["first_stripe_payment_at"] == record["payment_at"]
    assert users.rows["user_123"]["last_stripe_payment_at"] == "2026-05-15T00:00:00+00:00"


def test_missing_provider_time_updates_amount_counters_without_fabricating_payment_flags():
    ledger = _Collection()
    user = _user()
    users = _Collection("user_id", [user])
    record = build_invoice_analytics_record(
        _invoice(status_transitions={}),
        recorded_at="receipt",
    )

    asyncio.run(_persist(ledger, record, users=users, user_id="user_123"))

    stored_user = users.rows["user_123"]
    assert stored_user["stripe_paid_invoice_count"] == 1
    assert stored_user["lifetime_stripe_revenue_cents"] == 2400
    assert "first_stripe_payment_at" not in stored_user
    assert "last_stripe_payment_at" not in stored_user


def test_paid_time_is_provider_time_not_receipt_time_even_for_delayed_pre_signup_invoice():
    recorded_at = "2026-05-10T12:00:00+00:00"
    record = build_invoice_analytics_record(
        _invoice(status_transitions={"paid_at": 1_777_000_000}),
        event_created=1_777_000_100,
        recorded_at=recorded_at,
    )

    assert record["payment_at"] == datetime.fromtimestamp(
        1_777_000_000, tz=timezone.utc
    ).isoformat()
    assert record["paid_at"] == record["payment_at"]
    assert record["payment_at_source"] == "invoice.status_transitions.paid_at"
    assert record["recorded_at"] == recorded_at
    assert record["received_at"] == recorded_at
    # Account creation may occur after payment; the provider timestamp remains
    # the payment time and is not rewritten to signup or webhook receipt time.
    signup_at = "2026-05-08T00:00:00+00:00"
    assert record["payment_at"] < signup_at < record["recorded_at"]


def test_event_created_is_the_only_fallback_for_missing_invoice_paid_at():
    record = build_invoice_analytics_record(
        _invoice(status_transitions={}),
        event_created=1_777_000_100,
        recorded_at="2026-05-04T01:00:00+00:00",
    )

    assert record["payment_at"] == datetime.fromtimestamp(
        1_777_000_100, tz=timezone.utc
    ).isoformat()
    assert record["payment_at_source"] == "stripe_event.created"


def test_zero_amount_invoice_is_ignored():
    assert build_invoice_analytics_record(
        _invoice(amount_paid=0),
        event_created=1_777_000_100,
        recorded_at="2026-05-04T01:00:00+00:00",
    ) is None


def test_unknown_payment_time_stays_unknown_and_does_not_use_receipt_time():
    recorded_at = "2026-05-04T01:00:00+00:00"
    record = build_invoice_analytics_record(
        _invoice(status_transitions={}),
        recorded_at=recorded_at,
    )

    assert record["payment_at"] is None
    assert record["paid_at"] is None
    assert record["payment_at_source"] == "unknown"
    assert record["recorded_at"] == recorded_at


def test_stripe_object_converted_shape_and_object_ids_are_supported():
    invoice = SimpleNamespace(
        to_dict=lambda: {
            "id": "in_object",
            "customer": {"id": "cus_object"},
            "subscription": {"id": "sub_object"},
            "amount_paid": 300,
            "currency": "EUR",
            "status_transitions": {"paid_at": 1_777_000_000},
        }
    )
    record = build_invoice_analytics_record(invoice, recorded_at="receipt")

    assert record["invoice_id"] == "in_object"
    assert record["stripe_customer_id"] == "cus_object"
    assert record["stripe_subscription_id"] == "sub_object"
    assert record["currency"] == "eur"
    assert record["payment_at"] == datetime.fromtimestamp(
        1_777_000_000, tz=timezone.utc
    ).isoformat()
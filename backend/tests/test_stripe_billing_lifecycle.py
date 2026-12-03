"""Exercise the real billing handlers with signed local events and mocked providers.

No live charges, customer changes, outbound messages, or production DB access.
AST loading avoids starting unrelated application services.
"""
import ast
import asyncio
import copy
import hashlib
import hmac
import json
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
import stripe
from fastapi import HTTPException, Request

from services.stripe_payloads import invoice_subscription_id, subscription_period_end

SOURCE = Path(__file__).parents[1] / "server_legacy_routes.py"
TREE = ast.parse(SOURCE.read_text())
LOCAL_SIGNING_SECRET = "whsec_local_test_only"


def load_handler(name, **dependencies):
    node = copy.deepcopy(next(n for n in TREE.body if getattr(n, "name", None) == name))
    node.decorator_list = []
    scope = {
        "Request": Request, "HTTPException": HTTPException,
        "datetime": datetime, "timezone": timezone, "os": os,
        "uuid": uuid, "logger": logging.getLogger(__name__),
        **dependencies,
    }
    exec(compile(ast.Module(body=[node], type_ignores=[]), str(SOURCE), "exec"), scope)
    return scope[name]


def request_for(payload, *, signed=False):
    body = json.dumps(payload).encode()
    headers = []
    if signed:
        timestamp = str(int(time.time()))
        digest = hmac.new(
            LOCAL_SIGNING_SECRET.encode(), timestamp.encode() + b"." + body, hashlib.sha256,
        ).hexdigest()
        headers = [(b"stripe-signature", f"t={timestamp},v1={digest}".encode())]

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    return Request({"type": "http", "method": "POST", "path": "/", "headers": headers}, receive)


def database():
    def collection():
        return SimpleNamespace(
            find_one=AsyncMock(return_value=None),
            update_one=AsyncMock(return_value=SimpleNamespace(modified_count=0, matched_count=1)),
            insert_one=AsyncMock(),
        )
    return SimpleNamespace(**{
        name: collection() for name in
        ("users", "teams", "payment_transactions", "stripe_revenue_events", "cancellation_feedback", "stripe_events")
    })


@pytest.fixture
def isolated_providers(monkeypatch):
    # Only test values are provided to the handlers. Any unmocked network request fails.
    monkeypatch.setenv("STRIPE_API_KEY", "sk_test_local_no_network")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", LOCAL_SIGNING_SECRET)
    monkeypatch.setattr("requests.sessions.Session.request", Mock(
        side_effect=AssertionError("Unexpected external request")))
    import emails
    import services.stripe_invoice_analytics as invoices
    monkeypatch.setattr(emails, "schedule_admin_paid_conversion", Mock())
    monkeypatch.setattr(invoices, "persist_invoice_analytics_record", AsyncMock())
    monkeypatch.setattr(stripe.Subscription, "retrieve_async", AsyncMock(
        side_effect=lambda sid: SimpleNamespace(to_dict=lambda: {"id": sid, "status": "active"})))
    for method in ("create", "modify", "delete"):
        monkeypatch.setattr(stripe.Subscription, method, Mock(
            side_effect=AssertionError("Real subscription mutations are forbidden")))
    for method in ("create", "modify", "cancel"):
        monkeypatch.setattr(stripe.Subscription, method + "_async", AsyncMock(
            side_effect=AssertionError("Real subscription mutations are forbidden")))


def user():
    return {
        "user_id": "owner", "email": "local@example.invalid",
        "subscription_tier": "pro", "subscription_status": "active",
        "stripe_subscription_id": "sub_local",
        "trial_converted_email_sent": True,
    }


def event(kind, obj):
    return {
        "id": "evt_local", "object": "event", "type": kind, "created": int(time.time()),
        "data": {"object": {"object": "invoice", **obj}},
    }


@pytest.fixture
def billing_store(db):
    """Real Mongo predicates and revisions, exclusively in the local test DB."""
    suffix = uuid.uuid4().hex
    names = (
        "users", "teams", "payment_transactions", "stripe_revenue_events",
        "cancellation_feedback", "stripe_events", "oneday_memberships",
    )
    collections = {name: db[f"billing_order_{suffix}_{name}"] for name in names}
    adapters = {
        name: SimpleNamespace(**{
            method: AsyncMock(side_effect=getattr(collection, method))
            for method in ("find_one", "update_one", "insert_one")
        })
        for name, collection in collections.items()
    }
    store = SimpleNamespace(**adapters)
    yield store, SimpleNamespace(**collections)
    for collection in collections.values():
        collection.drop()


def deliver(store, kind, obj, created, event_id=None):
    payload = event(kind, obj)
    payload.update(created=created, id=event_id or f"evt_{uuid.uuid4().hex}")
    return asyncio.run(load_handler("stripe_webhook", db=store)(
        request_for(payload, signed=True)))


def seed_linked_billing(raw):
    raw.users.insert_one(user())
    raw.teams.insert_one({
        "team_id": "team_local", "status": "active",
        "stripe_subscription_id": "sub_local", "stripe_subscription_status": "active",
    })


@pytest.mark.parametrize("delayed_kind", [
    "invoice.payment_failed", "customer.subscription.updated",
])
@pytest.mark.parametrize("same_second", [False, True])
def test_old_failure_cannot_undo_recovery(
    isolated_providers, billing_store, delayed_kind, same_second,
):
    store, raw = billing_store
    seed_linked_billing(raw)
    current = {"id": "sub_local", "status": "past_due"}
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: dict(current))
    invoice = {"id": "in_recovery", "subscription": "sub_local", "amount_paid": 2900}
    deliver(store, "invoice.payment_failed", invoice, 100)
    assert raw.users.find_one({})["subscription_status"] == "past_due"
    current["status"] = "active"
    deliver(store, "invoice.paid", invoice, 200)
    deliver(store, delayed_kind, {
        **invoice, "id": "sub_local" if delayed_kind.startswith("customer.") else "in_old",
        "customer": "cus_local", "status": "past_due",
    }, 200 if same_second else 150)
    assert raw.users.find_one({})["subscription_status"] == "active"
    assert raw.teams.find_one({})["stripe_subscription_status"] == "active"
    assert raw.users.find_one({})["stripe_billing_revision"] == 3


@pytest.mark.parametrize("delayed_kind", [
    "invoice.paid", "invoice.payment_succeeded", "customer.subscription.updated",
])
def test_old_payment_cannot_reopen_canceled_subscription(
    isolated_providers, billing_store, delayed_kind,
):
    store, raw = billing_store
    seed_linked_billing(raw)
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": "canceled"})
    deliver(store, "customer.subscription.deleted", {"id": "sub_local"}, 300)
    deliver(store, delayed_kind, {
        "id": "sub_local" if delayed_kind.startswith("customer.") else "in_old",
        "subscription": "sub_local", "amount_paid": 2900, "status": "active",
    }, 100)
    member = raw.users.find_one({})
    assert member["subscription_status"] == "canceled"
    assert member["subscription_tier"] == "expired"
    assert raw.teams.find_one({})["stripe_subscription_status"] == "canceled"


@pytest.mark.parametrize("kind", [
    "invoice.payment_failed", "invoice.paid", "invoice.payment_succeeded",
    "customer.subscription.updated", "customer.subscription.deleted",
])
def test_replaced_subscription_never_changes_current_customer_billing(
    isolated_providers, billing_store, kind,
):
    store, raw = billing_store
    seed_linked_billing(raw)
    raw.users.update_one({}, {"$set": {
        "stripe_customer_id": "cus_local", "stripe_subscription_id": "sub_new",
    }})
    raw.teams.update_one({}, {"$set": {"stripe_subscription_id": "sub_new"}})
    before_user = raw.users.find_one({})
    before_team = raw.teams.find_one({})
    deliver(store, kind, {
        "id": "sub_local" if kind.startswith("customer.") else "in_old",
        "subscription": "sub_local", "customer": "cus_local",
        "amount_paid": 2900, "status": "past_due",
    }, 500)
    assert raw.users.find_one({}) == before_user
    assert raw.teams.find_one({}) == before_team
    stripe.Subscription.retrieve_async.assert_not_awaited()
    # Historical revenue still goes to the analytics ledger, not access state.
    if kind in {"invoice.paid", "invoice.payment_succeeded"}:
        from services.stripe_invoice_analytics import persist_invoice_analytics_record
        persist_invoice_analytics_record.assert_awaited_once()


def test_duplicate_delivery_does_not_reconcile_or_repeat_feedback(
    isolated_providers, billing_store,
):
    store, raw = billing_store
    seed_linked_billing(raw)
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": "canceled"})
    obj = {"id": "sub_local", "cancellation_details": {"feedback": "unused"}}
    assert deliver(store, "customer.subscription.deleted", obj, 300, "evt_duplicate")["status"] == "success"
    assert deliver(store, "customer.subscription.deleted", obj, 300, "evt_duplicate")["status"] == "duplicate"
    assert raw.users.find_one({})["stripe_billing_revision"] == 1
    assert raw.cancellation_feedback.count_documents({}) == 1
    stripe.Subscription.retrieve_async.assert_awaited_once()


@pytest.mark.parametrize("concurrent_change", ["recovery", "replacement"])
def test_inflight_stale_retrieval_cannot_overwrite_concurrent_change(
    isolated_providers, billing_store, concurrent_change,
):
    store, raw = billing_store
    seed_linked_billing(raw)

    def stale_retrieve(sid):
        patch = {"stripe_billing_revision": 1, "subscription_status": "active"}
        if concurrent_change == "replacement":
            patch["stripe_subscription_id"] = "sub_new"
        raw.users.update_one({}, {"$set": patch})
        return SimpleNamespace(to_dict=lambda: {"id": sid, "status": "past_due"})

    stripe.Subscription.retrieve_async.side_effect = stale_retrieve
    obj = {"id": "in_stale", "subscription": "sub_local"}
    with pytest.raises(HTTPException) as error:
        deliver(store, "invoice.payment_failed", obj, 100, "evt_race")
    assert error.value.status_code == 500
    assert raw.users.find_one({})["subscription_status"] == "active"
    assert raw.stripe_events.find_one({"_id": "evt_race"})["status"] == "failed"
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": "active"})
    assert deliver(store, "invoice.payment_failed", obj, 100, "evt_race")["status"] == "success"
    assert raw.users.find_one({})["subscription_status"] == "active"
    assert raw.teams.find_one({})["stripe_subscription_status"] == "active"


def test_authoritative_lookup_failure_retries_without_changing_access(
    isolated_providers, billing_store,
):
    store, raw = billing_store
    seed_linked_billing(raw)
    stripe.Subscription.retrieve_async.side_effect = RuntimeError("Provider unavailable")
    with pytest.raises(HTTPException) as error:
        deliver(store, "invoice.payment_failed", {
            "id": "in_retry", "subscription": "sub_local",
        }, 100)
    assert error.value.status_code == 500
    assert raw.users.find_one({})["subscription_status"] == "active"
    assert raw.teams.find_one({})["stripe_subscription_status"] == "active"


@pytest.mark.parametrize("entitlement", ["oneday", "independent_seat"])
def test_personal_cancellation_preserves_separate_access(
    isolated_providers, billing_store, entitlement,
):
    from services.freemium import has_pro_access
    store, raw = billing_store
    raw.users.insert_one(user())
    if entitlement == "oneday":
        raw.oneday_memberships.insert_one({"user_id": "owner", "status": "active"})
    else:
        raw.users.update_one({}, {"$set": {"team_id": "paid_team"}})
        raw.teams.insert_one({
            "team_id": "paid_team", "status": "active",
            "stripe_subscription_id": "sub_seats", "stripe_subscription_status": "active",
            "member_user_ids": ["owner"],
        })
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": "canceled"})
    deliver(store, "customer.subscription.deleted", {"id": "sub_local"}, 300)
    deliver(store, "invoice.paid", {
        "id": "in_old", "subscription": "sub_local", "amount_paid": 2900,
    }, 100)
    member = raw.users.find_one({})
    assert member["subscription_status"] == "canceled"
    assert asyncio.run(has_pro_access(member, store)) is True
    if entitlement == "independent_seat":
        assert raw.teams.find_one({})["stripe_subscription_status"] == "active"
        assert member["team_id"] == "paid_team"
    else:
        assert raw.oneday_memberships.find_one({})["status"] == "active"


def test_team_cancellation_does_not_change_independent_personal_subscription(
    isolated_providers, billing_store,
):
    store, raw = billing_store
    raw.users.insert_one({**user(), "stripe_customer_id": "cus_shared"})
    raw.teams.insert_one({
        "team_id": "separate_team", "stripe_customer_id": "cus_shared",
        "stripe_subscription_id": "sub_team", "stripe_subscription_status": "active",
    })
    before = raw.users.find_one({})
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": "canceled"})
    deliver(store, "customer.subscription.deleted", {
        "id": "sub_team", "customer": "cus_shared",
    }, 300)
    assert raw.users.find_one({}) == before
    assert raw.teams.find_one({})["stripe_subscription_status"] == "canceled"


def test_new_and_legacy_payload_fields():
    assert invoice_subscription_id({"subscription": "sub_old"}) == "sub_old"
    assert invoice_subscription_id({
        "parent": {"subscription_details": {"subscription": {"id": "sub_new"}}},
    }) == "sub_new"
    assert invoice_subscription_id({"parent": None}) is None
    assert subscription_period_end({"current_period_end": 100}) == 100
    assert subscription_period_end({
        "items": {"data": [{"current_period_end": 200}, {"current_period_end": 150}]},
    }) == 150
    assert subscription_period_end({}) is None


@pytest.mark.parametrize("kind,expected", [
    ("invoice.paid", "active"),
    ("invoice.payment_succeeded", "active"),
    ("invoice.payment_failed", "past_due"),
])
def test_signed_current_invoice_updates_person_and_team(isolated_providers, kind, expected):
    db = database()
    db.users.find_one.return_value = user()
    db.teams.find_one.return_value = {"team_id": "team_local", "stripe_subscription_id": "sub_local"}
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": expected})
    handler = load_handler("stripe_webhook", db=db)
    payload = event(kind, {
        "id": "in_local", "customer": "cus_local", "amount_paid": 2900,
        "currency": "usd", "billing_reason": "subscription_cycle",
        "parent": {"type": "subscription_details", "subscription_details": {"subscription": "sub_local"}},
    })
    result = asyncio.run(handler(request_for(payload, signed=True)))
    assert result["status"] == "success"
    query, patch = db.teams.update_one.call_args.args
    assert query["stripe_subscription_id"] == "sub_local"
    assert query["stripe_billing_revision"] == {"$exists": False}
    assert patch["$set"]["stripe_subscription_status"] == expected
    updates = [c.args[1]["$set"] for c in db.users.update_one.call_args_list]
    assert any(u.get("subscription_status") == expected for u in updates)


@pytest.mark.parametrize("kind,status,cancel", [
    ("customer.subscription.updated", "active", True),
    ("customer.subscription.updated", "past_due", False),
    ("customer.subscription.updated", "active", False),
    ("customer.subscription.deleted", "canceled", False),
])
def test_scheduled_cancel_keeps_access_until_deleted(isolated_providers, kind, status, cancel):
    db = database()
    db.users.find_one.return_value = user()
    db.teams.find_one.return_value = {"team_id": "team_local", "stripe_subscription_id": "sub_local"}
    stripe.Subscription.retrieve_async.side_effect = lambda sid: SimpleNamespace(
        to_dict=lambda: {"id": sid, "status": status, "cancel_at_period_end": cancel})
    handler = load_handler("stripe_webhook", db=db)
    payload = event(kind, {
        "id": "sub_local", "customer": "cus_local", "status": status,
        "cancel_at_period_end": cancel,
    })
    asyncio.run(handler(request_for(payload, signed=True)))
    team_update = db.teams.update_one.call_args.args[1]["$set"]
    assert team_update["stripe_subscription_status"] == status
    assert db.users.update_one.call_args.args[1]["$set"]["subscription_status"] == status
    assert team_update["cancel_at_period_end"] is cancel


def test_zero_invoice_does_not_turn_trial_into_permanent_access(isolated_providers):
    db = database()
    handler = load_handler("stripe_webhook", db=db)
    asyncio.run(handler(request_for(event("invoice.paid", {
        "id": "in_zero", "subscription": "sub_local", "amount_paid": 0,
    }), signed=True)))
    db.users.update_one.assert_not_awaited()
    db.teams.update_one.assert_not_awaited()


def test_unsigned_event_never_mutates_data(isolated_providers):
    db = database()
    handler = load_handler("stripe_webhook", db=db)
    with pytest.raises(HTTPException) as error:
        asyncio.run(handler(request_for(event("invoice.paid", {}))))
    assert error.value.status_code == 400
    db.users.update_one.assert_not_awaited()


def test_checkout_subscription_lookup_failure_is_retryable(isolated_providers, monkeypatch):
    db = database()
    monkeypatch.setattr(stripe.Subscription, "retrieve_async", AsyncMock(side_effect=RuntimeError("Unavailable")))
    handler = load_handler("stripe_webhook", db=db)
    with pytest.raises(HTTPException) as error:
        asyncio.run(handler(request_for(event("checkout.session.completed", {
            "id": "cs_local", "subscription": "sub_local", "metadata": {"user_id": "owner"},
            "payment_status": "paid",
        }), signed=True)))
    assert error.value.status_code == 500
    db.users.update_one.assert_not_awaited()


@pytest.mark.parametrize("cached", [False, True])
@pytest.mark.parametrize("viewer,code", [(None, 401), ("other", 403)])
def test_checkout_status_rejects_wrong_account_before_cache_or_provider(
    isolated_providers, monkeypatch, cached, viewer, code,
):
    db = database()
    db.payment_transactions.find_one.return_value = {
        "session_id": "cs_local", "user_id": "owner", "is_guest": False,
        "payment_status": "paid" if cached else "pending",
    }
    auth = AsyncMock(return_value={"user_id": viewer}) if viewer else AsyncMock(
        side_effect=HTTPException(status_code=401))
    retrieve = AsyncMock()
    monkeypatch.setattr(stripe.checkout.Session, "retrieve_async", retrieve)
    handler = load_handler("get_checkout_status", db=db, get_user_from_request=auth)
    with pytest.raises(HTTPException) as error:
        asyncio.run(handler("cs_local", request_for({})))
    assert error.value.status_code == code
    retrieve.assert_not_awaited()
    db.users.update_one.assert_not_awaited()


def test_paid_poll_updates_only_owner_and_persists_stripe_link(isolated_providers, monkeypatch):
    db = database()
    db.payment_transactions.find_one.return_value = {
        "session_id": "cs_local", "user_id": "owner", "is_guest": False,
        "payment_status": "pending", "subscription_tier": "pro",
    }
    monkeypatch.setattr(stripe.checkout.Session, "retrieve_async", AsyncMock(return_value=SimpleNamespace(
        to_dict=lambda: {
            "status": "complete", "payment_status": "paid",
            "customer": "cus_local", "subscription": "sub_local",
        },
    )))
    handler = load_handler("get_checkout_status", db=db,
                           get_user_from_request=AsyncMock(return_value=user()))
    result = asyncio.run(handler("cs_local", request_for({})))
    assert result["payment_status"] == "paid"
    query, patch = db.users.update_one.call_args.args
    assert query == {"user_id": "owner"}
    assert patch["$set"]["stripe_subscription_id"] == "sub_local"
    assert patch["$set"]["stripe_customer_id"] == "cus_local"


@pytest.mark.parametrize("period", ["monthly", "annual"])
def test_checkout_uses_catalog_price_and_no_second_trial(isolated_providers, monkeypatch, period):
    from models import PaymentTransaction, SUBSCRIPTION_TIERS
    import services.stripe_catalog as catalog
    monkeypatch.setattr(catalog, "resolve_price_id", lambda key: f"price_{key}")
    create = AsyncMock(return_value=SimpleNamespace(id="cs_local", url="https://checkout.stripe.com/local"))
    monkeypatch.setattr(stripe.checkout.Session, "create_async", create)
    db = database()
    handler = load_handler(
        "create_checkout_session", db=db, SUBSCRIPTION_TIERS=SUBSCRIPTION_TIERS,
        PaymentTransaction=PaymentTransaction,
        get_user_from_request=AsyncMock(return_value={
            **user(), "subscription_status": "expired",
            "workspace_trial_started_at": "2026-01-01T00:00:00+00:00",
            "trial_expires_at": "2026-01-08T00:00:00+00:00",
        }),
    )
    result = asyncio.run(handler(request_for({
        "tier": "pro", "billing_period": period, "origin_url": "https://upsprint.io",
    })))
    assert result["session_id"] == "cs_local"
    params = create.await_args.kwargs
    assert params["line_items"] == [{"price": f"price_pro_{period}", "quantity": 1}]
    assert "trial_period_days" not in params.get("subscription_data", {})
    assert params["metadata"]["user_id"] == "owner"
    transaction = db.payment_transactions.insert_one.call_args.args[0]
    assert transaction["user_id"] == "owner"
    assert transaction["is_guest"] is False


def test_cancel_endpoint_returns_current_stripe_item_period(isolated_providers, monkeypatch):
    from routes import subscription_cancel as cancellation
    db = database()
    monkeypatch.setattr(cancellation, "db", db)
    monkeypatch.setattr(cancellation, "_get_user", AsyncMock(return_value=user()))
    modify = AsyncMock(return_value=SimpleNamespace(to_dict=lambda: {
        "status": "active", "cancel_at_period_end": True,
        "items": {"data": [{"current_period_end": 1800000000}]},
    }))
    monkeypatch.setattr(stripe.Subscription, "modify_async", modify)
    result = asyncio.run(cancellation.cancel_subscription(
        cancellation.CancelBody(reason="not_using"), request_for({}),
    ))
    assert result["canceled_at_period_end"] is True
    assert result["period_end_at"] == datetime.fromtimestamp(1800000000, timezone.utc).isoformat()
    assert modify.call_args.kwargs["cancel_at_period_end"] is True
    update = db.users.update_one.call_args.args[1]["$set"]
    assert "subscription_status" not in update
    assert update["subscription_cancel_at"] == result["period_end_at"]


@pytest.mark.parametrize("status,expected", [("sent", True), ("disabled", False), ("error", False)])
def test_confirmation_email_only_marks_a_confirmed_send(isolated_providers, monkeypatch, status, expected):
    import emails
    service = SimpleNamespace(send_email=Mock(return_value={"status": status}))
    monkeypatch.setattr(emails, "get_email_service", lambda: service)
    handler = load_handler("send_trial_converted_email")
    assert handler(user()) is expected
    assert service.send_email.call_args.kwargs["idempotency_key"] == "billing-first-paid:owner"


@pytest.mark.parametrize("canceling", [False, True])
def test_billing_view_uses_item_period_and_hides_next_charge_when_canceling(
    isolated_providers, monkeypatch, canceling,
):
    sub = {
        "status": "active", "cancel_at_period_end": canceling,
        "items": {"data": [{
            "current_period_end": 1800000000,
            "price": {"unit_amount": 2900, "currency": "usd", "recurring": {"interval": "month"}},
        }]},
    }
    monkeypatch.setattr(stripe.Subscription, "retrieve_async", AsyncMock(
        return_value=SimpleNamespace(to_dict=lambda: sub)))
    monkeypatch.setattr(stripe.Customer, "retrieve_async", AsyncMock(
        return_value=SimpleNamespace(to_dict=lambda: {})))
    monkeypatch.setattr(stripe.Invoice, "list_async", AsyncMock(
        return_value=SimpleNamespace(to_dict=lambda: {"data": []})))
    handler = load_handler("get_billing_subscription", get_user_from_request=AsyncMock(
        return_value={**user(), "stripe_customer_id": "cus_local"}))
    result = asyncio.run(handler(request_for({})))
    assert result["current_period_end"] == 1800000000
    assert result["cancel_at_period_end"] is canceling
    if canceling:
        assert result["next_charge"] is None
    else:
        assert result["next_charge"]["date"] == 1800000000
        assert result["next_charge"]["amount_cents"] == 2900


def test_paid_account_reopens_workspace_then_cancel_requires_subscription(db, local_test_server):
    """Real HTTP/auth/local Mongo boundary, without contacting Stripe."""
    import jwt
    import requests
    uid = f"TEST_paid_lifecycle_{uuid.uuid4().hex[:12]}"
    member = {
        "user_id": uid, "email": f"{uid}@example.invalid", "name": "Local billing check",
        "subscription_tier": "pro", "subscription_status": "active",
        "stripe_customer_id": "cus_local_only", "stripe_subscription_id": "sub_local_only",
        "workspace_trial_started_at": "2026-01-01T00:00:00+00:00",
        "trial_expires_at": "2026-01-08T00:00:00+00:00",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    db.users.insert_one(member)
    headers = {"Authorization": "Bearer " + jwt.encode(
        {"user_id": uid, "email": member["email"]}, os.environ["JWT_SECRET"], algorithm="HS256")}
    base = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
    try:
        response = requests.get(base + "/api/auth/me", headers=headers, timeout=20)
        assert response.status_code == 200
        assert response.json()["requires_checkout"] is False
        response = requests.get(base + "/api/commitments", headers=headers, timeout=20)
        assert response.status_code == 200
        db.users.update_one({"user_id": uid}, {"$set": {"subscription_status": "canceled"}})
        response = requests.get(base + "/api/commitments", headers=headers, timeout=20)
        assert response.status_code == 402
        response = requests.get(base + "/api/auth/me", headers=headers, timeout=20)
        assert response.status_code == 200
        assert response.json()["requires_checkout"] is True
    finally:
        db.users.delete_one({"user_id": uid})
        db.user_sessions.delete_many({"user_id": uid})

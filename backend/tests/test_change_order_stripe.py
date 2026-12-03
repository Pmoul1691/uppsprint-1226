import asyncio
from unittest.mock import AsyncMock
import pytest
from test_stripe_billing_lifecycle import (
    database, event, request_for, load_handler, isolated_providers,
)


@pytest.mark.parametrize("error", [RuntimeError("linked to another user"), ValueError("missing user")])
def test_invoice_analytics_failure_is_recorded_and_acknowledged(isolated_providers, monkeypatch, error):
    import services.stripe_invoice_analytics as analytics
    monkeypatch.setattr(analytics, "persist_invoice_analytics_record", AsyncMock(side_effect=error))
    db = database()
    payload = event("invoice.paid", {"id": "in1", "amount_paid": 2900,
                                   "currency": "usd", "customer": "cus1", "subscription": "sub1"})
    result = asyncio.run(load_handler("stripe_webhook", db=db)(request_for(payload, signed=True)))
    assert result["status"] == "success"
    writes = [c.args[1]["$set"] for c in db.stripe_events.update_one.call_args_list]
    assert any(w.get("analytics_error") == type(error).__name__ for w in writes)
    assert writes[-1]["status"] == "completed"


def test_subscription_status_writes_are_guarded_against_older_events(isolated_providers):
    db = database()
    db.users.find_one.return_value = {
        "user_id": "u", "subscription_tier": "pro", "stripe_billing_revision": 3,
    }
    db.teams.find_one.return_value = {"team_id": "t", "stripe_billing_revision": 4}
    payload = event("customer.subscription.updated",
                    {"id": "sub1", "customer": "cus1", "status": "past_due"})
    asyncio.run(load_handler("stripe_webhook", db=db)(request_for(payload, signed=True)))
    for collection, revision in [(db.users, 3), (db.teams, 4)]:
        query = collection.update_one.call_args.args[0]
        assert query["stripe_subscription_id"] == "sub1"
        assert query["stripe_billing_revision"] == revision

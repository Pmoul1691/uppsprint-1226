"""Card-free trial policy without real Mongo or Stripe calls."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from services import workspace_trial as policy


def run(coro):
    return asyncio.run(coro)


def database(user, *, matched=1):
    return SimpleNamespace(users=SimpleNamespace(
        update_one=AsyncMock(return_value=SimpleNamespace(matched_count=matched)),
        find_one=AsyncMock(return_value=dict(user)),
    ))


def free_user():
    return {"user_id": "trial-member", "subscription_tier": "free",
            "subscription_status": "active"}


def test_starts_exactly_seven_card_free_days(monkeypatch):
    user = free_user()
    db = database(user)

    async def access(doc, _db):
        return doc.get("subscription_status") == "trialing"

    monkeypatch.setattr(policy, "has_pro_access", access)
    result = run(policy.resolve_workspace_access(user, db))
    start = datetime.fromisoformat(result["workspace_trial_started_at"])
    end = datetime.fromisoformat(result["trial_expires_at"])
    assert end - start == timedelta(days=7)
    assert result["subscription_tier"] == "pro"
    assert result["requires_checkout"] is False
    run(policy.resolve_workspace_access(result, db))
    assert db.users.update_one.await_count == 1
    assert not result.get("stripe_subscription_id")


@pytest.mark.parametrize("fields", [
    {"subscription_status": "expired"},
    {"subscription_status": "past_due", "stripe_customer_id": "existing"},
    {"trial_expires_at": "2020-01-01T00:00:00+00:00"},
    {"workspace_trial_started_at": "2020-01-01T00:00:00+00:00"},
    {"subscription_status": "trialing", "trial_expires_at": "malformed"},
])
def test_no_repeat_or_malformed_trial(monkeypatch, fields):
    monkeypatch.setattr(policy, "has_pro_access", AsyncMock(return_value=False))
    user = {**free_user(), **fields}
    db = database(user)
    assert run(policy.resolve_workspace_access(user, db))["requires_checkout"] is True
    db.users.update_one.assert_not_awaited()


@pytest.mark.parametrize("grant", [
    {"oneday_cohort_member": True},
    {"team_id": "paid-team"},
    {"is_permanent_pro": True},
    {"subscription_tier": "pro", "subscription_status": "active"},
])
def test_existing_entitlement_is_never_rewritten(monkeypatch, grant):
    monkeypatch.setattr(policy, "has_pro_access", AsyncMock(return_value=True))
    user = {**free_user(), **grant}
    db = database(user)
    assert run(policy.resolve_workspace_access(user, db))["requires_checkout"] is False
    db.users.update_one.assert_not_awaited()


def test_concurrent_payment_wins(monkeypatch):
    paid = {**free_user(), "subscription_tier": "pro", "stripe_subscription_id": "paid"}
    db = database(paid, matched=0)
    monkeypatch.setattr(policy, "has_pro_access", AsyncMock(side_effect=[False, True]))
    result = run(policy.resolve_workspace_access(free_user(), db))
    assert result["stripe_subscription_id"] == "paid"
    assert not result.get("workspace_trial_started_at")
    assert result["requires_checkout"] is False
    query = db.users.update_one.call_args.args[0]
    assert "stripe_subscription_id" in query
    assert "trial_expires_at" in query


@pytest.mark.parametrize("path", [
    "/api/auth/me", "/api/auth/logout", "/api/subscription/checkout",
    "/api/subscription/portal", "/api/billing/subscription", "/api/webhook/stripe", "/api/account/delete",
    "/api/oneday/monthly-codes/redeem", "/api/promo/redeem",
])
def test_access_recovery_and_account_rights_stay_available(path):
    assert policy.trial_gate_exempt(path)


@pytest.mark.parametrize("path", [
    "/api/commitments", "/api/sprints/log", "/api/live-rooms/focus/join",
])
def test_core_actions_are_not_exempt(path):
    assert not policy.trial_gate_exempt(path)


@pytest.mark.parametrize("path,method", [
    ("/api/commitments", "POST"), ("/api/sprints/log", "POST"),
    ("/api/sprint-days/today", "GET"), ("/api/live-rooms", "GET"),
    ("/api/live-rooms/focus/join", "POST"), ("/api/room-pass", "GET"),
    ("/api/scheduled-rooms/join", "POST"),
    ("/api/commitments", "GET"), ("/api/projects", "GET"),
])
def test_api_gate_requires_subscription_for_work_after_trial(monkeypatch, path, method):
    import server
    monkeypatch.setattr(server, "get_user_from_request", AsyncMock(
        return_value={"requires_checkout": True}
    ))
    downstream = AsyncMock()
    gate = server._WorkspaceTrialGate(downstream)
    sent = []

    async def send(message):
        sent.append(message)

    run(gate({"type": "http", "method": method, "path": path,
              "headers": []}, AsyncMock(), send))
    downstream.assert_not_awaited()
    assert sent[0]["status"] == 402
    assert b"subscription_required" in sent[1]["body"]


@pytest.mark.parametrize("path", [
    "/api/notifications/preferences", "/api/user/preferences",
    "/api/user/delete-account", "/api/billing/subscription",
    "/api/subscription/portal", "/api/oneday/join",
    "/api/analytics/upgrade-intent",
])
def test_account_rights_and_free_oneday_entry_stay_reachable(path):
    assert policy.trial_gate_exempt(path)


def test_api_gate_denies_even_on_oneday_host_without_membership(monkeypatch):
    import server
    monkeypatch.setattr(server, "get_user_from_request", AsyncMock(
        return_value={"requires_checkout": True}
    ))
    downstream = AsyncMock()
    gate = server._WorkspaceTrialGate(downstream)
    sent = []

    async def send(message):
        sent.append(message)

    run(gate({"type": "http", "method": "GET", "path": "/api/circle-layer/feed",
              "headers": [(b"host", b"oneday.upsprint.io")]}, AsyncMock(), send))
    assert sent[0]["status"] == 402
    downstream.assert_not_awaited()


def test_persisted_signup_expiry_and_oneday_exemption(db, local_test_server):
    """Exercise real local auth and API gates, without contacting Stripe."""
    import os
    import uuid
    import re
    import secrets
    import requests
    from test_magic_link import _mint

    base = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
    email = f"trial_policy_{uuid.uuid4().hex}@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
        "final_destination": "/app",
    })
    response = requests.get(
        base + f"/api/auth/email-link/consume/{_mint(email, nonce)}",
        allow_redirects=False, timeout=20,
    )
    assert response.status_code == 200, response.text
    match = re.search(r"localStorage\.setItem\('ultradia-token', '([^']+)'\)", response.text)
    assert match
    uid = db.users.find_one({"email": email})["user_id"]
    headers = {"Authorization": f"Bearer {match.group(1)}"}
    try:
        me = requests.get(base + "/api/auth/me", headers=headers, timeout=20)
        assert me.status_code == 200, me.text
        assert me.json()["requires_checkout"] is False
        assert me.json()["entitlements"]["pro"] is True
        doc = db.users.find_one({"user_id": uid})
        assert not doc.get("stripe_subscription_id")
        assert (
            datetime.fromisoformat(doc["trial_expires_at"])
            - datetime.fromisoformat(doc["workspace_trial_started_at"])
        ) == timedelta(days=7)
        trial_start = doc["workspace_trial_started_at"]
        early = requests.post(base + "/api/subscription/checkout", headers=headers, json={
            "tier": "pro", "billing_period": "monthly", "origin_url": "https://upsprint.io",
        }, timeout=20)
        assert early.status_code == 409, early.text
        db.users.update_one({"user_id": uid}, {"$set": {
            "trial_expires_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat(),
        }})
        expired = requests.get(base + "/api/auth/me", headers=headers, timeout=20)
        assert expired.status_code == 200, expired.text
        assert expired.json()["requires_checkout"] is True
        # No permanent free solo plan after the seven-day trial.
        solo = requests.get(base + "/api/commitments", headers=headers, timeout=20)
        assert solo.status_code == 402, solo.text
        assert solo.json()["detail"]["code"] == "subscription_required"
        denied = requests.get(base + "/api/circle-layer/feed", headers=headers, timeout=20)
        assert denied.status_code == 402, denied.text
        assert denied.json()["detail"]["code"] == "subscription_required"
        assert db.users.find_one({"user_id": uid})["workspace_trial_started_at"] == trial_start
        db.oneday_memberships.insert_one({"user_id": uid, "status": "active", "role": "member"})
        free = requests.get(base + "/api/auth/me", headers=headers, timeout=20)
        assert free.status_code == 200, free.text
        assert free.json()["requires_checkout"] is False
        assert free.json()["entitlements"]["pro"] is True
        commitments = requests.get(base + "/api/commitments", headers=headers, timeout=20)
        assert commitments.status_code == 200, commitments.text
        db.oneday_memberships.update_one({"user_id": uid}, {"$set": {"status": "inactive"}})
        revoked = requests.get(base + "/api/circle-layer/feed", headers=headers, timeout=20)
        assert revoked.status_code == 402, revoked.text
    finally:
        db.users.delete_one({"user_id": uid})
        db.oneday_memberships.delete_many({"user_id": uid})
        db.user_sessions.delete_many({"user_id": uid})
        db.magic_email_tokens.delete_many({"email": email})

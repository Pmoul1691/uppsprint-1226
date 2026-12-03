"""Local disposable Mongo and fake providers only."""
import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI

from test_retention_report import database
from routes import sms
from services import sms_budget as budget
from services import sms_onboarding as onboarding

NOW = datetime(2026, 11, 23, 12, tzinfo=timezone.utc)
PHONE = "+13125550101"


@pytest.fixture
def enabled(monkeypatch):
    monkeypatch.setattr(budget, "automated_texts_enabled", lambda: True)


async def send(database, sender, **kwargs):
    return await budget.send_with_budget(database, "member", PHONE, "test-reminder", sender, now=NOW, **kwargs)


@pytest.mark.asyncio
@pytest.mark.parametrize("consent", [True, False])
async def test_preferences_save_endpoint_returns_saved_consent(database, monkeypatch, consent):
    await database.users.insert_one({"user_id": "member", "phone": PHONE})
    monkeypatch.setattr(sms, "db", database)
    monkeypatch.setattr(sms, "_get_user", AsyncMock(return_value={"user_id": "member", "phone": PHONE}))
    app = FastAPI()
    app.include_router(sms.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.put("/api/sms/preferences", json={"phone": PHONE, "sms_consent": consent})
    assert response.status_code == 200
    assert response.json()["success"] is True
    assert response.json()["sms_consent"] is consent
    assert (await database.users.find_one({"user_id": "member"}))["sms_consent"] is consent


@pytest.mark.asyncio
async def test_eleventh_is_skipped_across_historical_logs_and_duplicates(database, enabled):
    for i in range(4):
        await database.sms_reminder_log.insert_one({
            "user_id": "member", "status": "queued", "sid": f"SM-{i}", "sent_at": NOW - timedelta(days=1),
        })
    for i in range(4, 7):
        await database.cowork_reminder_log.insert_one({
            "user_id": "member", "status": "sent", "sid": f"SM-{i}", "sent_at": (NOW - timedelta(days=2)).isoformat(),
        })
    for i in range(7, 9):
        await database.automated_message_sends.insert_one({
            "user_id": "member", "channel": "sms", "status": "accepted",
            "provider_id": f"SM-{i}", "sent_at": NOW,
        })
    # Same confirmation in two logs counts once, not twice.
    await database.automated_message_sends.insert_one({
        "_id": "claim", "user_id": "member", "channel": "sms", "status": "accepted",
        "message_type": "sms-onboarding-confirmation", "provider_id": "SM-0", "sent_at": NOW,
    })
    await database.sms_onboarding_confirmations.insert_one({
        "_id": "claim", "user_id": "member", "status": "queued", "finished_at": NOW,
    })
    sender = AsyncMock(return_value={"sid": "SM-9", "status": "queued"})
    assert (await send(database, sender))["status"] == "queued"
    assert (await send(database, sender))["reason"] == "weekly_sms_cap_reached"
    sender.assert_awaited_once()
    skipped = await database.sms_automated_send_log.find_one({"status": "skipped"})
    assert skipped["reason"] == "weekly_sms_cap_reached"


@pytest.mark.asyncio
async def test_concurrent_categories_cannot_send_an_eleventh(database, enabled):
    count = 0
    # Capture a distinct provider ID before yielding.
    async def unique_provider():
        nonlocal count
        count += 1
        sid = f"SM-{count}"
        await asyncio.sleep(0.01)
        return {"sid": sid, "status": "queued"}
    results = await asyncio.gather(*(budget.send_with_budget(
        database, "member", PHONE, f"category-{i}", unique_provider, now=NOW,
    ) for i in range(16)))
    assert sum(r["status"] == "queued" for r in results) == count == 10
    assert sum(r.get("reason") == "weekly_sms_cap_reached" for r in results) == 6


@pytest.mark.asyncio
async def test_rolling_window_excludes_old_failed_email_and_reply_logs(database, enabled):
    for i in range(10):
        await database.sms_reminder_log.insert_one({
            "user_id": "member", "status": "queued", "sid": f"old-{i}",
            "sent_at": NOW - timedelta(days=7),
        })
        await database.automated_message_sends.insert_one({
            "user_id": "member", "channel": "sms", "status": "accepted",
            "message_type": "sms-help-reply", "provider_id": f"reply-{i}", "sent_at": NOW,
        })
        await database.automated_message_sends.insert_one({
            "user_id": "member", "channel": "email", "status": "accepted", "sent_at": NOW,
        })
        await database.cowork_reminder_log.insert_one({
            "user_id": "member", "status": "error", "sid": f"failed-{i}", "sent_at": NOW,
        })
    sender = AsyncMock(return_value={"sid": "SM-new", "status": "queued"})
    assert (await send(database, sender))["status"] == "queued"


@pytest.mark.asyncio
async def test_confirmation_is_gated_before_provider_and_counts_in_limit(database, monkeypatch):
    from sms import service
    monkeypatch.setattr(budget, "automated_texts_enabled", lambda: False)
    provider = AsyncMock()
    monkeypatch.setattr(service.asyncio, "to_thread", provider)
    result = await service.send_sms_async(
        PHONE, onboarding.CONFIRMATION_TEXT, preserve_body=True,
        automated_type="sms-onboarding-confirmation", user_id="member", database=database,
    )
    assert result["status"] == "skipped"
    provider.assert_not_awaited()
    monkeypatch.setattr(budget, "automated_texts_enabled", lambda: True)
    provider.return_value = {"sid": "SM-confirmation", "status": "queued"}
    result = await service.send_sms_async(
        PHONE, onboarding.CONFIRMATION_TEXT, preserve_body=True,
        automated_type="sms-onboarding-confirmation", user_id="member", database=database,
    )
    assert result["status"] == "queued"
    provider.assert_awaited_once()
    assert len((await database.sms_automated_budget.find_one({"_id": "member"}))["events"]) == 1


@pytest.mark.parametrize("production,enabled,expected", [
    (False, False, False), (False, True, False), (True, False, False), (True, True, True),
])
def test_both_switches_required_even_with_local_build(monkeypatch, production, enabled, expected):
    import sms_reminders
    monkeypatch.setattr(sms_reminders, "_is_production", lambda: True)
    monkeypatch.setattr(sms_reminders, "_automated_sending_enabled", lambda: enabled)
    if production:
        monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    else:
        monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    assert budget.automated_texts_enabled() is expected


@pytest.mark.asyncio
async def test_stop_help_start_replies_not_blocked_at_cap(database, enabled, monkeypatch):
    await database.users.insert_one({"user_id": "member", "phone": PHONE, "sms_consent": True})
    for i in range(10):
        await database.sms_reminder_log.insert_one({
            "user_id": "member", "status": "queued", "sid": f"SM-{i}", "sent_at": NOW,
        })
    sender = AsyncMock()
    assert (await send(database, sender))["status"] == "skipped"
    monkeypatch.setattr(sms, "db", database)
    monkeypatch.delenv("SMS_WEBHOOK_SECRET", raising=False)
    monkeypatch.setattr("services.automated_message_measurement.record_sms_handoff", lambda *a, **kw: None)
    app = FastAPI()
    app.include_router(sms.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        help_response = await client.post("/api/sms/webhook", data={"From": PHONE, "Body": "HELP"})
        assert help_response.status_code == 200 and "Help at upsprint.io" in help_response.text
        stop = await client.post("/api/sms/webhook", data={"From": PHONE, "Body": "STOP"})
        assert stop.status_code == 200
        assert (await database.users.find_one({"user_id": "member"}))["sms_opted_out"]
        start = await client.post("/api/sms/webhook", data={"From": PHONE, "Body": "START"})
        assert start.status_code == 200 and "resubscribed" in start.text
    sender.assert_not_awaited()


@pytest.mark.asyncio
async def test_expired_reservations_release_capacity_and_uncertain_sends_keep_it(database, enabled):
    await database.sms_automated_budget.insert_one({
        "_id": "member", "version": 0,
        "events": [{"id": str(i), "at": NOW - timedelta(days=7, seconds=1)} for i in range(10)],
    })
    sender = AsyncMock(side_effect=TimeoutError())
    assert (await send(database, sender))["error"] == "provider_outcome_unknown"
    state = await database.sms_automated_budget.find_one({"_id": "member"})
    assert len(state["events"]) == 1  # expired slots gone; ambiguous new one held
    sender.side_effect = None
    sender.return_value = {"status": "disabled"}
    await send(database, sender)
    assert len((await database.sms_automated_budget.find_one({"_id": "member"}))["events"]) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("enabled", [False, True])
async def test_confirmation_route_real_sender_obeys_gates_and_cap(database, monkeypatch, enabled):
    from sms import service
    from test_sms_onboarding import offer
    user, claim = await offer(database)
    monkeypatch.setattr(sms, "db", database)
    async def current(_request):
        return await database.users.find_one({"user_id": "member"})
    monkeypatch.setattr(sms, "_get_user", current)
    monkeypatch.setattr(budget, "automated_texts_enabled", lambda: enabled)
    if enabled:
        await database.sms_reminder_log.insert_many([{
            "user_id": "member", "status": "queued", "sid": f"SM-history-{i}",
            "sent_at": datetime.now(timezone.utc) - timedelta(hours=1),
        } for i in range(10)])
    provider = AsyncMock()
    monkeypatch.setattr(service.asyncio, "to_thread", provider)
    app = FastAPI()
    app.include_router(sms.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/sms/onboarding/opt-in", json={
            "phone": PHONE, "consent": True, "prompt_id": claim["prompt_id"],
            "sms_morning_enabled": True,
        })
    assert response.status_code == 200 and response.json()["confirmation_status"] == "skipped"
    provider.assert_not_awaited()
    proof = await database.sms_optins.find_one({"user_id": "member"})
    assert "Up to 10 messages per week" in proof["consent_text"]
    reason = "weekly_sms_cap_reached" if enabled else "automated_texting_disabled_or_not_production"
    assert (await database.sms_onboarding_confirmations.find_one({"user_id": "member"}))["reason"] == reason


@pytest.mark.asyncio
async def test_old_unaccepted_wording_is_replaced_not_silently_saved(database):
    from test_sms_onboarding import offer, preferences
    user, claim = await offer(database)
    user["sms_onboarding_prompt"]["max_messages_per_week"] = 127
    user["sms_onboarding_prompt"]["consent_text"] = "Old 127 wording"
    await database.users.update_one({"user_id": "member"}, {"$set": {
        "sms_onboarding_prompt": user["sms_onboarding_prompt"],
    }})
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as error:
        await onboarding.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), AsyncMock(), NOW)
    assert error.value.status_code == 409
    assert await database.sms_optins.count_documents({}) == 0
    updated = await onboarding.mark_shown(database, user, 1, NOW)
    assert updated["max_messages_per_week"] == 10
    assert updated["prompt_id"] != claim["prompt_id"]
    assert "Up to 10 messages per week" in updated["consent_text"]


def test_automated_call_sites_all_use_the_guard():
    """Prevent new unmetered branches in the current automated send paths."""
    import ast
    from pathlib import Path
    root = Path(__file__).resolve().parents[1]
    for path in (
        "sms_reminders.py", "sms_checkin.py", "sms_nudges.py",
        "cowork_notifications.py", "services/admin_login_alerts.py", "routes/attio.py",
    ):
        calls = [node for node in ast.walk(ast.parse((root / path).read_text()))
                 if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                 and node.func.id == "send_sms_async"]
        assert calls, path
        assert all("automated_type" in {arg.arg for arg in call.keywords} for call in calls), path

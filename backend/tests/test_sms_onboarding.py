"""Real disposable Mongo, fixed dates, mocked Twilio. No production writes/sends."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from fastapi import FastAPI, HTTPException
import httpx
import pytest

from test_retention_report import database, person, report
from routes import sms
from services import sms_onboarding as flow

NOW = datetime(2026, 11, 23, 12, tzinfo=timezone.utc)
PHONE = "+13125550101"


async def offer(db, *, created_at="2020-01-01T00:00:00Z"):
    await person(db, "member", created_at=created_at)
    user = await db.users.find_one({"user_id": "member"})
    claim = await flow.mark_shown(db, user, 1, NOW)
    return await db.users.find_one({"user_id": "member"}), claim


def preferences(user):
    return sms.build_sms_preferences_update(user, sms.SmsPrefsUpdate(
        phone=PHONE, sms_consent=True, sms_morning_enabled=True,
        sms_checkin_enabled=True, sms_live_nudges_enabled=True,
        sms_session_reminders_enabled=True,
    ))[0]


@pytest.mark.parametrize("fields,eligible", [
    ({}, True), ({"sms_consent": True}, False), ({"sms_opted_out": True}, False),
    ({"sms_consent": False, "sms_consent_at": NOW.isoformat()}, False),
    ({"sms_opted_out": False, "sms_opted_out_at": NOW.isoformat()}, False),
    ({"sms_consent": True, "sms_opted_out": True}, False),
    ({"sms_onboarding_prompt": {"attempt": 1, "shown_at": (NOW - timedelta(days=29)).isoformat()}}, False),
    ({"sms_onboarding_prompt": {"attempt": 1, "shown_at": (NOW - timedelta(days=30)).isoformat()}}, True),
    ({"sms_onboarding_prompt": {"attempt": 2, "shown_at": (NOW - timedelta(days=90)).isoformat()}}, False),
    ({"sms_onboarding_prompt": {"attempt": 1, "shown_at": "bad date"}}, False),
])
def test_prompt_eligibility(fields, eligible):
    assert flow.prompt_status({"user_id": "member", **fields}, NOW)["eligible"] is eligible


def test_frequency_matches_enforced_cap_and_public_copy():
    from routes.cowork_calendar import CYCLE_S
    from sms_nudges import MAX_PER_WEEK
    assert CYCLE_S == 90 * 60
    assert MAX_PER_WEEK == 3
    from services.sms_budget import MAX_MESSAGES_PER_WEEK
    assert flow.MAX_MESSAGES_PER_WEEK == MAX_MESSAGES_PER_WEEK == 10
    assert "Up to 10 messages per week" in flow.CONSENT_TEXT
    assert "Up to 10 messages per week" in flow.CONFIRMATION_TEXT
    assert "Up to 10 messages per week" in sms._OPTIN_CONSENT_TEXT
    assert "Consent is not required to use UpSprint." in flow.CONSENT_TEXT


def test_public_consent_matches_visible_copy_and_public_disclosures():
    import ast
    from pathlib import Path
    import re
    import seo_meta
    frontend = Path(__file__).resolve().parents[2] / "frontend"
    source = (frontend / "src/components/SmsOptInPage.jsx").read_text()
    match = re.search(r"const SMS_CONSENT_LABEL\s*=\s*('.*?');", source)
    assert match
    assert ast.literal_eval(match.group(1)) == sms._OPTIN_CONSENT_TEXT
    assert "UpSprint.io" in sms._OPTIN_CONSENT_TEXT
    assert f"Up to {flow.MAX_MESSAGES_PER_WEEK} messages per week" in sms._OPTIN_CONSENT_TEXT
    for filename in ("TermsOfService.jsx", "PrivacyPolicy.jsx"):
        text = (frontend / "src/components" / filename).read_text()
        assert "Up to 10 messages per week" in text
        assert "6 messages per month" not in text
        assert "live Room nudges and evening check-ins" in text
        assert "Carriers are not liable" in text
    description = seo_meta.PUBLIC_PAGES["/sms"]["description"]
    assert description in (frontend / "marketing/seo.ts").read_text()
    assert description in source


@pytest.mark.asyncio
@pytest.mark.parametrize("consent,expected_status", [("yes", 200), ("", 400)])
async def test_public_opt_in_records_exact_permission_without_enrolling_or_sending(database, monkeypatch, consent, expected_status):
    await database.users.insert_one({
        "user_id": "public-member", "email": "public@example.com",
        "phone": PHONE, "sms_consent": False, "sms_opted_out": True,
        "sms_morning_enabled": False,
    })
    await database.sms_optins.insert_one({"_id": "historic", "consent_text": "Original six-per-month permission"})
    before = await database.users.find_one({"user_id": "public-member"})
    monkeypatch.setattr(sms, "db", database)
    limiter = AsyncMock()
    sender = AsyncMock()
    monkeypatch.setattr(sms, "check_rate_limit", limiter)
    monkeypatch.setattr(sms, "send_sms_async", sender)
    app = FastAPI()
    app.include_router(sms.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/sms/opt-in", data={
            "name": "Public Member", "email": "public@example.com",
            "phone": "(312) 555-0101", "consent": consent,
        })
    assert response.status_code == expected_status
    assert response.headers["content-type"].startswith("text/html")
    sender.assert_not_awaited()
    limiter.assert_awaited_once()
    assert await database.users.find_one({"user_id": "public-member"}) == before
    assert (await database.sms_optins.find_one({"_id": "historic"}))["consent_text"] == "Original six-per-month permission"
    proof = await database.sms_optins.find_one({"source": "web:/sms"})
    if expected_status == 200:
        assert proof["consent_text"] == sms._OPTIN_CONSENT_TEXT
        assert proof["phone"] == PHONE and proof["consent"] is True
        assert "Sign in to choose which texts you receive in Preferences." in response.text
        assert "Up to 10 messages per week" in response.text
    else:
        assert proof is None


@pytest.mark.asyncio
async def test_shown_is_atomic_and_only_two_attempts_after_thirty_days(database):
    await person(database, "member", created_at=NOW.isoformat())
    user = await database.users.find_one({"user_id": "member"})
    claims = await asyncio.gather(*(flow.mark_shown(database, user, 1, NOW) for _ in range(5)))
    assert len({c["prompt_id"] for c in claims}) == 1
    assert all(c["source"] == "onboarding" for c in claims)
    assert await database.analytics_events.count_documents({"event": "sms_onboarding_step_shown"}) == 1
    user = await database.users.find_one({"user_id": "member"})
    assert not flow.prompt_status(user, NOW + timedelta(days=29))["eligible"]
    # Waiting before choosing Not now must not shorten the 30-day interval.
    await flow.dismiss(database, user, claims[0]["prompt_id"], NOW + timedelta(days=2))
    user = await database.users.find_one({"user_id": "member"})
    assert not flow.prompt_status(user, NOW + timedelta(days=31, hours=23))["eligible"]
    second = await flow.mark_shown(database, user, 2, NOW + timedelta(days=32))
    assert second["source"] == "existing-member prompt"
    user = await database.users.find_one({"user_id": "member"})
    await flow.dismiss(database, user, second["prompt_id"], NOW + timedelta(days=32))
    user = await database.users.find_one({"user_id": "member"})
    assert not flow.prompt_status(user, NOW + timedelta(days=365))["eligible"]
    assert not user.get("sms_consent")
    assert not user.get("phone")
    assert await database.analytics_events.count_documents({"event": "sms_onboarding_not_now"}) == 2


@pytest.mark.asyncio
async def test_opt_in_proof_categories_injected_confirmation_once_and_retention(database, monkeypatch):
    monkeypatch.setattr(flow, "_now", lambda: NOW)
    user, claim = await offer(database)
    sender = AsyncMock(return_value={"status": "queued", "sid": "SM-test"})
    results = await asyncio.gather(*(flow.opt_in(
        database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW,
    ) for _ in range(5)))
    assert all(r["success"] for r in results)
    sender.assert_awaited_once_with(PHONE, flow.CONFIRMATION_TEXT)
    saved = await database.users.find_one({"user_id": "member"})
    for key in ("sms_consent", "sms_morning_enabled", "sms_checkin_enabled",
                "sms_live_nudges_enabled", "sms_session_reminders_enabled"):
        assert saved[key] is True
    assert saved["phone"] == PHONE
    proof = await database.sms_optins.find_one({"user_id": "member"})
    assert proof["phone"] == PHONE
    assert proof["consent_text"] == flow.CONSENT_TEXT
    assert proof["source"] == "existing-member prompt"
    assert proof["consented_at"] == NOW.replace(tzinfo=None)
    assert await database.sms_optins.count_documents({}) == 1
    assert await database.analytics_events.count_documents({"event": "sms_onboarding_texts_turned_on"}) == 1
    recorded = await database.automated_message_sends.find_one({"user_id": "member"})
    assert recorded["channel"] == "sms"
    assert recorded["message_type"] == "sms-onboarding-confirmation"
    assert recorded["status"] == "accepted"
    assert "phone" not in recorded and "body" not in recorded
    await database.sprint_logs.insert_one({
        "user_id": "member", "date": NOW.date().isoformat(), "completed": True,
        "started_at": (NOW + timedelta(hours=1)).isoformat(),
    })
    got = await report(database, NOW.date())
    assert got["details"]["measurements"]["reminder_active_days"] == 1


@pytest.mark.asyncio
async def test_stop_racing_with_opt_in_wins_and_retry_never_reenrolls(database):
    user, claim = await offer(database)
    sender = AsyncMock(return_value={"status": "queued"})
    await database.users.update_one({"user_id": "member"}, {"$set": {"sms_opted_out": True}})
    with pytest.raises(HTTPException) as error:
        await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    assert error.value.status_code == 409
    sender.assert_not_awaited()
    saved = await database.users.find_one({"user_id": "member"})
    assert saved["sms_opted_out"] and not saved.get("sms_consent")


@pytest.mark.asyncio
async def test_retry_after_accepted_then_stop_does_not_clear_stop(database):
    user, claim = await offer(database)
    sender = AsyncMock(return_value={"status": "queued"})
    await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    await database.users.update_one({"user_id": "member"}, {"$set": {
        "sms_opted_out": True, "sms_consent": False,
    }})
    user = await database.users.find_one({"user_id": "member"})
    await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    sender.assert_awaited_once()
    saved = await database.users.find_one({"user_id": "member"})
    assert saved["sms_opted_out"] and not saved["sms_consent"]


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["disabled", "error"])
async def test_failed_confirmation_is_explicit_not_counted_and_not_resent(database, status):
    user, claim = await offer(database)
    sender = AsyncMock(return_value={"status": status})
    first = await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    assert first["confirmation_status"] == status
    assert (await database.users.find_one({"user_id": "member"}))["sms_consent"]
    await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    sender.assert_awaited_once()
    assert await database.automated_message_sends.count_documents({}) == 0


@pytest.mark.asyncio
async def test_measurement_failure_does_not_prevent_confirmation(database):
    user, claim = await offer(database)
    wrapped = SimpleNamespace(
        **{name: database[name] for name in (
            "users", "sms_optins", "sms_onboarding_confirmations", "analytics_events",
        )},
        automated_message_sends=SimpleNamespace(update_one=AsyncMock(side_effect=RuntimeError("offline"))),
    )
    sender = AsyncMock(return_value={"status": "queued"})
    result = await flow.opt_in(wrapped, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    assert result["success"] and result["confirmation_status"] == "queued"
    sender.assert_awaited_once()


@pytest.mark.asyncio
async def test_consent_snapshot_is_the_wording_actually_shown(database, monkeypatch):
    user, claim = await offer(database, created_at=NOW.isoformat())
    monkeypatch.setattr(flow, "CONSENT_TEXT", "Changed for a later release")
    sender = AsyncMock(return_value={"status": "queued"})
    await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), sender, NOW)
    proof = await database.sms_optins.find_one({"user_id": "member"})
    assert proof["source"] == "onboarding"
    assert proof["consent_text"] == claim["consent_text"]


@pytest.mark.asyncio
async def test_api_requires_consent_normalizes_phone_and_preferences_reflect_it(database, monkeypatch):
    user, claim = await offer(database)
    app = FastAPI()
    app.include_router(sms.router)
    monkeypatch.setattr(sms, "db", database)
    async def account(_request):
        return await database.users.find_one({"user_id": "member"})
    monkeypatch.setattr(sms, "_get_user", account)
    sender = AsyncMock(return_value={"status": "queued"})
    monkeypatch.setattr(sms, "send_sms_async", sender)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        base = {
            "phone": "(312) 555-0101", "prompt_id": claim["prompt_id"],
            **{key: True for key in flow.CATEGORY_FIELDS},
        }
        assert (await client.post("/api/sms/onboarding/opt-in", json=base)).status_code == 400
        assert (await client.post("/api/sms/onboarding/opt-in", json={
            **base, "consent": True, "phone": "123",
        })).status_code == 400
        sender.assert_not_awaited()
        response = await client.post("/api/sms/onboarding/opt-in", json={**base, "consent": True})
        assert response.status_code == 200
        sender.assert_awaited_once_with(
            PHONE, flow.CONFIRMATION_TEXT, preserve_body=True,
            automated_type="sms-onboarding-confirmation", user_id="member", database=database,
        )
        saved = (await client.get("/api/sms/preferences")).json()
        assert saved["phone"] == PHONE
        assert all(saved[k] for k in (
            "sms_consent", "sms_morning_enabled", "sms_checkin_enabled",
            "sms_live_nudges_enabled", "sms_session_reminders_enabled",
        ))
        assert (await client.get("/api/sms/onboarding")).json() == {"eligible": False}

@pytest.mark.asyncio
@pytest.mark.parametrize("selected", [
    set(), {"sms_morning_enabled"}, {"sms_checkin_enabled"},
    {"sms_live_nudges_enabled"}, {"sms_session_reminders_enabled"},
    {"sms_checkin_enabled", "sms_session_reminders_enabled"},
])
async def test_api_saves_only_selected_types_and_proof(database, monkeypatch, selected):
    user, claim = await offer(database)
    app = FastAPI()
    app.include_router(sms.router)
    monkeypatch.setattr(sms, "db", database)
    async def account(_request):
        return await database.users.find_one({"user_id": "member"})
    monkeypatch.setattr(sms, "_get_user", account)
    sender = AsyncMock(return_value={"status": "queued", "sid": "SM-selected"})
    monkeypatch.setattr(sms, "send_sms_async", sender)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # Omitted categories must be OFF, never silently enrolled.
        response = await client.post("/api/sms/onboarding/opt-in", json={
            "phone": PHONE, "prompt_id": claim["prompt_id"], "consent": True,
            **{key: True for key in selected},
        })
        if not selected:
            assert response.status_code == 400
            sender.assert_not_awaited()
            assert await database.sms_optins.count_documents({}) == 0
            assert not (await account(None)).get("sms_consent")
            return
        assert response.status_code == 200, response.text
        saved = (await client.get("/api/sms/preferences")).json()
        expected = {key: key in selected for key in flow.CATEGORY_FIELDS}
        assert {key: saved[key] for key in flow.CATEGORY_FIELDS} == expected
        proof = await database.sms_optins.find_one({"user_id": "member"})
        assert proof["categories"] == expected
        # A retry cannot change the frozen choices or resend confirmation.
        assert (await client.post("/api/sms/onboarding/opt-in", json={
            "phone": PHONE, "prompt_id": claim["prompt_id"], "consent": True,
            **{key: True for key in flow.CATEGORY_FIELDS},
        })).status_code == 409
        sender.assert_awaited_once()
        saved = (await client.get("/api/sms/preferences")).json()
        assert {key: saved[key] for key in flow.CATEGORY_FIELDS} == expected
        # Later edits still work through the existing Preferences endpoint.
        updated = await client.put("/api/sms/preferences", json={
            "sms_consent": True, **{key: False for key in flow.CATEGORY_FIELDS},
        })
        assert updated.status_code == 200
        saved = (await client.get("/api/sms/preferences")).json()
        assert all(saved[key] is False for key in flow.CATEGORY_FIELDS)


@pytest.mark.asyncio
async def test_old_pending_all_types_invitation_refreshes_without_another_attempt(database):
    user, claim = await offer(database)
    state = dict(user["sms_onboarding_prompt"])
    state.pop("category_choice_version")
    await database.users.update_one({"user_id": "member"}, {"$set": {"sms_onboarding_prompt": state}})
    user = await database.users.find_one({"user_id": "member"})
    with pytest.raises(HTTPException) as error:
        await flow.opt_in(database, user, claim["prompt_id"], PHONE, preferences(user), AsyncMock(), NOW)
    assert error.value.status_code == 409
    refreshed = await flow.mark_shown(database, user, 1, NOW)
    assert refreshed["prompt_id"] != claim["prompt_id"]
    assert refreshed["attempt"] == 1
    assert refreshed["consent_text"] == flow.CONSENT_TEXT
    assert await database.sms_optins.count_documents({}) == 0


@pytest.mark.asyncio
async def test_prompt_endpoints_require_authentication():
    app = FastAPI()
    app.include_router(sms.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get("/api/sms/onboarding")).status_code == 401
        for suffix, payload in [
            ("shown", {"attempt": 1}), ("not-now", {"prompt_id": "test"}),
            ("opt-in", {"prompt_id": "test", "phone": PHONE, "consent": True}),
        ]:
            assert (await client.post("/api/sms/onboarding/" + suffix, json=payload)).status_code == 401


@pytest.mark.asyncio
async def test_confirmation_verbatim_opt_in_does_not_change_existing_sms_branding(monkeypatch):
    from sms import service
    provider = MagicMock()
    provider.messages.create.return_value = SimpleNamespace(sid="SM-test", status="queued")
    monkeypatch.setattr(service, "_get_client", lambda: (provider, "+15555550100"))
    await service.send_sms_async(PHONE, flow.CONFIRMATION_TEXT, preserve_body=True)
    assert provider.messages.create.call_args.kwargs["body"] == flow.CONFIRMATION_TEXT
    await service.send_sms_async(PHONE, "Existing reminder")
    assert provider.messages.create.call_args.kwargs["body"] == service.brand_sms_body("Existing reminder")

"""Real HTTP regression checks against the disposable local application."""
import os
import uuid
import asyncio
import hashlib
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
ORG = "partner_org_fulton_grace"
pytestmark = pytest.mark.usefixtures("local_test_server")


def headers(uid):
    token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                       os.environ["JWT_SECRET"], algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def call(method, path, uid=None, **kwargs):
    return requests.request(method, f"{BASE}/api/{path}",
                            headers=headers(uid) if uid else {}, timeout=25, **kwargs)


@pytest.fixture
def people(db):
    prefix = "TEST_fg_" + uuid.uuid4().hex[:9]
    ids = {role: f"{prefix}_{role}" for role in ("admin", "mentor", "agent", "other", "outsider")}
    for role, uid in ids.items():
        db.users.insert_one({"user_id": uid, "name": role.title(),
                             "email": f"{uid}@{'gmail.com' if role == 'outsider' else 'fultongrace.com'}", "subscription_tier": "free"})
        if role != "outsider":
            email = f"{uid}@fultongrace.com".lower()
            db.verified_login_emails.insert_one({
                "_id": uid, "user_id": uid,
                "email_hash": hashlib.sha256(email.encode()).hexdigest(),
            })
    for role in ("admin", "mentor"):
        db.partner_memberships.insert_one({"organization_id": ORG, "user_id": ids[role],
                                            "role": role, "status": "active"})
    yield ids
    all_ids = list(ids.values())
    db.users.delete_many({"user_id": {"$in": all_ids}})
    db.partner_memberships.delete_many({"user_id": {"$in": all_ids}})
    db.partner_code_redemptions.delete_many({"user_id": {"$in": all_ids}})
    db.commitments.delete_many({"user_id": {"$in": all_ids}})
    db.partner_assignments.delete_many({"mentor_id": {"$in": all_ids}})
    db.verified_login_emails.delete_many({"user_id": {"$in": all_ids}})


def test_bootstrap_public_config_and_private_codes(people, db):
    public = call("GET", "partner-organizations/slug/fulton-grace")
    assert public.status_code == 200
    org = public.json()
    assert org["program_style"] == "brokerage"
    assert org["branding_mode"] == "white_label"
    assert org["primary_color"] == "#043B87"
    assert org["complimentary_pro"] is True
    assert org["monthly_code_limits"] == {"member": 60, "mentor": 10, "admin": 5}
    assert "code_generations" not in org
    assert call("GET", f"partner-organizations/{ORG}/monthly-codes", people["outsider"]).status_code == 403
    assert db.scheduled_rooms.count_documents({"id": "fulton-grace-office-hours"}) == 1


def test_bootstrap_is_idempotent_and_hours_have_one_configuration(db, monkeypatch):
    from motor.motor_asyncio import AsyncIOMotorClient
    from services.brokerage_programs import bootstrap_fulton_grace, OFFICE_HOURS

    name = db.name + "_fg_bootstrap"
    async def exercise():
        client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
        isolated = client[name]
        await isolated.users.insert_one({"user_id": "owner", "email": "peter@1691inc.com"})
        await isolated.partner_memberships.insert_one({
            "organization_id": ORG, "user_id": "owner", "role": "member", "status": "inactive",
        })
        await bootstrap_fulton_grace(isolated)
        await isolated.partner_organizations.update_one({"slug": "fulton-grace"}, {"$set": {
            "name": "Custom branding", "primary_color": "#123456",
            "logo_url": "/brands/custom-fg.png", "monthly_codes_enabled": True,
            "access_mode": "monthly_codes",
        }})
        monkeypatch.setitem(OFFICE_HOURS, "start_local_time", "09:00")
        await bootstrap_fulton_grace(isolated)
        assert await isolated.partner_organizations.count_documents({}) == 1
        assert await isolated.scheduled_rooms.count_documents({}) == 1
        org = await isolated.partner_organizations.find_one({"slug": "fulton-grace"})
        assert org["name"] == "Fulton Grace Focus"
        assert org["primary_color"] == "#123456"
        assert org["logo_url"] == "/brands/custom-fg.png"
        assert org["monthly_codes_enabled"] is False
        assert org["access_mode"] == "verified_email_domain"
        assert org["office_hours_label"] == "Office hours: Mondays and Wednesdays, 9–10 AM Central"
        room = await isolated.scheduled_rooms.find_one({"id": "fulton-grace-office-hours"})
        assert room["recurrence"]["start_local_time"] == "09:00"
        assert await isolated.partner_memberships.find_one({
            "organization_id": ORG, "user_id": "owner", "role": "admin", "status": "active",
        })
        client.close()
    try:
        asyncio.run(exercise())
    finally:
        db.client.drop_database(name)


def test_verified_domain_invoice_entitlement_and_active_brand(people, db):
    codes = call("GET", f"partner-organizations/{ORG}/monthly-codes", people["admin"]).json()["codes"]
    assert codes == []
    for _ in range(2):
        response = call("GET", "partner-organizations/mine", people["agent"])
        assert response.status_code == 200, response.text
    active = call("GET", "partner-organizations/active-brand", people["agent"]).json()
    assert active["organization"]["organization_id"] == ORG
    assert active["membership"]["role"] == "member"
    # Organization Pro is not a personal trial or a permanent global grant.
    user = db.users.find_one({"user_id": people["agent"]})
    assert not user.get("workspace_trial_started_at")
    assert not user.get("trial_expires_at")
    assert not user.get("partner_complimentary_grants")
    assert not user.get("stripe_subscription_id")
    assert call("GET", "partner-organizations/active-brand", people["outsider"]).json()["organization"] is None
    db.users.update_one({"user_id": people["other"]}, {"$set": {"email": "outsider@example.test"}})
    assert call("POST", "partner-organizations/codes/redeem", people["other"],
                json={"code": "fulton-grace-mem-AAAAAAAAAAA"}).status_code == 403


def test_office_hours_membership_details_join_and_calendar(people, db):
    room = "fulton-grace-office-hours"
    for path in (f"scheduled-rooms/public/{room}", f"scheduled-rooms/{room}/ics"):
        assert call("GET", path).status_code == 404
        assert call("GET", path, people["outsider"]).status_code == 404
        assert call("GET", path, people["admin"]).status_code == 200
    outsider = call("POST", "scheduled-rooms/join", people["outsider"],
                    json={"scheduled_room_id": room})
    assert outsider.status_code == 404
    member_list = call("GET", "scheduled-rooms", people["admin"]).json()["scheduled_rooms"]
    assert any(r["id"] == room and r["organization_name"] == "Fulton Grace Focus" for r in member_list)
    outsider_list = call("GET", "scheduled-rooms", people["outsider"]).json()["scheduled_rooms"]
    assert all(r["id"] != room for r in outsider_list)


def test_leadership_daily_weekly_and_assigned_team_lead_scope(people, db):
    now = datetime.now(timezone.utc).isoformat()
    for role in ("agent", "other"):
        db.partner_memberships.insert_one({"organization_id": ORG, "user_id": people[role],
                                           "role": "member", "status": "active"})
        db.commitments.insert_one({"id": people[role], "user_id": people[role],
                                   "title": f"Call five clients {role}", "completed": True, "completed_at": now})
    db.partner_assignments.insert_one({"organization_id": ORG, "mentor_id": people["mentor"],
                                       "member_id": people["agent"], "status": "active"})
    path = f"partner-organizations/{ORG}/execution-summary"
    assert call("GET", path, people["agent"]).status_code == 403
    leader = call("GET", path, people["admin"])
    assert leader.status_code == 200, leader.text
    assert {r["user_id"] for r in leader.json()["agents"]} >= {people["agent"], people["other"]}
    mentor = call("GET", path, people["mentor"]).json()["agents"]
    assert [r["user_id"] for r in mentor] == [people["agent"]]
    assert mentor[0]["week"]["completed_commitments"] == 1
    assert mentor[0]["commitments"][0]["title"] == "Call five clients agent"
    assert call("GET", path + "?date=not-a-date", people["admin"]).status_code == 422


def test_retired_model_resolves_to_replacement():
    from emergentintegrations.llm.chat import LlmChat
    for model in ("claude-sonnet-4-5", "claude-sonnet-4-5-20250929"):
        chat = LlmChat(api_key="test", session_id="test", system_message="").with_model("anthropic", model)
        assert chat.model == "claude-sonnet-5-5"
    chat = LlmChat(api_key="test", session_id="test", system_message="").with_model("anthropic", "claude-3-haiku")
    assert chat.model == "claude-3-haiku"

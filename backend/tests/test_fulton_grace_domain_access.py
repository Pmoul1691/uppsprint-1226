"""Real local HTTP admission and management, plus isolated seat-outbox checks."""
import asyncio
import hashlib
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import jwt
import pytest
import requests

from test_fulton_grace_partner import call, headers, ORG, BASE, people

pytestmark = pytest.mark.usefixtures("local_test_server")


def click_link(database, uid, email):
    now = datetime.now(timezone.utc)
    nonce = secrets.token_urlsafe(24)
    database.magic_email_tokens.insert_one({
        "email": email.lower(), "nonce": nonce, "status": "unused",
        "expires_at": now + timedelta(minutes=10),
        "final_destination": "https://fultongrace.upsprint.io/",
    })
    token = jwt.encode({"email": email.lower(), "nonce": nonce, "magic_email": True,
                        "exp": now + timedelta(minutes=10)}, os.environ["JWT_SECRET"], algorithm="HS256")
    response = requests.get(f"{BASE}/api/auth/email-link/consume/{token}",
                            headers={"X-Forwarded-Host": "fultongrace.upsprint.io"},
                            allow_redirects=False, timeout=25)
    assert response.status_code in (200, 302, 307)
    return response


@pytest.mark.parametrize("email,eligible", [
    ("Agent@FultonGrace.COM", True), ("agent@gmail.com", False),
    ("agent@fultongrace.co", False), ("agent@sub.fultongrace.com", False),
    ("agent@fultongrace.com.evil.net", False), ("agent@evilfultongrace.com", False),
])
def test_only_clicked_exact_domain_email_enrolls_without_a_trial(db, email, eligible):
    uid = "TEST_fg_domain_" + uuid.uuid4().hex
    db.users.insert_one({"user_id": uid, "email": email, "name": "Test Agent",
                         "subscription_tier": "free", "subscription_status": "active"})
    try:
        before = requests.get(f"{BASE}/api/auth/me", headers={
            **headers(uid), "X-Forwarded-Host": "fultongrace.upsprint.io"}, timeout=25)
        assert before.status_code == 200
        assert not db.partner_memberships.find_one({"organization_id": ORG, "user_id": uid})
        for _ in range(2):
            click_link(db, uid, email)
        membership = db.partner_memberships.find_one({"organization_id": ORG, "user_id": uid})
        assert bool(membership) == eligible
        if eligible:
            assert membership["role"] == "member" and membership["status"] == "active"
            assert db.partner_memberships.count_documents({"organization_id": ORG, "user_id": uid}) == 1
        saved = db.users.find_one({"user_id": uid})
        assert not saved.get("workspace_trial_started_at")
        assert not saved.get("trial_expires_at")
        assert saved["subscription_tier"] == "free"
        effective = requests.get(f"{BASE}/api/auth/me", headers={
            **headers(uid), "X-Forwarded-Host": "fultongrace.upsprint.io"}, timeout=25).json()
        assert effective["entitlements"]["pro"] is eligible
        assert db.users.count_documents({"email": {"$regex": "^" + email.replace(".", r"\.") + "$", "$options": "i"}}) == 1
    finally:
        # Magic-link signup of a refused domain still has a normal account,
        # never an organization membership or a personal trial on this host.
        ids = [u["user_id"] for u in db.users.find({"email": {"$regex": "^" + email.replace(".", r"\.") + "$", "$options": "i"}})]
        for collection in ("users", "partner_memberships", "verified_login_emails", "login_attempts"):
            db[collection].delete_many({"user_id": {"$in": ids}})


def test_role_changes_removal_and_explicit_restore(people, db):
    agent, leader, mentor = people["agent"], people["admin"], people["mentor"]
    call("GET", "partner-organizations/mine", agent).raise_for_status()
    path = f"partner-organizations/{ORG}/members/{agent}"
    db.users.update_one({"user_id": agent}, {"$set": {
        "promo_code_redeemed": "FGR", "subscription_tier": "pro", "subscription_status": "active",
    }})
    assert call("PATCH", path, agent, json={"role": "admin"}).status_code == 403
    assert call("PATCH", path, mentor, json={"role": "admin"}).status_code == 403
    call("PATCH", path, leader, json={"role": "mentor"}).raise_for_status()
    user = db.users.find_one({"user_id": agent})
    click_link(db, agent, user["email"])
    assert db.partner_memberships.find_one({"organization_id": ORG, "user_id": agent})["role"] == "mentor"
    call("PATCH", path, leader, json={"status": "removed"}).raise_for_status()
    click_link(db, agent, user["email"])
    member = db.partner_memberships.find_one({"organization_id": ORG, "user_id": agent})
    assert member["status"] == "removed"
    assert db.users.find_one({"user_id": agent})["subscription_tier"] == "free"
    refused = requests.get(f"{BASE}/api/partner-organizations/active-brand", headers={
        **headers(agent), "X-Forwarded-Host": "fultongrace.upsprint.io"}, timeout=25)
    assert not refused.json()["organization"]
    effective = requests.get(f"{BASE}/api/auth/me", headers={
        **headers(agent), "X-Forwarded-Host": "fultongrace.upsprint.io"}, timeout=25).json()
    assert effective["entitlements"]["pro"] is False
    call("PATCH", path, leader, json={"status": "active", "role": "member"}).raise_for_status()
    assert call("GET", "partner-organizations/active-brand", agent).json()["membership"]["role"] == "member"


def test_monthly_and_legacy_fgr_codes_cannot_grant_access(people):
    assert call("GET", f"partner-organizations/{ORG}/monthly-codes", people["admin"]).json()["codes"] == []
    assert call("POST", f"partner-organizations/{ORG}/monthly-codes/admin/rotate", people["admin"]).status_code == 403
    assert call("POST", "partner-organizations/codes/redeem", people["agent"],
                json={"code": "fulton-grace-adm-AAAAAAAAAAA"}).status_code == 403
    assert call("POST", "promo/redeem", people["agent"], json={"code": "FGR"}).status_code == 410


def test_seat_threshold_is_not_a_gate_and_alerts_are_once_per_new_count(db, monkeypatch):
    from motor.motor_asyncio import AsyncIOMotorClient
    from services.fulton_grace_access import track_seats, seats, deliver_alerts, record_verified_login
    from services.brokerage_programs import bootstrap_fulton_grace
    name = db.name + "_fg_seats"
    monkeypatch.setattr("services.admin_login_alerts._is_production", lambda: False)
    async def exercise():
        client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
        database = client[name]
        try:
            await bootstrap_fulton_grace(database)
            await database.partner_memberships.insert_many([
                {"organization_id": ORG, "user_id": f"seat-{i}", "role": "member", "status": "active"} for i in range(50)
            ] + [{"organization_id": ORG, "user_id": "leader", "role": "admin", "status": "active"}])
            user = {"user_id": "seat-51", "email": "seat51@fultongrace.com"}
            await database.users.insert_one(user)
            await record_verified_login(database, user, False)
            assert (await seats(database))["active_agents"] == 50
            await record_verified_login(database, user, True)
            assert (await seats(database))["label"] == "51 of 50 seats"
            from services.white_label_spaces import inventory
            assert (await inventory(database))["spaces"][0]["seats"]["label"] == "51 of 50 seats"
            await asyncio.gather(*(track_seats(database) for _ in range(4)))
            assert await database.fulton_grace_seat_alerts.count_documents({}) == 1
            await database.partner_memberships.update_one({"user_id": "seat-0"}, {"$set": {"status": "removed"}})
            await track_seats(database)
            await database.partner_memberships.update_one({"user_id": "seat-0"}, {"$set": {"status": "active"}})
            await track_seats(database)
            assert await database.fulton_grace_seat_alerts.count_documents({}) == 1
            await database.partner_memberships.insert_one({"organization_id": ORG, "user_id": "seat-52", "role": "member", "status": "active"})
            await track_seats(database)
            assert await database.fulton_grace_seat_alerts.count_documents({}) == 2
            send = AsyncMock(return_value={"status": "sent"})
            monkeypatch.setattr("emails.service.get_email_service", lambda: SimpleNamespace(send_email_async=send))
            await deliver_alerts(database)
            assert send.await_count == 0  # Development never sends.
            monkeypatch.setattr("services.admin_login_alerts._is_production", lambda: True)
            await asyncio.gather(deliver_alerts(database), deliver_alerts(database))
            await deliver_alerts(database)
            assert send.await_count == 2
            assert {c.kwargs["idempotency_key"] for c in send.await_args_list} == {"fulton-grace-seats:51", "fulton-grace-seats:52"}
            assert all(c.kwargs["to"][0].email == "peter@1691inc.com" for c in send.await_args_list)
        finally:
            client.close()
    try:
        asyncio.run(exercise())
    finally:
        db.client.drop_database(name)

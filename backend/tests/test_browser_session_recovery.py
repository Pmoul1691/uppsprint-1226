"""HTTP tests use the disposable local DB and throwaway signing key."""
import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
import requests

from services.auth_handoff import redirect_session
from test_fulton_grace_partner import people  # noqa: F401

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
ORIGIN = "https://fultongrace.upsprint.io"
HEADERS = {"Origin": ORIGIN, "X-Forwarded-Host": "fultongrace.upsprint.io"}
pytestmark = pytest.mark.usefixtures("local_test_server")


def token_for(uid, seconds=3600):
    return jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(seconds=seconds)},
                      os.environ["JWT_SECRET"], algorithm="HS256")


def recover(token, headers=None):
    return requests.post(BASE + "/api/auth/recover", headers=headers or HEADERS,
                         cookies={"auth_token": token}, timeout=20)


@pytest.mark.parametrize("role", ["agent", "admin"])
def test_recovery_preserves_identity_expiry_and_access(people, db, role):
    token = token_for(people[role])
    response = recover(token)
    assert response.status_code == 200, response.text
    assert response.json() == {"token": token}
    assert response.headers["cache-control"] == "no-store"
    user = requests.get(BASE + "/api/auth/me", headers={
        **HEADERS, "Authorization": "Bearer " + response.json()["token"],
    }, timeout=20)
    assert user.status_code == 200
    assert user.json()["user_id"] == people[role]
    if role == "agent":
        assert user.json()["entitlements"]["pro"] is True


@pytest.mark.parametrize("bad", ["expired", "malformed", "unknown", "wrong-key"])
def test_invalid_cookie_cannot_recover(people, bad):
    token = {
        "expired": token_for(people["agent"], -60),
        "malformed": "not-a-jwt",
        "unknown": token_for("TEST_missing_" + uuid.uuid4().hex),
        "wrong-key": jwt.encode({"user_id": people["agent"], "exp": 9999999999},
                                "test-wrong-key", algorithm="HS256"),
    }[bad]
    assert recover(token).status_code == 401


@pytest.mark.parametrize("headers", [
    {"X-Forwarded-Host": "fultongrace.upsprint.io"},
    {**HEADERS, "Origin": "https://evil.example"},
    {**HEADERS, "Origin": "https://upsprint.io"},
    {**HEADERS, "X-Forwarded-Host": "oneday.upsprint.io"},
    {**HEADERS, "X-Forwarded-Host": "fultongrace.upsprint.io.evil.example"},
])
def test_other_origins_and_hosts_cannot_recover(people, headers):
    assert recover(token_for(people["agent"]), headers).status_code == 403


def test_removed_member_stays_removed_after_recovery(people, db):
    db.partner_memberships.insert_one({
        "organization_id": "partner_org_fulton_grace", "user_id": people["agent"],
        "status": "removed", "role": "member",
    })
    response = recover(token_for(people["agent"]))
    assert response.status_code == 200  # login is distinct from organization admission
    user = requests.get(BASE + "/api/auth/me", headers={
        **HEADERS, "Authorization": "Bearer " + response.json()["token"],
    }, timeout=20).json()
    assert user["entitlements"]["pro"] is False
    assert db.partner_memberships.find_one({"user_id": people["agent"]})["status"] == "removed"


def test_database_session_cookie_still_authenticates(people, db):
    token = "TEST_opaque_" + uuid.uuid4().hex
    db.user_sessions.insert_one({"session_token": token, "user_id": people["agent"],
                                "expires_at": datetime.now(timezone.utc) + timedelta(hours=1)})
    response = requests.get(BASE + "/api/auth/me", headers=HEADERS,
                            cookies={"session_token": token}, timeout=20)
    assert response.status_code == 200
    assert response.json()["user_id"] == people["agent"]


def test_successful_fg_handoff_sets_host_only_secure_backup(people):
    import server
    token = token_for(people["agent"])
    response = asyncio.run(redirect_session(server.db, ORIGIN, token))
    code = parse_qs(urlsplit(response.headers["location"]).fragment)["code"][0]
    exchanged = requests.post(BASE + "/api/auth/handoff", headers=HEADERS,
                              json={"code": code}, timeout=20)
    assert exchanged.status_code == 200
    cookie = exchanged.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=lax" in cookie
    assert "domain=" not in cookie


def test_cookie_is_not_new_authority_for_mutations(people):
    # Recovery explicitly re-establishes Bearer. Do not widen all write routes
    # to accept auth_token (and thereby silently add a CSRF-sensitive path).
    response = requests.post(BASE + "/api/commitments", headers=HEADERS,
                              cookies={"auth_token": token_for(people["agent"])},
                              json={"title": "Must not be created from cookie"}, timeout=20)
    assert response.status_code == 401


@pytest.mark.parametrize("origin", [
    "https://upsprint.io", ORIGIN, "https://oneday.upsprint.io",
    "https://soberfounders.upsprint.io",
])
def test_all_hosts_read_legacy_jwt_cookie_and_recover_original_bearer(people, origin):
    headers = {"Origin": origin, "X-Forwarded-Host": urlsplit(origin).netloc}
    token = token_for(people["agent"])
    response = requests.get(BASE + "/api/auth/me", headers=headers,
                            cookies={"auth_token": token}, timeout=20)
    assert response.status_code == 200, response.text
    assert response.headers["X-Session-Recovery"] == "required"
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json()["user_id"] == people["agent"]
    restored = recover(token, headers)
    assert restored.status_code == 200, restored.text
    assert restored.json()["token"] == token


def test_valid_bearer_wins_and_invalid_explicit_bearer_does_not_use_cookie(people):
    cookie = token_for(people["agent"])
    for bearer, expected in [(token_for(people["admin"]), 200), ("invalid", 401)]:
        response = requests.get(BASE + "/api/auth/me", headers={
            **HEADERS, "Authorization": "Bearer " + bearer,
        }, cookies={"auth_token": cookie}, timeout=20)
        assert response.status_code == expected
        if expected == 200:
            assert response.json()["user_id"] == people["admin"]
            assert "X-Session-Recovery" not in response.headers


def test_opaque_session_wins_over_jwt_cookie(people, db):
    session = "TEST_precedence_" + uuid.uuid4().hex
    db.user_sessions.insert_one({"session_token": session, "user_id": people["admin"],
                                "expires_at": datetime.now(timezone.utc) + timedelta(hours=1)})
    response = requests.get(BASE + "/api/auth/me", headers=HEADERS,
                            cookies={"session_token": session, "auth_token": token_for(people["agent"])},
                            timeout=20)
    assert response.status_code == 200
    assert response.json()["user_id"] == people["admin"]
    assert "X-Session-Recovery" not in response.headers


def test_recovery_refuses_explicit_bearer_identity_switch(people):
    response = requests.post(BASE + "/api/auth/recover",
                             headers={**HEADERS, "Authorization": "Bearer invalid"},
                             cookies={"auth_token": token_for(people["agent"])}, timeout=20)
    assert response.status_code == 400


def test_database_outage_is_not_misreported_as_invalid_bearer(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock
    from pymongo.errors import ServerSelectionTimeoutError
    import server
    monkeypatch.setattr(server, "db", SimpleNamespace(users=SimpleNamespace(
        find_one=AsyncMock(side_effect=ServerSelectionTimeoutError("test outage")))))
    request = SimpleNamespace(cookies={}, headers={"Authorization": "Bearer " + token_for("TEST_outage")})
    with pytest.raises(ServerSelectionTimeoutError):
        asyncio.run(server.get_user_from_request(request))

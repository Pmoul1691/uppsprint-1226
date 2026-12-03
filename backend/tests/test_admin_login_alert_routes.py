"""Route regressions for legacy authentication login-alert wiring.

The shared test harness forces ADMIN_LOGIN_SMS_ALERTS=false and removes all
Twilio credentials, so these success-path checks can never send a real SMS.
"""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import jwt
import pytest
import requests
from fastapi import Response
from starlette.requests import Request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.fixture(autouse=True)
def _cleanup(db):
    yield
    db.users.delete_many({"email": {"$regex": "^login_alert_route_"}})
    db.failed_logins.delete_many({"email": {"$regex": "^login_alert_route_"}})
    db.login_attempts.delete_many({"email": {"$regex": "^login_alert_route_"}})


def test_retired_registration_cannot_create_a_password_login():
    email = "login_alert_route_password@example.com"
    registration = requests.post(
        f"{BASE_URL}/api/auth/register",
        json={
            "email": email,
            "password": "StrongPassword123!",
            "name": "Jordan Member",
        },
        timeout=15,
    )
    assert registration.status_code == 410
    assert "Google or an email link" in registration.json()["detail"]

    login = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": email, "password": "StrongPassword123!"},
        timeout=15,
    )
    assert login.status_code == 401
    assert login.json()["detail"] == "Invalid credentials"


def test_legacy_magic_link_still_returns_success(db):
    email = "login_alert_route_legacy_magic@example.com"
    user_id = "user_login_alert_legacy"
    db.users.insert_one(
        {
            "user_id": user_id,
            "email": email,
            "name": "Jordan Member",
            "phone": "+15559990000",
            "auth_type": "magic_link",
            "subscription_tier": "trial",
        }
    )
    token = jwt.encode(
        {
            "magic": True,
            "user_id": user_id,
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    response = requests.get(
        f"{BASE_URL}/api/auth/magic-link/{token}",
        allow_redirects=False,
        timeout=15,
    )
    assert response.status_code == 200, response.text
    assert "Signing you in" in response.text


class _MagicTokenCollection:
    async def find_one_and_update(self, *_args, **_kwargs):
        return {
            "email": "login_alert_route_email_magic@example.com",
            "nonce": "nonce-ok",
            "status": "unused",
        }


class _MagicUsers:
    async def find_one(self, *_args, **_kwargs):
        return {
            "user_id": "user_login_alert_email_magic",
            "email": "login_alert_route_email_magic@example.com",
            "name": "Jordan Member",
            "phone": "+15559990000",
            "auth_type": "magic_link",
            "auth_methods": ["magic_link"],
        }

    async def update_one(self, *_args, **_kwargs):
        return SimpleNamespace(modified_count=1)


class _MagicLoginAttempts:
    async def insert_one(self, _doc):
        return SimpleNamespace(inserted_id="ok")


def test_email_magic_link_survives_underlying_scheduler_failure(monkeypatch):
    import routes.magic_link as magic_link_module

    fake_db = SimpleNamespace(
        magic_email_tokens=_MagicTokenCollection(),
        users=_MagicUsers(),
        login_attempts=_MagicLoginAttempts(),
    )
    monkeypatch.setattr(magic_link_module, "_db", fake_db)
    token = jwt.encode(
        {
            "email": "login_alert_route_email_magic@example.com",
            "nonce": "nonce-ok",
            "magic_email": True,
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        magic_link_module.JWT_SECRET,
        algorithm=magic_link_module.JWT_ALGORITHM,
    )
    scope = {
        "type": "http",
        "method": "GET",
        "path": f"/api/auth/email-link/consume/{token}",
        "query_string": b"",
        "headers": [(b"host", b"upsprint.io")],
        "client": ("127.0.0.1", 1234),
    }
    with patch(
        "services.admin_login_alerts.schedule_admin_login_alert",
        side_effect=RuntimeError("scheduler unavailable"),
    ):
        result = asyncio.run(
            magic_link_module.consume_magic_link(token, Request(scope))
        )

    assert result.status_code == 200
    assert "Signing you in" in result.body.decode()


class _Collection:
    def __init__(self, *, found=None):
        self.found = found

    async def find_one_and_delete(self, _query):
        return self.found

    async def find_one(self, _query, _projection=None):
        return self.found

    async def update_one(self, *_args, **_kwargs):
        return SimpleNamespace(modified_count=1)

    async def insert_one(self, _doc):
        return SimpleNamespace(inserted_id="ok")


class _OAuthResponse:
    status_code = 200
    text = "ok"

    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


class _OAuthClient:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def post(self, *_args, **_kwargs):
        return _OAuthResponse(
            {"access_token": "access", "refresh_token": "refresh", "expires_in": 3600}
        )

    async def get(self, *_args, **_kwargs):
        return _OAuthResponse(
            {
                "email": "login_alert_route_google@example.com",
                "name": "Jordan Member",
                "picture": "",
                "id": "google-id",
            }
        )


def test_google_callback_survives_underlying_scheduler_failure(monkeypatch):
    import httpx
    import server

    existing_user = {
        "user_id": "user_login_alert_google",
        "email": "login_alert_route_google@example.com",
        "name": "Jordan Member",
        "phone": "+15559990000",
        "auth_type": "google",
    }
    fake_db = SimpleNamespace(
        oauth_states=_Collection(
            found={
                "state": "state-ok",
                "redirect_uri": "https://upsprint.io/api/auth/google/callback",
                "final_destination": "https://upsprint.io/app",
            }
        ),
        users=_Collection(found=existing_user),
        google_tokens=_Collection(),
        login_attempts=_Collection(),
        auth_handoffs=_Collection(),
    )
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/api/auth/google/callback",
        "query_string": b"code=code-ok&state=state-ok",
        "headers": [(b"host", b"upsprint.io")],
        "client": ("127.0.0.1", 1234),
        "session": {},
    }
    request = Request(scope)

    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(httpx, "AsyncClient", _OAuthClient)
    monkeypatch.setattr(server, "create_jwt_token", lambda *_args: "session-jwt")

    with patch(
        "services.admin_login_alerts.schedule_admin_login_alert",
        side_effect=RuntimeError("scheduler unavailable"),
    ):
        result = asyncio.run(server.google_callback(request, Response()))

    assert result.status_code in (302, 307)
    assert "/auth/callback#code=" in result.headers["location"]
    assert "session-jwt" not in result.headers["location"]
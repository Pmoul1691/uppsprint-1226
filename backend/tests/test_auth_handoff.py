"""Real local HTTP exchange tests. No provider credentials or live sessions."""
import asyncio
import hashlib
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
import requests

from services.auth_handoff import redirect_session

ORIGIN = "https://upsprint.io"
BASE = os.environ["REACT_APP_BACKEND_URL"]


def issue(**kwargs):
    import server
    token = server.create_jwt_token("test_handoff", "test_handoff@example.com")
    response = asyncio.run(redirect_session(server.db, ORIGIN, token, **kwargs))
    location = response.headers["location"]
    parsed = urlsplit(location)
    assert not parsed.query
    assert token not in location
    assert set(parse_qs(parsed.fragment)) == {"code"}
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    return parse_qs(parsed.fragment)["code"][0], token


def exchange(code, origin=ORIGIN):
    return requests.post(BASE + "/api/auth/handoff", json={"code": code},
                         headers={"Origin": origin} if origin else {}, timeout=15)


@pytest.mark.usefixtures("local_test_server")
def test_real_exchange_preserves_jwt_duration_and_consumes_once(db):
    code, token = issue(is_new=True, method="magic_link", next_path="/mentor/invite?step=2")
    stored = db.auth_handoffs.find_one({"_id": hashlib.sha256(code.encode()).hexdigest()})
    assert code not in str(stored)
    assert 0 < (stored["expires_at"].replace(tzinfo=timezone.utc) - datetime.now(timezone.utc)).total_seconds() <= 90
    result = exchange(code)
    assert result.status_code == 200
    assert result.headers["cache-control"] == "no-store"
    assert result.headers["referrer-policy"] == "no-referrer"
    assert result.json() == {
        "token": token, "is_new_user": True, "auth_method": "magic_link",
        "next_path": "/mentor/invite?step=2",
    }
    claims = jwt.decode(result.json()["token"], os.environ["JWT_SECRET"], algorithms=["HS256"])
    import server
    assert claims["exp"] - claims["iat"] == server.JWT_EXPIRATION_DAYS * 86400
    assert exchange(code).status_code == 401


@pytest.mark.usefixtures("local_test_server")
def test_concurrent_replay_only_one_request_succeeds():
    code, _ = issue()
    with ThreadPoolExecutor(max_workers=6) as workers:
        responses = list(workers.map(lambda _: exchange(code).status_code, range(6)))
    assert sorted(responses) == [200, 401, 401, 401, 401, 401]


@pytest.mark.usefixtures("local_test_server")
@pytest.mark.parametrize("origin", [None, "https://evil.example", "https://www.upsprint.io", ORIGIN + ":444"])
def test_missing_or_wrong_origin_cannot_consume_code(origin):
    code, _ = issue()
    assert exchange(code, origin).status_code == 401
    assert exchange(code).status_code == 200


@pytest.mark.usefixtures("local_test_server")
def test_expiry_enforced_before_ttl_cleanup(db):
    code, _ = issue()
    db.auth_handoffs.update_one({"_id": hashlib.sha256(code.encode()).hexdigest()},
                               {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}})
    assert exchange(code).status_code == 401


@pytest.mark.usefixtures("local_test_server")
@pytest.mark.parametrize("code", [None, "", "unknown" * 5, {}, ["bad"]])
def test_invalid_code_does_not_authenticate(code):
    assert exchange(code).status_code == 401


def test_untrusted_redirect_cannot_receive_handoff():
    import server
    with pytest.raises(Exception) as error:
        asyncio.run(redirect_session(server.db, "https://evil.example", "not-a-real-token"))
    assert error.value.status_code == 400


@pytest.mark.usefixtures("local_test_server")
def test_legacy_magic_link_is_one_time_and_never_redirects_with_session(db):
    db.users.insert_one({"user_id": "test_legacy_handoff", "email": "test_legacy_handoff@example.com"})
    token = jwt.encode({
        "magic": True, "user_id": "test_legacy_handoff",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
    }, os.environ["JWT_SECRET"], algorithm="HS256")
    path = BASE + "/api/auth/magic-link/" + token
    response = requests.get(path, allow_redirects=False, timeout=15)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "window.location.replace('/app')" in response.text
    replay = requests.get(path, allow_redirects=False, timeout=15)
    assert "magic_error=already_used" in replay.headers["location"]
    assert "token=" not in replay.headers["location"]


@pytest.mark.parametrize("origin", [
    "https://upsprint.io", "https://oneday.upsprint.io",
    "https://soberfounders.upsprint.io", "https://fultongrace.upsprint.io",
])
@pytest.mark.parametrize("account", ["returning", "new", "linked", "link_mismatch"])
def test_google_accounts_keep_identity_and_never_log_session(monkeypatch, caplog, capsys, origin, account):
    import httpx
    import server
    from starlette.requests import Request

    user = {"user_id": "test_google_handoff", "email": "test_google_handoff@example.com"}
    state = {"state": "local-state", "redirect_uri": origin + "/api/auth/google/callback",
             "final_destination": origin + "/group-spaces/example"}
    if account.startswith("link"):
        state.update(link_user_id=user["user_id"], link_email=user["email"], link_intent_id="intent")
    users = SimpleNamespace(
        find_one=AsyncMock(side_effect=[None, user] if account == "new" else [user, user]),
        insert_one=AsyncMock(), update_one=AsyncMock(),
    )
    fake_db = SimpleNamespace(
        oauth_states=SimpleNamespace(find_one_and_delete=AsyncMock(return_value=state)),
        users=users, google_tokens=SimpleNamespace(update_one=AsyncMock()),
        google_link_intents=SimpleNamespace(update_one=AsyncMock()),
        login_attempts=SimpleNamespace(insert_one=AsyncMock()),
        auth_handoffs=SimpleNamespace(insert_one=AsyncMock()),
    )
    monkeypatch.setattr(server, "db", fake_db)
    monkeypatch.setattr(server, "_schedule_admin_login_alert", lambda *a, **kw: None)
    monkeypatch.setattr(server, "_maybe_send_welcome_email", AsyncMock())
    monkeypatch.setattr("emails.schedule_admin_new_signup", lambda *a, **kw: None)
    monkeypatch.setattr("services.fulton_grace_access.record_verified_login", AsyncMock())

    class Provider:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def post(self, *args, **kwargs):
            return httpx.Response(200, json={"access_token": "test-provider-access"})
        async def get(self, *args, **kwargs):
            return httpx.Response(200, json={
                "email": "other@example.com" if account == "link_mismatch" else user["email"],
                "name": "Test Member", "id": "test-google-id", "verified_email": True,
            })
    monkeypatch.setattr(httpx, "AsyncClient", Provider)
    caplog.set_level("INFO")
    request = Request({
        "type": "http", "method": "GET", "path": "/api/auth/google/callback",
        "query_string": b"state=local-state&code=test-provider-code",
        "headers": [(b"host", urlsplit(origin).netloc.encode())],
        "client": ("127.0.0.1", 1234), "session": {},
    })
    response = asyncio.run(server.google_callback(request, None))
    if account == "link_mismatch":
        assert response.headers["location"] == origin + "/app?google-connect=account-mismatch"
        fake_db.auth_handoffs.insert_one.assert_not_awaited()
        users.update_one.assert_not_awaited()
        return
    assert response.headers["location"].startswith(origin + "/auth/callback#code=")
    row = fake_db.auth_handoffs.insert_one.call_args.args[0]
    assert row["token"] not in response.headers["location"]
    assert row["token"] not in caplog.text + capsys.readouterr().out
    claims = jwt.decode(row["token"], os.environ["JWT_SECRET"], algorithms=["HS256"])
    assert claims["email"] == user["email"]
    assert row["is_new_user"] is (account == "new")
    if account == "new":
        assert claims["user_id"] == users.insert_one.call_args.args[0]["user_id"]
    else:
        assert claims["user_id"] == user["user_id"]
        users.insert_one.assert_not_awaited()
    if account == "linked":
        assert users.find_one.call_args_list[0].args[0] == {"user_id": user["user_id"]}

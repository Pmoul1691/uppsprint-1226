"""Google OAuth must never return credentials to a request-defined origin."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
import pytest
from starlette.requests import Request

from services.google_oauth_origins import callback_uri, request_origin, trusted_destination_origin

HOSTILE = [
    "https://attacker.example/app",
    "https://attacker.upsprint.io/app",
    "https://upsprint.io.attacker.example/app",
    "https://upsprint.io:444/app",
    "https://attacker@upsprint.io/app",
    "https://upsprint.io@attacker.example/app",
    "http://oneday.upsprint.io/app",
    "https://oneday.upsprint.io:444/app",
    "https://upsprint.io\\@attacker.example/app",
    "https://upsprint.io%2f.attacker.example/app",
    "https://[broken/app",
    "//attacker.example/app",
    "/app",
]
LEGITIMATE = [
    "https://upsprint.io", "https://www.upsprint.io",
    "https://oneday.upsprint.io", "https://fultongrace.upsprint.io",
    "https://soberfounders.upsprint.io", "https://ultradia.io",
    "https://upsprint.pro", "https://ultradians.com",
    "https://custom.example",
]


def request(query=None, *, host="attacker.example", forwarded=None, session=None):
    headers = [(b"host", host.encode()), (b"x-forwarded-proto", b"http")]
    if forwarded:
        headers.append((b"x-forwarded-host", forwarded.encode()))
    return Request({
        "type": "http", "method": "GET", "scheme": "http",
        "path": "/api/auth/google/callback", "query_string": urlencode(query or {}).encode(),
        "headers": headers, "client": ("127.0.0.1", 1234), "session": session or {},
    })


@pytest.fixture(autouse=True)
def origins(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://upsprint.io")
    monkeypatch.setenv("GOOGLE_OAUTH_TRUSTED_ORIGINS", "https://custom.example")
    monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    monkeypatch.delenv("REPLIT_DEV_DOMAIN", raising=False)


@pytest.mark.parametrize("host", [
    "attacker.example", "upsprint.io.attacker.example", "upsprint.io:444",
    "upsprint.io,attacker.example", "attacker.example, upsprint.io",
    "attacker@upsprint.io", "upsprint.io/path", "upsprint.io?x",
    "upsprint.io#x", "upsprint.io\\@attacker.example",
])
def test_host_headers_cannot_establish_trust(monkeypatch, host):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://default.example/")
    assert request_origin(request(host=host, forwarded=host)) == "https://default.example"


@pytest.mark.parametrize("destination", HOSTILE)
def test_start_rejects_hostile_destinations_even_matching_request_host(monkeypatch, destination):
    import server
    states = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=states))
    req = request({"final_destination": destination}, forwarded="attacker.example")
    result = asyncio.run(server.google_login(req))
    saved = states.insert_one.call_args.args[0]
    assert saved["redirect_uri"] == "https://upsprint.io/api/auth/google/callback"
    assert saved["final_destination"] == "https://upsprint.io"
    assert req.session["oauth_final_destination"] == "https://upsprint.io"
    assert parse_qs(urlsplit(result.headers["location"]).query)["redirect_uri"] == [saved["redirect_uri"]]


@pytest.mark.parametrize("origin", LEGITIMATE)
@pytest.mark.parametrize("forwarded", [False, True])
def test_start_preserves_approved_and_configured_origins(monkeypatch, origin, forwarded):
    import server
    states = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=states))
    host = urlsplit(origin).netloc
    req = request({"final_destination": origin + "/app"}, host="internal:8000" if forwarded else host,
                  forwarded=host if forwarded else None)
    asyncio.run(server.google_login(req))
    saved = states.insert_one.call_args.args[0]
    assert saved["redirect_uri"] == origin + "/api/auth/google/callback"
    assert saved["final_destination"] == origin + "/app"


@pytest.mark.parametrize("destination", HOSTILE)
@pytest.mark.parametrize("query", [{"error": "access_denied"}, {}, {"state": "valid"}])
def test_error_redirects_revalidate_saved_destination(monkeypatch, destination, query):
    import server
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=SimpleNamespace(
        find_one_and_delete=AsyncMock(return_value=None))))
    req = request(query, forwarded="attacker.example", session={
        "oauth_final_destination": destination, "oauth_state": "valid",
    })
    result = asyncio.run(server.google_callback(req, None))
    assert result.headers["location"].startswith("https://upsprint.io/auth?error=")


@pytest.mark.parametrize("storage", ["database", "session"])
@pytest.mark.parametrize("destination", ["https://attacker.example/app", *LEGITIMATE])
def test_success_revalidates_state_and_token_exchange_uri(monkeypatch, storage, destination):
    import server
    state = {
        "state": "valid", "redirect_uri": "https://attacker.example/api/auth/google/callback",
        "final_destination": destination,
    }
    user = {"user_id": "test-origin-user", "email": "test-origin@example.test"}
    monkeypatch.setattr(server, "db", SimpleNamespace(
        oauth_states=SimpleNamespace(find_one_and_delete=AsyncMock(
            return_value=state if storage == "database" else None)),
        users=SimpleNamespace(find_one=AsyncMock(return_value=user), update_one=AsyncMock()),
        google_tokens=SimpleNamespace(update_one=AsyncMock()),
        login_attempts=SimpleNamespace(insert_one=AsyncMock()),
        auth_handoffs=SimpleNamespace(insert_one=AsyncMock()),
    ))
    class Provider:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def post(self, url, data):
            assert data["redirect_uri"] == "https://upsprint.io/api/auth/google/callback"
            return httpx.Response(200, json={"access_token": "disposable"})
        async def get(self, url, headers):
            return httpx.Response(200, json={**user, "id": "test-google-id"})
    monkeypatch.setattr(httpx, "AsyncClient", Provider)
    monkeypatch.setattr(server, "_schedule_admin_login_alert", lambda *_, **__: None)
    monkeypatch.setattr(server, "create_jwt_token", lambda *_: "disposable-session")
    session = {
        "oauth_state": "valid", "oauth_redirect_uri": state["redirect_uri"],
        "oauth_final_destination": destination,
    }
    result = asyncio.run(server.google_callback(request(
        {"state": "valid", "code": "disposable"}, session=session), None))
    parsed = urlsplit(result.headers["location"])
    expected = destination.removesuffix("/app") if destination != "https://attacker.example/app" else "https://upsprint.io"
    assert f"{parsed.scheme}://{parsed.netloc}" == expected
    assert parsed.path == "/auth/callback"
    assert not parsed.query
    assert set(parse_qs(parsed.fragment)) == {"code"}
    assert "disposable-session" not in result.headers["location"]
    saved = server.db.auth_handoffs.insert_one.call_args.args[0]
    assert saved["origin"] == expected
    assert saved["token"] == "disposable-session"


@pytest.mark.parametrize("destination", ["https://attacker.example/app", *LEGITIMATE])
def test_exception_redirect_revalidates_session(monkeypatch, destination):
    import server
    monkeypatch.setattr(server, "db", SimpleNamespace(
        oauth_states=SimpleNamespace(find_one_and_delete=AsyncMock(side_effect=RuntimeError("test"))),
        login_attempts=SimpleNamespace(insert_one=AsyncMock()),
    ))
    result = asyncio.run(server.google_callback(request({"state": "valid"}, session={
        "oauth_final_destination": destination,
    }), None))
    origin = "https://upsprint.io" if destination == "https://attacker.example/app" else destination
    assert result.headers["location"] == origin + "/auth?error=google_auth_failed"


@pytest.mark.parametrize("origin", LEGITIMATE)
@pytest.mark.parametrize("query", [{"error": "access_denied"}, {}, {"state": "valid"}])
def test_error_redirects_keep_legitimate_destinations(monkeypatch, origin, query):
    import server
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=SimpleNamespace(
        find_one_and_delete=AsyncMock(return_value=None))))
    result = asyncio.run(server.google_callback(request(query, session={
        "oauth_final_destination": origin + "/app", "oauth_state": "valid",
    }), None))
    assert result.headers["location"].startswith(origin + "/auth?error=")


def test_missing_and_malformed_stored_callback_uri():
    req = request()
    for uri in (None, "/api/auth/google/callback", "https://upsprint.io/other",
                "https://upsprint.io/api/auth/google/callback?next=evil",
                "https://attacker@upsprint.io/api/auth/google/callback"):
        assert callback_uri(req, uri) == "https://upsprint.io/api/auth/google/callback"


@pytest.mark.parametrize("value", ["https://evil.example/path", "https://user@upsprint.io",
                                  "https://upsprint.io:bad", "*"])
def test_invalid_default_origin_fails_closed(monkeypatch, value):
    monkeypatch.setenv("PUBLIC_APP_URL", value)
    with pytest.raises(RuntimeError):
        request_origin(request())


def test_preview_trust_is_exact_and_development_only(monkeypatch):
    monkeypatch.setenv("REPLIT_DEV_DOMAIN", "my-preview.replit.dev")
    for origin in ("https://my-preview.replit.dev", "http://localhost:5000"):
        assert trusted_destination_origin(origin) is None
    monkeypatch.delenv("REPLIT_DEPLOYMENT")
    for origin in ("https://my-preview.replit.dev", "http://localhost:5000"):
        assert trusted_destination_origin(origin) == origin
    assert trusted_destination_origin("https://other-preview.replit.dev") is None
    assert trusted_destination_origin("http://localhost:4444") is None


@pytest.mark.parametrize("value", ["*", "https://*.example", "https://custom.example/path",
                                  "https://user@custom.example", "https://custom.example:bad"])
def test_invalid_operator_origin_fails_closed(monkeypatch, value):
    monkeypatch.setenv("GOOGLE_OAUTH_TRUSTED_ORIGINS", value)
    with pytest.raises(RuntimeError):
        request_origin(request())

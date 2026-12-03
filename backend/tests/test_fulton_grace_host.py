"""Partner origin isolation, authentication destinations and crawler metadata."""
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, quote, urlsplit

import httpx
import jwt
import pytest
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.testclient import TestClient
from starlette.requests import Request

from services.partner_hosts import (
    FULTON_GRACE_ORIGIN as ORIGIN, FultonGraceHostMiddleware,
    is_fulton_grace_request, render_fulton_grace_html,
)


def request(path="/", host="fultongrace.upsprint.io", query="", session=None):
    return Request({"type": "http", "method": "GET", "scheme": "https", "path": path,
                    "query_string": query.encode(), "headers": [(b"host", host.encode())],
                    "client": ("127.0.0.1", 1234), "session": session or {}})


def test_exact_host_only():
    assert is_fulton_grace_request(request())
    for host in ("upsprint.io", "oneday.upsprint.io", "fultongrace.upsprint.io.evil.test",
                 "fultongrace.upsprint.io:444", "fultongrace.upsprint.io,evil.test"):
        assert not is_fulton_grace_request(request(host=host))


def test_partner_html_has_no_flagship_metadata_and_keeps_app_body():
    shell = """<html><head><title>UpSprint.io</title>
    <meta name="robots" content="index"><meta property="og:title" content="UpSprint.io">
    <link rel="icon" href="/favicon.ico"><link rel="manifest" href="/manifest.json">
    <link rel="canonical" href="https://upsprint.io/">
    <script type="application/ld+json">{"name":"UpSprint.io"}</script>
    </head><body><div id="root"></div><script src="/static/main.js"></script></body></html>"""
    html = render_fulton_grace_html(shell, "/auth")
    head, body = html.split("</head>")
    assert "UpSprint.io" not in head
    assert '<title>Fulton Grace Focus</title>' in head
    assert 'name="robots" content="noindex, nofollow"' in head
    assert 'property="og:title" content="Fulton Grace Focus"' in head
    assert ORIGIN + "/brands/fulton-grace-social.png" in head
    assert 'href="/brands/fulton-grace-icon.png"' in head
    assert ORIGIN + "/auth" in head
    assert body == shell.split("</head>")[1]


def test_robots_headers_and_fallback_redirect_only_after_domain_is_live(monkeypatch):
    app = FastAPI()
    app.add_middleware(FultonGraceHostMiddleware)

    @app.get("/{path:path}")
    def page(path):
        return HTMLResponse("existing page")

    with TestClient(app) as client:
        fg = {"Host": "fultongrace.upsprint.io"}
        assert client.get("/auth", headers=fg).headers["x-robots-tag"] == "noindex, nofollow"
        assert client.get("/robots.txt", headers=fg).text == "User-agent: *\nDisallow: /\n"
        assert "x-robots-tag" not in client.get("/", headers={"Host": "oneday.upsprint.io"}).headers
        monkeypatch.delenv("FULTON_GRACE_SUBDOMAIN_LIVE", raising=False)
        assert client.get("/fulton-grace").status_code == 200
        monkeypatch.setenv("FULTON_GRACE_SUBDOMAIN_LIVE", "true")
        for path in ("/fulton-grace", "/program/fulton-grace"):
            response = client.get(path, follow_redirects=False)
            assert response.status_code == 302
            assert response.headers["location"] == ORIGIN + "/"
        assert client.get("/program/oneday").status_code == 200
        assert client.get("/program/fulton-grace", headers=fg).status_code == 200


def test_magic_destination_requires_exact_partner_origin():
    from routes.magic_link import _safe_final_destination
    assert _safe_final_destination(ORIGIN + "/app", "https://upsprint.io") == ORIGIN + "/app"
    for value in (ORIGIN + ":444/app", ORIGIN.replace("https", "http") + "/app",
                  "https://attacker@fultongrace.upsprint.io/app",
                  "https://fultongrace.upsprint.io.evil.test/app"):
        assert _safe_final_destination(value, "https://upsprint.io") == "/app"


def test_email_request_uses_fixed_partner_origin_not_reflected_host(monkeypatch):
    import emails
    from routes import magic_link

    tokens = SimpleNamespace(insert_one=AsyncMock())
    limits = SimpleNamespace(find_one_and_update=AsyncMock(return_value={"count": 1}))
    monkeypatch.setattr(magic_link, "_db", SimpleNamespace(
        magic_email_tokens=tokens, magic_link_ip_limits=limits))
    monkeypatch.setattr(magic_link, "_is_rate_limited", AsyncMock(return_value=False))
    monkeypatch.setattr(magic_link, "_mint_request_jwt", lambda *_: "disposable-test-link")
    monkeypatch.setattr(magic_link, "_base_url_from_request", lambda *_: "https://upsprint.io")
    sent = []
    def send_email(**kwargs):
        sent.append(kwargs)
        return {"status": "sent"}
    monkeypatch.setattr(emails, "get_email_service", lambda: SimpleNamespace(send_email=send_email))
    body = magic_link.RequestBody(email="test_fg_origin@fultongrace.com", final_destination="/app")
    asyncio.run(magic_link.request_magic_link(body, request("/api/auth/email-link/request")))
    assert tokens.insert_one.call_args.args[0]["final_destination"] == ORIGIN + "/app"
    assert sent
    assert ORIGIN + "/auth/magic/disposable-test-link" in str(sent[0])
    assert "https://upsprint.io/auth/magic/" not in str(sent[0])


@pytest.mark.parametrize("host", ["fultongrace.upsprint.io", "soberfounders.upsprint.io", "oneday.upsprint.io"])
def test_google_start_builds_partner_callback_and_preserves_destination(monkeypatch, host):
    import server
    states = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=states))
    origin = "https://" + host
    req = request("/api/oauth/start/google", host=host, query="final_destination=" + quote(origin + "/app", safe=""))
    response = asyncio.run(server.google_login(req))
    saved = states.insert_one.call_args.args[0]
    assert saved["redirect_uri"] == origin + "/api/auth/google/callback"
    assert saved["final_destination"] == origin + "/app"
    assert parse_qs(urlsplit(response.headers["location"]).query)["redirect_uri"] == [saved["redirect_uri"]]


@pytest.mark.parametrize("verified", [True, False, None])
def test_google_provider_callback_returns_session_to_partner_fragment(monkeypatch, verified):
    import server
    user = {"user_id": "TEST_fg_google_host", "email": "test_fg_google@fultongrace.com"}
    state = {"state": "disposable-state", "redirect_uri": ORIGIN + "/api/auth/google/callback",
             "final_destination": ORIGIN + "/app"}
    monkeypatch.setattr(server, "db", SimpleNamespace(
        oauth_states=SimpleNamespace(find_one_and_delete=AsyncMock(return_value=state)),
        users=SimpleNamespace(find_one=AsyncMock(return_value=user), update_one=AsyncMock()),
        google_tokens=SimpleNamespace(update_one=AsyncMock()),
        login_attempts=SimpleNamespace(insert_one=AsyncMock()),
        auth_handoffs=SimpleNamespace(insert_one=AsyncMock()),
    ))
    class Provider:
        async def __aenter__(self): return self
        async def __aexit__(self, *_): pass
        async def post(self, url, data):
            assert data["redirect_uri"] == state["redirect_uri"]
            return httpx.Response(200, json={"access_token": "disposable-provider-token"})
        async def get(self, url, headers):
            return httpx.Response(200, json={**user, "name": "Test Agent", "id": "test-google-id", "verified_email": verified})
    monkeypatch.setattr(httpx, "AsyncClient", Provider)
    monkeypatch.setattr(server, "_schedule_admin_login_alert", lambda *_, **__: None)
    proof = AsyncMock()
    monkeypatch.setattr("services.fulton_grace_access.record_verified_login", proof)
    response = asyncio.run(server.google_callback(request("/api/auth/google/callback",
        query="state=disposable-state&code=disposable-code"), None))
    destination = urlsplit(response.headers["location"])
    assert destination.scheme + "://" + destination.netloc == ORIGIN
    assert destination.path == "/auth/callback"
    assert not destination.query
    assert set(parse_qs(destination.fragment)) == {"code"}
    saved = server.db.auth_handoffs.insert_one.call_args.args[0]
    assert saved["origin"] == ORIGIN
    claims = jwt.decode(saved["token"], server.JWT_SECRET, algorithms=["HS256"])
    assert claims["user_id"] == user["user_id"]
    proof.assert_awaited_once_with(server.db, user, verified is True)


def test_google_error_stays_on_partner():
    import server
    response = asyncio.run(server.google_callback(request("/api/auth/google/callback",
        query="error=access_denied", session={"oauth_final_destination": ORIGIN + "/app"}), None))
    assert response.headers["location"] == ORIGIN + "/auth?error=access_denied"


@pytest.mark.parametrize("destination", [
    "https://fultongrace.upsprint.io:444/app",
    "https://attacker@fultongrace.upsprint.io/app",
    "https://fultongrace.upsprint.io.evil.test/app",
])
def test_google_rejects_other_partner_origins(monkeypatch, destination):
    import server
    states = SimpleNamespace(insert_one=AsyncMock())
    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=states))
    req = request("/api/oauth/start/google", host="upsprint.io",
                  query="final_destination=" + quote(destination, safe=""))
    asyncio.run(server.google_login(req))
    assert states.insert_one.call_args.args[0]["final_destination"] == "https://upsprint.io"

"""Keep OneDay's Google callback on the origin where the sign-in started."""
import asyncio
from types import SimpleNamespace
from urllib.parse import quote

from starlette.requests import Request


def _request(path, query="", destination=None):
    scope = {
        "type": "http",
        "method": "GET",
        "path": path,
        "query_string": query.encode(),
        "headers": [(b"host", b"upsprint.io")],
        "client": ("127.0.0.1", 1234),
        "session": {"oauth_final_destination": destination} if destination else {},
    }
    return Request(scope)


def test_google_start_preserves_exact_oneday_origin(monkeypatch):
    import server

    saved = []

    async def insert_one(doc):
        saved.append(doc)

    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=SimpleNamespace(insert_one=insert_one)))
    destination = "https://oneday.upsprint.io/oneday"
    request = _request("/api/oauth/start/google", f"final_destination={quote(destination, safe='')}")

    result = asyncio.run(server.google_login(request))

    assert result.status_code in (302, 307)
    assert saved[0]["final_destination"] == destination
    assert request.session["oauth_final_destination"] == destination


def test_google_error_returns_to_oneday_origin(monkeypatch):
    import server

    request = _request(
        "/api/auth/google/callback",
        "error=access_denied",
        destination="https://oneday.upsprint.io/oneday",
    )
    result = asyncio.run(server.google_callback(request, None))

    assert result.headers["location"] == "https://oneday.upsprint.io/auth?error=access_denied"


def test_google_start_does_not_trust_other_subdomains(monkeypatch):
    import server

    saved = []

    async def insert_one(doc):
        saved.append(doc)

    monkeypatch.setattr(server, "db", SimpleNamespace(oauth_states=SimpleNamespace(insert_one=insert_one)))
    request = _request(
        "/api/oauth/start/google",
        f"final_destination={quote('https://attacker.upsprint.io/oneday', safe='')}",
    )

    asyncio.run(server.google_login(request))

    assert saved[0]["final_destination"] == "https://upsprint.io"
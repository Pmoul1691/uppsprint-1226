"""Canonical public-host redirects for the Upsprint domain migration."""

import asyncio

import httpx

from server import app


async def _request(method: str, path: str, host: str) -> httpx.Response:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.request(
            method,
            path,
            headers={"host": host},
            follow_redirects=False,
        )


def test_alternate_public_hosts_redirect_to_canonical_domain():
    response = asyncio.run(
        _request("GET", "/pricing?source=legacy", "upsprint.pro")
    )

    assert response.status_code == 308
    assert response.headers["location"] == (
        "https://upsprint.io/pricing?source=legacy"
    )


def test_canonical_host_is_not_redirected():
    response = asyncio.run(_request("GET", "/api/does-not-exist", "upsprint.io"))

    assert response.status_code == 404


def test_non_browser_requests_are_not_redirected():
    response = asyncio.run(
        _request("POST", "/api/does-not-exist", "upsprint.pro")
    )

    assert response.status_code != 308
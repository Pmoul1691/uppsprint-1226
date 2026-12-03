"""Regression guards for security and browser-access middleware."""

from __future__ import annotations

import os
import sys

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from starlette.testclient import TestClient


_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from server import _RetiredEndpointGate, app  # noqa: E402


def test_required_middleware_is_registered():
    middleware_classes = {entry.cls for entry in app.user_middleware}

    assert _RetiredEndpointGate in middleware_classes
    assert CORSMiddleware in middleware_classes


def test_retired_google_gate_response_is_cors_wrapped():
    isolated = FastAPI()
    isolated.add_middleware(_RetiredEndpointGate)
    isolated.add_middleware(CORSMiddleware, allow_origins=["https://upsprint.io"],
                            allow_credentials=True)
    # Middleware-only checks do not start the real app's Mongo/background loops.
    client = TestClient(isolated)
    response = client.post(
        "/api/tasks/sync-two-way", headers={"Origin": "https://upsprint.io"},
    )

    assert response.status_code == 410
    assert response.json()["detail"].startswith("Google Tasks two-way sync has been retired")
    assert response.headers.get("access-control-allow-origin") == "https://upsprint.io"


def test_real_app_rejects_untrusted_origin_on_preflight():
    client = TestClient(app, raise_server_exceptions=False)
    response = client.options(
        "/api/auth/me",
        headers={
            "Origin": "https://untrusted-origin.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_real_app_unauthenticated_failure_keeps_cors_for_trusted_site():
    client = TestClient(app, raise_server_exceptions=False)
    response = client.post(
        "/api/tasks/sync-two-way", headers={"Origin": "https://upsprint.io"},
    )
    # The current trial/auth gate intentionally runs before the retirement gate.
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == "https://upsprint.io"
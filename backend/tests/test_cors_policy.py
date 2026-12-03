import pytest
from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware
from starlette.testclient import TestClient

from cors_policy import TRUSTED_PUBLIC_ORIGINS, allowed_origins


@pytest.mark.parametrize("origin", TRUSTED_PUBLIC_ORIGINS)
def test_all_published_sites_have_credentialed_preflight(origin):
    app = FastAPI()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins({"REPLIT_DEPLOYMENT": "1"}),
        allow_credentials=True,
        allow_methods=["GET"],
        allow_headers=["Authorization"],
    )
    with TestClient(app) as client:
        response = client.options("/api/auth/me", headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.headers["vary"] == "Origin"


@pytest.mark.parametrize("origin", [
    "https://evil.example", "null", "https://upsprint.io.evil.example",
    "http://upsprint.io", "https://upsprint.io:444", "https://random.replit.app",
])
def test_actual_credentialed_responses_do_not_authorize_untrusted_origins(origin):
    app = FastAPI()
    app.add_middleware(CORSMiddleware,
                       allow_origins=allowed_origins({"CORS_ORIGINS": "*"}),
                       allow_credentials=True)

    @app.get("/test")
    def endpoint():
        return {"ok": True}

    with TestClient(app) as client:
        response = client.get("/test", headers={"Origin": origin, "Cookie": "session=test"})
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("invalid", [
    "*", "https://*.example.com", "null", "javascript:alert(1)",
    "https://user:password@example.com", "https://example.com/path",
    "https://example.com?query=1", "https://example.com#fragment",
    "https://example.com:bad", "https://",
])
def test_bad_configuration_cannot_enable_reflection(invalid):
    result = allowed_origins({"REPLIT_DEPLOYMENT": "1", "CORS_ORIGINS": invalid})
    assert set(result) == set(TRUSTED_PUBLIC_ORIGINS)


def test_explicit_configuration_and_development_domain_are_exact():
    result = allowed_origins({
        "CORS_ORIGINS": " https://partner.example/ ,https://partner.example",
        "REPLIT_DEV_DOMAIN": "specific.replit.dev",
    })
    assert result.count("https://partner.example") == 1
    assert "https://specific.replit.dev" in result
    assert "http://127.0.0.1:5000" in result
    production = allowed_origins({
        "REPLIT_DEPLOYMENT": "1", "REPLIT_DEV_DOMAIN": "specific.replit.dev",
    })
    assert "https://specific.replit.dev" not in production
    assert "http://localhost:5000" not in production

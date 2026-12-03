"""Offline compatibility and security regressions for dependency upgrades."""
import base64
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from google_auth_oauthlib.flow import Flow


KEY = "offline-test-key-not-used-by-the-application"


def test_session_jwt_round_trip_and_expiry():
    payload = {
        "sub": "dependency-test",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
    }
    token = jwt.encode(payload, KEY, algorithm="HS256")
    assert jwt.decode(token, KEY, algorithms=["HS256"])["sub"] == payload["sub"]
    with pytest.raises(jwt.InvalidSignatureError):
        jwt.decode(token, KEY + "-wrong", algorithms=["HS256"])
    expired = jwt.encode(
        {**payload, "exp": datetime.now(timezone.utc) - timedelta(minutes=5)},
        KEY,
        algorithm="HS256",
    )
    with pytest.raises(jwt.ExpiredSignatureError):
        jwt.decode(expired, KEY, algorithms=["HS256"])


def test_decode_does_not_mutate_reused_options():
    options = {"verify_signature": False}
    original = options.copy()
    token = jwt.encode({"exp": 1}, KEY, algorithm="HS256")
    jwt.decode(token, options=options, algorithms=["HS256"])
    assert options == original
    options["verify_signature"] = True
    with pytest.raises(jwt.ExpiredSignatureError):
        jwt.decode(token, KEY, algorithms=["HS256"], options=options)


@pytest.mark.parametrize("segment", ["header", "payload"])
def test_deeply_nested_jwt_raises_safe_decode_error(segment, monkeypatch):
    def encoded(value):
        return base64.urlsafe_b64encode(value.encode()).rstrip(b"=").decode()

    depth = 2000
    nested = '{"nested":' + "[" * depth + "0" + "]" * depth + "}"
    header = nested if segment == "header" else '{"alg":"HS256"}'
    payload = nested if segment == "payload" else "{}"
    # Some Python JSON parsers use iterative traversal. Simulate the parser's
    # recursion budget to check PyJWT's safe error handling on every runtime.
    import json

    original_loads = json.loads

    def bounded_loads(value, *args, **kwargs):
        text = value.decode() if isinstance(value, bytes) else value
        if text == nested:
            raise RecursionError("JSON nesting exceeds parser budget")
        return original_loads(value, *args, **kwargs)

    monkeypatch.setattr(json, "loads", bounded_loads)
    with pytest.raises(jwt.DecodeError):
        jwt.decode(
            f"{encoded(header)}.{encoded(payload)}.AA",
            options={"verify_signature": False},
            algorithms=["HS256"],
        )


def test_empty_hmac_jwk_is_rejected():
    with pytest.raises(jwt.InvalidKeyError):
        jwt.PyJWK.from_dict({"kty": "oct", "k": "", "alg": "HS256"})


def test_google_oauth_authorization_and_token_exchange(monkeypatch):
    """Exercise requests-oauthlib and OAuthlib 4 without contacting Google."""
    flow = Flow.from_client_config(
        {"web": {
            "client_id": "offline-client",
            "client_secret": "offline-client-secret",
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": ["https://example.test/callback"],
        }},
        scopes=["openid", "https://www.googleapis.com/auth/userinfo.email"],
        redirect_uri="https://example.test/callback",
        autogenerate_code_verifier=True,
    )
    url, state = flow.authorization_url()
    assert "code_challenge=" in url
    assert "code_challenge_method=S256" in url
    assert state

    from requests import Request, Response

    def request(method, url, **kwargs):
        assert method == "POST"
        assert url == "https://oauth2.googleapis.com/token"
        response = Response()
        response.status_code = 200
        response.request = Request(method, url, data=kwargs.get("data")).prepare()
        response._content = (
            b'{"access_token":"offline-token","token_type":"Bearer",'
            b'"expires_in":3600}'
        )
        return response

    monkeypatch.setattr(flow.oauth2session, "request", request)
    flow.fetch_token(code="offline-authorization-code")
    assert flow.credentials.token == "offline-token"
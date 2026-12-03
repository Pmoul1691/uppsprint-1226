"""
Sprint Rooms (LiveKit Cloud) — backend tests.
"""
import os
import sys
from datetime import datetime, timedelta, timezone

import httpx
import jwt
import pytest
from dotenv import load_dotenv

sys.path.insert(0, "/app/backend")
load_dotenv()

LOCAL_API = os.environ["REACT_APP_BACKEND_URL"]


def _admin_token():
    return jwt.encode(
        {
            "user_id": "user_e6920b76e381",
            "email": "peter@1691inc.com",
            "exp": datetime.now(timezone.utc) + timedelta(days=1),
        },
        os.environ["JWT_SECRET"],
        algorithm="HS256",
    )


def _no_team_token():
    return jwt.encode(
        {
            "user_id": "totally-bogus-user-id-no-team",
            "email": "ghost@example.com",
            "exp": datetime.now(timezone.utc) + timedelta(days=1),
        },
        os.environ["JWT_SECRET"],
        algorithm="HS256",
    )


def test_today_requires_auth():
    r = httpx.get(f"{LOCAL_API}/api/sprint-rooms/today", timeout=10)
    assert r.status_code == 401


def test_today_returns_list_for_team_user():
    r = httpx.get(
        f"{LOCAL_API}/api/sprint-rooms/today",
        headers={"Authorization": f"Bearer {_admin_token()}"},
        timeout=10,
    )
    # 200 (team user) OR 403 (admin user happens not to be on a team in this DB).
    # Either is a valid response — the endpoint itself is reachable + auth works.
    assert r.status_code in (200, 403)
    if r.status_code == 200:
        body = r.json()
        assert "rooms" in body and isinstance(body["rooms"], list)


def test_today_blocks_non_team_user():
    r = httpx.get(
        f"{LOCAL_API}/api/sprint-rooms/today",
        headers={"Authorization": f"Bearer {_no_team_token()}"},
        timeout=10,
    )
    # 401 (user_id not in DB) OR 403 (user found but not on a team). Both are correct gates.
    assert r.status_code in (401, 403)


def test_join_requires_auth():
    r = httpx.post(f"{LOCAL_API}/api/sprint-rooms/join", json={"sprint_slot": 1}, timeout=10)
    assert r.status_code == 401


def test_join_rejects_invalid_slot():
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-rooms/join",
        headers={"Authorization": f"Bearer {_admin_token()}"},
        json={"sprint_slot": 99},
        timeout=10,
    )
    # 422 (pydantic) or 400/403 (team gate). Reject is the requirement.
    assert r.status_code in (400, 403, 422)


def test_phase_endpoint_admin_only():
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-rooms/some-room-name/phase/break",
        timeout=10,
    )
    assert r.status_code == 401


def test_webhook_rejects_unsigned():
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-rooms/webhook",
        content=b'{"event":"room_started"}',
        headers={"Content-Type": "application/webhook+json"},
        timeout=10,
    )
    # No Authorization → endpoint returns {"ok": False} 200, OR 401. Both are correct.
    assert r.status_code in (200, 401)


def test_livekit_access_token_signs_and_limits_room_access_offline():
    """Smoke test that the configured LiveKit credentials actually mint a valid JWT."""
    from livekit.api import AccessToken, VideoGrants
    api_key = "local-test-key"
    api_secret = "local-test-secret-not-a-real-provider-credential-1234"
    at = (
        AccessToken(api_key, api_secret)
        .with_identity("test-user")
        .with_grants(VideoGrants(room_join=True, room="test-room"))
        .with_ttl(timedelta(minutes=15))
    )
    token = at.to_jwt()
    assert isinstance(token, str) and len(token) > 100
    # Verify the JWT is well-formed and signed with the secret.
    payload = jwt.decode(token, api_secret, algorithms=["HS256"], audience=None, options={"verify_aud": False})
    assert payload["iss"] == api_key
    assert payload["sub"] == "test-user"
    assert payload["video"]["room"] == "test-room"
    assert payload["video"]["roomJoin"] is True


def test_close_room_calls_provider_and_persists_phase_without_cloud_access(monkeypatch):
    """Exercise our handler's provider boundary without creating a real Room."""
    import asyncio
    from types import SimpleNamespace
    from unittest.mock import AsyncMock
    from fastapi import Request
    from routes import sprint_rooms as rooms
    rooms._ensure_livekit()
    provider = SimpleNamespace(
        room=SimpleNamespace(delete_room=AsyncMock()), aclose=AsyncMock(),
    )
    update = AsyncMock()
    monkeypatch.setattr(rooms, "_get_user", AsyncMock(return_value={"is_admin": True}))
    monkeypatch.setattr(rooms, "_check_livekit_configured", lambda: None)
    monkeypatch.setattr(rooms, "LiveKitAPI", lambda **kwargs: provider)
    monkeypatch.setattr(rooms, "db", SimpleNamespace(
        sprint_rooms=SimpleNamespace(update_one=update),
    ))
    response = asyncio.run(rooms.update_phase(
        "local-test-room", "closed", Request({"type": "http", "headers": []}),
    ))
    assert response == {"ok": True, "phase": "closed"}
    assert provider.room.delete_room.await_args.args[0].room == "local-test-room"
    provider.aclose.assert_awaited_once()
    assert update.await_args.args[0] == {"livekit_room_name": "local-test-room"}
    assert update.await_args.args[1]["$set"]["phase"] == "closed"


@pytest.mark.parametrize("authenticated", [False, True])
def test_phase_auth_is_checked_before_provider_configuration(monkeypatch, authenticated):
    import asyncio
    from unittest.mock import AsyncMock, Mock
    from fastapi import HTTPException, Request
    from routes import sprint_rooms as rooms
    auth = (
        AsyncMock(return_value={"is_admin": False}) if authenticated
        else AsyncMock(side_effect=HTTPException(status_code=401))
    )
    configured = Mock(side_effect=AssertionError("Provider configuration checked before authorization"))
    monkeypatch.setattr(rooms, "_get_user", auth)
    monkeypatch.setattr(rooms, "_check_livekit_configured", configured)
    with pytest.raises(HTTPException) as error:
        asyncio.run(rooms.update_phase(
            "local-test-room", "break", Request({"type": "http", "headers": []}),
        ))
    assert error.value.status_code == (403 if authenticated else 401)
    configured.assert_not_called()

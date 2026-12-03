from conftest import _build_subprocess_env
import os
import pytest
from conftest import _local_only_socket_connect


@pytest.mark.parametrize("name", [
    "TWILIO_AUTH_TOKEN", "RESEND_API_KEY", "GOOGLE_CLIENT_SECRET",
    "AI_INTEGRATIONS_OPENAI_API_KEY", "AI_INTEGRATIONS_ANTHROPIC_API_KEY",
    "AI_INTEGRATIONS_OPENAI_BASE_URL", "AI_INTEGRATIONS_ANTHROPIC_BASE_URL",
    "REPL_IDENTITY", "WEB_REPL_RENEWAL", "REPLIT_CONNECTORS_HOSTNAME",
])
def test_subprocess_has_no_provider_or_connector_credentials(name):
    result = _build_subprocess_env({name: "test-only-sentinel"})
    assert name not in result


def test_external_test_network_is_blocked_before_connecting():
    import socket
    sock = socket.socket()
    try:
        with pytest.raises(OSError, match="External network is disabled"):
            _local_only_socket_connect(sock, ("203.0.113.7", 443))
    finally:
        sock.close()


def test_shared_motor_client_uses_each_tests_running_loop():
    import asyncio
    from conftest import _local_only_motor_client
    client = _local_only_motor_client()

    async def check_loop():
        loop = asyncio.get_running_loop()
        assert client.get_io_loop() is loop
        return loop

    try:
        first = asyncio.run(check_loop())
        second = asyncio.run(check_loop())
        assert first is not second
    finally:
        client.close()

    assert client.delegate._topology._closed


def test_application_shutdown_does_not_close_other_tests_shared_client():
    from db import client
    assert not client.delegate._topology._closed
    client.close()
    assert not client.delegate._topology._closed


def test_member_factory_rejects_a_non_disposable_database():
    from types import SimpleNamespace
    from http_members import LocalMembers
    with pytest.raises(ValueError, match="disposable"):
        LocalMembers(SimpleNamespace(name="production"))


def test_member_factory_sign_in_uses_real_local_auth(local_member_factory):
    import requests
    from conftest import _HARNESS_URL
    member = local_member_factory()
    response = requests.get(
        f"{_HARNESS_URL}/api/auth/me", headers=member["headers"], timeout=10,
    )
    assert response.status_code == 200
    assert response.json()["user_id"] == member["user_id"]

def test_subprocess_env_overrides_all_remote_mongo_inputs():
    source = {
        "MONGO_URL": "mongodb+srv://production.example/prod",
        "DEV_MONGO_URL": "mongodb+srv://production.example/dev",
        "REPLIT_DEPLOYMENT": "1",
        "STRIPE_API_KEY": "sk_live_should_not_escape",
        "JWT_SECRET": "ambient-signing-key-must-not-be-used",
        "GOOGLE_CLIENT_ID": "ambient-client-must-not-be-used",
    }

    result = _build_subprocess_env(source)

    assert "MONGO_URL" not in result
    assert result["DEV_MONGO_URL"] == "mongodb://127.0.0.1:27017"
    assert "REPLIT_DEPLOYMENT" not in result
    assert "STRIPE_API_KEY" not in result
    from conftest import _TEST_JWT_SECRET
    assert result["JWT_SECRET"] == _TEST_JWT_SECRET
    assert result["JWT_SECRET"] != source["JWT_SECRET"]
    assert os.environ["JWT_SECRET"] == _TEST_JWT_SECRET
    assert result["GOOGLE_CLIENT_ID"] == "local-test-client"
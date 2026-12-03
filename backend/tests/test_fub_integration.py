"""Keep retired CRM entry points closed and retain live encryption helpers."""
import pytest


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/integrations/fub/status"),
    ("POST", "/api/integrations/fub/connect"),
    ("POST", "/api/integrations/fub/disconnect"),
    ("GET", "/api/integrations/fub/preview"),
    ("POST", "/api/webhooks/fub"),
])
def test_retired_crm_entry_points_are_not_mounted(retired_fub_client, method, path):
    assert retired_fub_client.request(method, path).status_code == (404 if method == "GET" else 405)


def test_encryption_round_trip(monkeypatch):
    from cryptography.fernet import Fernet
    from services import fub_service
    monkeypatch.setenv("FUB_ENCRYPTION_KEY", Fernet.generate_key().decode())
    key = "fka_test_only_not_a_provider_credential"
    encrypted = fub_service.encrypt_api_key(key)
    assert encrypted != key
    assert fub_service.decrypt_api_key(encrypted) == key


def test_mask_key():
    from services import fub_service
    assert fub_service.mask_key("fka_test_only_not_a_provider_credential") == "fka_te...tial"
    assert fub_service.mask_key("") == "***"

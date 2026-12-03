"""Retired relationship-management APIs must not be silently restored."""
import pytest


@pytest.mark.parametrize("method,path", [
    ("POST", "/api/integrations/fub/outreach/config"),
    ("DELETE", "/api/integrations/fub/outreach/config"),
    ("GET", "/api/integrations/fub/outreach/today"),
    ("POST", "/api/integrations/fub/outreach/log"),
    ("GET", "/api/integrations/fub/outreach/stats"),
    ("GET", "/api/integrations/fub/hot-leads"),
    ("POST", "/api/integrations/fub/hot-leads/42/dismiss"),
])
def test_retired_relationship_routes_are_unavailable(retired_fub_client, method, path):
    assert retired_fub_client.request(method, path).status_code == (404 if method == "GET" else 405)

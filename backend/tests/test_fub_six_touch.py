"""The retired CRM cadence is not a current member-facing feature."""
import pytest


@pytest.mark.parametrize("path", [
    "/api/integrations/fub/outreach/templates",
    "/api/integrations/fub/outreach/today?mode=six_touch",
    "/api/integrations/fub/status",
])
def test_retired_six_touch_routes_are_unavailable(retired_fub_client, path):
    assert retired_fub_client.get(path).status_code == 404

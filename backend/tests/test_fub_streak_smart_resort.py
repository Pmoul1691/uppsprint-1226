"""Retired CRM streaks and resorting must not expose historical member data."""
import pytest


@pytest.mark.parametrize("path", [
    "/api/integrations/fub/outreach/streak",
    "/api/integrations/fub/outreach/today?smart_resort=true",
    "/api/integrations/fub/outreach/stats?days=14",
])
def test_retired_crm_progress_is_unavailable(retired_fub_client, path):
    assert retired_fub_client.get(path).status_code == 404

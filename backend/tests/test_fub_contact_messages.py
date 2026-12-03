"""CRM HTTP routes are retired. No real accounts or provider keys are needed."""
import pytest


@pytest.mark.parametrize("person_id", [1, 42, 999999])
def test_retired_contact_history_is_not_exposed(retired_fub_client, person_id):
    response = retired_fub_client.get(
        f"/api/integrations/fub/contacts/{person_id}/messages?limit=10"
    )
    assert response.status_code == 404

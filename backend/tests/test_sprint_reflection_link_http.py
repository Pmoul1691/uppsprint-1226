"""Commitment links are owner-scoped and never make optional notes mandatory."""
import os
import uuid

import jwt
import pytest

from test_free_to_pro_funnel_http import account_factory, api_client, local_fixture_rows

pytestmark = pytest.mark.usefixtures("local_test_server")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api/sprints/reflection"


def auth(account):
    return {"Authorization": "Bearer " + jwt.encode(
        {"user_id": account["user_id"]}, os.environ["JWT_SECRET"], algorithm="HS256",
    )}


@pytest.fixture
def reflection_event(db):
    event = str(uuid.uuid4())
    yield event
    db.sprint_reflections.delete_many({"completion_event_id": event})


def test_owned_commitment_is_saved_and_old_clients_do_not_erase_it(db, api_client, account_factory, local_fixture_rows, reflection_event):
    member = account_factory()
    commitment = str(uuid.uuid4())
    event = reflection_event
    local_fixture_rows("commitments", {"id": commitment, "user_id": member["user_id"], "title": "Call"})
    body = {"completion_event_id": event, "text": "Called", "task_title": "Call", "commitment_id": commitment}
    response = api_client.post(API, headers=auth(member), json=body, timeout=20)
    assert response.status_code == 200, response.text
    assert response.json()["reflection"]["commitment_id"] == commitment
    before = db.commitments.find_one({"id": commitment})
    body.pop("commitment_id")
    body["text"] = "Called and sent the notes"
    assert api_client.post(API, headers=auth(member), json=body, timeout=20).status_code == 200
    saved = db.sprint_reflections.find_one({"user_id": member["user_id"], "completion_event_id": event})
    assert saved["commitment_id"] == commitment
    assert saved["text"] == body["text"]
    assert db.commitments.find_one({"id": commitment}) == before


@pytest.mark.parametrize("invalid", ["another-members-commitment", "deleted-commitment", ""])
def test_unavailable_links_do_not_block_notes_or_attach_other_members_work(
    db, api_client, account_factory, local_fixture_rows, invalid,
    reflection_event,
):
    member, other = account_factory(), account_factory()
    event = reflection_event
    local_fixture_rows("commitments", {"id": "another-members-commitment", "user_id": other["user_id"]})
    response = api_client.post(API, headers=auth(member), json={
        "completion_event_id": event, "text": "Finished", "commitment_id": invalid,
    }, timeout=20)
    assert response.status_code == 200, response.text
    assert response.json()["reflection"]["commitment_id"] is None
    assert db.sprint_reflections.find_one({"user_id": member["user_id"], "completion_event_id": event})["text"] == "Finished"

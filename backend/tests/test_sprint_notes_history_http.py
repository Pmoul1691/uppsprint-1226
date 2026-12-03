"""Verify the existing private post-Sprint notes ledger, not a new notes feature."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

from test_fulton_grace_partner import people  # noqa: F401

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
pytestmark = pytest.mark.usefixtures("local_test_server")


def headers(uid):
    token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                       os.environ["JWT_SECRET"], algorithm="HS256")
    return {"Authorization": "Bearer " + token, "X-Forwarded-Host": "fultongrace.upsprint.io"}


def test_saved_notes_survive_new_requests_are_newest_first_and_private(people, db):
    uid = people["agent"]
    events = [uuid.uuid4().hex for _ in range(2)]
    try:
        for index, event in enumerate(events):
            response = requests.post(BASE + "/api/sprints/reflection", headers=headers(uid), json={
                "completion_event_id": event, "text": f"Saved note {index}",
                "task_title": f"Private Commitment {index}", "local_date": "2026-11-30",
            }, timeout=20)
            assert response.status_code == 200, response.text
            # Stable ordering independent of system-clock resolution.
            db.sprint_reflections.update_one({"user_id": uid, "completion_event_id": event},
                                            {"$set": {"created_at": f"2026-11-30T12:0{index}:00+00:00"}})
        for _ in range(2):  # Fresh HTTP requests, not an in-memory UI acknowledgment.
            response = requests.get(BASE + "/api/sprints/reflections?limit=30", headers=headers(uid), timeout=20)
            assert response.status_code == 200
            notes = response.json()["reflections"]
            assert [row["text"] for row in notes] == ["Saved note 1", "Saved note 0"]
            assert len({row["reflection_id"] for row in notes}) == 2
        for role in ("other", "admin", "mentor"):
            rows = requests.get(BASE + "/api/sprints/reflections?limit=30",
                                headers=headers(people[role]), timeout=20).json()["reflections"]
            assert rows == []
        edited = requests.post(BASE + "/api/sprints/reflection", headers=headers(uid), json={
            "completion_event_id": events[0], "text": "Edited existing note",
        }, timeout=20)
        assert edited.status_code == 200
        assert db.sprint_reflections.count_documents({"user_id": uid}) == 2
    finally:
        db.sprint_reflections.delete_many({"user_id": uid})

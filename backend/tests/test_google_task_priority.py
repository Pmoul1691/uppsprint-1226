from services.commitment_priority import google_task_priority
from services.google_tasks_sync import _commitment_updates_from_task, _new_commitment_from_task


def test_import_and_sync_map_priority_metadata_and_notes():
    assert _new_commitment_from_task("u", "l", {"id": "g", "title": "Call", "priority": "high"})["priority"] == "High"
    assert _commitment_updates_from_task({"notes": "Priority: low"})["priority"] == "Low"
    assert google_task_priority({"priority": 1}) == "High"
    assert google_task_priority({"notes": "PRIORITY: medium"}) == "Med"


def test_missing_google_priority_does_not_erase_local_choice():
    assert "priority" not in _commitment_updates_from_task({"title": "Call"})
    assert _new_commitment_from_task("u", "l", {"id": "g", "title": "Call"})["priority"] == "Med"

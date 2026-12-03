"""Authenticated integration coverage for review-to-Commitment project apply."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor

import requests


BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


def _register(db):
    # This suite tests applying proposals, not retired password registration.
    from http_members import LocalMembers
    member = LocalMembers(db).create(name="Project Apply Test")
    return member["user_id"], {**member["headers"], "Content-Type": "application/json"}


def _payload(apply_id):
    return {
        "apply_id": apply_id,
        "name": "Clean the garage",
        "actions": [
            {
                "title": "Sort the loose tools",
                "description": "Group each tool into keep or donate.",
                "estimated_minutes": 35,
                "target_date": None,
                "timeframe": "This week",
            },
            {
                "title": "Donate the unused items",
                "description": "Load and deliver the donation boxes.",
                "estimated_minutes": 60,
                "target_date": None,
                "timeframe": "Next week",
            },
        ],
    }


def test_apply_is_owner_scoped_and_retry_idempotent(db):
    user_id, headers = _register(db)
    apply_id = f"apply-{uuid.uuid4()}"

    first = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert first.status_code == 200, first.text
    first_data = first.json()
    assert first_data["count"] == 2

    again = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert again.status_code == 200, again.text
    assert again.json()["commitments"] == first_data["commitments"]

    rows = list(
        db.commitments.find(
            {"user_id": user_id, "project_apply_id": apply_id},
            {"_id": 0},
        )
    )
    assert len(rows) == 2
    assert all(row["project_id"] == first_data["project"]["project_id"] for row in rows)
    assert {row["estimated_minutes"] for row in rows} == {35, 60}
    assert {row["due"] for row in rows} == {"This week", "Next week"}

    other_user_id, other_headers = _register(db)
    other = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=other_headers,
        json=_payload(apply_id),
    )
    assert other.status_code == 200, other.text
    assert other.json()["project"]["project_id"] != first_data["project"]["project_id"]
    assert db.commitments.count_documents(
        {"user_id": other_user_id, "project_apply_id": apply_id}
    ) == 2


def test_expired_member_cannot_apply_a_project_proposal_without_side_effects(db):
    user_id, headers = _register(db)
    db.users.update_one(
        {"user_id": user_id},
        {"$set": {
            "subscription_tier": "free", "subscription_status": "expired",
            "created_at": "2020-01-01T00:00:00+00:00",
            "workspace_trial_started_at": "2020-01-01T00:00:00+00:00",
            "trial_expires_at": "2020-01-08T00:00:00+00:00",
        }},
    )
    apply_id = f"apply-{uuid.uuid4()}"

    response = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert response.status_code == 402, response.text
    assert response.json()["detail"]["code"] == "subscription_required"
    assert db.projects.count_documents({"user_id": user_id}) == 0
    assert db.commitments.count_documents({"user_id": user_id}) == 0
    assert db.project_apply_operations.count_documents(
        {"user_id": user_id, "apply_id": apply_id}
    ) == 0


def test_invalid_reviewed_action_creates_nothing(db):
    user_id, headers = _register(db)
    apply_id = f"apply-{uuid.uuid4()}"
    payload = _payload(apply_id)
    payload["actions"][0]["target_date"] = "2020-01-01"
    payload["actions"][0]["timeframe"] = ""

    response = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=payload,
    )
    assert response.status_code == 422
    assert db.projects.count_documents({"user_id": user_id}) == 0
    assert db.commitments.count_documents({"user_id": user_id}) == 0
    assert db.project_apply_operations.count_documents(
        {"user_id": user_id, "apply_id": apply_id}
    ) == 0


def test_retry_resumes_a_stranded_partial_apply_without_duplicates(db):
    user_id, headers = _register(db)
    apply_id = f"apply-{uuid.uuid4()}"
    first = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert first.status_code == 200, first.text
    original = first.json()

    # Simulate a process stopping after the first Commitment write and before
    # marking the durable operation complete.
    db.commitments.delete_one({
        "user_id": user_id,
        "project_apply_id": apply_id,
        "project_action_index": 1,
    })
    db.project_apply_operations.update_one(
        {"user_id": user_id, "apply_id": apply_id},
        {"$set": {"status": "pending"}, "$unset": {"response": "", "completed_at": ""}},
    )

    resumed = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert resumed.status_code == 200, resumed.text
    assert resumed.json()["commitments"] == original["commitments"]
    assert db.commitments.count_documents(
        {"user_id": user_id, "project_apply_id": apply_id}
    ) == 2


def test_concurrent_applies_reuse_one_owned_project_group(db):
    user_id, headers = _register(db)
    apply_ids = [f"apply-{uuid.uuid4()}", f"apply-{uuid.uuid4()}"]

    def apply(apply_id):
        return requests.post(
            f"{BASE_URL}/api/projects/apply",
            headers=headers,
            json=_payload(apply_id),
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(apply, apply_ids))

    assert all(response.status_code == 200 for response in responses), [
        response.text for response in responses
    ]
    project_ids = {response.json()["project"]["project_id"] for response in responses}
    assert len(project_ids) == 1
    projects = list(db.projects.find(
        {"user_id": user_id, "status": "active", "name_key": "clean the garage"}
    ))
    assert len(projects) == 1
    assert db.commitments.count_documents(
        {"user_id": user_id, "project_id": next(iter(project_ids))}
    ) == 4


def test_rename_releases_original_name_for_a_new_applied_project(db):
    user_id, headers = _register(db)
    first = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(f"apply-{uuid.uuid4()}"),
    )
    assert first.status_code == 200, first.text
    first_project_id = first.json()["project"]["project_id"]

    renamed = requests.put(
        f"{BASE_URL}/api/projects/{first_project_id}",
        headers=headers,
        json={"name": "Organize the workshop"},
    )
    assert renamed.status_code == 200, renamed.text

    second = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(f"apply-{uuid.uuid4()}"),
    )
    assert second.status_code == 200, second.text
    assert second.json()["project"]["project_id"] != first_project_id
    assert db.projects.count_documents({"user_id": user_id, "status": "active"}) == 2


def test_apply_reuses_a_legacy_manual_project_case_insensitively(db):
    user_id, headers = _register(db)
    legacy_project_id = str(uuid.uuid4())
    db.projects.insert_one({
        "project_id": legacy_project_id,
        "user_id": user_id,
        "name": "CLEAN THE GARAGE",
        "color": "moss",
        "status": "active",
        "created_at": "2026-08-01T00:00:00+00:00",
        "updated_at": "2026-08-01T00:00:00+00:00",
    })

    applied = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(f"apply-{uuid.uuid4()}"),
    )
    assert applied.status_code == 200, applied.text
    assert applied.json()["project"]["project_id"] == legacy_project_id
    assert db.projects.count_documents({"user_id": user_id, "status": "active"}) == 1


def test_pending_retry_stays_bound_after_project_rename(db):
    user_id, headers = _register(db)
    apply_id = f"apply-{uuid.uuid4()}"
    first = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert first.status_code == 200, first.text
    project_id = first.json()["project"]["project_id"]
    db.commitments.delete_one({
        "user_id": user_id,
        "project_apply_id": apply_id,
        "project_action_index": 1,
    })
    db.project_apply_operations.update_one(
        {"user_id": user_id, "apply_id": apply_id},
        {"$set": {"status": "pending"}, "$unset": {"response": "", "completed_at": ""}},
    )
    renamed = requests.put(
        f"{BASE_URL}/api/projects/{project_id}",
        headers=headers,
        json={"name": "Organize the workshop"},
    )
    assert renamed.status_code == 200, renamed.text

    resumed = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert resumed.status_code == 200, resumed.text
    assert resumed.json()["project"]["project_id"] == project_id
    assert resumed.json()["project"]["name"] == "Organize the workshop"
    assert db.commitments.count_documents(
        {"user_id": user_id, "project_id": project_id, "project_apply_id": apply_id}
    ) == 2


def test_pending_retry_reports_a_deleted_bound_project(db):
    user_id, headers = _register(db)
    apply_id = f"apply-{uuid.uuid4()}"
    first = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert first.status_code == 200, first.text
    project_id = first.json()["project"]["project_id"]
    db.project_apply_operations.update_one(
        {"user_id": user_id, "apply_id": apply_id},
        {"$set": {"status": "pending"}, "$unset": {"response": "", "completed_at": ""}},
    )
    deleted = requests.delete(
        f"{BASE_URL}/api/projects/{project_id}",
        headers=headers,
    )
    assert deleted.status_code == 200, deleted.text

    resumed = requests.post(
        f"{BASE_URL}/api/projects/apply",
        headers=headers,
        json=_payload(apply_id),
    )
    assert resumed.status_code == 409
    assert "deleted" in resumed.json()["detail"].lower()
    assert db.projects.count_documents({"user_id": user_id}) == 0


def test_apply_fails_closed_when_an_idempotency_index_is_unavailable(db):
    user_id, headers = _register(db)
    index_name = "user_id_1_apply_id_1"
    db.project_apply_operations.drop_index(index_name)
    apply_id = f"apply-{uuid.uuid4()}"
    try:
        def apply_while_unavailable(_):
            return requests.post(
                f"{BASE_URL}/api/projects/apply",
                headers=headers,
                json=_payload(apply_id),
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(apply_while_unavailable, range(2)))

        assert all(response.status_code == 503 for response in responses), [
            response.text for response in responses
        ]
        assert all(
            "safety checks" in response.json()["detail"].lower()
            for response in responses
        )
        assert db.project_apply_operations.count_documents(
            {"user_id": user_id, "apply_id": apply_id}
        ) == 0
        assert db.commitments.count_documents(
            {"user_id": user_id, "project_apply_id": apply_id}
        ) == 0
    finally:
        db.project_apply_operations.create_index(
            [("user_id", 1), ("apply_id", 1)],
            unique=True,
        )
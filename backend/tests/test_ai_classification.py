"""Authenticated classification contracts with deterministic provider results.

These are not live-model accuracy benchmarks. No provider key, network request
or paid model call is needed to verify validation, enrichment and cost guards.
"""
import ast
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def api(monkeypatch, local_member_factory):
    import server
    # Load the actual static metadata without importing the optional LLM SDK.
    names = {"SPRINT_METADATA", "COGNITIVE_LEVELS", "ENERGY_LEVELS", "PRIORITY_LEVELS"}
    tree = ast.parse(
        (Path(__file__).parents[1] / "services" / "task_classifier.py").read_text()
    )
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id in names:
                    monkeypatch.setattr(server, target.id, ast.literal_eval(node.value), raising=False)
    single, bulk = AsyncMock(), AsyncMock()
    monkeypatch.setattr(server, "classify_task", single)
    monkeypatch.setattr(server, "classify_multiple_tasks", bulk, raising=False)
    member = local_member_factory()
    client = TestClient(server.app)
    try:
        yield SimpleNamespace(
            client=client, member=member, headers=member["headers"],
            single=single, bulk=bulk,
        )
    finally:
        client.close()


def classification(sprint=1):
    return {
        "sprint": sprint, "cognitive_capacity": "HIGH",
        "energy_alignment": "PEAK", "priority": "NON_NEGOTIABLE",
        "task_description": "Call three past clients", "model": "local-test-provider",
    }


@pytest.mark.parametrize("path,payload", [
    ("/api/tasks/classify", {"task_description": "Call clients"}),
    ("/api/tasks/classify-bulk", {"tasks": ["Call clients"]}),
])
def test_classification_requires_auth(api, path, payload):
    assert api.client.post(path, json=payload).status_code == 401
    api.single.assert_not_awaited()
    api.bulk.assert_not_awaited()


@pytest.mark.parametrize("sprint", [1, 2, 4])
def test_provider_result_is_enriched_without_changing_classification(api, sprint):
    api.single.return_value = classification(sprint)
    response = api.client.post(
        "/api/tasks/classify", headers=api.headers,
        json={"task_description": "Call three past clients", "context": "Client follow-up"},
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["sprint"] == sprint
    assert data["model"] == "local-test-provider"
    for key in ("sprint_metadata", "cognitive_metadata", "energy_metadata", "priority_metadata"):
        assert isinstance(data[key], dict) and data[key]
    api.single.assert_awaited_once_with("Call three past clients", "Client follow-up")


def test_bulk_classification_preserves_each_result(api):
    api.bulk.return_value = [classification(1), classification(4)]
    tasks = ["Call clients", "Clear email"]
    response = api.client.post(
        "/api/tasks/classify-bulk", headers=api.headers,
        json={"tasks": tasks, "context": "Today"},
    )
    assert response.status_code == 200, response.text
    results = response.json()["classifications"]
    assert [result["sprint"] for result in results] == [1, 4]
    assert all(result["sprint_metadata"] for result in results)
    api.bulk.assert_awaited_once_with(tasks, "Today")


def test_bulk_limit_is_checked_before_calling_provider(api):
    response = api.client.post(
        "/api/tasks/classify-bulk", headers=api.headers,
        json={"tasks": ["Call clients"] * 11},
    )
    assert response.status_code == 400
    api.bulk.assert_not_awaited()


def test_missing_description_is_rejected_before_calling_provider(api):
    response = api.client.post("/api/tasks/classify", headers=api.headers, json={})
    assert response.status_code == 422
    api.single.assert_not_awaited()


def test_metadata_requires_auth_and_returns_current_reference_data(api):
    path = "/api/tasks/classification-metadata"
    assert api.client.get(path).status_code == 401
    response = api.client.get(path, headers=api.headers)
    assert response.status_code == 200
    data = response.json()
    assert set(data["sprints"]) == {"1", "2", "3", "4", "5", "6"}
    assert data["cognitive_levels"]
    assert data["energy_levels"]
    assert data["priority_levels"]


def test_provider_failure_is_explicit_not_a_fabricated_success(api):
    api.single.side_effect = RuntimeError("Local provider failure")
    response = api.client.post(
        "/api/tasks/classify", headers=api.headers,
        json={"task_description": "Call clients"},
    )
    assert response.status_code == 500
    assert "Classification failed" in response.json()["detail"]

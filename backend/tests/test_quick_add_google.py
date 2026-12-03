"""No provider credentials or real Google requests: exercise explicit creation."""
import ast
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from models.schemas import Commitment, CommitmentCreate
from services import quick_add_google as quick
from services import google_tasks_sync as sync


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", ["success", "rejected", "timeout", "pull", "unpaid"])
async def test_google_destination_saves_local_first_and_preserves_preferences(monkeypatch, outcome):
    user = {"user_id": "u", "google_access_token": "synthetic-only",
            "google_tasks_sync_enabled": False, "google_tasks_sync_list_id": "list-1",
            "google_tasks_sync_direction": "pull" if outcome == "pull" else "bidirectional"}
    row = {"id": "c", "user_id": "u", "title": "Local copy", "google_sync_excluded": True}
    store = SimpleNamespace(users=SimpleNamespace(find_one=AsyncMock(return_value=user)),
                            commitments=SimpleNamespace(find_one=AsyncMock(side_effect=lambda *a, **k: dict(row)),
                                                        update_one=AsyncMock()))
    monkeypatch.setattr(quick, "db", store)
    monkeypatch.setattr(sync, "db", store)
    import services.freemium as freemium
    monkeypatch.setattr(freemium, "has_pro_access", AsyncMock(return_value=outcome != "unpaid"))
    monkeypatch.setattr(sync, "_reserve_create", AsyncMock(return_value=True))
    monkeypatch.setattr(sync, "_clear_create_reservation", AsyncMock())
    async def google_request(*args, **kwargs):
        assert row["google_sync_excluded"] is True
        if outcome == "timeout":
            raise TimeoutError()
        return SimpleNamespace(status_code=503 if outcome == "rejected" else 200,
                               text="", json=lambda: {"id": "remote", "updated": "2026-11-30T09:00:00Z"}), "synthetic-only"
    request = AsyncMock(side_effect=google_request)
    monkeypatch.setattr(sync, "_req", request)
    async def link(*args):
        row.update(google_task_id="remote", google_list_id="list-1")
    monkeypatch.setattr(sync, "_save_link", link)
    result = await quick.save_created_to_google("u", row)
    if outcome == "success":
        assert result["google_task_id"] == "remote"
        assert result["google_list_id"] == "list-1"
        assert result["google_sync_excluded"] is False
        assert result["google_save_notice"] is None
    else:
        assert result == {"google_sync_excluded": True, "google_save_notice": quick.UNAVAILABLE}
        assert row["title"] == "Local copy"
    if outcome in ("pull", "unpaid"):
        request.assert_not_called()
    assert user["google_tasks_sync_enabled"] is False


@pytest.mark.asyncio
@pytest.mark.parametrize("destination", ["google", "app", None])
async def test_real_create_handler_persists_before_google_and_keeps_legacy_path(monkeypatch, destination):
    # Isolate the actual legacy route body without booting integrations.
    tree = ast.parse((Path(__file__).parents[1] / "server_legacy_routes.py").read_text())
    handler = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "create_commitment")
    handler.decorator_list = []
    stored = []
    import services.commitment_allowance as allowance
    async def persist(user, row, db):
        stored.append(dict(row))
    monkeypatch.setattr(allowance, "create_commitment", persist)
    async def explicit(uid, row):
        assert stored and stored[0]["id"] == row["id"]
        assert stored[0]["google_sync_excluded"] is True
        return {"google_task_id": "remote", "google_list_id": "list-1"}
    explicit_mock = AsyncMock(side_effect=explicit)
    monkeypatch.setattr(quick, "save_created_to_google", explicit_mock)
    scheduled = Mock()
    monkeypatch.setattr(sync, "schedule_push_change", scheduled)
    namespace = {"Commitment": Commitment, "CommitmentCreate": CommitmentCreate, "Request": object,
                 "get_user_from_request": AsyncMock(return_value={"user_id": "u"}), "db": object(), "logger": Mock()}
    exec(compile(ast.Module(body=[handler], type_ignores=[]), "<real-create-route>", "exec"), namespace)
    result = await namespace["create_commitment"](
        CommitmentCreate(title="Do not lose this", save_destination=destination, google_sync_excluded=destination != "google"), None)
    assert len(stored) == 1
    assert "save_destination" not in stored[0]
    assert result["title"] == "Do not lose this"
    if destination == "google":
        explicit_mock.assert_awaited_once()
        assert result["google_task_id"] == "remote"
        scheduled.assert_not_called()
    else:
        explicit_mock.assert_not_called()
        scheduled.assert_called_once()

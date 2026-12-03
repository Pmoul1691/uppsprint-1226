"""Preview duration must fail closed on either production signal."""
from datetime import datetime, timedelta
import asyncio
import pytest
from fastapi import HTTPException
from services import preview_sprints
from test_sprint_days import people, call, start

pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.mark.parametrize("signal", ["deployment", "build"])
def test_production_signals_disable_even_stored_preview_setting(monkeypatch, tmp_path, signal):
    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    monkeypatch.setattr(preview_sprints, "BUILD_DIR", tmp_path / "build")
    assert preview_sprints.available()
    if signal == "deployment":
        monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    else:
        (tmp_path / "build").mkdir()
    assert not preview_sprints.available()
    assert asyncio.run(preview_sprints.settings()) == {
        "available": False, "enabled": False, "focus_minutes": 75}
    with pytest.raises(HTTPException) as denied:
        preview_sprints.guard_room({"preview_test": True})
    assert denied.value.status_code == 404
    # Normal Rooms remain unchanged.
    preview_sprints.guard_room({})


@pytest.fixture
def preview_http(monkeypatch, tmp_path):
    """Simulate an unbuilt preview in-process, never relax a runtime safeguard."""
    import sys
    from fastapi.testclient import TestClient
    from server import app

    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    monkeypatch.setattr(preview_sprints, "BUILD_DIR", tmp_path / "unbuilt-preview")
    with TestClient(app) as client:
        # Both call() and start() resolve this module's HTTP transport. The
        # separate HTTP harness correctly hides this feature after a real build.
        monkeypatch.setattr(sys.modules[call.__module__], "requests", client)
        yield client


def test_preview_setting_requires_admin_and_shares_one_short_room(people, db, preview_http):
    users, org = people
    path = "/api/sprint-days/preview-settings"
    assert call(path, users["one"], "put", json={"enabled": True}).status_code == 403
    assert call(path, users["admin"], "put", json={"enabled": True}).status_code == 200
    try:
        first = call(f"/api/sprint-days/today?scope={org}", users["one"]).json()
        other = call(f"/api/sprint-days/today?scope={org}", users["two"]).json()
        assert first["preview"]["focus_minutes"] == 5
        assert first["next_room"]["id"] == other["next_room"]["id"]
        room = first["next_room"]
        assert datetime.fromisoformat(room["focus_ends_at"]) - datetime.fromisoformat(room["start_at"]) == timedelta(minutes=5)
        assert datetime.fromisoformat(room["ends_at"]) - datetime.fromisoformat(room["focus_ends_at"]) == timedelta(minutes=15)
        assert call(f"/api/sprint-days/today?scope={org}", users["outside"]).status_code == 403
        solo = start(users["outside"]).json()["session"]
        assert solo["focus_duration_min"] == 5
    finally:
        assert call(path, users["admin"], "put", json={"enabled": False}).status_code == 200
    normal = start(users["two"]).json()["session"]
    assert normal["focus_duration_min"] == 75

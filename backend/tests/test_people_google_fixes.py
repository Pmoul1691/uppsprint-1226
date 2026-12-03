"""Regression checks for People follow-up names and Google permission status."""
import asyncio
import io
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from urllib.error import HTTPError, URLError

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from routes import people_google as routes
from services import people_google_sync as sync


@pytest.mark.parametrize(
    "names, expected",
    [
        ({"first_name": " Jo ", "last_name": " Lee ", "name": "Ignored"},
         "Follow up with Jo Lee"),
        ({"last_name": "Lee", "name": "Ignored"}, "Follow up with Lee"),
        ({"name": "CSV Contact", "email": "other@example.test"},
         "Follow up with CSV Contact"),
        ({"first_name": None, "last_name": " ", "name": " Manual Contact "},
         "Follow up with Manual Contact"),
        ({"name": " ", "email": "contact@example.test"},
         "Follow up with contact@example.test"),
        ({"first_name": None, "name": None, "email": None}, "Follow up"),
    ],
)
@pytest.mark.parametrize("existing", [False, True])
def test_followup_task_title(monkeypatch, names, expected, existing):
    contact = {"next_touch_date": "2026-11-25", **names}
    if existing:
        contact.update(google_task_id="task", google_task_list_id="list")
    contacts = SimpleNamespace(
        find_one=AsyncMock(return_value=contact), update_one=AsyncMock()
    )
    database = SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "enable_people": True, "google_people_sync_enabled": True,
        })),
        contacts=contacts,
    )
    monkeypatch.setattr(sync, "db", database)
    monkeypatch.setattr(sync, "_has_pro_access", AsyncMock(return_value=True))
    monkeypatch.setattr(sync, "_get_tokens", AsyncMock(return_value={"access_token": "test"}))
    monkeypatch.setattr(sync, "_refresh_if_needed", AsyncMock(return_value={"access_token": "test"}))
    monkeypatch.setattr(sync, "_ensure_followups_list", AsyncMock(return_value=(False, "list")))
    post = AsyncMock(return_value=(False, {"id": "new-task"}))
    patch = AsyncMock(return_value=(False, {"id": "task"}))
    monkeypatch.setattr(sync, "_google_post", post)
    monkeypatch.setattr(sync, "_google_patch", patch)

    result = asyncio.run(sync.push_next_touch_task("user", "contact"))

    assert result == {"status": "updated" if existing else "created"}
    sent = patch if existing else post
    assert sent.await_args.args[3]["title"] == expected
    projection = contacts.find_one.await_args.args[1]
    assert projection["name"] == projection["email"] == 1


@pytest.mark.parametrize(
    "grant, expected_connected, expected_reauth",
    [(True, True, False), (False, False, True), (None, True, False)],
)
def test_status_uses_refreshed_gmail_permission(
    monkeypatch, grant, expected_connected, expected_reauth,
):
    monkeypatch.setattr(routes, "_auth", AsyncMock(return_value={
        "user_id": "member", "enable_people": True,
    }))
    monkeypatch.setattr(routes, "db", SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(return_value={
            "google_people_sync_enabled": True,
        })),
    ))
    monkeypatch.setattr(routes, "_get_tokens", AsyncMock(return_value={
        "access_token": "old-test-token",
    }))
    monkeypatch.setattr(routes, "_refresh_if_needed", AsyncMock(return_value={
        "access_token": "refreshed-test-token",
    }))
    scope_check = AsyncMock(return_value=grant)
    monkeypatch.setattr(routes, "_has_gmail_scope", scope_check)
    app = FastAPI()
    app.include_router(routes.router)

    with TestClient(app) as client:
        response = client.get("/api/people/google/status")

    assert response.status_code == 200
    data = response.json()
    assert data["connected"] is expected_connected
    assert data["needs_reauth"] is expected_reauth
    assert data["reconnect_url"] == (routes.RECONNECT_URL if expected_reauth else None)
    scope_check.assert_awaited_once_with({"access_token": "refreshed-test-token"})


@pytest.mark.parametrize(
    "scope, expected",
    [
        (sync.GMAIL_METADATA_SCOPE, True),
        ("openid https://www.googleapis.com/auth/tasks", False),
        ("https://www.googleapis.com/auth/calendar", False),
        (sync.GMAIL_METADATA_SCOPE + ".not-the-same", False),
        ("openid " + sync.GMAIL_METADATA_SCOPE + " profile", True),
        ("", False),
        (None, None),
    ],
)
def test_tokeninfo_scopes(monkeypatch, scope, expected, caplog):
    opener = Mock(side_effect=lambda *a, **k: io.BytesIO(
        json.dumps({"scope": scope}).encode()
    ))
    monkeypatch.setattr(sync, "urlopen", opener)
    assert asyncio.run(sync._has_gmail_scope({"access_token": "private-test-token"})) is expected
    assert opener.call_args.kwargs["timeout"] == 5
    assert "private-test-token" not in caplog.text


@pytest.mark.parametrize(
    "error, expected",
    [
        (URLError("offline"), None),
        (TimeoutError(), None),
        (HTTPError("redacted", 400, "invalid token", {}, None), False),
        (HTTPError("redacted", 503, "unavailable", {}, None), None),
    ],
)
def test_tokeninfo_failures_are_safe(monkeypatch, error, expected, caplog):
    monkeypatch.setattr(sync, "urlopen", Mock(side_effect=error))
    assert asyncio.run(sync._has_gmail_scope({"access_token": "private-test-token"})) is expected
    assert "private-test-token" not in caplog.text


def test_tokeninfo_missing_access_token(monkeypatch):
    opener = Mock()
    monkeypatch.setattr(sync, "urlopen", opener)
    assert asyncio.run(sync._has_gmail_scope({})) is False
    opener.assert_not_called()

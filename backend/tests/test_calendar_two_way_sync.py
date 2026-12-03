"""Calendar route contracts with real local members and a mocked Google API."""
from copy import deepcopy
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient


TEST_DATE = "2026-03-11"
PAYLOAD = {
    "date": TEST_DATE,
    "timezone": "America/New_York",
    "sync_direction": "both",
}


@pytest.fixture
def calendar(db, local_member_factory, monkeypatch):
    import server

    member = local_member_factory(google_access_token="local-calendar-placeholder")
    db.commitments.insert_one({
        "id": uuid4().hex,
        "user_id": member["user_id"],
        "title": "Prepare client calls",
        "sprint_slot": 2,
        "completed": False,
    })
    events = [{
        "id": "local-appointment",
        "summary": "Client appointment",
        "start": {"dateTime": f"{TEST_DATE}T08:30:00Z"},
        "end": {"dateTime": f"{TEST_DATE}T09:00:00Z"},
    }]
    provider = MagicMock()
    event_api = provider.events.return_value

    def list_events(**params):
        assert params["calendarId"] == "primary"
        assert params["singleEvents"] is True
        lower, upper = params["timeMin"], params["timeMax"]
        matching = [
            event for event in events
            if event["start"]["dateTime"] < upper
            and event["end"]["dateTime"] > lower
        ]
        result = MagicMock()
        result.execute.return_value = {"items": deepcopy(matching)}
        return result

    def insert_event(**params):
        assert params["calendarId"] == "primary"
        event = {"id": uuid4().hex, **deepcopy(params["body"])}
        events.append(event)
        result = MagicMock()
        result.execute.return_value = deepcopy(event)
        return result

    event_api.list.side_effect = list_events
    event_api.insert.side_effect = insert_event
    original_service = server.get_google_calendar_service
    service = AsyncMock(return_value=provider)
    monkeypatch.setattr(server, "get_google_calendar_service", service)
    # The HTTP harness already initializes this disposable database. Do not run
    # application startup/shutdown (or its scheduled loops) for each route test.
    api = TestClient(server.app)
    try:
        yield SimpleNamespace(
            api=api, member=member, headers=member["headers"],
            provider=provider, event_api=event_api, service=service,
            original_service=original_service,
        )
    finally:
        api.close()


def sync(calendar, direction="both"):
    response = calendar.api.post(
        "/api/calendar/sync-two-way",
        headers=calendar.headers,
        json={**PAYLOAD, "sync_direction": direction},
    )
    assert response.status_code == 200, response.text
    return response.json()


class TestCalendarSyncStatus:
    def test_sync_status_returns_200(self, calendar):
        response = calendar.api.get(
            f"/api/calendar/sync-status?date={TEST_DATE}", headers=calendar.headers,
        )
        assert response.status_code == 200, response.text
        assert response.json()["google_calendar_connected"] is True

    def test_sync_status_response_structure(self, calendar):
        response = calendar.api.get(
            f"/api/calendar/sync-status?date={TEST_DATE}", headers=calendar.headers,
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["date"] == TEST_DATE
        assert data["total_google_events"] == 1
        assert data["ultradia_events_in_google"] == 0
        assert data["other_events"] == 1
        assert data["pending_commitments"] == 1

    def test_sync_status_without_auth(self, calendar):
        assert calendar.api.get("/api/calendar/sync-status").status_code == 401
        calendar.service.assert_not_awaited()

    def test_sync_status_default_date(self, calendar):
        response = calendar.api.get("/api/calendar/sync-status", headers=calendar.headers)
        assert response.status_code == 200, response.text
        assert response.json()["date"] == datetime.now(timezone.utc).date().isoformat()


class TestTwoWayCalendarSync:
    def test_two_way_sync_returns_200(self, calendar):
        assert sync(calendar)["success"] is True

    def test_two_way_sync_response_structure(self, calendar):
        data = sync(calendar)
        assert isinstance(data["google_events_imported"], int)
        assert isinstance(data["sprints_exported"], int)
        for field in ("conflicts_detected", "blocked_slots", "available_slots"):
            assert isinstance(data[field], list)

    def test_two_way_sync_imports_events(self, calendar):
        assert sync(calendar, "from_google")["google_events_imported"] == 1
        calendar.event_api.insert.assert_not_called()

    def test_two_way_sync_detects_conflicts(self, calendar):
        data = sync(calendar)
        assert len(data["conflicts_detected"]) == 1
        conflict = data["conflicts_detected"][0]
        assert conflict["sprint"] == 1
        assert conflict["conflicting_event"] == "Client appointment"
        assert conflict["google_event_id"] == "local-appointment"
        assert {"sprint_name", "sprint_time"} <= conflict.keys()

    def test_two_way_sync_returns_available_slots(self, calendar):
        data = sync(calendar)
        assert {slot["sprint"] for slot in data["blocked_slots"]} == {1}
        assert {slot["sprint"] for slot in data["available_slots"]} == {2, 3}
        for slot in data["available_slots"]:
            assert {"name", "start", "end"} <= slot.keys()

    def test_two_way_sync_without_auth(self, calendar):
        response = calendar.api.post("/api/calendar/sync-two-way", json=PAYLOAD)
        assert response.status_code == 401
        calendar.service.assert_not_awaited()

    def test_two_way_sync_direction_to_google(self, calendar):
        data = sync(calendar, "to_google")
        assert data["success"] is True
        assert data["google_events_imported"] == 0
        assert data["sprints_exported"] == 1
        body = calendar.event_api.insert.call_args.kwargs["body"]
        assert "Prepare client calls" in body["description"]
        assert body["start"]["timeZone"] == PAYLOAD["timezone"]

    def test_two_way_sync_direction_from_google(self, calendar):
        data = sync(calendar, "from_google")
        assert data["success"] is True
        assert data["sprints_exported"] == 0
        calendar.event_api.insert.assert_not_called()


class TestSyncIntegration:
    def test_sync_status_after_sync(self, calendar):
        sync(calendar)
        response = calendar.api.get(
            f"/api/calendar/sync-status?date={TEST_DATE}", headers=calendar.headers,
        )
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["google_calendar_connected"] is True
        assert data["ultradia_events_in_google"] == 1
        assert data["last_sync"]

    def test_sync_consistency(self, calendar):
        first, second = sync(calendar), sync(calendar)
        assert first["sprints_exported"] == 1
        assert second["sprints_exported"] == 0
        assert first["blocked_slots"] == second["blocked_slots"]
        assert calendar.event_api.insert.call_count == 1


@pytest.mark.parametrize("path,method", [
    ("/api/calendar/sync-status", "get"),
    ("/api/calendar/sync-two-way", "post"),
])
def test_disconnected_calendar_keeps_reconnect_response(
    calendar, local_member_factory, monkeypatch, path, method,
):
    import server

    disconnected = local_member_factory()
    monkeypatch.setattr(server, "get_google_calendar_service", calendar.original_service)
    kwargs = {"headers": disconnected["headers"]}
    if method == "post":
        kwargs["json"] = PAYLOAD
    response = getattr(calendar.api, method)(path, **kwargs)
    assert response.status_code == 400, response.text
    assert "reconnect" in response.json()["detail"].lower()
    calendar.event_api.list.assert_not_called()


@pytest.mark.parametrize("path,method", [
    ("/api/calendar/sync-status", "get"),
    ("/api/calendar/sync-two-way", "post"),
])
def test_expired_calendar_credentials_keep_reconnect_status(calendar, path, method):
    calendar.service.side_effect = HTTPException(401, "Please reconnect with Google.")
    kwargs = {"headers": calendar.headers}
    if method == "post":
        kwargs["json"] = PAYLOAD
    response = getattr(calendar.api, method)(path, **kwargs)
    assert response.status_code == 401
    assert "reconnect" in response.json()["detail"].lower()
    calendar.event_api.list.assert_not_called()

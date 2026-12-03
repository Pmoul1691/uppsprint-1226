"""Focused unit tests for event-keyed sprint-log persistence."""

import asyncio
import ast
from datetime import datetime, timezone
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
import uuid

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from services.sprint_completion import (  # noqa: E402
    persist_idempotent_sprint_log,
    sprint_completion_document_id,
)


class FakeSprintLogs:
    """Small in-memory stand-in for the Mongo operations used by the helper."""

    def __init__(self):
        self.documents = {}
        self.lock = asyncio.Lock()
        self.fail = False

    async def update_one(self, selector, update, upsert=False):
        if self.fail:
            raise RuntimeError("database unavailable")
        async with self.lock:
            document_id = selector["_id"]
            if document_id not in self.documents:
                self.documents[document_id] = dict(update["$setOnInsert"])
                return SimpleNamespace(upserted_id=document_id)
            return SimpleNamespace(upserted_id=None)

    async def find_one(self, selector, projection=None):
        document = self.documents.get(selector["_id"])
        return dict(document) if document else None


def _log(date, duration):
    return {
        "user_id": "member-1",
        "sprint_number": 1,
        "date": date,
        "started_at": f"{date}T10:00:00+00:00",
        "completed": True,
        "completed_at": f"{date}T10:00:00+00:00",
        "duration_minutes": duration,
    }


@pytest.mark.asyncio
async def test_retry_reuses_original_log_and_distinct_events_are_distinct():
    logs = FakeSprintLogs()
    first, created = await persist_idempotent_sprint_log(
        logs,
        user_id="member-1",
        completion_event_id="event-a",
        sprint_log=_log("2025-04-01", 45),
    )
    retry, retry_created = await persist_idempotent_sprint_log(
        logs,
        user_id="member-1",
        completion_event_id="event-a",
        sprint_log=_log("2025-04-02", 90),
    )
    distinct, distinct_created = await persist_idempotent_sprint_log(
        logs,
        user_id="member-1",
        completion_event_id="event-b",
        sprint_log=_log("2025-04-01", 60),
    )

    assert created and not retry_created and distinct_created
    assert retry["log_id"] == first["log_id"]
    assert retry["date"] == "2025-04-01"
    assert retry["duration_minutes"] == 45
    assert retry["completion_event_id"] == "event-a"
    assert distinct["log_id"] != first["log_id"]
    assert len(logs.documents) == 2


@pytest.mark.asyncio
async def test_concurrent_same_event_creates_exactly_one_log():
    logs = FakeSprintLogs()
    results = await asyncio.gather(*[
        persist_idempotent_sprint_log(
            logs,
            user_id="member-1",
            completion_event_id="same-event",
            sprint_log=_log("2025-04-01", 45),
        )
        for _ in range(12)
    ])

    assert len(logs.documents) == 1
    assert len({record["log_id"] for record, _created in results}) == 1
    assert sum(created for _record, created in results) == 1


def test_identity_is_scoped_to_authenticated_owner_and_event():
    assert sprint_completion_document_id("owner-a", "event") != (
        sprint_completion_document_id("owner-b", "event")
    )
    assert sprint_completion_document_id("owner-a", "event-a") != (
        sprint_completion_document_id("owner-a", "event-b")
    )


@pytest.mark.asyncio
async def test_primary_persistence_failure_propagates():
    logs = FakeSprintLogs()
    logs.fail = True
    with pytest.raises(RuntimeError, match="database unavailable"):
        await persist_idempotent_sprint_log(
            logs,
            user_id="member-1",
            completion_event_id="event",
            sprint_log=_log("2025-04-01", 45),
        )


class _Cursor:
    async def to_list(self, _limit):
        return []


class _RouteSprintLogs(FakeSprintLogs):
    @staticmethod
    def _matches(document, selector):
        for key, value in selector.items():
            if key == "$or":
                if not any(_RouteSprintLogs._matches(document, clause) for clause in value):
                    return False
            elif isinstance(value, dict) and value.get("$exists") is False:
                if key in document:
                    return False
            elif key not in document or document[key] != value:
                return False
        return True

    async def find_one(self, selector, projection=None):
        for document in self.documents.values():
            if self._matches(document, selector):
                return dict(document)
        return None

    async def update_one(self, selector, update, upsert=False):
        if "_id" in selector:
            return await super().update_one(selector, update, upsert=upsert)
        for document in self.documents.values():
            if self._matches(document, selector):
                document.update(update["$set"])
                return SimpleNamespace(upserted_id=None)
        return SimpleNamespace(upserted_id=None)

    async def insert_one(self, document):
        self.documents[document.get("_id", document["log_id"])] = dict(document)

    async def count_documents(self, selector):
        return sum(self._matches(document, selector) for document in self.documents.values())


def _load_actual_route(namespace):
    source_path = Path(__file__).resolve().parents[1] / "server_legacy_routes.py"
    tree = ast.parse(source_path.read_text())
    function = next(
        node for node in tree.body
        if isinstance(node, ast.AsyncFunctionDef) and node.name == "quick_complete_sprint"
    )
    function.decorator_list = []
    exec(compile(ast.Module(body=[function], type_ignores=[]), str(source_path), "exec"), namespace)
    return namespace["quick_complete_sprint"]


@pytest.mark.asyncio
async def test_actual_route_keeps_keyed_log_immutable_from_legacy_caller(monkeypatch):
    calls = {"milestone": 0, "fub": 0}

    async def milestone(_user_id):
        calls["milestone"] += 1

    async def fub(**_kwargs):
        calls["fub"] += 1

    routes_package = ModuleType("routes")
    routes_package.__path__ = []
    community_module = ModuleType("routes.community")
    community_module.check_and_post_milestones = milestone
    fub_module = ModuleType("routes.fub")
    fub_module.log_sprint_completion_to_fub = fub
    monkeypatch.setitem(sys.modules, "routes", routes_package)
    monkeypatch.setitem(sys.modules, "routes.community", community_module)
    monkeypatch.setitem(sys.modules, "routes.fub", fub_module)

    logs = _RouteSprintLogs()

    class Memberships:
        def find(self, *_args):
            return _Cursor()

    async def get_user(_request):
        return {"user_id": "member-1", "name": "Member"}

    async def record_focus(**_kwargs):
        return None

    async def feed_insert(_document):
        return None

    class FeedItems:
        insert_one = staticmethod(feed_insert)

    class FeedItem:
        def __init__(self, **kwargs):
            self.document = kwargs

        def model_dump(self):
            return {**self.document, "created_at": datetime.now(timezone.utc)}

    namespace = {
        "QuickSprintComplete": object,
        "Request": object,
        "datetime": datetime,
        "timezone": timezone,
        "uuid": uuid,
        "db": SimpleNamespace(
            sprint_logs=logs,
            circle_memberships=Memberships(),
            feed_items=FeedItems(),
        ),
        "get_user_from_request": get_user,
        "record_daily_focus": record_focus,
        "FeedItem": FeedItem,
        "logger": SimpleNamespace(warning=lambda *_args: None, error=lambda *_args: None),
    }
    route = _load_actual_route(namespace)

    def payload(event_id=None, date="2025-04-01", duration=45):
        return SimpleNamespace(
            completion_event_id=event_id,
            sprint_number=1,
            date=date,
            duration_minutes=duration,
            timezone=None,
            local_hour=None,
            local_date=None,
        )

    keyed_response = await route(payload("event-keyed"), object())
    legacy_response = await route(payload(None, duration=75), object())
    keyed_retry = await route(payload("event-keyed", date="2025-04-02", duration=90), object())

    keyed_rows = [
        row for row in logs.documents.values()
        if row.get("completion_event_id") == "event-keyed"
    ]
    legacy_rows = [
        row for row in logs.documents.values()
        if "completion_event_id" not in row or row.get("completion_event_id") is None
    ]
    assert len(keyed_rows) == len(legacy_rows) == 1
    assert keyed_rows[0]["date"] == "2025-04-01"
    assert keyed_rows[0]["duration_minutes"] == 45
    assert keyed_response["log_id"] == keyed_retry["log_id"] == keyed_rows[0]["log_id"]
    assert keyed_retry["date"] == "2025-04-01"
    assert keyed_retry["duration_minutes"] == 45
    assert legacy_response["log_id"] == legacy_rows[0]["log_id"]
    assert calls == {"milestone": 2, "fub": 2}
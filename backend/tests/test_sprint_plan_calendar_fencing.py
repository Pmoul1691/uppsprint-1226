from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest


def _paid_user():
    return {
        "user_id": "u1",
        "timezone": "UTC",
        "subscription_tier": "pro",
        "subscription_status": "active",
    }


def _get(doc, dotted):
    value = doc
    for part in dotted.split("."):
        if not isinstance(value, dict) or part not in value:
            return None, False
        value = value[part]
    return value, True


def _matches(doc, query):
    for key, expected in query.items():
        value, present = _get(doc, key)
        if isinstance(expected, dict):
            for op, operand in expected.items():
                if op == "$exists" and present != operand:
                    return False
                if op == "$ne" and value == operand:
                    return False
                if op == "$in" and value not in operand:
                    return False
        elif value != expected:
            return False
    return True


class _Cursor:
    def __init__(self, docs):
        self.docs = docs

    async def to_list(self, length=None):
        return [dict(doc) for doc in self.docs]


class _Collection:
    def __init__(self, docs):
        self.docs = docs

    async def find_one(self, query, projection=None):
        return next((dict(doc) for doc in self.docs if _matches(doc, query)), None)

    def find(self, query, projection=None):
        return _Cursor([doc for doc in self.docs if _matches(doc, query)])

    async def update_one(self, query, update):
        for doc in self.docs:
            if not _matches(doc, query):
                continue
            doc.update(update.get("$set", {}))
            for key, value in update.get("$addToSet", {}).items():
                if value not in doc.setdefault(key, []):
                    doc[key].append(value)
            return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)


class _Client:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False


class _Response:
    def __init__(self, status_code, payload=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = ""

    def json(self):
        return self._payload


@pytest.mark.asyncio
async def test_topup_is_readiness_gated_and_resumes(monkeypatch):
    from services import sprint_plan_calendar as calendar

    class Plans:
        reads = 0

        def find(self, _query, projection=None):
            self.reads += 1
            return _Cursor([{
                "plan_id": "p1", "user_id": "u1", "status": "active",
                "settings": {"calendar_sync_enabled": True},
            }])

    plans = Plans()
    users = _Collection([{"user_id": "u1", "timezone": "UTC"}])
    sync = AsyncMock(return_value={"created": 2})
    monkeypatch.setattr(calendar, "db", SimpleNamespace(
        sprint_plans=plans, users=users,
    ))
    monkeypatch.setattr(calendar, "sync_plan_window", sync)
    monkeypatch.setattr(calendar, "sprint_plan_indexes_ready", lambda: False)

    assert await calendar.topup_all() == 0
    assert plans.reads == 0
    sync.assert_not_awaited()

    monkeypatch.setattr(calendar, "sprint_plan_indexes_ready", lambda: True)
    assert await calendar.topup_all() == 2
    assert plans.reads == 1
    sync.assert_awaited_once()


@pytest.mark.asyncio
async def test_clear_without_token_keeps_event_id_for_retry(monkeypatch):
    from services import sprint_plan_calendar as calendar

    plan = {
        "plan_id": "p1",
        "user_id": "u1",
        "status": "active",
        "active_objective_set_id": "set-old",
        "settings": {"calendar_sync_enabled": True, "time_zone": "UTC"},
    }
    objective = {
        "plan_id": "p1",
        "user_id": "u1",
        "objective_id": "o1",
        "objective_set_id": "set-old",
        "date": "2026-08-22",
        "google_event_id": "event-1",
    }
    monkeypatch.setattr(
        calendar,
        "db",
        SimpleNamespace(
            sprint_plans=_Collection([plan]),
            sprint_plan_objectives=_Collection([objective]),
        ),
    )

    async def no_token(_user_id):
        return None

    monkeypatch.setattr(calendar, "_access_token", no_token)
    monkeypatch.setattr(calendar, "_today", lambda _tz: date(2026, 8, 21))

    result = await calendar.clear_future_events(
        "p1",
        {"user_id": "u1", "timezone": "UTC"},
        objective_set_id="set-old",
    )

    assert result == {"removed": 0, "skipped": 1, "error": "no_token"}
    assert objective["google_event_id"] == "event-1"


@pytest.mark.asyncio
async def test_stale_calendar_create_is_deleted_after_pointer_moves(monkeypatch):
    from services import sprint_plan_calendar as calendar

    plan = {
        "plan_id": "p1",
        "user_id": "u1",
        "status": "active",
        "active_objective_set_id": "set-old",
        "settings": {"calendar_sync_enabled": True, "time_zone": "UTC"},
        "goal": "Ship",
    }
    objective = {
        "plan_id": "p1",
        "user_id": "u1",
        "objective_id": "o1",
        "objective_set_id": "set-old",
        "date": "2026-08-22",
        "status": "pending",
        "objective": "Finish",
        "google_event_id": None,
    }
    monkeypatch.setattr(
        calendar,
        "db",
        SimpleNamespace(
            sprint_plans=_Collection([plan]),
            sprint_plan_objectives=_Collection([objective]),
        ),
    )

    async def token(_user_id):
        return "access"

    methods = []

    async def request(_client, method, _url, _user_id, access, _json=None):
        methods.append(method)
        if method == "POST":
            plan["active_objective_set_id"] = "set-new"
            return _Response(200, {"id": "event-new"}), access
        if method == "DELETE":
            return _Response(204), access
        raise AssertionError(method)

    monkeypatch.setattr(calendar, "_access_token", token)
    monkeypatch.setattr(calendar, "_gcal_request", request)
    monkeypatch.setattr(calendar.httpx, "AsyncClient", lambda **_kwargs: _Client())
    monkeypatch.setattr(calendar, "_today", lambda _tz: date(2026, 8, 21))

    result = await calendar.sync_plan_window(
        "p1",
        _paid_user(),
    )

    assert methods == ["POST", "DELETE"]
    assert result == {"created": 0, "updated": 0, "skipped": 1}
    assert objective["google_event_id"] is None


@pytest.mark.asyncio
async def test_create_retry_and_retirement_survive_death_before_id_store(monkeypatch):
    from services import sprint_plan_calendar as calendar

    plan = {
        "plan_id": "p1",
        "user_id": "u1",
        "status": "active",
        "active_objective_set_id": "set-old",
        "settings": {"calendar_sync_enabled": True, "time_zone": "UTC"},
        "goal": "Ship",
    }
    objective = {
        "plan_id": "p1",
        "user_id": "u1",
        "objective_id": "o1",
        "objective_set_id": "set-old",
        "date": "2026-08-22",
        "status": "pending",
        "objective": "Finish",
        "google_event_id": None,
    }
    monkeypatch.setattr(
        calendar,
        "db",
        SimpleNamespace(
            sprint_plans=_Collection([plan]),
            sprint_plan_objectives=_Collection([objective]),
        ),
    )

    async def token(_user_id):
        return "access"

    external_events = set()
    methods = []

    async def request(_client, method, url, _user_id, access, payload=None):
        methods.append(method)
        if method == "POST":
            event_id = payload["id"]
            if event_id in external_events:
                return _Response(409), access
            external_events.add(event_id)
            return _Response(200, {"id": event_id}), access
        if method == "PATCH":
            assert url.rsplit("/", 1)[-1] in external_events
            return _Response(200), access
        if method == "DELETE":
            event_id = url.rsplit("/", 1)[-1]
            existed = event_id in external_events
            external_events.discard(event_id)
            return _Response(204 if existed else 404), access
        raise AssertionError(method)

    class SimulatedProcessDeath(BaseException):
        pass

    original_record = calendar._record_created_event

    async def die_before_store(*_args, **_kwargs):
        raise SimulatedProcessDeath()

    monkeypatch.setattr(calendar, "_access_token", token)
    monkeypatch.setattr(calendar, "_gcal_request", request)
    monkeypatch.setattr(calendar.httpx, "AsyncClient", lambda **_kwargs: _Client())
    monkeypatch.setattr(calendar, "_today", lambda _tz: date(2026, 8, 21))
    monkeypatch.setattr(calendar, "_record_created_event", die_before_store)

    with pytest.raises(SimulatedProcessDeath):
        await calendar.sync_plan_window(
            "p1",
            _paid_user(),
        )

    assert len(external_events) == 1
    assert objective["google_event_id"] is None

    monkeypatch.setattr(calendar, "_record_created_event", original_record)
    retry = await calendar.sync_plan_window(
        "p1",
        _paid_user(),
    )
    assert retry == {"created": 1, "updated": 0, "skipped": 0}
    assert len(external_events) == 1
    assert objective["google_event_id"] in external_events

    retired = await calendar.clear_future_events(
        "p1",
        {"user_id": "u1", "timezone": "UTC"},
        objective_set_id="set-old",
    )
    assert retired["removed"] == 1
    assert external_events == set()
    assert methods == ["POST", "POST", "PATCH", "DELETE"]


@pytest.mark.asyncio
async def test_operating_plan_daily_retry_reuses_provider_event(monkeypatch):
    from datetime import datetime, timezone
    from services import operating_plan_daily as daily

    external_events = set()
    methods = []

    async def token(_user_id):
        return "access"

    async def request(_client, method, url, _user_id, access, payload=None):
        methods.append(method)
        if method == "POST":
            event_id = payload["id"]
            if event_id in external_events:
                return _Response(409), access
            external_events.add(event_id)
            return _Response(200, {"id": event_id}), access
        if method == "PATCH":
            assert url.rsplit("/", 1)[-1] in external_events
            return _Response(200), access
        raise AssertionError(method)

    monkeypatch.setattr(daily, "_access_token", token)
    monkeypatch.setattr(daily, "_gcal_request", request)
    monkeypatch.setattr(daily.httpx, "AsyncClient", lambda **_kwargs: _Client())

    user = {"user_id": "u1", "day_start_time": "07:30"}
    plan = {"plan_id": "op1", "name": "Sales", "targets": {}}
    action = {"label": "Call prospects", "est_minutes": 60}
    now = datetime(2026, 8, 21, 6, 0, tzinfo=timezone.utc)

    # Treat the first successful return as lost to process death. A reclaimed
    # seed retries the same provider identity and patches instead of duplicating.
    first = await daily._seed_calendar_event(user, plan, action, now, "UTC")
    second = await daily._seed_calendar_event(user, plan, action, now, "UTC")

    assert first == second
    assert len(external_events) == 1
    assert first in external_events
    assert methods == ["POST", "POST", "PATCH"]
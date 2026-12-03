"""Focused contract tests for Sprint Plan urgency and multi-plan helpers."""
import asyncio
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from services.sprint_plan_generator import PlanGenerationError, _validate_and_normalize
from routes import sprint_plans as route
from routes.sprint_plans import (
    CAPACITY_RECORD_TYPE,
    PendingObjectiveUrgencyPatch,
    _objective_public,
    _plan_public,
)


def _model_response(urgency="High"):
    return {
        "feasibility": {"verdict": "realistic", "note": "Possible.", "suggested_adjustment": None},
        "phases": [{
            "name": "Build", "start_date": "2026-01-01", "end_date": "2026-01-31",
            "aim": "Build it.", "urgency": urgency,
        }],
        "weekly_milestones": [{
            "week_start": "2026-01-01", "milestone": "First step",
            "target_metric": "One", "urgency": urgency,
        }],
        "daily_objectives": [{
            "date": "2026-01-02", "objective": "Write outline",
            "definition_of_done": "An outline exists.", "why_today": "Start now.",
            "est_minutes": 75, "urgency": urgency,
        }],
    }


def test_generator_persists_model_urgency_on_every_generated_level():
    result = _validate_and_normalize(
        _model_response("Low"), "Write a book", date(2026, 1, 1), date(2026, 2, 1), 75
    )
    assert result["phases"][0]["urgency"] == "Low"
    assert result["weekly_milestones"][0]["urgency"] == "Low"
    assert result["daily_objectives"][0]["urgency"] == "Low"


def test_generator_rejects_unknown_model_urgency():
    with pytest.raises(PlanGenerationError, match="invalid .* urgency"):
        _validate_and_normalize(
            _model_response("Urgent"), "Write a book", date(2026, 1, 1), date(2026, 2, 1), 75
        )


def test_legacy_urgency_defaults_to_medium_at_public_api_boundary():
    plan = _plan_public({
        "phases": [{"name": "Build", "urgency": "Urgent"}],
        "weekly_milestones": [{"milestone": "One"}],
    })
    objective = _objective_public({
        "objective_id": "o1", "objective": "Write", "urgency": "Unknown",
    })
    assert plan["phases"][0]["urgency"] == "Medium"
    assert plan["weekly_milestones"][0]["urgency"] == "Medium"
    assert objective["urgency"] == "Medium"


def test_today_aggregates_active_plans_and_keeps_single_objective_compat(monkeypatch):
    class Cursor:
        def sort(self, *_args):
            return self

        async def to_list(self, length=None):
            return [
                {"plan_id": "low-plan", "user_id": "u1", "status": "active", "goal": "Low goal"},
                {"plan_id": "high-plan", "user_id": "u1", "status": "active", "goal": "High goal"},
            ]

    class Plans:
        def find(self, *_args):
            return Cursor()

    class Objectives:
        async def find_one(self, query, *_args):
            if query["plan_id"] == "low-plan":
                return {"objective_id": "low", "objective": "Later work", "urgency": "Low"}
            return {"objective_id": "high", "objective": "Critical work", "urgency": "High"}

    async def access(_request):
        return {"user_id": "u1", "timezone": "UTC"}

    monkeypatch.setattr(route, "db", SimpleNamespace(
        sprint_plans=Plans(), sprint_plan_objectives=Objectives(),
    ))
    monkeypatch.setattr(route, "_require_access", access)
    monkeypatch.setattr(route, "_require_write_ready", lambda: None)
    monkeypatch.setattr(route, "_user_today", lambda _user: date(2026, 1, 2))

    result = asyncio.run(route.get_today_objective(None))

    assert [o["objective_id"] for o in result["objectives"]] == ["high", "low"]
    assert result["objectives"][0]["source_plan_id"] == "high-plan"
    assert result["objective"]["objective_id"] == "high"
    assert result["plan_id"] == "high-plan"
    assert result["goal"] == "High goal"


def _install_pending_plan(monkeypatch, *, user_id="u1", plan_id="p1"):
    doc = {
        "plan_id": plan_id, "user_id": user_id, "status": "needs_confirmation",
        "gen_token": 3, "pending_objectives": [{
            "pending_objective_id": "pending-1", "objective": "Write outline",
            "urgency": "Medium",
        }],
    }

    class Plans:
        update_calls = []

        async def find_one(self, query, *_args):
            if (query.get("plan_id") == doc["plan_id"]
                    and query.get("user_id") in (None, doc["user_id"])):
                return dict(doc)
            return None

        async def update_one(self, query, update):
            self.update_calls.append((query, update))
            pending_id = query["pending_objectives"]["$elemMatch"]["pending_objective_id"]
            if (query["plan_id"] != doc["plan_id"] or query["user_id"] != doc["user_id"]
                    or query.get("gen_token") != doc["gen_token"]
                    or pending_id != doc["pending_objectives"][0]["pending_objective_id"]):
                return SimpleNamespace(modified_count=0)
            doc["pending_objectives"][0]["urgency"] = update["$set"]["pending_objectives.$.urgency"]
            doc["gen_token"] = update["$set"]["gen_token"]
            return SimpleNamespace(modified_count=1)

    plans = Plans()

    async def access(_request):
        return {"user_id": "u1", "timezone": "UTC"}

    async def full_plan(plan, _user):
        return plan

    async def noop(*_args, **_kwargs):
        return None

    monkeypatch.setattr(route, "db", SimpleNamespace(sprint_plans=plans))
    monkeypatch.setattr(route, "_require_access", access)
    monkeypatch.setattr(route, "_require_write_ready", lambda: None)
    monkeypatch.setattr(route, "_full_plan", full_plan)
    monkeypatch.setattr(route, "log_event", noop)
    return plans


def test_pending_urgency_override_is_token_fenced_and_persists(monkeypatch):
    plans = _install_pending_plan(monkeypatch)
    result = asyncio.run(route.patch_pending_objective_urgency(
        "p1", "pending-1", None, PendingObjectiveUrgencyPatch(urgency="High")
    ))
    query, update = plans.update_calls[0]
    assert query["user_id"] == "u1"
    assert query["pending_objectives"]["$elemMatch"] == {"pending_objective_id": "pending-1"}
    assert update["$set"]["gen_token"] == 4
    assert result["plan"]["pending_objectives"][0]["urgency"] == "High"


def test_pending_urgency_rejects_unknown_value():
    with pytest.raises(ValidationError):
        PendingObjectiveUrgencyPatch(urgency="Urgent")


@pytest.mark.parametrize("user_id,plan_id", [("another-user", "p1"), ("u1", "other-plan")])
def test_pending_urgency_cannot_mutate_another_owner_or_plan(monkeypatch, user_id, plan_id):
    plans = _install_pending_plan(monkeypatch)

    async def access(_request):
        return {"user_id": user_id, "timezone": "UTC"}

    monkeypatch.setattr(route, "_require_access", access)
    with pytest.raises(HTTPException, match="Plan not found"):
        asyncio.run(route.patch_pending_objective_urgency(
            plan_id, "pending-1", None, PendingObjectiveUrgencyPatch(urgency="Low")
        ))
    assert not plans.update_calls


def test_capacity_backfill_reclaims_stale_occupied_but_keeps_fresh_reserved(monkeypatch):
    docs = [
        {
            "_id": "occupied", "record_type": CAPACITY_RECORD_TYPE, "user_id": "u1",
            "state": "occupied", "reserved_plan_id": "archived-plan",
        },
        {
            "_id": "reserved", "record_type": CAPACITY_RECORD_TYPE, "user_id": "u1",
            "state": "reserved", "reserved_plan_id": "creating-plan",
            "lease_expires_at": "2999-01-01T00:00:00+00:00",
        },
    ]

    class Cursor:
        def __init__(self, values):
            self.values = values

        def sort(self, *_args):
            return self

        async def to_list(self, length=None):
            return self.values if length is None else self.values[:length]

    class Plans:
        async def delete_many(self, _query):
            return SimpleNamespace(deleted_count=0)

        def find(self, query):
            if query.get("record_type") == CAPACITY_RECORD_TYPE:
                return Cursor([dict(d) for d in docs])
            return Cursor([])

        async def find_one(self, query, *_args):
            if query.get("plan_id"):
                return None  # referenced archived/missing real plan
            return next((dict(d) for d in docs if d["_id"] == query.get("_id")), None)

        async def delete_one(self, query):
            before = len(docs)
            docs[:] = [
                d for d in docs
                if not (
                    d["_id"] == query.get("_id")
                    and d.get("state") == query.get("state")
                    and d.get("reserved_plan_id") == query.get("reserved_plan_id")
                )
            ]
            return SimpleNamespace(deleted_count=before - len(docs))

    monkeypatch.setattr(route, "db", SimpleNamespace(sprint_plans=Plans()))
    asyncio.run(route._backfill_capacity_slots("u1"))
    assert [d["_id"] for d in docs] == ["reserved"]


def test_list_query_explicitly_excludes_capacity_records(monkeypatch):
    class Cursor:
        def sort(self, *_args):
            return self

        async def to_list(self, length=None):
            return []

    class Plans:
        query = None

        def find(self, query):
            self.query = query
            return Cursor()

    plans = Plans()

    async def access(_request):
        return {"user_id": "u1", "timezone": "UTC"}

    monkeypatch.setattr(route, "db", SimpleNamespace(sprint_plans=plans))
    monkeypatch.setattr(route, "_require_access", access)
    assert asyncio.run(route.list_plans(None)) == {"plans": []}
    assert plans.query["record_type"] == {"$ne": CAPACITY_RECORD_TYPE}


def test_get_maintenance_is_readiness_gated_and_resumes(monkeypatch):
    doc = {
        "plan_id": "p1", "user_id": "u1", "status": "active",
        "goal": "Goal", "calendar_cleanup_pending_set_ids": ["old-set"],
    }

    class Cursor:
        def sort(self, *_args):
            return self

        async def to_list(self, length=None):
            return [dict(doc)]

    class Plans:
        def find(self, *_args):
            return Cursor()

        async def find_one(self, *_args, **_kwargs):
            return dict(doc)

    class Objectives:
        async def find_one(self, *_args, **_kwargs):
            return None

    async def access(_request):
        return {"user_id": "u1", "timezone": "UTC"}

    async def full_plan(plan, _user):
        return plan

    recover = AsyncMock(side_effect=lambda plan: plan)
    retry_cleanup = AsyncMock()
    objective_cleanup = AsyncMock()
    monkeypatch.setattr(route, "db", SimpleNamespace(
        sprint_plans=Plans(), sprint_plan_objectives=Objectives(),
    ))
    monkeypatch.setattr(route, "_require_access", access)
    monkeypatch.setattr(route, "_full_plan", full_plan)
    monkeypatch.setattr(route, "_recover_stale_generating", recover)
    monkeypatch.setattr(route, "_retry_pending_calendar_cleanup", retry_cleanup)
    monkeypatch.setattr(route, "_cleanup_unpublished_objective_sets", objective_cleanup)
    monkeypatch.setattr(route, "sprint_plan_indexes_ready", lambda: False)

    # All GET surfaces remain readable, but none may trigger state, event,
    # objective, or Calendar cleanup writes before migrations are ready.
    assert asyncio.run(route.list_plans(None))["plans"]
    assert asyncio.run(route.get_current_plan(None))["plan"]["plan_id"] == "p1"
    assert asyncio.run(route.get_plan("p1", None))["plan"]["plan_id"] == "p1"
    assert asyncio.run(route.get_today_objective(None))["objective"] is None
    recover.assert_not_awaited()
    retry_cleanup.assert_not_awaited()
    objective_cleanup.assert_not_awaited()

    monkeypatch.setattr(route, "sprint_plan_indexes_ready", lambda: True)
    asyncio.run(route.get_current_plan(None))
    recover.assert_awaited_once()
    retry_cleanup.assert_awaited_once()
    objective_cleanup.assert_awaited_once()
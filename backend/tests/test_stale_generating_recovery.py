"""ASGI smoke tests for stale My Plan generation recovery."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import jwt
import pytest
from fastapi import FastAPI

import routes.operating_plans as operating


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs

    async def find_one(self, query, projection=None, sort=None):
        matches = [doc for doc in self.docs if _matches(doc, query)]
        if sort:
            for key, direction in reversed(sort):
                matches.sort(key=lambda doc: doc.get(key, ""), reverse=direction < 0)
        if not matches:
            return None
        doc = dict(matches[0])
        if projection and projection.get("_id") == 0:
            doc.pop("_id", None)
        return doc

    async def update_one(self, query, update):
        for doc in self.docs:
            if _matches(doc, query):
                doc.update(update.get("$set", {}))
                return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)


def _matches(doc, query):
    for key, expected in query.items():
        actual = doc.get(key)
        if isinstance(expected, dict) and "$in" in expected:
            if actual not in expected["$in"]:
                return False
        elif actual != expected:
            return False
    return True


def _token(user_id):
    return jwt.encode(
        {
            "user_id": user_id,
            "exp": datetime.now(timezone.utc) + timedelta(minutes=10),
        },
        operating.JWT_SECRET,
        algorithm="HS256",
    )


def _plan(user_id, minutes_ago):
    stamp = (
        datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
    ).isoformat()
    return {
        "plan_id": f"plan-{minutes_ago}",
        "user_id": user_id,
        "status": "generating",
        "plan_kind": "generic",
        "source": {},
        "created_at": stamp,
        "updated_at": stamp,
    }


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("minutes_ago", "expected_db_status", "expected_payload_status"),
    [
        (operating.STALE_GENERATING_MINUTES + 1, "failed", None),
        (1, "generating", "generating"),
    ],
)
async def test_operating_plan_stale_recovery(
    monkeypatch, minutes_ago, expected_db_status, expected_payload_status
):
    user_id = f"operating-{minutes_ago}"
    plan = _plan(user_id, minutes_ago)
    monkeypatch.setattr(
        operating,
        "db",
        SimpleNamespace(
            users=FakeCollection(
                [{"user_id": user_id, "email": "admin@example.test"}]
            ),
            operating_plans=FakeCollection([plan]),
        ),
    )
    monkeypatch.setattr(operating, "_enabled_for", lambda user: True)

    async def no_reconcile(user_id):
        return None

    monkeypatch.setattr(
        operating, "_reconcile_prepared_replacements", no_reconcile
    )

    app = FastAPI()
    app.include_router(operating.router)
    transport = httpx.ASGITransport(app=app)
    headers = {"Authorization": f"Bearer {_token(user_id)}"}
    async with httpx.AsyncClient(
        transport=transport, base_url="http://test"
    ) as client:
        response = await client.get(
            "/api/operating-plans/current", headers=headers
        )

    assert response.status_code == 200, response.text
    payload = response.json()["plan"]
    assert (payload and payload["status"]) == expected_payload_status
    assert plan["status"] == expected_db_status


@pytest.mark.anyio
async def test_current_falls_back_to_older_active_plan_after_recovery(
    monkeypatch,
):
    user_id = "operating-multi"
    stale = _plan(user_id, operating.STALE_GENERATING_MINUTES + 1)
    active = {
        "plan_id": "active-plan",
        "user_id": user_id,
        "status": "active",
        "created_at": (
            datetime.now(timezone.utc) - timedelta(days=1)
        ).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    monkeypatch.setattr(
        operating,
        "db",
        SimpleNamespace(
            users=FakeCollection(
                [{"user_id": user_id, "email": "admin@example.test"}]
            ),
            operating_plans=FakeCollection([active, stale]),
        ),
    )
    monkeypatch.setattr(operating, "_enabled_for", lambda user: True)
    monkeypatch.setattr(operating, "_with_fresh_targets", lambda doc: doc)

    async def no_reconcile(user_id):
        return None

    monkeypatch.setattr(
        operating, "_reconcile_prepared_replacements", no_reconcile
    )

    app = FastAPI()
    app.include_router(operating.router)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://test"
    ) as client:
        response = await client.get(
            "/api/operating-plans/current",
            headers={"Authorization": f"Bearer {_token(user_id)}"},
        )

    assert response.status_code == 200, response.text
    assert response.json()["plan"]["plan_id"] == "active-plan"
    assert stale["status"] == "failed"
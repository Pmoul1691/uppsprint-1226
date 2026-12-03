"""Local-only fixtures for the real Fulton Grace demo workspace."""
import asyncio

import pytest
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient

from services.fulton_grace_demo import ensure_fulton_grace_demo, SPACE_ID


@pytest.mark.parametrize("view, expected", [
    ("agent", "user_fg_demo_alex"), ("leadership", "user_fg_demo_leader"),
])
def test_real_demo_accounts_and_shared_work_preserve_edits(db, view, expected):
    async def run():
        client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
        database = client[db.name]
        try:
            user = await ensure_fulton_grace_demo(database, view, "mongodb://127.0.0.1:27017")
            assert user["user_id"] == expected
            assert user["is_demo"] and user["exclude_from_metrics"]
            assert await database.users.count_documents({"is_fulton_grace_demo": True}) == 5
            assert await database.partner_memberships.count_documents({
                "organization_id": SPACE_ID, "status": "active",
            }) == 5
            assert await database.group_space_commitments.count_documents({"space_id": SPACE_ID}) == 8
            await database.commitments.update_one(
                {"id": "fg-demo-alex-open"}, {"$set": {"title": "Keep my demo edit", "completed": True}},
            )
            await ensure_fulton_grace_demo(database, view, "mongodb://127.0.0.1:27017")
            row = await database.commitments.find_one({"id": "fg-demo-alex-open"})
            assert row["title"] == "Keep my demo edit" and row["completed"] is True
            leader = await database.users.find_one({"user_id": "user_fg_demo_leader"})
            assert not leader.get("is_admin")
        finally:
            client.close()
    asyncio.run(run())


@pytest.mark.parametrize("target", [
    "mongodb+srv://example.invalid", "mongodb://remote.example.test:27017",
])
def test_demo_never_writes_remote_database(target):
    with pytest.raises(HTTPException) as error:
        asyncio.run(ensure_fulton_grace_demo(None, "agent", target))
    assert error.value.status_code == 404


def test_demo_never_runs_on_deployment(monkeypatch):
    monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    with pytest.raises(HTTPException) as error:
        asyncio.run(ensure_fulton_grace_demo(None, "agent", "mongodb://127.0.0.1:27017"))
    assert error.value.status_code == 404


def test_demo_rejects_arbitrary_roles():
    with pytest.raises(HTTPException) as error:
        asyncio.run(ensure_fulton_grace_demo(None, "platform-admin", "mongodb://127.0.0.1:27017"))
    assert error.value.status_code == 400

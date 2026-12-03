"""Real local-Mongo coverage for Sprint Plan index migrations."""

import asyncio
import uuid

import pytest
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import DuplicateKeyError

from services.sprint_plan_indexes import (
    migrate_objective_set_date_index,
    migrate_plan_id_index,
)


def test_sprint_plan_indexes_support_capacity_and_fenced_sets():
    async def run():
        client = AsyncIOMotorClient(
            "mongodb://127.0.0.1:27017",
            serverSelectionTimeoutMS=750,
        )
        try:
            try:
                await client.admin.command("ping")
            except Exception:
                pytest.skip("local MongoDB unavailable")

            name = f"test_sprint_plan_indexes_{uuid.uuid4().hex}"
            database = client[name]
            try:
                # Reproduce both legacy indexes before running the migrations.
                await database.sprint_plans.create_index("plan_id", unique=True)
                await database.sprint_plan_objectives.create_index(
                    [("plan_id", 1), ("date", 1)], unique=True
                )
                await migrate_plan_id_index(database)
                await migrate_objective_set_date_index(database)

                capacity = [
                    {
                        "_id": f"sprint-plan-capacity:{owner}:{slot}",
                        "record_type": "sprint_plan_capacity_slot",
                        "user_id": owner,
                        "slot": slot,
                    }
                    for owner in ("u1", "u2")
                    for slot in range(5)
                ]
                await database.sprint_plans.insert_many(capacity)
                assert await database.sprint_plans.count_documents({
                    "record_type": "sprint_plan_capacity_slot"
                }) == 10

                await database.sprint_plans.insert_one({"plan_id": "real-plan"})
                with pytest.raises(DuplicateKeyError):
                    await database.sprint_plans.insert_one({"plan_id": "real-plan"})

                base = {"plan_id": "real-plan", "date": "2026-01-01"}
                await database.sprint_plan_objectives.insert_one({
                    **base, "objective_set_id": "set-a",
                })
                await database.sprint_plan_objectives.insert_one({
                    **base, "objective_set_id": "set-b",
                })
                with pytest.raises(DuplicateKeyError):
                    await database.sprint_plan_objectives.insert_one({
                        **base, "objective_set_id": "set-a",
                    })
            finally:
                await client.drop_database(name)
        finally:
            client.close()

    asyncio.run(run())
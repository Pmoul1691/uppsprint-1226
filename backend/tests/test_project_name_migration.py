import uuid

import pytest


@pytest.mark.asyncio
async def test_legacy_normalized_name_collisions_are_renamed_before_unique_index(db):
    import server

    index_name = "user_id_1_name_key_1"
    if index_name in db.projects.index_information():
        db.projects.drop_index(index_name)

    user_id = f"legacy-project-user-{uuid.uuid4()}"
    rows = [
        {
            "project_id": f"project-{position}",
            "user_id": user_id,
            "name": name,
            "status": "active",
            "created_at": f"2026-01-0{position}T00:00:00+00:00",
        }
        for position, name in enumerate(
            ["Client Launch", " client   launch ", "Client Launch (2)"],
            start=1,
        )
    ]
    db.projects.insert_many(rows)

    await server._backfill_project_name_keys()
    await server.db.projects.create_index(
        [("user_id", 1), ("name_key", 1)],
        unique=True,
        partialFilterExpression={"status": "active", "name_key": {"$exists": True}},
    )

    migrated = list(
        db.projects.find({"user_id": user_id}, {"_id": 0}).sort("created_at", 1)
    )
    assert [row["name"] for row in migrated] == [
        "Client Launch",
        "client launch (3)",
        "Client Launch (2)",
    ]
    assert len({row["name_key"] for row in migrated}) == 3
    assert db.projects.index_information()[index_name]["unique"] is True
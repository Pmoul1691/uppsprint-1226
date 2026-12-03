"""Explicit Sprint Plan index migrations used by startup and local tests."""


PLAN_ID_INDEX_NAME = "sprint_plans_plan_id_unique"
OBJECTIVE_SET_DATE_INDEX_NAME = "sprint_plan_objective_set_date_unique"


async def migrate_plan_id_index(database) -> None:
    collection = database.sprint_plans
    target_keys = [("plan_id", 1)]
    indexes = await collection.list_indexes().to_list(length=None)
    for index in indexes:
        if list(index.get("key", {}).items()) == target_keys:
            # Remove old non-sparse unique plan_id_1 (and any differently
            # configured same-key index) before creating the partial index.
            await collection.drop_index(index["name"])
    await collection.create_index(
        target_keys,
        unique=True,
        name=PLAN_ID_INDEX_NAME,
        partialFilterExpression={"plan_id": {"$exists": True}},
    )
    indexes = await collection.list_indexes().to_list(length=None)
    target = next((i for i in indexes if i.get("name") == PLAN_ID_INDEX_NAME), None)
    if not target or not target.get("unique") or not target.get("partialFilterExpression"):
        raise RuntimeError("Sprint plan_id partial unique index migration did not complete")


async def migrate_objective_set_date_index(database) -> None:
    collection = database.sprint_plan_objectives
    old_keys = [("plan_id", 1), ("date", 1)]
    new_keys = [("plan_id", 1), ("objective_set_id", 1), ("date", 1)]
    indexes = await collection.list_indexes().to_list(length=None)
    for index in indexes:
        keys = list(index.get("key", {}).items())
        if keys == old_keys and index.get("unique"):
            await collection.drop_index(index["name"])
    indexes = await collection.list_indexes().to_list(length=None)
    if any(
        list(index.get("key", {}).items()) == old_keys and index.get("unique")
        for index in indexes
    ):
        raise RuntimeError("Old unique Sprint objective (plan_id, date) index remains")
    for index in indexes:
        if list(index.get("key", {}).items()) == new_keys:
            await collection.drop_index(index["name"])
    await collection.create_index(
        new_keys,
        unique=True,
        name=OBJECTIVE_SET_DATE_INDEX_NAME,
    )
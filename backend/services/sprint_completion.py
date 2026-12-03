"""Persistence helpers for retry-safe sprint completion."""

import hashlib
import json


def sprint_completion_document_id(user_id: str, completion_event_id: str) -> str:
    """Return a stable Mongo _id scoped to one owner and completion event."""
    identity = json.dumps(
        [user_id, completion_event_id], ensure_ascii=True, separators=(",", ":")
    )
    digest = hashlib.sha256(identity.encode("utf-8")).hexdigest()
    return f"sprint_completion_{digest}"


async def persist_idempotent_sprint_log(
    collection, *, user_id: str, completion_event_id: str, sprint_log: dict
) -> tuple[dict, bool]:
    """Atomically create one durable log per owner/event without an index migration.

    Mongo's built-in unique _id index is the concurrency gate. The log's
    ``$setOnInsert`` ensures retries never change its original date/duration.
    Returns the persisted document and whether this request created it.
    """
    document_id = sprint_completion_document_id(user_id, completion_event_id)
    document = {
        **sprint_log,
        "completion_event_id": completion_event_id,
        "_id": document_id,
        "log_id": document_id,
    }
    try:
        result = await collection.update_one(
            {"_id": document_id},
            {"$setOnInsert": document},
            upsert=True,
        )
        created = result.upserted_id is not None
    except Exception as exc:
        # Concurrent upserts can race at Mongo's built-in _id constraint. Treat
        # only that duplicate as an existing completion; propagate real failures.
        if exc.__class__.__name__ != "DuplicateKeyError":
            raise
        created = False

    persisted = await collection.find_one({"_id": document_id}, {"_id": 0})
    if persisted is None:
        # Do not report a successful completion if the durable record cannot be
        # confirmed after the atomic upsert/duplicate-key race.
        raise RuntimeError("Sprint completion was not durably persisted")
    return persisted, created
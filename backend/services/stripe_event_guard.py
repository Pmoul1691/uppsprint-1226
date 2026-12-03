"""Durable event-id dedupe with retryable leases, not a permanent processing lock."""
from datetime import datetime, timedelta, timezone
import uuid
from pymongo.errors import DuplicateKeyError
from fastapi import HTTPException


async def claim_event(db, event):
    event_id = event.get("id")
    if not event_id:
        raise HTTPException(400, "Stripe event id is required")
    now = datetime.now(timezone.utc)
    owner = uuid.uuid4().hex
    fields = {"status": "processing", "owner": owner, "lease_until": now + timedelta(minutes=5),
              "event_type": event["type"], "created": event.get("created")}
    try:
        await db.stripe_events.insert_one({"_id": event_id, **fields})
        return owner
    except DuplicateKeyError:
        row = await db.stripe_events.find_one({"_id": event_id})
        if row and row.get("status") == "completed":
            return None
        claimed = await db.stripe_events.update_one(
            {"_id": event_id, "$or": [{"status": "failed"}, {"lease_until": {"$lt": now}}]},
            {"$set": fields},
        )
        if not claimed.modified_count:
            raise HTTPException(503, "Stripe event is already processing")
        return owner


async def finish_event(db, event, owner, status):
    await db.stripe_events.update_one(
        {"_id": event["id"], "owner": owner},
        {"$set": {"status": status, "updated_at": datetime.now(timezone.utc)}},
    )


def subscription_filter(created):
    return {"$or": [{"last_stripe_subscription_event": {"$exists": False}},
                    {"last_stripe_subscription_event": {"$lte": int(created or 0)}}]}

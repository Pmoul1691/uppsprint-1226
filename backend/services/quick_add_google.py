"""Explicit Google destination for a Commitment already safely stored locally."""
import asyncio
import logging

from db import db

logger = logging.getLogger(__name__)
UNAVAILABLE = "Saved here; Google Tasks unavailable"


async def save_created_to_google(user_id, commitment):
    from services.google_tasks_sync import push_commitment

    # The saved row starts excluded so concurrent automatic reconciliation
    # cannot race this explicit create. Reuse the existing reserve-before-POST.
    try:
        user = await db.users.find_one({"user_id": user_id}) or {}
        await asyncio.wait_for(
            push_commitment(
                {**user, "google_tasks_sync_enabled": True},
                {**commitment, "google_sync_excluded": False},
                "create",
            ),
            timeout=12,
        )
        saved = await db.commitments.find_one({"id": commitment["id"], "user_id": user_id})
        if saved and saved.get("google_task_id"):
            await db.commitments.update_one(
                {"id": commitment["id"], "user_id": user_id},
                {"$set": {"google_sync_excluded": False}},
            )
            return {
                "google_task_id": saved["google_task_id"],
                "google_list_id": saved.get("google_list_id"),
                "google_sync_excluded": False,
                "google_save_notice": None,
            }
    except Exception:
        # Never include provider payloads, OAuth tokens or the Commitment title.
        logger.warning("Explicit Google save unavailable; retained local Commitment")
    return {"google_sync_excluded": True, "google_save_notice": UNAVAILABLE}

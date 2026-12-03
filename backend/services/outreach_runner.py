"""Leader-owned local-calendar rebalance, with no external sends or task creation."""
import asyncio
import logging

from services.feature_flags import _allowlist, enabled, mode

logger = logging.getLogger(__name__)


async def rebalance_due_users():
    # Import lazily: default-OFF previews do not initialize their collections.
    if mode("outreach_notes") == "off":
        return
    from routes.outreach import db, _local_today, _lock, _state
    emails = _allowlist("outreach_notes")
    if not emails:
        return
    async for user in db.users.find({"email": {"$in": list(emails)}, "enable_people": True}):
        if not enabled(user, "outreach_notes"):
            continue
        plan = await db.outreach_plans.find_one({"_id": user["user_id"]})
        if not plan:
            continue
        today = _local_today(plan["timezone"]).isoformat()
        if plan.get("last_rebalanced_date") == today or plan.get("status") == "ended":
            continue
        async with _lock(user["user_id"]):
            await _state(user)


async def run_loop():
    while True:
        try:
            await rebalance_due_users()
        except asyncio.CancelledError:
            raise
        except Exception:
            # Do not log contact details, note contents or provider errors.
            logger.warning("Outreach rebalance failed; will retry")
        await asyncio.sleep(60)

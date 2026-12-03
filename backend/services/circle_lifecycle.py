"""Daily maintenance and a single local-evening recap, using existing Resend delivery."""
import asyncio
import os
import logging
from datetime import timedelta
from html import escape
from zoneinfo import ZoneInfo
from db import db
from services import circle_layer as circles

logger = logging.getLogger(__name__)


async def note(uid, key, text):
    await db.circle_notifications.update_one({"_id": key}, {"$setOnInsert": {
        "id": key, "recipient_id": uid, "kind": "membership", "read": False,
        "text": text, "created_at": circles.now().isoformat()}}, upsert=True)


async def maintain():
    cutoff = circles.now() - timedelta(days=7)
    async with circles.mutation_lock():
        managed = await db.circles.find({
            "layer_managed": True, "status": "active"}).to_list(5000)
        for circle in managed:
            members = await db.circle_memberships.find({
                "circle_id": circle["circle_id"], "status": "active"}).to_list(100)
            for member in members:
                last = await db.sprint_day_sessions.find_one(
                    {"user_id": member["user_id"], "started_at": {"$lte": circles.now().isoformat()},
                     "$or": [{"mode": "solo"}, {"joined_at": {"$ne": None}}]},
                    sort=[("started_at", -1)])
                legacy = await db.sprint_logs.find_one(
                    {"user_id": member["user_id"], "completed": True}, sort=[("date", -1)])
                dates = [circles.stamp(member.get("joined_at")),
                         circles.stamp((last or {}).get("started_at")),
                         circles.stamp((legacy or {}).get("completed_at"))]
                recent = max((d for d in dates if d), default=circles.now())
                if recent <= cutoff:
                    await db.circle_memberships.update_one({"_id": member["_id"], "status": "active"},
                        {"$set": {"status": "inactive", "removed_at": circles.now().isoformat()}})
                    await note(member["user_id"], f"inactive:{circle['circle_id']}:{member['user_id']}:{member.get('joined_at')}",
                        "We paused your Circle spot after a quiet week. Your work is safe. Run a Sprint and join again whenever you're ready.")
        # Never merge across organizations or combine a partner pair with a Circle.
        for source in managed:
            if source.get("kind") == "partner":
                continue
            source_members = await db.circle_memberships.find({
                "circle_id": source["circle_id"], "status": "active"}).to_list(100)
            if not 0 < len(source_members) < 3:
                continue
            candidates = await db.circles.find({
                "layer_managed": True, "status": "active", "kind": "circle",
                "organization_id": source.get("organization_id"),
                "circle_id": {"$ne": source["circle_id"]}}).to_list(100)
            for target in candidates:
                size = await db.circle_memberships.count_documents({
                    "circle_id": target["circle_id"], "status": "active"})
                if size and size + len(source_members) <= 8:
                    for member in source_members:
                        await circles.enroll(target["circle_id"], member["user_id"],
                                             anchor=member.get("is_anchor", False), restore=True)
                        await db.circle_memberships.update_one({"_id": member["_id"]},
                            {"$set": {"status": "moved"}})
                        await note(member["user_id"], f"merge:{source['circle_id']}:{member['user_id']}",
                            "Your Circle has joined another small Circle, so there are more people to expect you tomorrow.")
                    await db.circles.update_one({"circle_id": source["circle_id"]},
                        {"$set": {"status": "merged", "merged_into": target["circle_id"]}})
                    break


def eligible(user):
    if not user:
        return False
    prefs = user.get("preferences") or {}
    return not (not user.get("email") or prefs.get("circle_recap_enabled") is False or
        prefs.get("do_not_disturb") is True or user.get("do_not_disturb") is True or
        user.get("email_unsubscribed") or user.get("email_suppressed") or
        user.get("unsubscribed") or (user.get("notifications") or {}).get("email_enabled") is False)


async def recap(user, sender=None):
    if not eligible(user):
        return False
    try:
        local = circles.now().astimezone(ZoneInfo(user.get("timezone") or "America/Chicago"))
    except (ValueError, KeyError):
        local = circles.now().astimezone(ZoneInfo("America/Chicago"))
    if local.hour != 18:
        return False
    board = await circles.board(user, provision=False)
    if not board["circle"] or not any(m["intentions"] for m in board["members"]):
        return False
    key = f"circle-recap:{user['user_id']}:{local.date().isoformat()}"
    from pymongo.errors import DuplicateKeyError
    try:
        await db.circle_email_deliveries.insert_one({
            "_id": key, "claimed_at": circles.now(), "status": "sending"})
    except DuplicateKeyError:
        claim = await db.circle_email_deliveries.find_one_and_update({
            "_id": key, "status": "sending", "claimed_at": {"$lt": circles.now() - timedelta(minutes=10)}},
            {"$set": {"claimed_at": circles.now()}}, return_document=True)
        if not claim:
            return False
    try:
        # Re-fetch identity and eligibility after reserving; no personal work is
        # added to the email beyond what this recipient can see on the board.
        current = await db.users.find_one({"user_id": user["user_id"]})
        if not eligible(current):
            await db.circle_email_deliveries.delete_one({"_id": key})
            return False
        current_board = await circles.board(current, provision=False)
        if not current_board["circle"] or current_board["circle"]["circle_id"] != board["circle"]["circle_id"]:
            await db.circle_email_deliveries.delete_one({"_id": key})
            return False
        lines = []
        for member in current_board["members"]:
            for intention in member["intentions"]:
                if (circles.stamp(intention["started_at"]).astimezone(local.tzinfo).date() != local.date()):
                    continue
                # D3: board() already withholds text for members who have not
                # opted in; never put a placeholder or another field in its place.
                if not intention.get("intention_shared") or not intention.get("intention"):
                    continue
                result = {"done": "Done", "not_done": "Not done"}.get(intention.get("result"), "No result yet")
                lines.append(f"{member['name']}: {intention['intention']} · {result}")
        if not lines:
            await db.circle_email_deliveries.delete_one({"_id": key})
            return False
        base = os.environ.get("PUBLIC_BACKEND_URL", "https://upsprint.io").rstrip("/")
        text = "Your Circle today\n\n" + "\n".join(lines) + f"\n\nSee your Circle: {base}/circles\nManage Circle recap emails: {base}/circles"
        html = "<h1>Your Circle today</h1>" + "".join(f"<p>{escape(line)}</p>" for line in lines)
        html += f'<p><a href="{escape(base)}/circles">Open your Circle</a></p><p><a href="{escape(base)}/circles">Unsubscribe from Circle recaps</a></p>'
        if sender is None:
            from emails.service import BrevoEmailService, EmailRecipient
            result = await asyncio.to_thread(BrevoEmailService().send_email,
                to=[EmailRecipient(email=current["email"], name=current.get("name"))],
                subject="Your Circle today", html_content=html, text_content=text,
                measurement_type="circle-recap",
                idempotency_key=key)
        else:
            result = await sender(current, text, html, key)
        if result.get("status") != "sent":
            await db.circle_email_deliveries.delete_one({"_id": key})
            return False
        await db.circle_email_deliveries.update_one({"_id": key},
            {"$set": {"status": "sent", "sent_at": circles.now()}})
        return True
    except Exception:
        await db.circle_email_deliveries.delete_one({"_id": key, "status": "sending"})
        logger.warning("Circle recap delivery failed; eligible for retry")
        return False


async def run_loop():
    last_maintenance = None
    while True:
        try:
            # No emails or membership housekeeping in previews/test harnesses.
            if os.environ.get("REPLIT_DEPLOYMENT") == "1":
                today = circles.now().date()
                if last_maintenance != today:
                    await maintain()
                    last_maintenance = today
                async for user in db.users.find({"email": {"$exists": True}}):
                    await recap(user)
        except Exception:
            logger.warning("Circle maintenance deferred after an error")
        await asyncio.sleep(300)

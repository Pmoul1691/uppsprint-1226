"""Rolling, cross-category SMS limit. Inbound replies never use this guard.

Provider acceptance counts as a text, not a delivery receipt. Reserve atomically
before contacting the provider; an ambiguous/crashed attempt keeps its slot for
seven days rather than risking an eleventh text. Historical logs are read only.
"""
import logging
import uuid
from datetime import datetime, timedelta, timezone

from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)
MAX_MESSAGES_PER_WEEK = 10
ACCEPTED = {"queued", "accepted", "sending", "sent", "delivered"}
REPLY_TYPES = {
    "sms-start-reply", "sms-help-reply", "sms-checkin-reply", "sms-coach-reply",
    "sms-stop-reply",
}


def automated_texts_enabled():
    from sms_reminders import _is_production, _automated_sending_enabled
    import os
    # A leftover local production build must never make preview send real texts.
    return bool(os.environ.get("REPLIT_DEPLOYMENT")) and _is_production() and _automated_sending_enabled()


def _utc(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


async def _history(database, user_id, cutoff, now):
    """Unify old successful logs by provider ID, or by the confirmation claim."""
    identities = set()
    confirmations = set()
    sources = (
        ("sms_reminder_log", {"status": {"$in": list(ACCEPTED)}, "sid": {"$nin": [None, ""]}}, "sent_at"),
        ("cowork_reminder_log", {"status": {"$in": list(ACCEPTED)}, "sid": {"$nin": [None, ""]}}, "sent_at"),
        ("automated_message_sends", {
            "channel": "sms", "status": {"$in": list(ACCEPTED)},
            "message_type": {"$nin": list(REPLY_TYPES)},
        }, "sent_at"),
        ("sms_automated_send_log", {"status": {"$in": list(ACCEPTED)}, "sid": {"$nin": [None, ""]}}, "sent_at"),
        ("sms_onboarding_confirmations", {"status": {"$in": list(ACCEPTED)}}, "finished_at"),
    )
    for name, success, field in sources:
        rows = database[name].aggregate([
            {"$match": {"user_id": user_id, **success}},
            {"$set": {"_at": {"$convert": {"input": "$" + field, "to": "date", "onError": None, "onNull": None}}}},
            {"$match": {"_at": {"$gt": cutoff, "$lte": now}}},
            {"$project": {"sid": 1, "provider_id": 1, "message_type": 1}},
        ])
        async for row in rows:
            if name == "sms_onboarding_confirmations" and str(row["_id"]) in confirmations:
                continue
            if name == "automated_message_sends" and row.get("message_type") == "sms-onboarding-confirmation":
                confirmations.add(str(row["_id"]))
            sid = row.get("sid") or row.get("provider_id")
            if sid:
                identities.add("sid:" + sid)
            elif name == "sms_onboarding_confirmations" or row.get("message_type") == "sms-onboarding-confirmation":
                identities.add("confirmation:" + str(row["_id"]))
            else:
                identities.add(name + ":" + str(row["_id"]))
    return identities


async def _log(database, user_id, kind, status, reason, now, **extra):
    try:
        await database.sms_automated_send_log.insert_one({
            "user_id": user_id, "channel": "sms", "message_type": kind,
            "status": status, "reason": reason, "created_at": now, **extra,
        })
    except Exception:
        logger.exception("Could not record automated SMS outcome (%s)", reason)


async def send_with_budget(database, user_id, phone, kind, send, *, now=None):
    now = now or datetime.now(timezone.utc)
    async def skip(reason):
        await _log(database, user_id, kind, "skipped", reason, now)
        return {"sid": None, "status": "skipped", "reason": reason, "error": reason}

    if not automated_texts_enabled():
        return await skip("automated_texting_disabled_or_not_production")
    if not user_id:
        try:
            user = await database.users.find_one({"phone": phone}, {"user_id": 1})
            user_id = (user or {}).get("user_id")
        except Exception:
            return await skip("weekly_sms_budget_unavailable")
    if not user_id:
        return await skip("member_not_found")
    cutoff = now - timedelta(days=7)
    key = uuid.uuid4().hex
    try:
        # _id gives a unique account record without an index migration.
        try:
            await database.sms_automated_budget.update_one(
                {"_id": user_id}, {"$setOnInsert": {"version": 0, "events": []}}, upsert=True,
            )
        except DuplicateKeyError:
            pass
        for _ in range(30):
            state = await database.sms_automated_budget.find_one({"_id": user_id})
            events = [e for e in state["events"] if _utc(e["at"]) > cutoff]
            identities = await _history(database, user_id, cutoff, now)
            # A slot and its successful log represent one send, not two.
            for event in events:
                identities.add("sid:" + event["sid"] if event.get("sid") else "reservation:" + event["id"])
            if len(identities) >= MAX_MESSAGES_PER_WEEK:
                return await skip("weekly_sms_cap_reached")
            result = await database.sms_automated_budget.update_one(
                {"_id": user_id, "version": state["version"]},
                {"$set": {"events": events + [{"id": key, "at": now, "message_type": kind}]},
                 "$inc": {"version": 1}},
            )
            if result.modified_count:
                break
        else:
            return await skip("weekly_sms_budget_busy")
    except Exception:
        logger.exception("Automated SMS budget unavailable; not sending")
        return await skip("weekly_sms_budget_unavailable")
    try:
        result = await send()
    except Exception:
        # The provider may have received the request. Keep the reservation.
        await _log(database, user_id, kind, "unknown", "provider_outcome_unknown", now)
        return {"sid": None, "status": "error", "error": "provider_outcome_unknown"}
    status = result.get("status")
    sid = result.get("sid")
    try:
        if sid and status in ACCEPTED:
            await database.sms_automated_budget.update_one(
                {"_id": user_id, "events.id": key},
                {"$set": {"events.$.sid": sid}, "$inc": {"version": 1}},
            )
        elif status in {"disabled", "failed", "undelivered", "skipped"}:
            await database.sms_automated_budget.update_one(
                {"_id": user_id}, {"$pull": {"events": {"id": key}}, "$inc": {"version": 1}},
            )
    except Exception:
        # Still reserved if persistence fails. Never resend or exceed the cap.
        logger.exception("Could not finalize SMS budget reservation")
    await _log(database, user_id, kind, status or "error", result.get("error"), now, sid=sid, sent_at=now if sid else None)
    return result

"""Optional SMS permission step. Does not run or configure any message schedule."""
from datetime import datetime, timedelta, timezone
import logging
from uuid import uuid4

from fastapi import HTTPException

logger = logging.getLogger(__name__)

# Fixed rollout boundary distinguishes existing accounts from new signups.
ROLLOUT_AT = datetime(2026, 11, 21, 21, 32, tzinfo=timezone.utc)
PROMPT_INTERVAL = timedelta(days=30)
# Consent and the cross-category sender use the same enforced rolling cap.
from services.sms_budget import MAX_MESSAGES_PER_WEEK
CATEGORY_CHOICE_VERSION = 1
CATEGORY_FIELDS = (
    "sms_morning_enabled", "sms_session_reminders_enabled",
    "sms_live_nudges_enabled", "sms_checkin_enabled",
)
CONSENT_TEXT = (
    "Text me the reminders, nudges and check-ins I select from UpSprint (1691 Inc). "
    f"Up to {MAX_MESSAGES_PER_WEEK} messages per week. Message and data rates may apply. "
    "Reply STOP to stop, HELP for help. Consent is not required to use UpSprint."
)
CONFIRMATION_TEXT = (
    "UpSprint: you're signed up for the texts you selected. "
    f"Up to {MAX_MESSAGES_PER_WEEK} messages per week. Msg & data rates may apply. "
    "Reply HELP for help, STOP to stop."
)
ACCEPTED_STATUSES = {"queued", "accepted", "sending", "sent", "delivered"}


def _now():
    return datetime.now(timezone.utc)


def _date(value):
    try:
        if isinstance(value, str):
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if isinstance(value, datetime):
            return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
    except ValueError:
        pass
    return None


def _source(user):
    created = _date(user.get("created_at"))
    return "onboarding" if created and created >= ROLLOUT_AT else "existing-member prompt"


def prompt_status(user, now=None):
    now = now or _now()
    state = user.get("sms_onboarding_prompt") or {}
    count = state.get("attempt", 0)
    last_shown = _date(state.get("dismissed_at")) or _date(state.get("shown_at"))
    eligible = (
        not user.get("sms_consent") and user.get("sms_consent_at") is None
        and not user.get("sms_opted_out") and user.get("sms_opted_out_at") is None
        and isinstance(count, int) and 0 <= count < 2
        and not state.get("accepted_at")
        and (count == 0 or (last_shown is not None and now >= last_shown + PROMPT_INTERVAL))
    )
    if not eligible:
        return {"eligible": False}
    return {
        "eligible": True, "attempt": count + 1, "phone": user.get("phone") or "",
        "source": "existing-member prompt" if count else _source(user),
        "consent_text": CONSENT_TEXT, "max_messages_per_week": MAX_MESSAGES_PER_WEEK,
    }


async def _event(database, user_id, name, state, now):
    """Analytics must not prevent skipping, saving consent or sending confirmation."""
    try:
        properties = {"source": state["source"], "attempt": state["attempt"]}
        await database.analytics_events.insert_one({
            "user_id": user_id, "event": f"sms_onboarding_{name}",
            "event_type": f"sms_onboarding_{name}",
            "properties": properties, "event_data": properties,
            "timestamp": now.isoformat(), "created_at": now.isoformat(),
        })
    except Exception as exc:
        logger.warning("SMS onboarding event unavailable: %s", type(exc).__name__)


def _claim_response(state, user):
    return {
        "eligible": True, "prompt_id": state["id"], "attempt": state["attempt"],
        "source": state["source"], "phone": user.get("phone") or "",
        "consent_text": state["consent_text"],
        "max_messages_per_week": state["max_messages_per_week"],
    }


async def mark_shown(database, user, attempt, now=None):
    now = now or _now()
    status = prompt_status(user, now)
    previous = user.get("sms_onboarding_prompt")
    # StrictMode, request retries and simultaneous tabs share one attempt.
    if not status["eligible"] or attempt != status["attempt"]:
        state = previous or {}
        if (state.get("attempt") == attempt and not state.get("dismissed_at")
                and not state.get("accepted_at") and not user.get("sms_consent")
                and user.get("sms_consent_at") is None and not user.get("sms_opted_out")
                and user.get("sms_opted_out_at") is None):
            if (state.get("max_messages_per_week") != MAX_MESSAGES_PER_WEEK
                    or state.get("category_choice_version") != CATEGORY_CHOICE_VERSION):
                # Replace an unaccepted old screen, never old consent evidence.
                replacement = {**state, "id": str(uuid4()), "consent_text": CONSENT_TEXT,
                               "confirmation_text": CONFIRMATION_TEXT,
                               "category_choice_version": CATEGORY_CHOICE_VERSION,
                               "max_messages_per_week": MAX_MESSAGES_PER_WEEK}
                result = await database.users.update_one(
                    {"user_id": user["user_id"], "sms_onboarding_prompt": state},
                    {"$set": {"sms_onboarding_prompt": replacement}},
                )
                if result.modified_count:
                    return _claim_response(replacement, user)
                return {"eligible": False}
            return _claim_response(state, user)
        return {"eligible": False}
    state = {
        "id": str(uuid4()), "attempt": attempt, "source": status["source"],
        "shown_at": now.isoformat(), "dismissed_at": None, "accepted_at": None,
        # Freeze the exact copy seen, even if a future release changes the wording.
        "consent_text": CONSENT_TEXT, "confirmation_text": CONFIRMATION_TEXT,
        "max_messages_per_week": MAX_MESSAGES_PER_WEEK,
        "category_choice_version": CATEGORY_CHOICE_VERSION,
    }
    result = await database.users.update_one({
        "user_id": user["user_id"], "sms_onboarding_prompt": previous,
        "sms_consent": {"$ne": True}, "sms_opted_out": {"$ne": True},
        "sms_consent_at": None, "sms_opted_out_at": None,
    }, {"$set": {"sms_onboarding_prompt": state}})
    if not result.modified_count:
        current = await database.users.find_one({"user_id": user["user_id"]})
        if current:
            return await mark_shown(database, current, attempt, now)
        return {"eligible": False}
    await _event(database, user["user_id"], "step_shown", state, now)
    return _claim_response(state, user)


async def dismiss(database, user, prompt_id, now=None):
    now = now or _now()
    state = user.get("sms_onboarding_prompt") or {}
    if state.get("id") != prompt_id:
        return {"success": True}
    result = await database.users.update_one({
        "user_id": user["user_id"], "sms_onboarding_prompt.id": prompt_id,
        "sms_onboarding_prompt.accepted_at": None,
        "sms_onboarding_prompt.dismissed_at": None,
    }, {"$set": {"sms_onboarding_prompt.dismissed_at": now.isoformat()}})
    if result.modified_count:
        await _event(database, user["user_id"], "not_now", state, now)
    return {"success": True}


async def _confirmation(database, user_id, key, phone, text, send_sms):
    # A durable reservation permits at most one provider call for this opt-in.
    # An uncertain/crashed send is not retried blindly, avoiding duplicate texts.
    claim = await database.sms_onboarding_confirmations.update_one(
        {"_id": key},
        {"$setOnInsert": {"user_id": user_id, "status": "sending", "claimed_at": _now()}},
        upsert=True,
    )
    if not claim.upserted_id:
        existing = await database.sms_onboarding_confirmations.find_one({"_id": key})
        return (existing or {}).get("status", "unknown")
    # STOP or a changed number after consent still takes precedence.
    current = await database.users.find_one({
        "user_id": user_id, "phone": phone, "sms_consent": True,
        "sms_opted_out": {"$ne": True},
    })
    if not current:
        result = {"status": "skipped"}
    else:
        try:
            # The shared sender enforces production, automation and weekly cap.
            result = await send_sms(phone, text)
        except Exception as exc:
            logger.warning("SMS confirmation failed: %s", type(exc).__name__)
            result = {"status": "error"}
    status = result.get("status", "error")
    sent_at = _now()
    if status in ACCEPTED_STATUSES:
        try:
            await database.automated_message_sends.update_one(
                {"_id": key}, {"$setOnInsert": {
                    "user_id": user_id, "channel": "sms",
                    "message_type": "sms-onboarding-confirmation",
                    "status": "accepted", "sent_at": sent_at,
                    "provider_id": result.get("sid"),
                }}, upsert=True,
            )
        except Exception as exc:
            logger.warning("SMS confirmation measurement unavailable: %s", type(exc).__name__)
    try:
        await database.sms_onboarding_confirmations.update_one(
            {"_id": key}, {"$set": {
                "status": status, "finished_at": sent_at,
                "reason": result.get("reason") or result.get("error"),
            }},
        )
    except Exception as exc:
        logger.warning("SMS confirmation status unavailable: %s", type(exc).__name__)
    return status


async def opt_in(database, user, prompt_id, phone, preferences_update, send_sms, now=None):
    now = now or _now()
    state = user.get("sms_onboarding_prompt") or {}
    if state.get("id") != prompt_id or state.get("dismissed_at"):
        raise HTTPException(409, "This text invitation has expired. You can use Preferences.")
    if not state.get("accepted_at") and (
        state.get("max_messages_per_week") != MAX_MESSAGES_PER_WEEK
        or state.get("category_choice_version") != CATEGORY_CHOICE_VERSION
    ):
        raise HTTPException(409, "Text limits have changed. Please reload to review the updated invitation.")
    categories = {field: bool(preferences_update.get(field, False)) for field in CATEGORY_FIELDS}
    if not any(categories.values()):
        raise HTTPException(400, "Choose at least one type of text, or choose Not now.")
    key = f"sms-onboarding:{user['user_id']}:{prompt_id}"
    if not state.get("accepted_at"):
        if user.get("sms_opted_out"):
            raise HTTPException(409, "Texts are stopped. You can manage them in Preferences.")
        # Save proof before changing preferences. A storage failure cannot enroll
        # a person without a record of the checkbox wording and number they chose.
        await database.sms_optins.update_one({"_id": key}, {"$setOnInsert": {
            "user_id": user["user_id"], "phone": phone, "consent": True,
            "consent_text": state["consent_text"], "source": state["source"],
            "created_at": now.isoformat(), "consented_at": now,
            "prompt_id": prompt_id,
            "categories": categories,
        }}, upsert=True)
        proof = await database.sms_optins.find_one({"_id": key})
        if proof["phone"] != phone:
            raise HTTPException(409, "This invitation was already used for another number.")
        if proof.get("categories") != categories:
            raise HTTPException(409, "This invitation already saved different text choices. You can use Preferences.")
        result = await database.users.update_one({
            "user_id": user["user_id"], "sms_onboarding_prompt.id": prompt_id,
            "sms_onboarding_prompt.accepted_at": None,
            "sms_onboarding_prompt.dismissed_at": None, "sms_opted_out": {"$ne": True},
        }, {"$set": {**preferences_update, **categories, "sms_onboarding_prompt.accepted_at": now.isoformat()}})
        if result.modified_count:
            await _event(database, user["user_id"], "texts_turned_on", state, now)
        else:
            current = await database.users.find_one({"user_id": user["user_id"]})
            if not (current or {}).get("sms_onboarding_prompt", {}).get("accepted_at"):
                raise HTTPException(409, "Your text preferences changed. You can use Preferences.")
    proof = await database.sms_optins.find_one({"_id": key})
    if not proof or proof["phone"] != phone:
        raise HTTPException(409, "This invitation was already submitted.")
    if proof.get("categories") is not None and proof["categories"] != categories:
        raise HTTPException(409, "This invitation already saved different text choices. You can use Preferences.")
    status = await _confirmation(
        database, user["user_id"], key, phone, state["confirmation_text"], send_sms,
    )
    return {"success": True, "confirmation_status": status}

"""Self-serve account deletion.

POST /api/account/delete  (auth required, body {"confirm": "DELETE"})

Order of operations (deliberate):
  1. Team-lead guard: leading a team with an active subscription or other
     members blocks deletion (409), the member seats / billing must be
     handled first, otherwise we'd orphan a paid team.
  2. Stripe cancel FAILS CLOSED: if the personal subscription can't be
     canceled we abort with 502. The worst outcome is continued billing on an
     account that no longer exists to log into and cancel from.
  3. Best-effort Google token revoke (never blocks deletion).
  4. Data purge across every user-keyed collection via the manifest below.
     Per-collection errors are logged and skipped so one bad collection can't
     strand the rest of the wipe.
  5. Financial records (payment_transactions / subscription_history) are
     RETAINED for bookkeeping but anonymized (email scrubbed); the opaque
     user_id remains for Stripe reconciliation only.
  6. The users doc is deleted LAST, and a minimal deletion_log entry (hashed
     email, no PII) records that the wipe happened.
"""
import hashlib
import logging
import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/account", tags=["account"])

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"


# ============================================
# Auth helper (mirrors routes/subscription_cancel.py::_get_user)
# ============================================
async def _get_user(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    token = None
    if auth.startswith("Bearer "):
        token = auth.split(" ", 1)[1].strip()
    if not token:
        token = request.cookies.get("session_token")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("user_id")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid session")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid session")
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


class DeleteBody(BaseModel):
    confirm: str = ""


class AdminDeleteBody(BaseModel):
    email: str = ""
    confirm: str = ""


async def build_delete_preview(user: dict) -> dict:
    uid = user["user_id"]
    sprints = await db.sprint_logs.count_documents({"user_id": uid, "completed": True})
    commitments = await db.commitments.count_documents({"user_id": uid})
    open_commitments = await db.commitments.count_documents(
        {"user_id": uid, "completed": {"$ne": True}})
    bookings = await db.cowork_bookings.count_documents({"user_id": uid})
    plans = await db.operating_plans.count_documents({"user_id": uid})
    circles = await db.circle_memberships.count_documents({"user_id": uid})
    return {
        "sprints_completed": sprints,
        "commitments_total": commitments,
        "commitments_open": open_commitments,
        "cowork_bookings": bookings,
        "plans": plans,
        "circles": circles,
        "subscription_tier": user.get("subscription_tier"),
        "subscription_status": user.get("subscription_status"),
        "has_active_subscription": bool(user.get("stripe_subscription_id"))
        and user.get("subscription_status") in ("active", "trialing", "past_due"),
    }


@router.get("/delete-preview")
async def delete_preview(request: Request):
    """What the user will lose if they delete their account, real counts,
    used by the Preferences Delete Account loss-preview. Read-only."""
    user = await _get_user(request)
    return await build_delete_preview(user)


def _purge_manifest(uid: str, email: str, phone: str):
    """(collection_name, filter) pairs for delete_many. Filters on fields a
    collection doesn't have are harmless no-ops, so the manifest can be
    generous. Keep this list in sync when adding new user-keyed collections."""
    by_user = [
        "assessments", "cognitive_sessions", "daily_analyses", "activity_logs",
        "ai_call_logs", "alpha_feedback", "cancellation_feedback", "email_events",
        "feed_items", "feed_comments", "feed_reactions", "relationship_touches",
        "fub_hot_leads", "room_favorites", "room_favorite_notifications",
        "member_favorites", "member_blocks", "member_message_rate_limits",
        "room_reminder_signups", "room_reminder_sends", "sms_coach_log",
        "sms_automated_send_log",
        "sms_reminder_log", "sprint_completions", "sprint_program_progress",
        "sprint_syncs", "user_milestones", "user_preferences",
        "weekly_results_log", "oauth_states", "coach_change_requests",
        "commitments", "commitment_contacts",
        "contacts", "contact_emails", "contact_activities",
        "outreach_plans", "outreach_plan_history", "outreach_locks", "private_notes",
        "sprint_logs", "sprint_plans", "sprint_plan_objectives",
        "sprint_plan_events", "operating_plans", "operating_plan_log",
        "coaching_summary_events", "coaching_client_requests",
        "coaching_summary_drafts", "coaching_transcripts",
        "coach_interactions", "coach_narrations", "coach_scheduled_sprints",
        "recording_events", "circle_memberships",
        "circle_messages", "circle_join_requests", "daily_focus_stats",
        "daily_focus_events", "user_sessions", "google_tokens", "verified_login_emails", "presence",
        "live_room_joins", "personal_room_clocks", "rate_limits", "cowork_bookings",
        "cowork_calendar_invites", "cowork_calendar_delivery_locks",
        "oneday_memberships", "oneday_cohort_memberships",
    ]
    manifest = [(name, {"user_id": uid}) for name in by_user]
    manifest += [
        ("sms_automated_budget", {"_id": uid}),
        ("automated_message_sends", {"$or": [
            {"user_id": uid}, {"recipient_email": (email or "").strip().lower()},
        ]}),
        ("analytics_events", {"$or": [{"user_id": uid}, {"email": email}]}),
        ("failed_logins", {"email": email}),
        ("leads", {"email": email}),
        ("scheduled_room_guest_uses", {"email": email}),
        ("magic_email_tokens", {"email": email}),
        ("login_attempts", {"$or": [{"user_id": uid}, {"email": email}]}),
        ("team_invites", {"$or": [{"email": email}, {"accepted_by_user_id": uid}]}),
        ("referrals", {"$or": [{"referrer_id": uid}, {"invitee_id": uid}]}),
        ("coaching_summaries", {"$or": [
            {"coach_user_id": uid}, {"coach_id": uid},
            {"client.client_user_id": uid}, {"client.email": email},
        ]}),
        ("coaching_client_invites", {
            "$or": [{"user_id": uid}, {"email": email}]
        }),
        ("coaches", {"$or": [{"user_id": uid}, {"email": email}]}),
        ("recordings", {"host_user_id": uid}),
        ("sprint_rooms", {"host_user_id": uid}),
        ("google_contacts", {"user_id": uid}),
        ("sprints", {"user_id": uid}),
        ("sprint_history", {"user_id": uid}),
        ("user_cognitive_states", {"user_id": uid}),
        ("scheduled_rooms", {"owner_user_id": uid}),
        ("cowork_requests", {"$or": [{"from_user_id": uid}, {"to_user_id": uid}]}),
        ("member_favorites", {"$or": [{"user_id": uid}, {"favorite_user_id": uid}]}),
        ("member_blocks", {"$or": [{"blocker_user_id": uid}, {"blocked_user_id": uid}]}),
        ("member_message_reports", {"$or": [{"reporter_user_id": uid}, {"reported_user_id": uid}]}),
        ("member_messages", {"$or": [{"sender_user_id": uid}, {"recipient_user_id": uid}]}),
        ("member_message_conversations", {"participant_ids": uid}),
        ("member_message_rate_limits", {"$or": [
            {"owner_user_id": uid}, {"key": {"$regex": uid}},
        ]}),
        ("member_message_pair_locks", {"participant_ids": uid}),
        ("oneday_help_requests", {"student_id": uid}),
        ("mentor_settings", {"mentor_id": uid}),
        ("mentor_office_hours", {"mentor_id": uid}),
        ("mentor_participation", {"$or": [{"member_id": uid}, {"mentor_id": uid}]}),
        ("mentor_appointments", {"$or": [{"member_id": uid}, {"mentor_id": uid}]}),
        ("mentor_sync_checks", {"$or": [{"member_id": uid}, {"mentor_id": uid}]}),
        ("mentor_sync_locks", {"$or": [{"member_id": uid}, {"mentor_id": uid}]}),
        ("oneday_mentor_assignments", {
            "$or": [{"student_id": uid}, {"mentor_id": uid}]
        }),
    ]
    if phone:
        manifest.append(("sms_inbound_events", {"$or": [{"phone": phone}, {"from_phone": phone}]}))
    return manifest


async def _cancel_stripe_or_raise(user: dict) -> None:
    """Cancel the personal subscription IMMEDIATELY. Fail closed: any Stripe
    error other than 'already gone' aborts the deletion."""
    sub_id = user.get("stripe_subscription_id")
    if not sub_id:
        return
    import stripe
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=502,
            detail="We couldn't cancel your subscription automatically. Please contact support before deleting your account.",
        )
    stripe.api_key = api_key
    cancel = getattr(stripe.Subscription, "cancel", None) or stripe.Subscription.delete
    try:
        cancel(sub_id)
        logger.info(f"account-delete: canceled Stripe subscription for user {user.get('user_id')}")
    except stripe.error.InvalidRequestError as e:
        msg = str(e).lower()
        if "no such subscription" in msg or "canceled" in msg:
            return  # already gone, nothing left to bill
        logger.error(f"account-delete: Stripe cancel failed: {e}")
        raise HTTPException(
            status_code=502,
            detail="We couldn't cancel your subscription. Please cancel it first (Profile > Manage subscription) and try again, or contact support.",
        )
    except Exception as e:
        logger.error(f"account-delete: Stripe cancel failed: {type(e).__name__}: {e}")
        raise HTTPException(
            status_code=502,
            detail="We couldn't cancel your subscription. Please try again in a minute or contact support.",
        )


async def _revoke_google_tokens(uid: str) -> None:
    """Best-effort revoke so Upsprint disappears from the user's Google
    account permissions. Never blocks deletion."""
    try:
        doc = await db.google_tokens.find_one({"user_id": uid})
        if not doc:
            return
        token = doc.get("refresh_token") or doc.get("access_token")
        if not token:
            return
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            await client.post(
                "https://oauth2.googleapis.com/revoke", data={"token": token}
            )
        logger.info(f"account-delete: revoked Google token for user {uid}")
    except Exception as e:
        logger.warning(f"account-delete: Google revoke skipped: {type(e).__name__}")


def _parse_datetime(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc)
        except ValueError:
            return None
    return None


_ADMIN_ACTIVITY_SPECS = (
    ("commitments", lambda uid: {"user_id": uid}, ("created_at", "updated_at", "completed_at")),
    ("sprint_logs", lambda uid: {"user_id": uid}, ("created_at", "started_at", "completed_at", "date")),
    ("activity_logs", lambda uid: {"user_id": uid}, ("created_at", "timestamp")),
    ("analytics_events", lambda uid: {"user_id": uid}, ("created_at", "timestamp")),
    ("user_sessions", lambda uid: {"user_id": uid}, ("created_at", "last_activity", "updated_at")),
    ("daily_focus_events", lambda uid: {"user_id": uid}, ("created_at", "occurred_at", "timestamp")),
    ("live_room_joins", lambda uid: {"user_id": uid}, ("joined_at", "left_at", "created_at")),
    ("cowork_bookings", lambda uid: {"user_id": uid}, ("created_at", "updated_at", "booked_at")),
    ("operating_plans", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
    ("sprint_plans", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
    ("feed_items", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
    ("feed_comments", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
    ("feed_reactions", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
    ("member_messages", lambda uid: {
        "$or": [{"sender_user_id": uid}, {"recipient_user_id": uid}]
    }, ("created_at", "sent_at", "read_at")),
    ("contact_activities", lambda uid: {"user_id": uid}, ("created_at", "occurred_at")),
    ("private_notes", lambda uid: {"user_id": uid}, ("created_at",)),
    ("outreach_plans", lambda uid: {"user_id": uid}, ("created_at",)),
    ("outreach_plan_history", lambda uid: {"user_id": uid}, ("created_at",)),
    ("relationship_touches", lambda uid: {"user_id": uid}, ("created_at", "updated_at", "completed_at")),
    ("circle_messages", lambda uid: {
        "$or": [{"user_id": uid}, {"sender_user_id": uid}]
    }, ("created_at", "updated_at")),
    ("scheduled_rooms", lambda uid: {"owner_user_id": uid}, ("created_at", "updated_at", "starts_at", "ended_at")),
    ("scheduled_room_sessions", lambda uid: {"identities": uid}, ("created_at", "started_at", "ended_at")),
    ("sprints", lambda uid: {"user_id": uid}, ("created_at", "started_at", "ended_at", "completed_at")),
    ("sprint_rooms", lambda uid: {
        "$or": [{"host_user_id": uid}, {"joined_user_ids": uid}]
    }, ("created_at", "started_at", "ended_at")),
    ("recordings", lambda uid: {
        "$or": [{"host_user_id": uid}, {"participant_user_ids": uid}]
    }, ("created_at", "started_at", "ended_at", "finalized_at")),
    ("recording_events", lambda uid: {"user_id": uid}, ("created_at", "occurred_at", "timestamp")),
    ("presence", lambda uid: {"user_id": uid}, ("created_at", "updated_at", "last_seen")),
    ("coach_interactions", lambda uid: {"user_id": uid}, ("created_at", "updated_at")),
)


async def _verified_last_activity(user: dict) -> tuple[datetime | None, str | None]:
    """Return the newest known activity, failing closed on malformed evidence."""
    uid = user["user_id"]
    latest = None
    for field in ("created_at", "last_login", "updated_at", "last_active_at"):
        value = user.get(field)
        if value in (None, ""):
            continue
        parsed = _parse_datetime(value)
        if not parsed:
            return None, f"Account activity field {field} could not be verified."
        latest = max(latest, parsed) if latest else parsed

    for collection_name, filter_for_user, fields in _ADMIN_ACTIVITY_SPECS:
        collection = db[collection_name]
        projection = {"_id": 0, **{field: 1 for field in fields}}
        async for row in collection.find(filter_for_user(uid), projection):
            row_has_timestamp = False
            for field in fields:
                value = row.get(field)
                if value in (None, ""):
                    continue
                row_has_timestamp = True
                parsed = _parse_datetime(value)
                if not parsed:
                    return None, (
                        f"Activity in {collection_name} could not be verified for "
                        "the required 90-day period."
                    )
                latest = max(latest, parsed) if latest else parsed
            if not row_has_timestamp:
                return None, (
                    f"Activity in {collection_name} has no verifiable date, so "
                    "the required 90-day period cannot be confirmed."
                )
    return latest, None


async def get_admin_delete_eligibility(user: dict, actor: dict) -> dict:
    """Allow deliberate admin cleanup of non-paying accounts.

    Access tier, trial state, complimentary access, and Stripe identifiers are
    not payment evidence. Positive Stripe payment evidence protects an account
    from dashboard deletion.
    """
    uid = user.get("user_id")
    email = (user.get("email") or "").strip().lower()
    admin_emails = {
        item.strip().lower()
        for item in os.environ.get("ADMIN_EMAILS", "peter@1691inc.com").split(",")
        if item.strip()
    }
    if not uid or not email:
        return {"eligible": False, "reason": "This account is missing identity information required for safe deletion."}
    if uid == actor.get("user_id"):
        return {"eligible": False, "reason": "You cannot delete your own account from an admin dashboard."}
    if user.get("is_admin") or email in admin_emails:
        return {"eligible": False, "reason": "Administrator accounts cannot be deleted here."}

    from services.oneday_membership import resolve_oneday_membership
    membership = await resolve_oneday_membership(user)
    if membership and membership.get("is_admin"):
        return {"eligible": False, "reason": "OneDay mentors and administrators cannot be deleted here."}

    from services.revenue_classification import has_stripe_payment_evidence
    positive_invoice = await db.stripe_revenue_events.find_one(
        {"user_id": uid, "amount_paid": {"$gt": 0}},
        {"_id": 1},
    )
    legacy_positive_payment = await db.payment_transactions.find_one(
        {
            "$and": [
                {"$or": [{"user_id": uid}, {"email": email}]},
                {"payment_status": "completed"},
                {"$or": [
                    {"amount": {"$gt": 0}},
                    {"amount_paid": {"$gt": 0}},
                    {"amount_cents": {"$gt": 0}},
                ]},
            ],
        },
        {"_id": 1},
    )
    if (
        has_stripe_payment_evidence(user)
        or positive_invoice
        or legacy_positive_payment
    ):
        return {
            "eligible": False,
            "category": "stripe_paid",
            "reason": "This account has positive Stripe payment history and is protected from dashboard deletion.",
        }

    led_team = await db.teams.find_one(
        {"team_lead_user_id": uid},
        {"_id": 0, "stripe_subscription_id": 1, "member_user_ids": 1},
    )
    if led_team:
        other_members = [
            member_id
            for member_id in (led_team.get("member_user_ids") or [])
            if member_id != uid
        ]
        if led_team.get("stripe_subscription_id") or other_members:
            return {
                "eligible": False,
                "reason": "This account leads a team with billing or other members. Resolve the team first.",
            }

    if user.get("is_test_account") is True:
        return {"eligible": True, "category": "test_account", "reason": "Marked as a test account."}

    return {
        "eligible": True,
        "category": "non_paying_account",
        "reason": "No positive Stripe payment was found. You can permanently delete this account after confirming its email.",
    }


async def purge_account(
    user: dict,
    actor: dict | None = None,
    source: str = "self",
    strict: bool = False,
) -> dict:
    """Purge one account through the shared, audited deletion path."""

    uid = user["user_id"]
    email = (user.get("email") or "").strip().lower()
    phone = (user.get("phone") or user.get("phone_number") or "").strip()

    # 1. Team-lead guard, a led team with billing or members blocks deletion.
    led_teams = await db.teams.find({"team_lead_user_id": uid}).to_list(20)
    for team in led_teams:
        other_members = [m for m in (team.get("member_user_ids") or []) if m != uid]
        # Any Stripe subscription id on the team (regardless of status,
        # including past_due/unpaid) blocks deletion, otherwise Stripe would
        # keep billing a team we just disbanded.
        has_team_sub = bool(team.get("stripe_subscription_id"))
        if has_team_sub or other_members:
            raise HTTPException(
                status_code=409,
                detail="You lead a team with a subscription or members. Cancel the team plan and remove members first, then delete your account.",
            )

    # 2. Personal Stripe subscription, fail closed.
    await _cancel_stripe_or_raise(user)

    # 3. Best-effort Google disconnect (before google_tokens rows are purged).
    await _revoke_google_tokens(uid)

    # 4. Team membership + shared-array cleanup.
    counts = {}
    try:
        await db.teams.update_many({}, {"$pull": {"member_user_ids": uid}})
        if email:
            await db.teams.update_many({}, {"$pull": {"pending_member_emails": email}})
        await db.scheduled_room_sessions.update_many({}, {"$pull": {"identities": uid}})
        await db.sprint_rooms.update_many({}, {"$pull": {"joined_user_ids": uid}})
        await db.recordings.update_many({}, {"$pull": {"participant_user_ids": uid}})
        await db.oneday_invites.update_many(
            {"accepted_user_ids": uid},
            {"$pull": {"accepted_user_ids": uid}},
        )
    except Exception as e:
        logger.error(f"account-delete: array cleanup error: {type(e).__name__}: {e}")
        if strict:
            raise HTTPException(500, "Account deletion stopped before completion. The account still exists; try again.")

    # Empty led teams (no members, no billing) are disbanded outright.
    try:
        if led_teams:
            res = await db.teams.delete_many({"team_lead_user_id": uid})
            counts["teams"] = res.deleted_count
    except Exception as e:
        logger.error(f"account-delete: team disband error: {type(e).__name__}: {e}")
        if strict:
            raise HTTPException(500, "Account deletion stopped before completion. The account still exists; try again.")

    # 5. Financial records: retain, anonymize.
    for col in ("payment_transactions", "subscription_history"):
        try:
            res = await db[col].update_many(
                {"$or": [{"user_id": uid}, {"email": email}]},
                {"$set": {"email": "[deleted]", "anonymized": True}},
            )
            counts[f"{col}(anonymized)"] = res.modified_count
        except Exception as e:
            logger.error(f"account-delete: anonymize {col} failed: {type(e).__name__}: {e}")
            if strict:
                raise HTTPException(500, "Account deletion stopped before completion. The account still exists; try again.")

    # 6. Purge everything user-keyed.
    for col_name, filt in _purge_manifest(uid, email, phone):
        try:
            res = await db[col_name].delete_many(filt)
            if res.deleted_count:
                counts[col_name] = res.deleted_count
        except Exception as e:
            logger.error(f"account-delete: purge {col_name} failed: {type(e).__name__}: {e}")
            if strict:
                raise HTTPException(500, "Account deletion stopped before completion. The account still exists; try again.")

    # 7. Audit stub (no PII: email is hashed) then the users doc itself, last.
    try:
        await db.deletion_log.insert_one({
            "user_id": uid,
            "email_sha256": hashlib.sha256(email.encode()).hexdigest() if email else None,
            "deleted_at": datetime.now(timezone.utc),
            "source": source,
            "actor_user_id": actor.get("user_id") if actor else uid,
            "collections": {k: int(v) for k, v in counts.items()},
        })
    except Exception as e:
        logger.warning(f"account-delete: deletion_log write failed: {type(e).__name__}")
        if strict:
            raise HTTPException(500, "Account deletion stopped before completion. The account still exists; try again.")

    result = await db.users.delete_one({"user_id": uid})
    if strict and result.deleted_count != 1:
        raise HTTPException(409, "The account changed during deletion. Refresh and review it again.")
    logger.info(f"account-delete: completed for user {uid}")
    return {"ok": True, "message": "The account and its data have been deleted."}


async def admin_delete_preview(target: dict, actor: dict) -> dict:
    eligibility = await get_admin_delete_eligibility(target, actor)
    return {
        "user_id": target.get("user_id"),
        "name": target.get("name"),
        "email": target.get("email"),
        **eligibility,
        "counts": await build_delete_preview(target),
    }


async def delete_account_as_admin(
    target: dict,
    actor: dict,
    body: AdminDeleteBody,
    source: str,
) -> dict:
    current = await db.users.find_one({"user_id": target.get("user_id")}, {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Account not found")
    target = current
    target_email = target.get("email") or ""
    if body.confirm != "DELETE":
        raise HTTPException(status_code=400, detail='Deletion confirmation is missing.')
    if body.email != target_email:
        raise HTTPException(status_code=400, detail="Type the account email exactly to confirm deletion.")
    eligibility = await get_admin_delete_eligibility(target, actor)
    if not eligibility.get("eligible"):
        raise HTTPException(status_code=409, detail=eligibility.get("reason") or "This account cannot be deleted.")
    result = await purge_account(target, actor=actor, source=source, strict=True)
    return {**result, "category": eligibility.get("category")}


@router.post("/delete")
async def delete_account(request: Request, body: DeleteBody):
    user = await _get_user(request)
    if (body.confirm or "").strip() != "DELETE":
        raise HTTPException(status_code=400, detail='Type DELETE to confirm account deletion.')
    result = await purge_account(user)
    return {**result, "message": "Your account and data have been deleted."}

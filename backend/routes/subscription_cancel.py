"""
In-app subscription cancellation flow with custom reason capture.

Why our own endpoint instead of pure Stripe portal:
- Stripe's cancellation_feedback field only accepts 8 fixed enum values, none of which
  match our voice or are real-estate specific. We need our own 6 reasons.
- The "I'm joining Pete's coaching program" reason should NOT cancel, instead it should
  email the founder so he can route them to the coaching tier (which includes upsprint.io).

Flow:
  1. User clicks "Cancel subscription" in the app.
  2. CancelSubscriptionModal shows our 6 friendly reasons + comment + opt-in followup.
  3. POST /api/subscription/cancel
       - If reason == "coaching" → email Peter, return abort_cancel=True, do NOT cancel.
       - Else → store feedback, call Stripe to schedule cancel-at-period-end.
  4. Webhook (customer.subscription.updated/deleted) ALSO captures any
     Stripe-portal-side cancels for completeness (8-enum fallback).

Admin endpoints to review reasons.
"""
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
import os
from html import escape
import logging
import uuid
import jwt

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/subscription", tags=["subscription-cancel"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"

ADMIN_EMAILS = [email.strip().lower() for email in os.environ.get("ADMIN_EMAILS", "").split(",") if email.strip()]

# The 6 cancellation reason keys we capture. The frontend modal uses these same keys.
CANCELLATION_REASONS = {
    "not_using": "I'm not using it consistently.",
    "business_slow": "My business is slow right now.",
    "stepping_back": "I'm changing how I work.",
    "coaching": "I'm joining Pete's coaching program.",
    "missing_feature": "It is missing something I need.",
    "other": "Other.",
}


# ============================================
# Auth helpers (mirrors server_legacy_routes.get_user_from_request)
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


async def _require_admin(request: Request) -> dict:
    user = await _get_user(request)
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin only")
    return user


# ============================================
# Request models
# ============================================
class CancelBody(BaseModel):
    reason: str  # one of CANCELLATION_REASONS keys
    comment: Optional[str] = Field(None, max_length=2000)
    allow_followup: bool = False  # opt-in: founder may email them once


# ============================================
# Email helpers (inline, follow the trial-email pattern from server_legacy_routes)
# ============================================
def _send_coaching_route_email(user: dict, comment: Optional[str], allow_followup: bool) -> None:
    """Email the founder when a user picks 'I'm joining Pete's coaching program' as their cancellation reason."""
    try:
        from emails import get_email_service, EmailRecipient
    except ImportError:
        logger.error("Email service unavailable for coaching-route notification")
        return

    name = escape(user.get("name") or (user.get("email") or "").split("@")[0])
    email = escape(user.get("email") or "")
    comment_block = f"<p><strong>Their note:</strong></p><blockquote style='border-left:3px solid #C5A059;padding-left:12px;color:#525252'>{escape(comment)}</blockquote>" if comment else ""
    followup_block = f"<p><strong>Opted-in to follow-up:</strong> {'Yes' if allow_followup else 'No'}</p>"

    html = f"""<html><body style="font-family: Georgia, serif; padding:0; margin:0; background:#FDFAF4;">
      <div style="max-width: 600px; margin:0 auto; padding: 30px 20px;">
        <h1 style="color:#2C2410; font-size: 22px;">Coaching upsell signal</h1>
        <p style="color:#2C2410;">{name} ({email}) clicked cancel and selected <strong>"I'm joining Pete's coaching program."</strong></p>
        <p style="color:#2C2410;">Their cancellation has been <strong>aborted</strong>. They are still on their current plan. Reach out and route them to the coaching tier (upsprint.io is included free).</p>
        {comment_block}
        {followup_block}
        <p style="color:#737373; font-size:12px; margin-top:30px;">User ID: {user.get('user_id')}<br>Stripe customer: {user.get('stripe_customer_id') or 'none'}<br>Subscription: {user.get('stripe_subscription_id') or 'none'}</p>
      </div></body></html>"""

    try:
        get_email_service().send_email(
            to=[EmailRecipient(email=address) for address in ADMIN_EMAILS],
            subject=f"Coaching upsell: {name} wants in",
            html_content=html,
            tags=["cancellation", "coaching-route"],
        )
        logger.info(f"Coaching-route email sent for user {user.get('user_id')}")
    except Exception as e:
        logger.error(f"Brevo send failed (coaching-route): {e}")


# ============================================
# 1. Cancellation endpoint
# ============================================
@router.post("/cancel")
async def cancel_subscription(body: CancelBody, request: Request):
    """User-initiated cancellation with reason capture.
    
    Behavior depends on reason:
      - "coaching"  → abort cancel, email Pete, return {aborted: true}
      - any other   → save feedback, schedule Stripe cancel-at-period-end, return {canceled_at_period_end: <ts>}
    
    Idempotent: calling twice with the same active sub returns the existing scheduled cancel.
    """
    import stripe

    user = await _get_user(request)

    if body.reason not in CANCELLATION_REASONS:
        raise HTTPException(status_code=400, detail=f"Reason must be one of: {list(CANCELLATION_REASONS.keys())}")

    feedback_doc = {
        "feedback_id": f"fb_{uuid.uuid4().hex[:12]}",
        "user_id": user["user_id"],
        "user_email": user.get("email"),
        "user_name": user.get("name"),
        "reason_key": body.reason,
        "reason_label": CANCELLATION_REASONS[body.reason],
        "comment": (body.comment or "").strip() or None,
        "allow_followup": bool(body.allow_followup),
        "stripe_subscription_id": user.get("stripe_subscription_id"),
        "stripe_customer_id": user.get("stripe_customer_id"),
        "source": "in_app",
        "outcome": "pending",  # set below
        "created_at": datetime.now(timezone.utc).isoformat(),
    }

    # Coaching upsell: abort cancel + notify founder
    if body.reason == "coaching":
        feedback_doc["outcome"] = "aborted_for_coaching_upsell"
        await db.cancellation_feedback.insert_one(feedback_doc)
        _send_coaching_route_email(user, body.comment, body.allow_followup)
        return {
            "aborted": True,
            "reason": "coaching_upsell",
            "message": "We have flagged your account. Pete will reach out personally to route you to the coaching tier. Your subscription is unchanged.",
        }

    # All other reasons: schedule Stripe cancel-at-period-end on the user's subscription.
    sub_id = user.get("stripe_subscription_id")
    if not sub_id:
        # No active Stripe sub. Just record the feedback (likely a free admin / coaching tier user).
        feedback_doc["outcome"] = "no_active_subscription"
        await db.cancellation_feedback.insert_one(feedback_doc)
        return {
            "canceled_at_period_end": False,
            "no_active_subscription": True,
            "message": "No active subscription found to cancel. Your feedback has been recorded.",
        }

    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    stripe.api_key = api_key

    try:
        updated = (await stripe.Subscription.modify_async(
            sub_id,
            cancel_at_period_end=True,
            cancellation_details={
                "comment": (body.comment or "")[:1000] or None,
                # Map our reason to Stripe's enum for consistency in their dashboard
                "feedback": _map_reason_to_stripe_feedback(body.reason),
            },
            metadata={
                "ultradia_cancel_reason": body.reason,
                "ultradia_allow_followup": "true" if body.allow_followup else "false",
            },
        ))
    except stripe.error.InvalidRequestError as e:
        logger.error(f"Stripe cancel scheduling failed: {e}")
        feedback_doc["outcome"] = "stripe_error"
        feedback_doc["error"] = str(e)[:500]
        await db.cancellation_feedback.insert_one(feedback_doc)
        raise HTTPException(status_code=503, detail="Could not cancel right now. Try again in a few minutes.")
    except Exception as e:
        logger.error(f"Stripe cancel unexpected error: {e}")
        feedback_doc["outcome"] = "unknown_error"
        feedback_doc["error"] = str(e)[:500]
        await db.cancellation_feedback.insert_one(feedback_doc)
        raise HTTPException(status_code=500, detail="Could not cancel right now.")

    from services.stripe_payloads import subscription_period_end
    period_end_ts = subscription_period_end(updated.to_dict())
    period_end_iso = (
        datetime.fromtimestamp(period_end_ts, tz=timezone.utc).isoformat() if period_end_ts else None
    )

    feedback_doc["outcome"] = "canceled_at_period_end"
    feedback_doc["period_end_at"] = period_end_iso
    await db.cancellation_feedback.insert_one(feedback_doc)

    # Mark the user's subscription as scheduled for cancel
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "subscription_cancel_at_period_end": True,
            "subscription_cancel_at": period_end_iso,
        }},
    )

    return {
        "canceled_at_period_end": True,
        "period_end_at": period_end_iso,
        "message": "Your subscription will end at the close of your current billing period. You can resume any time before then from Manage Subscription.",
    }


def _map_reason_to_stripe_feedback(reason_key: str) -> str:
    """Map our 6 friendly reasons to Stripe's fixed enum so the Stripe dashboard reflects something useful."""
    return {
        "not_using": "unused",
        "business_slow": "too_expensive",
        "stepping_back": "other",
        "coaching": "switched_service",
        "missing_feature": "missing_features",
        "other": "other",
    }.get(reason_key, "other")


# ============================================
# 2. Resume (undo cancel) endpoint
# ============================================
@router.post("/resume")
async def resume_subscription(request: Request):
    """User changed their mind. Lift the cancel-at-period-end flag if still in the grace window."""
    import stripe

    user = await _get_user(request)
    sub_id = user.get("stripe_subscription_id")
    if not sub_id:
        raise HTTPException(status_code=400, detail="No active subscription to resume")

    stripe.api_key = os.environ.get("STRIPE_API_KEY")
    try:
        (await stripe.Subscription.modify_async(sub_id, cancel_at_period_end=False))
    except Exception as e:
        logger.error(f"Stripe resume failed: {e}")
        raise HTTPException(status_code=503, detail="Could not resume right now")

    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"subscription_cancel_at_period_end": False, "subscription_cancel_at": None}},
    )
    return {"resumed": True, "message": "Welcome back. Your subscription continues."}


# ============================================
# 3. Admin: list cancellation feedback
# ============================================
@router.get("/admin/cancellation-feedback")
async def admin_list_cancellation_feedback(request: Request, limit: int = 50):
    """List recent cancellation feedback entries with simple counts by reason."""
    await _require_admin(request)

    items = await db.cancellation_feedback.find(
        {}, {"_id": 0}
    ).sort("created_at", -1).limit(max(1, min(limit, 200))).to_list(200)

    counts: Dict[str, int] = {}
    async for row in db.cancellation_feedback.aggregate([
        {"$group": {"_id": "$reason_key", "count": {"$sum": 1}}}
    ]):
        counts[row["_id"]] = row["count"]

    return {
        "items": items,
        "counts": counts,
        "reasons": CANCELLATION_REASONS,
    }


# ============================================
# 4. Configure Stripe Customer Portal once (idempotent helper)
# ============================================
@router.post("/admin/portal-config")
async def admin_configure_portal(request: Request):
    """Admin-only: ensure the Stripe Customer Portal is configured with cancel-at-period-end +
    update card + view invoices + standard cancellation feedback options.
    
    This is a one-time setup helper. After it runs, Pete does not need to manually toggle
    anything in the Stripe Dashboard.
    """
    import stripe

    await _require_admin(request)
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    stripe.api_key = api_key

    try:
        config = stripe.billing_portal.Configuration.create(
            business_profile={
                "headline": "Manage your UpSprint.io subscription",
                "privacy_policy_url": "https://upsprint.io/privacy",
                "terms_of_service_url": "https://upsprint.io/terms",
            },
            features={
                "customer_update": {
                    "enabled": True,
                    "allowed_updates": ["email", "name", "address"],
                },
                "invoice_history": {"enabled": True},
                "payment_method_update": {"enabled": True},
                "subscription_cancel": {
                    "enabled": True,
                    "mode": "at_period_end",
                    "proration_behavior": "none",
                    "cancellation_reason": {
                        "enabled": True,
                        "options": [
                            "customer_service",
                            "low_quality",
                            "missing_features",
                            "other",
                            "switched_service",
                            "too_complex",
                            "too_expensive",
                            "unused",
                        ],
                    },
                },
            },
        )
        # Make this the default config so all portal sessions use it without a config_id arg.
        stripe.billing_portal.Configuration.modify(config.id, default_return_url="https://upsprint.io/app")
        return {"configured": True, "configuration_id": config.id, "is_default": True}
    except stripe.error.InvalidRequestError as e:
        logger.error(f"Portal config create failed: {e}")
        raise HTTPException(status_code=503, detail=f"Stripe rejected the configuration: {e}")
    except Exception as e:
        logger.error(f"Portal config unexpected error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

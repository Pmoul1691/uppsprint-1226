"""Card-free workspace trial, independent of Stripe payment authorization."""
import os
from datetime import datetime, timedelta, timezone

from services.freemium import has_pro_access


async def resolve_workspace_access(user, database):
    """Start at most one trial; never overwrite a concurrent billing/grant update."""
    admin_emails = {
        value.strip().lower()
        for value in os.environ.get("ADMIN_EMAILS", "").split(",") if value.strip()
    }
    if str(user.get("email") or "").strip().lower() in admin_emails:
        user["requires_checkout"] = False
        return user
    if await has_pro_access(user, database):
        user["requires_checkout"] = False
        return user
    eligible = (
        user.get("subscription_tier", "free") == "free"
        and user.get("subscription_status", "active") == "active"
        and not any(user.get(key) for key in (
            "trial_expires_at", "workspace_trial_started_at",
            "stripe_customer_id", "stripe_subscription_id", "team_id",
        ))
    )
    if eligible:
        now = datetime.now(timezone.utc)
        patch = {
            "subscription_tier": "pro",
            "subscription_status": "trialing",
            "signup_access_type": "trial",
            "workspace_trial_started_at": now.isoformat(),
            "trial_expires_at": (now + timedelta(days=7)).isoformat(),
        }
        # Include every observed entitlement field: grants and webhooks win if
        # they land between our read and this write. Missing fields match null.
        query = {"user_id": user["user_id"]}
        for key in (
            "subscription_tier", "subscription_status", "trial_expires_at",
            "workspace_trial_started_at", "stripe_customer_id",
            "stripe_subscription_id", "team_id", "is_permanent_pro",
            "is_permanent_member", "oneday_cohort_member",
        ):
            query[key] = user.get(key)
        result = await database.users.update_one(query, {"$set": patch})
        if result.matched_count:
            user.update(patch)
        else:
            user = await database.users.find_one(
                {"user_id": user["user_id"]}, {"_id": 0}
            ) or user
    user["requires_checkout"] = not await has_pro_access(user, database)
    return user


def trial_gate_exempt(path):
    """Keep authentication, payment, invitations and account rights reachable."""
    # Expired members must be able to discover/join the approved free workspace.
    # Membership, removal and role checks still run in the endpoint itself.
    if path in {
        "/api/group-spaces",
        "/api/group-spaces/group_space_sober-productivity-group/join",
    }:
        return True
    if path == "/api/leads/pdf-download":
        return True
    return (
        path.startswith((
            "/api/auth/", "/api/subscription/", "/api/billing/", "/api/webhook/",
            "/api/payments/", "/api/stripe/", "/api/admin/",
            "/api/oneday/", "/api/partner-organizations/",
            "/api/promo/", "/api/referral/", "/api/feedback", "/api/profile/",
            "/api/analytics/",
        ))
        or path in {
            "/api/health", "/api/user/profile", "/api/user/delete-account",
            "/api/account", "/api/account/delete", "/api/account/delete-preview",
            "/api/user",
            "/api/user/preferences", "/api/notifications/preferences",
        }
    )

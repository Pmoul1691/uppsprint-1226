"""
Teams + Brokerages billing and membership routes for Upsprint.

Flow (per Peter's spec, May 10 2026):
  1. Team lead opens /pricing → "Get started now". A modal collects:
       - team_name
       - seat_count (>= 5; no upper cap, brokerage uses same flow)
       - member_emails (one per line; team lead's own email is added implicitly)
       - billing_period (monthly | annual)
  2. POST /api/teams/checkout
       - validates payload + computes volume-tier per-seat price
       - creates a Stripe Checkout Session in subscription mode
         * line_items inline price_data with quantity = seat_count
         * no trial, payment is due immediately at checkout (trial removed July 2026)
       - stores a `teams` doc in DRAFT status with the pending emails
       - returns {url}
  3. Stripe → POST /api/webhook/stripe (existing handler in server_legacy_routes.py)
       - the existing handler checks session.metadata.kind == "team" and calls
         routes.teams.handle_team_checkout_completed(session) to activate the
         team + send Brevo invite emails.
  4. Invited member clicks magic link → /teams/accept/<token>
       - GET  /api/teams/invite/<token>      → returns team_name + status (for the landing page)
       - POST /api/teams/invite/<token>/accept → attaches the authenticated user to the team
  5. Team lead admin view (lazy build, gated behind team_admin == true):
       - GET /api/teams/me                   → returns user's team (lead or member)
       - GET /api/teams/me/members           → seat roster + invite statuses (lead only)
       - POST /api/teams/me/invite           → add seats (creates pending invite + updates Stripe quantity)

Brokerage rollout (high-touch sales handoff):
  - POST /api/brokerages/rollout-request    → no auth required, persists the form
    payload to `brokerage_rollout_requests` and emails the founder via Brevo.

Pricing curve (volume tier, applied per-seat):
  - 5  → 9  seats   : $25 per seat per month  ($200 per seat per year)
  - 10 → 25 seats   : $20 per seat per month  ($175 per seat per year)
  - 26 → 49 seats  : $15 per seat per month  ($145 per seat per year)
  - 50+ seats      : $10 per seat per month  ($120 per seat per year)
Annual billing offers a discount below 50 seats; at 50+ the yearly total is unchanged.
"""

from __future__ import annotations

import os
import re
import logging
import uuid
import secrets
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any, Literal

import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, EmailStr

logger = logging.getLogger(__name__)

router = APIRouter(tags=["teams"])

from db import db
from services.team_invite_tokens import token_hash, new_invite_fields, find_invite
from services.meeting_reports import legacy_reporting_group_id
from services.stripe_catalog import resolve_price_id, CatalogError
from services.business_accounts import (
    BUSINESS_ACCOUNT_LEVELS, resolve_account_level, account_scopes,
)

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
SUPPORT_EMAIL = os.environ.get("SUPPORT_EMAIL", "peter@1691inc.com")


# ============================================================
# Pricing
# ============================================================
def per_seat_monthly_cents(seat_count: int) -> int:
    """Volume-tier price PER SEAT per month, in cents.

    5-9 → $25   /  10-25 → $20   /  26-49 → $15   /  50+ → $10.
    """
    if seat_count < 5:
        raise ValueError("seat_count must be at least 5")
    if seat_count <= 9:
        return 2500
    if seat_count <= 25:
        return 2000
    if seat_count <= 49:
        return 1500
    return 1000


def per_seat_annual_cents(seat_count: int) -> int:
    """Volume-tier price PER SEAT per year, in cents.

    5-9 → $200   /  10-25 → $175   /  26-49 → $145   /  50+ → $120.
    """
    if seat_count < 5:
        raise ValueError("seat_count must be at least 5")
    if seat_count <= 9:
        return 20000
    if seat_count <= 25:
        return 17500
    if seat_count <= 49:
        return 14500
    return 12000


def quote_for_seats(seat_count: int, billing_period: str) -> Dict[str, Any]:
    """Return a quote payload the frontend can render."""
    if billing_period not in ("monthly", "annual"):
        raise HTTPException(status_code=400, detail="billing_period must be monthly or annual")
    if seat_count < 5:
        raise HTTPException(status_code=400, detail="A team plan requires at least 5 seats")
    per_seat = (
        per_seat_monthly_cents(seat_count)
        if billing_period == "monthly"
        else per_seat_annual_cents(seat_count)
    )
    total = per_seat * seat_count
    return {
        "seat_count": seat_count,
        "billing_period": billing_period,
        "per_seat_cents": per_seat,
        "per_seat_display": f"${per_seat / 100:.0f}",
        "total_cents": total,
        "total_display": f"${total / 100:,.0f}",
        "savings_label": _volume_label(seat_count, billing_period),
    }


def _volume_label(seat_count: int, billing_period: str = "monthly") -> Optional[str]:
    if billing_period == "annual":
        if seat_count >= 50:
            return "Volume tier 4 · $120 per seat / year"
        if seat_count >= 26:
            return "Volume tier 3 · $145 per seat / year"
        if seat_count >= 10:
            return "Volume tier 2 · $175 per seat / year"
        return None
    if seat_count >= 50:
        return "Volume tier 4 · $10 per seat"
    if 10 <= seat_count <= 25:
        return "Volume tier 2 · $20 per seat"
    if seat_count >= 26:
        return "Volume tier 3 · $15 per seat"
    return None


# ============================================================
# Auth helper (mirrors routes/fub.py)
# ============================================================
async def _get_user(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    bearer = None
    if auth.startswith("Bearer "):
        candidate = auth.split(" ", 1)[1].strip()
        if candidate and candidate.lower() not in ("null", "undefined"):
            bearer = candidate
    if bearer:
        try:
            payload = jwt.decode(bearer, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = payload.get("user_id")
            if uid:
                user = await db.users.find_one({"user_id": uid}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass
    session_token = request.cookies.get("session_token")
    if session_token:
        sess = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
        if sess:
            try:
                expires_at = datetime.fromisoformat(sess["expires_at"].replace("Z", "+00:00"))
                if expires_at > datetime.now(timezone.utc):
                    user = await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0})
                    if user:
                        return user
            except (ValueError, KeyError):
                pass
    auth_token = request.cookies.get("auth_token")
    if auth_token:
        try:
            payload = jwt.decode(auth_token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = payload.get("user_id")
            if uid:
                user = await db.users.find_one({"user_id": uid}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass
    raise HTTPException(status_code=401, detail="Authentication required")


def _schedule_admin_login_alert(user: dict) -> None:
    """Keep owner-alert import/scheduling failures outside invite acceptance."""
    try:
        from services.admin_login_alerts import schedule_admin_login_alert
        schedule_admin_login_alert(
            user.get("email", ""),
            "team_invite",
            name=user.get("name"),
            phone=user.get("phone"),
        )
    except Exception:
        logger.exception("Team invite login SMS scheduling failed (non-fatal)")


# ============================================================
# Models
# ============================================================
class TeamCheckoutRequest(BaseModel):
    team_name: str = Field(..., min_length=2, max_length=120)
    seat_count: int = Field(..., ge=5)
    member_emails: List[str] = Field(default_factory=list)
    billing_period: str = Field(default="monthly")  # monthly | annual
    account_level: Literal["group", "team", "organization"] = "team"
    origin_url: str


class TeamQuoteRequest(BaseModel):
    seat_count: int = Field(..., ge=5)
    billing_period: str = Field(default="monthly")


class TeamInviteRequest(BaseModel):
    emails: List[str] = Field(..., min_length=1)


class BrokerageRolloutRequestPayload(BaseModel):
    contact_name: str = Field(..., min_length=2, max_length=120)
    contact_email: EmailStr
    contact_phone: Optional[str] = None
    brokerage_name: str = Field(..., min_length=2, max_length=160)
    office_count: Optional[int] = None
    agent_count: Optional[int] = None
    notes: Optional[str] = Field(default=None, max_length=2000)


class ReportingGroupPayload(BaseModel):
    group_id: Optional[str] = Field(None, max_length=120)
    name: str = Field(..., min_length=1, max_length=120)
    facilitator_user_ids: List[str] = Field(default_factory=list, max_length=50)
    member_user_ids: List[str] = Field(default_factory=list, max_length=500)


class ReportingHierarchyPayload(BaseModel):
    enabled: bool = True
    organization_leader_user_ids: List[str] = Field(default_factory=list, max_length=50)
    groups: List[ReportingGroupPayload] = Field(..., min_length=1, max_length=100)


class BusinessTeamPayload(BaseModel):
    team_unit_id: Optional[str] = Field(None, max_length=120)
    name: str = Field(..., min_length=1, max_length=120)
    lead_user_ids: List[str] = Field(default_factory=list, max_length=50)
    member_user_ids: List[str] = Field(default_factory=list, max_length=500)


class BusinessGroupPayload(ReportingGroupPayload):
    team_unit_id: Optional[str] = Field(None, max_length=120)


class BusinessVisibilityPayload(BaseModel):
    share_individual_progress_with_group: bool
    share_group_progress_with_team: bool
    share_team_progress_with_organization: bool


class BusinessInterviewPayload(BaseModel):
    """Shared account discovery context, never a member-level profile."""
    objective: Optional[str] = Field(default=None, max_length=2000)
    daily_commitments: Optional[str] = Field(default=None, max_length=4000)
    desired_results: Optional[str] = Field(default=None, max_length=2000)


class BusinessSetupPayload(BaseModel):
    revision: Optional[int] = Field(default=None, ge=0)
    profile: Dict[str, str] = Field(default_factory=dict)
    organization_leader_user_ids: List[str] = Field(default_factory=list, max_length=50)
    teams: List[BusinessTeamPayload] = Field(default_factory=list, max_length=100)
    groups: List[BusinessGroupPayload] = Field(default_factory=list, max_length=100)
    visibility: Optional[BusinessVisibilityPayload] = None
    interview: Optional[BusinessInterviewPayload] = None


# ============================================================
# Endpoints
# ============================================================
@router.post("/api/teams/quote")
async def team_quote(payload: TeamQuoteRequest):
    """Return a price quote for a seat count + billing period. No auth required."""
    return quote_for_seats(payload.seat_count, payload.billing_period)


@router.post("/api/teams/checkout")
async def team_checkout(request: Request, payload: TeamCheckoutRequest):
    """Create the Stripe Checkout Session for a team subscription."""
    import stripe

    user = await _get_user(request)
    from services.billing_urls import trusted_billing_origin
    origin_url = trusted_billing_origin(payload.origin_url)
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable")
    stripe.api_key = api_key

    # Resolve the catalog Price (volume-tiered; Stripe is the source of truth).
    lookup_key = "team_monthly" if payload.billing_period == "monthly" else "team_annual"
    try:
        price_id = resolve_price_id(lookup_key)
    except CatalogError as e:
        logger.error(f"Team checkout: catalog price unavailable for {lookup_key}: {e}")
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable. Please try again shortly.")

    quote = quote_for_seats(payload.seat_count, payload.billing_period)
    member_emails = _clean_emails(payload.member_emails, exclude=user.get("email"))
    if len(member_emails) > payload.seat_count - 1:
        raise HTTPException(
            status_code=400,
            detail=f"A {payload.seat_count}-seat account can invite at most {payload.seat_count - 1} members.",
        )
    team_id = f"team_{uuid.uuid4().hex[:12]}"

    success_url = f"{origin_url}/business/setup?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin_url}/pricing"

    existing_customer = user.get("stripe_customer_id")
    is_returning = bool(existing_customer)

    session_params: Dict[str, Any] = {
        "mode": "subscription",
        "payment_method_types": ["card"],
        "line_items": [{
            "price": price_id,
            "quantity": payload.seat_count,
        }],
        "success_url": success_url,
        "cancel_url": cancel_url,
        "metadata": {
            "kind": "team",
            "team_id": team_id,
            "team_lead_user_id": user["user_id"],
            "billing_period": payload.billing_period,
            "seat_count": str(payload.seat_count),
            "account_level": payload.account_level,
        },
        "subscription_data": {
            "metadata": {
                "kind": "team",
                "team_id": team_id,
                "team_lead_user_id": user["user_id"],
                "account_level": payload.account_level,
            },
        },
    }
    if is_returning:
        session_params["customer"] = existing_customer
    else:
        session_params["customer_email"] = user.get("email")

    try:
        checkout_session = (await stripe.checkout.Session.create_async(**session_params))
    except stripe.error.StripeError as e:
        logger.error(f"Team checkout Stripe error team_id={team_id} lead={user['user_id']}: {e}")
        raise HTTPException(status_code=400, detail=f"Stripe error: {str(e)}")

    # Persist team draft. handle_team_checkout_completed promotes status to "active".
    await db.teams.insert_one({
        "team_id": team_id,
        "team_name": payload.team_name,
        "team_lead_user_id": user["user_id"],
        "team_lead_email": user.get("email"),
        "seat_count": payload.seat_count,
        "billing_period": payload.billing_period,
        "account_level": payload.account_level,
        "per_seat_cents": quote["per_seat_cents"],
        "total_cents": quote["total_cents"],
        "pending_member_emails": member_emails,
        "member_user_ids": [user["user_id"]],  # lead occupies seat 1
        "reporting_hierarchy": {
            "enabled": True,
            "organization_leader_user_ids": [user["user_id"]],
            "auto_enroll_default_group": True,
            "groups": [{
                "group_id": legacy_reporting_group_id(team_id),
                "name": payload.team_name,
                "facilitator_user_ids": [user["user_id"]],
                "member_user_ids": [user["user_id"]],
            }],
        },
        "stripe_session_id": checkout_session.id,
        "stripe_subscription_id": None,
        "stripe_customer_id": None,
        "status": "draft",
        "business_setup": {
            "status": "required",
            "complete": False,
            "revision": 0,
            "interview_required": True,
            "interview": {
                "objective": "",
                "daily_commitments": "",
                "desired_results": "",
            },
            "profile": {"name": payload.team_name},
            "organization_leader_user_ids": [user["user_id"]],
            "teams": [],
            "groups": [],
            "visibility": None,
        },
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    })

    return {
        "url": checkout_session.url,
        "session_id": checkout_session.id,
        "team_id": team_id,
        "quote": quote,
    }


async def handle_team_checkout_completed(session_obj: Dict[str, Any], stripe_module) -> None:
    """Called by the central Stripe webhook when a `kind=team` checkout completes.

    Idempotent, re-running for the same session is a no-op once status == 'active'.
    """
    metadata = session_obj.get("metadata", {}) or {}
    team_id = metadata.get("team_id")
    if not team_id:
        return

    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team:
        logger.error(f"handle_team_checkout_completed: team {team_id} not found")
        return
    if team.get("status") == "active":
        return  # already processed

    sub_id = session_obj.get("subscription")
    customer_id = session_obj.get("customer")
    trial_end_iso = None
    sub_status = "trialing"
    if sub_id:
        try:
            sub = (await stripe_module.Subscription.retrieve_async(sub_id)).to_dict()
            sub_status = sub.get("status", "trialing")
            trial_end = sub.get("trial_end")
            if trial_end:
                trial_end_iso = datetime.fromtimestamp(trial_end, tz=timezone.utc).isoformat()
        except Exception:
            # Propagate to the webhook so Stripe retries an incomplete activation.
            raise

    # Generate pending invites for each member email
    pending_emails = team.get("pending_member_emails", [])
    invite_docs = []
    for email in pending_emails:
        invite_docs.append({
            **new_invite_fields(),
            "team_id": team_id,
            "team_name": team["team_name"],
            "email": email.lower(),
            "status": "pending",
            "invited_by_user_id": team["team_lead_user_id"],
            "created_at": datetime.now(timezone.utc).isoformat(),
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
        })
    if invite_docs:
        await db.team_invites.insert_many(invite_docs)

    account_level = metadata.get("account_level") or resolve_account_level(team)
    if account_level not in BUSINESS_ACCOUNT_LEVELS:
        account_level = "team"
    setup = team.get("business_setup") or {}
    setup.update({"status": "required", "complete": False})
    # Promote team to active
    await db.teams.update_one(
        {"team_id": team_id},
        {"$set": {
            "status": "active",
            "stripe_subscription_id": sub_id,
            "stripe_customer_id": customer_id,
            "stripe_subscription_status": sub_status,
            "trial_expires_at": trial_end_iso,
            "account_level": account_level,
            "subscription_tier": account_level,
            "business_setup": setup,
            "activated_at": datetime.now(timezone.utc).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }}
    )

    # Mark team lead's user record so middleware/UI can show team-admin affordances
    await db.users.update_one(
        {"user_id": team["team_lead_user_id"]},
        {"$set": {
            "team_id": team_id,
            "is_team_admin": True,
            "subscription_tier": account_level,
            "account_level": account_level,
            "business_setup_required": True,
            "business_setup_complete": False,
            "subscription_status": sub_status,
            "stripe_customer_id": customer_id,
            "stripe_subscription_id": sub_id,
            **({"trial_expires_at": trial_end_iso} if trial_end_iso else {}),
        }}
    )

    # Fire invite emails (best-effort)
    try:
        await _send_team_invites(team, invite_docs)
    except Exception as e:
        logger.error(f"Failed to send team invites for {team_id}: {e}")


@router.post("/api/teams/invite/{token}/magic-accept")
async def magic_accept_invite(token: str, response: Response = None):
    """Public, one-click team invite acceptance with auto-user-creation.

    Flow:
      1. Look up the invite by token. Validate (not expired, not accepted, not cancelled).
      2. Existing accounts must sign in normally and use authenticated acceptance.
         Otherwise create a passwordless user (`auth_type = "team_invite"`).
      3. Attach the user to the team (idempotent).
      4. Mark invite accepted.
      5. Return a fresh JWT so the frontend lands the recipient logged in.
    """
    invite = await find_invite(db.team_invites, token)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if invite["status"] == "cancelled":
        raise HTTPException(status_code=410, detail="This invite has been cancelled")
    if invite["status"] == "accepted":
        raise HTTPException(status_code=409, detail="This invite was already accepted")
    if invite["status"] != "pending":
        raise HTTPException(status_code=409, detail="Sign in to accept this invite")
    if _is_expired(invite):
        raise HTTPException(status_code=410, detail="This invite has expired")

    team = await db.teams.find_one({"team_id": invite["team_id"]}, {"_id": 0})
    if not team or team.get("status") != "active":
        raise HTTPException(status_code=400, detail="This team is not active")
    if len(team.get("member_user_ids", [])) >= team["seat_count"]:
        raise HTTPException(status_code=409, detail="This team has no open seats")

    email = invite["email"].strip().lower()
    user = await db.users.find_one(
        {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}, {"_id": 0}
    )
    if user:
        raise HTTPException(
            status_code=401,
            detail="Sign in with your invited email to accept this invite",
        )

    # A token can create a session only once, even under concurrent requests.
    claimed = await db.team_invites.find_one_and_update(
        {"token_hash": token_hash(token), "status": "pending"},
        {"$set": {"status": "accepting"}},
    )
    if not claimed:
        raise HTTPException(status_code=409, detail="Sign in to accept this invite")

    if not user:
        # Create a new passwordless user. They'll be able to set a password later
        # via the standard profile flow if they want.
        new_user_id = f"user_{uuid.uuid4().hex[:12]}"
        name = email.split("@")[0].replace(".", " ").title()
        new_user = {
            "user_id": new_user_id,
            "email": email,
            "name": name,
            "picture": None,
            "auth_type": "team_invite",
            "password_hash": None,
            "subscription_tier": resolve_account_level(team),
            "account_level": resolve_account_level(team),
            "signup_access_type": "team",
            "business_setup_required": False,
            "business_setup_complete": bool((team.get("business_setup") or {}).get("complete")),
            "subscription_status": team.get("stripe_subscription_status", "trialing"),
            "team_id": team["team_id"],
            "created_at": datetime.now(timezone.utc).isoformat(),
            "referrals_count": 0,
            "invitations_remaining": 0,
            "joined_via_team_invite": invite["team_id"],
        }
        await db.users.insert_one(new_user)
        user = new_user

        # Notify admins of the new signup (production-only, best-effort).
        try:
            from emails import schedule_admin_new_signup
            schedule_admin_new_signup(new_user, "team_invite")
        except Exception as e:
            logger.warning(f"teams: admin signup alert scheduling failed for {new_user_id}: {e}")

        # One-time welcome email (idempotent, best-effort), same shared sender
        # every signup path uses.
        try:
            from emails.welcome_sender import maybe_send_welcome_email
            await maybe_send_welcome_email(db, new_user_id, email, name)
        except Exception as e:
            logger.warning(f"teams: welcome email failed for {new_user_id}: {e}")

    # Attach to team (idempotent, addToSet won't double-add). Only the original
    # default group auto-enrols new seats; once a lead explicitly manages
    # reporting groups, access must be assigned deliberately.
    reporting_add: Dict[str, str] = {}
    if (team.get("reporting_hierarchy") or {}).get("auto_enroll_default_group"):
        reporting_add["reporting_hierarchy.groups.0.member_user_ids"] = user["user_id"]
    await db.teams.update_one(
        {"team_id": team["team_id"]},
        {
            "$addToSet": {
                "member_user_ids": user["user_id"],
                **reporting_add,
            },
            "$pull": {"pending_member_emails": email},
            "$set": {"updated_at": datetime.now(timezone.utc).isoformat()},
        },
    )
    await db.team_invites.update_one(
        {"token_hash": token_hash(token)},
        {"$set": {
            "status": "accepted",
            "accepted_at": datetime.now(timezone.utc).isoformat(),
            "accepted_by_user_id": user["user_id"],
        }},
    )
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "team_id": team["team_id"],
            "subscription_tier": resolve_account_level(team),
            "account_level": resolve_account_level(team),
            "business_setup_required": False,
            "business_setup_complete": bool((team.get("business_setup") or {}).get("complete")),
            "subscription_status": team.get("stripe_subscription_status", "trialing"),
        }},
    )
    # The response is built from a possibly pre-update user document; update its
    # in-memory account fields so the post-invite redirect is authoritative.
    user.update({
        "account_level": resolve_account_level(team),
        "is_account_owner": False,
        "business_setup_required": False,
        "business_setup_complete": bool((team.get("business_setup") or {}).get("complete")),
    })

    _schedule_admin_login_alert(user)
    result = _magic_response(user, invite)
    if response is not None:
        from services.browser_session_recovery import set_recovery_cookie
        set_recovery_cookie(response, result["auth_token"],
                            lambda token: jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM]))
    return result


def _magic_response(user: Dict[str, Any], invite: Dict[str, Any]) -> Dict[str, Any]:
    """Build the magic-accept payload: a usable JWT plus minimal user summary."""
    auth_token = jwt.encode(
        {
            "user_id": user["user_id"],
            "email": user["email"],
            "exp": datetime.now(timezone.utc) + timedelta(days=30),
            "iat": datetime.now(timezone.utc),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return {
        "auth_token": auth_token,
        "user": {
            "user_id": user["user_id"],
            "email": user["email"],
            "name": user.get("name"),
            "account_level": user.get("account_level", "individual"),
            # Invite recipients are seats, never billing owners.
            "is_account_owner": False,
            "business_setup_required": False,
            "business_setup_complete": bool(user.get("business_setup_complete", False)),
        },
        "team_id": invite["team_id"],
        "team_name": invite["team_name"],
    }


@router.get("/api/teams/invite/{token}")
async def get_invite(token: str):
    """Public, look up an invite by token so the accept page can show team_name."""
    invite = await find_invite(db.team_invites, token)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    return {
        "team_name": invite["team_name"],
        "email": invite["email"],
        "status": invite["status"],
        "expired": _is_expired(invite),
    }


@router.post("/api/teams/invite/{token}/accept")
async def accept_invite(token: str, request: Request):
    """Authenticated. Attach the current user to the team this invite belongs to."""
    user = await _get_user(request)
    invite = await find_invite(db.team_invites, token)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if str(user.get("email") or "").strip().lower() != str(invite["email"]).strip().lower():
        raise HTTPException(status_code=403, detail="Sign in with the email this invite was sent to")
    if invite["status"] == "accepted":
        if invite.get("accepted_by_user_id") != user["user_id"]:
            raise HTTPException(status_code=403, detail="This invite was accepted by another account")
        return {"team_id": invite["team_id"], "already_accepted": True}
    if invite["status"] not in {"pending", "accepting"}:
        raise HTTPException(status_code=410, detail="This invite is no longer available")
    if _is_expired(invite):
        raise HTTPException(status_code=410, detail="This invite has expired")

    team = await db.teams.find_one({"team_id": invite["team_id"]}, {"_id": 0})
    if not team or team.get("status") != "active":
        raise HTTPException(status_code=400, detail="This team is not active")

    if len(team.get("member_user_ids", [])) >= team["seat_count"]:
        raise HTTPException(status_code=409, detail="This team has no open seats")

    # Attach user; see magic-accept above for the reporting auto-enrol rule.
    reporting_add: Dict[str, str] = {}
    if (team.get("reporting_hierarchy") or {}).get("auto_enroll_default_group"):
        reporting_add["reporting_hierarchy.groups.0.member_user_ids"] = user["user_id"]
    await db.teams.update_one(
        {"team_id": team["team_id"]},
        {
            "$addToSet": {
                "member_user_ids": user["user_id"],
                **reporting_add,
            },
            "$pull": {"pending_member_emails": invite["email"]},
            "$set": {"updated_at": datetime.now(timezone.utc).isoformat()},
        },
    )
    await db.team_invites.update_one(
        {"token_hash": token_hash(token)},
        {"$set": {
            "status": "accepted",
            "accepted_at": datetime.now(timezone.utc).isoformat(),
            "accepted_by_user_id": user["user_id"],
        }},
    )
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "team_id": team["team_id"],
            "subscription_tier": resolve_account_level(team),
            "account_level": resolve_account_level(team),
            "business_setup_required": False,
            "business_setup_complete": bool((team.get("business_setup") or {}).get("complete")),
            "subscription_status": team.get("stripe_subscription_status", "trialing"),
        }},
    )
    return {
        "team_id": team["team_id"],
        "team_name": team["team_name"],
        "user": {
            "user_id": user["user_id"],
            "email": user.get("email"),
            "name": user.get("name"),
            "account_level": resolve_account_level(team),
            "is_account_owner": False,
            "business_setup_required": False,
            "business_setup_complete": bool((team.get("business_setup") or {}).get("complete")),
        },
    }


@router.get("/api/teams/me")
async def my_team(request: Request):
    """Return the current user's team membership (None if not in a team)."""
    user = await _get_user(request)
    team_id = user.get("team_id")
    if not team_id:
        return {"team": None}
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team:
        return {"team": None}
    is_admin = user["user_id"] == team["team_lead_user_id"]
    return {
        "team": {
            "team_id": team["team_id"],
            "team_name": team["team_name"],
            "seat_count": team["seat_count"],
            "filled_seats": len(team.get("member_user_ids", [])),
            "billing_period": team["billing_period"],
            "status": team["status"],
            "trial_expires_at": team.get("trial_expires_at"),
            "is_admin": is_admin,
        }
    }


def _public_reporting_hierarchy(team: Dict[str, Any]) -> Dict[str, Any]:
    """Client-safe hierarchy with a deterministic default for legacy teams."""
    has_stored = "reporting_hierarchy" in team
    stored = team.get("reporting_hierarchy") or {}
    groups = list(stored.get("groups") or []) if has_stored else [{
        "group_id": legacy_reporting_group_id(team["team_id"]),
        "name": team.get("team_name") or "Organization",
        "facilitator_user_ids": [team["team_lead_user_id"]],
        "member_user_ids": list(team.get("member_user_ids") or []),
    }]
    return {
        "organization_id": team["team_id"],
        "organization_name": team.get("team_name") or "Organization",
        "enabled": stored.get("enabled", True),
        "organization_leader_user_ids": list(
            stored.get("organization_leader_user_ids")
            or [team["team_lead_user_id"]]
        ),
        "groups": [{
            "group_id": g.get("group_id"),
            "name": g.get("name"),
            "facilitator_user_ids": list(g.get("facilitator_user_ids") or []),
            "member_user_ids": list(g.get("member_user_ids") or []),
        } for g in groups],
    }


@router.get("/api/teams/me/reporting-hierarchy")
async def get_reporting_hierarchy(request: Request):
    user = await _get_user(request)
    # The hierarchy contains every group's membership and role assignments. It is
    # management data, not a member directory, so reads follow the same admin gate
    # as writes rather than exposing unrelated groups to ordinary members.
    team = await _require_admin_team(user)
    hierarchy = _public_reporting_hierarchy(team)
    hierarchy["can_manage"] = True
    return {"reporting_hierarchy": hierarchy}


@router.put("/api/teams/me/reporting-hierarchy")
async def update_reporting_hierarchy(
    request: Request,
    payload: ReportingHierarchyPayload,
):
    """Organization lead only: assign report leaders, facilitators, and members."""
    user = await _get_user(request)
    team = await _require_admin_team(user)
    allowed = set(team.get("member_user_ids") or [])
    lead_id = team["team_lead_user_id"]
    leaders = list(dict.fromkeys([lead_id, *payload.organization_leader_user_ids]))
    if any(uid not in allowed for uid in leaders):
        raise HTTPException(
            status_code=400,
            detail="Every organization leader must be a current member",
        )

    groups: List[Dict[str, Any]] = []
    seen_ids = set()
    for raw in payload.groups:
        group_id = (raw.group_id or f"group_{uuid.uuid4().hex[:12]}").strip()
        if not group_id or group_id in seen_ids:
            raise HTTPException(
                status_code=400,
                detail="Reporting group ids must be unique",
            )
        seen_ids.add(group_id)
        facilitators = list(dict.fromkeys(raw.facilitator_user_ids))
        members = list(dict.fromkeys([*raw.member_user_ids, *facilitators]))
        if not facilitators:
            raise HTTPException(
                status_code=400,
                detail="Every reporting group needs a facilitator",
            )
        if any(uid not in allowed for uid in [*facilitators, *members]):
            raise HTTPException(
                status_code=400,
                detail="Reporting roles can only include current members",
            )
        groups.append({
            "group_id": group_id,
            "name": raw.name.strip(),
            "facilitator_user_ids": facilitators,
            "member_user_ids": members,
        })

    hierarchy = {
        "enabled": payload.enabled,
        "organization_leader_user_ids": leaders,
        "auto_enroll_default_group": False,
        "groups": groups,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "updated_by_user_id": user["user_id"],
    }
    await db.teams.update_one(
        {"team_id": team["team_id"]},
        {"$set": {
            "reporting_hierarchy": hierarchy,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    public = _public_reporting_hierarchy({**team, "reporting_hierarchy": hierarchy})
    public["can_manage"] = True
    return {"reporting_hierarchy": public}


# ============================================================
# Business account setup and role-scoped dashboard
# ============================================================
def _stable_id(value: Optional[str], prefix: str) -> str:
    value = str(value or "").strip()
    if not value:
        return f"{prefix}_{uuid.uuid4().hex[:12]}"
    if len(value) > 120 or any(ch.isspace() for ch in value):
        raise HTTPException(status_code=400, detail=f"Invalid {prefix} id")
    return value


def _stable_ids(values: List[str], allowed: set, label: str) -> List[str]:
    result: List[str] = []
    for value in values:
        uid = str(value or "").strip()
        if not uid or uid not in allowed:
            raise HTTPException(status_code=400, detail=f"Every {label} must be a current account member")
        if uid not in result:
            result.append(uid)
    return result


async def _require_business_owner(user: Dict[str, Any]) -> Dict[str, Any]:
    team_id = user.get("team_id")
    team = await db.teams.find_one({"team_id": team_id, "status": "active"}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Business account not found")
    if user.get("user_id") != team.get("team_lead_user_id"):
        raise HTTPException(status_code=403, detail="Only the billing owner can manage business setup")
    return team


def _business_setup(team: Dict[str, Any]) -> Dict[str, Any]:
    # Pre-business-account paid records have no setup document.  Read them as a
    # complete, non-persisted compatibility setup so existing customers are not
    # redirected into a new onboarding flow or lose reporting visibility.
    if "business_setup" not in team:
        owner = team.get("team_lead_user_id")
        members = list(dict.fromkeys([*(team.get("member_user_ids") or []), *([owner] if owner else [])]))
        hierarchy = team.get("reporting_hierarchy") or {}
        leaders = list(hierarchy.get("organization_leader_user_ids") or ([owner] if owner else []))
        legacy_groups = list(hierarchy.get("groups") or [])
        if not legacy_groups:
            legacy_groups = [{
                "group_id": legacy_reporting_group_id(team.get("team_id")),
                "name": team.get("team_name") or "Team",
                "facilitator_user_ids": [owner] if owner else [],
                "member_user_ids": members,
            }]
        level = resolve_account_level(team)
        unit_id = f"team_unit_{team.get('team_id')}"
        units = ([] if level == "group" else [{
            "team_unit_id": unit_id, "name": team.get("team_name") or "Team",
            "lead_user_ids": [owner] if owner else [],
            "member_user_ids": members,
        }])
        groups = [{
            "group_id": str(group.get("group_id") or legacy_reporting_group_id(team.get("team_id"))),
            "team_unit_id": unit_id if units else None,
            "name": group.get("name") or team.get("team_name") or "Group",
            "facilitator_user_ids": list(group.get("facilitator_user_ids") or ([owner] if owner else [])),
            "member_user_ids": list(group.get("member_user_ids") or members),
        } for group in legacy_groups if isinstance(group, dict)]
        return {
            "status": "complete", "complete": True,
            "revision": 0,
            "interview_required": False,
            "interview": {"objective": "", "daily_commitments": "", "desired_results": ""},
            "profile": {"name": team.get("team_name") or "Organization"},
            "organization_leader_user_ids": leaders, "teams": units, "groups": groups,
            "visibility": {
                "share_individual_progress_with_group": True,
                "share_group_progress_with_team": True,
                "share_team_progress_with_organization": True,
            },
        }
    setup = dict(team.get("business_setup") or {})
    setup.setdefault("status", "required")
    setup.setdefault("complete", False)
    setup.setdefault("revision", 0)
    # Completed records that predate the discovery interview remain exempt, but
    # an incomplete setup record still needs to finish the interview. Checkout
    # drafts set this explicitly; this default keeps partially configured
    # accounts from bypassing the new required discovery step.
    setup.setdefault("interview_required", not bool(setup.get("complete")))
    interview = setup.get("interview")
    setup["interview"] = {
        "objective": str((interview or {}).get("objective") or ""),
        "daily_commitments": str((interview or {}).get("daily_commitments") or ""),
        "desired_results": str((interview or {}).get("desired_results") or ""),
    }
    setup.setdefault("profile", {"name": team.get("team_name") or ""})
    setup.setdefault("organization_leader_user_ids", [team.get("team_lead_user_id")])
    setup.setdefault("teams", [])
    setup.setdefault("groups", [])
    setup.setdefault("visibility", None)
    return setup


def _setup_steps(team: Dict[str, Any], setup: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Frontend-stable checklist for the level's cumulative requirements."""
    level = resolve_account_level(team)
    interview = setup.get("interview") or {}
    interview_complete = not setup.get("interview_required", False) or all(
        bool(str(interview.get(key) or "").strip())
        for key in ("objective", "daily_commitments", "desired_results")
    )
    steps = [{"key": "interview", "label": "Shared direction", "complete": interview_complete},
             {"key": "profile", "label": "Business profile",
              "complete": bool((setup.get("profile") or {}).get("name"))}]
    if level == "organization":
        steps.append({"key": "organization_leaders", "label": "Organization leaders",
                      "complete": bool(setup.get("organization_leader_user_ids"))})
    if level in ("team", "organization"):
        steps.append({"key": "teams", "label": "Teams", "complete": bool(setup.get("teams"))})
    steps.extend([
        {"key": "groups", "label": "Groups", "complete": bool(setup.get("groups"))},
        {"key": "visibility", "label": "Visibility settings",
         "complete": isinstance(setup.get("visibility"), dict) and set(setup["visibility"]) == {
             "share_individual_progress_with_group", "share_group_progress_with_team",
             "share_team_progress_with_organization",
         }},
    ])
    return steps


async def _business_members(team: Dict[str, Any]) -> List[Dict[str, Any]]:
    return await db.users.find({"user_id": {"$in": team.get("member_user_ids", [])}},
                               {"_id": 0, "user_id": 1, "name": 1, "email": 1}).to_list(length=None)


def _validate_setup(team: Dict[str, Any], raw: BusinessSetupPayload) -> Dict[str, Any]:
    owner = team["team_lead_user_id"]
    allowed = set(team.get("member_user_ids") or []) | {owner}
    profile_name = " ".join(str(raw.profile.get("name") or "").split())
    leaders = _stable_ids(raw.organization_leader_user_ids, allowed, "organization leader")
    teams, groups, seen_teams, seen_groups = [], [], set(), set()
    for item in raw.teams:
        unit_id = _stable_id(item.team_unit_id, "team_unit")
        if unit_id in seen_teams:
            raise HTTPException(status_code=400, detail="Team unit ids must be unique")
        seen_teams.add(unit_id)
        leads = _stable_ids(item.lead_user_ids, allowed, "team lead")
        members = _stable_ids(item.member_user_ids, allowed, "team member")
        teams.append({"team_unit_id": unit_id, "name": " ".join(item.name.split()),
                      "lead_user_ids": leads, "member_user_ids": list(dict.fromkeys([*members, *leads]))})
    for item in raw.groups:
        group_id = _stable_id(item.group_id, "group")
        if group_id in seen_groups:
            raise HTTPException(status_code=400, detail="Group ids must be unique")
        seen_groups.add(group_id)
        unit_id = str(item.team_unit_id or "").strip() or None
        if unit_id and unit_id not in seen_teams:
            raise HTTPException(status_code=400, detail="Each group team_unit_id must reference a current team")
        facilitators = _stable_ids(item.facilitator_user_ids, allowed, "group facilitator")
        members = _stable_ids(item.member_user_ids, allowed, "group member")
        groups.append({"group_id": group_id, "team_unit_id": unit_id, "name": " ".join(item.name.split()),
                       "facilitator_user_ids": facilitators,
                       "member_user_ids": list(dict.fromkeys([*members, *facilitators]))})
    visibility = raw.visibility.model_dump() if raw.visibility else None
    profile = {"name": profile_name}
    description = " ".join(str(raw.profile.get("description") or "").split())
    if description:
        profile["description"] = description
    return {"profile": profile, "organization_leader_user_ids": leaders,
            "teams": teams, "groups": groups, "visibility": visibility}


def _normalized_interview(raw: Optional[BusinessInterviewPayload],
                          existing: Dict[str, Any]) -> Dict[str, str]:
    """Merge a partial resume save into the account's shared interview."""
    interview = {
        "objective": str((existing or {}).get("objective") or ""),
        "daily_commitments": str((existing or {}).get("daily_commitments") or ""),
        "desired_results": str((existing or {}).get("desired_results") or ""),
    }
    if raw is None:
        return interview
    for key, value in raw.model_dump(exclude_none=True).items():
        interview[key] = " ".join(str(value).split())
    return interview


def _setup_is_complete(team: Dict[str, Any], setup: Dict[str, Any]) -> Optional[str]:
    level, owner = resolve_account_level(team), team["team_lead_user_id"]
    if setup.get("interview_required", False):
        interview = setup.get("interview") or {}
        if not all(str(interview.get(key) or "").strip()
                   for key in ("objective", "daily_commitments", "desired_results")):
            return "The shared discovery interview (objective, daily commitments, and desired results) is required"
    if not (setup.get("profile") or {}).get("name"):
        return "A business profile name is required"
    if not isinstance(setup.get("visibility"), dict) or set(setup["visibility"]) != {
        "share_individual_progress_with_group", "share_group_progress_with_team",
        "share_team_progress_with_organization",
    }:
        return "All visibility settings must be explicitly selected"
    groups, teams, leaders = setup.get("groups") or [], setup.get("teams") or [], setup.get("organization_leader_user_ids") or []
    if not groups:
        return "At least one group is required"
    if level in ("team", "organization") and not teams:
        return "At least one team is required"
    if level == "organization" and not leaders:
        return "At least one organization leader is required"
    if level == "organization" and owner not in leaders:
        return "The owner must remain an organization leader"
    if teams and any(owner not in item.get("lead_user_ids", []) for item in teams):
        return "The owner must remain a lead for each team"
    if groups and any(owner not in item.get("facilitator_user_ids", []) for item in groups):
        return "The owner must remain a facilitator for each group"
    return None


def _setup_revision_filter(team: Dict[str, Any], revision: int) -> Dict[str, Any]:
    """Atomic match for both versioned and pre-version setup documents."""
    query: Dict[str, Any] = {"team_id": team["team_id"]}
    if "business_setup" not in team:
        query["business_setup"] = {"$exists": False}
    elif "revision" not in (team.get("business_setup") or {}):
        query["business_setup.revision"] = {"$exists": False}
    else:
        query["business_setup.revision"] = revision
    return query


def _business_setup_response(team: Dict[str, Any], setup: Dict[str, Any],
                             members: List[Dict[str, Any]]) -> Dict[str, Any]:
    """One stable setup contract for both initial reads and resumable saves."""
    return {
        "account_id": team["team_id"],
        "account_level": resolve_account_level(team),
        "revision": int(setup.get("revision", 0)),
        "setup_required": not bool(setup.get("complete")),
        "setup_complete": bool(setup.get("complete")),
        "interview_required": bool(setup.get("interview_required", False)),
        "interview": setup["interview"],
        "steps": _setup_steps(team, setup),
        "profile": setup["profile"],
        "organization_leader_user_ids": setup["organization_leader_user_ids"],
        "teams": setup["teams"],
        "groups": setup["groups"],
        "visibility": setup["visibility"],
        "members": members,
    }


@router.get("/api/business/setup")
async def get_business_setup(request: Request):
    user = await _get_user(request)
    team = await _require_business_owner(user)
    setup = _business_setup(team)
    members = await _business_members(team)
    return _business_setup_response(team, setup, members)


@router.put("/api/business/setup")
async def put_business_setup(request: Request, payload: BusinessSetupPayload):
    user = await _get_user(request)
    team = await _require_business_owner(user)
    normalized = _validate_setup(team, payload)
    existing_setup = _business_setup(team)
    revision = int(existing_setup.get("revision", 0))
    if payload.revision is None or payload.revision != revision:
        raise HTTPException(
            status_code=409,
            detail="This setup changed in another tab. Reload before saving again.",
        )
    setup = {**normalized,
             "interview": _normalized_interview(payload.interview, existing_setup.get("interview") or {}),
             # Preserve an explicit new-account requirement and every legacy
             # exemption rather than reclassifying an account on a later edit.
             "interview_required": bool(existing_setup.get("interview_required", False)),
              "revision": revision + 1,
             "status": "in_progress", "complete": False,
             "updated_at": datetime.now(timezone.utc).isoformat(), "updated_by_user_id": user["user_id"]}
    hierarchy = {"enabled": True, "organization_leader_user_ids": normalized["organization_leader_user_ids"],
                 "auto_enroll_default_group": False, "groups": normalized["groups"],
                 "updated_at": setup["updated_at"], "updated_by_user_id": user["user_id"]}
    result = await db.teams.update_one(_setup_revision_filter(team, revision), {"$set": {
        "business_setup": setup, "reporting_hierarchy": hierarchy, "team_name": normalized["profile"]["name"],
        "updated_at": setup["updated_at"],
    }})
    if not result.matched_count:
        raise HTTPException(
            status_code=409,
            detail="This setup changed in another tab. Reload before saving again.",
        )
    fresh = {**team, "business_setup": setup}
    return _business_setup_response(fresh, setup, await _business_members(fresh))


@router.post("/api/business/setup/complete")
async def complete_business_setup(request: Request):
    user = await _get_user(request)
    team = await _require_business_owner(user)
    setup = _business_setup(team)
    error = _setup_is_complete(team, setup)
    if error:
        raise HTTPException(status_code=400, detail=error)
    now = datetime.now(timezone.utc).isoformat()
    # One document update is atomic and preserves a resumable setup if validation fails.
    revision = int(setup.get("revision", 0))
    completion_filter = _setup_revision_filter(team, revision)
    completion_filter["team_lead_user_id"] = user["user_id"]
    result = await db.teams.update_one(completion_filter,
                                       {"$set": {"business_setup.complete": True, "business_setup.status": "complete",
                                                  "business_setup.revision": revision + 1,
                                                 "business_setup.completed_at": now, "updated_at": now}})
    if not result.matched_count:
        raise HTTPException(status_code=409, detail="Business account changed; reload setup")
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": {
        "business_setup_required": False, "business_setup_complete": True}})
    return {"account_id": team["team_id"], "setup_complete": True}


async def _scope_aggregate(member_ids: List[str]) -> Dict[str, int]:
    """Real, tenant-bounded totals for a dashboard scope."""
    ids = list(dict.fromkeys(member_ids))
    if not ids:
        return {"member_count": 0, "open_commitments": 0, "commitments_completed_today": 0,
                "sprints_completed_today": 0, "active_streaks": 0}
    now = datetime.now(timezone.utc)
    today_start_dt = datetime(now.year, now.month, now.day, tzinfo=timezone.utc)
    today_end_dt = today_start_dt + timedelta(days=1)
    today = today_start_dt.date().isoformat()
    open_commitments = await db.commitments.count_documents({"user_id": {"$in": ids}, "completed": False})
    completed_today = await db.commitments.count_documents({
        "user_id": {"$in": ids}, "completed": True,
        # Both historical ISO strings and newer BSON datetimes are in use.
        # End-exclusive bounds avoid counting tomorrow/future completions.
        "$or": [
            {"completed_at": {"$gte": today_start_dt, "$lt": today_end_dt}},
            {"completed_at": {"$gte": today_start_dt.isoformat(), "$lt": today_end_dt.isoformat()}},
        ],
    })
    sprints_today = await db.sprint_logs.count_documents(
        {"user_id": {"$in": ids}, "completed": True, "date": today})
    active_streaks = await db.users.count_documents(
        {"user_id": {"$in": ids}, "current_streak": {"$gt": 0}})
    return {"member_count": len(ids), "open_commitments": open_commitments,
            "commitments_completed_today": completed_today, "sprints_completed_today": sprints_today,
            "active_streaks": active_streaks}


@router.get("/api/business/weekly-report")
async def weekly_group_report(request: Request):
    from services.leader_weekly_report import get_report
    from pymongo.errors import PyMongoError
    user = await _get_user(request)
    team = await db.teams.find_one({"team_id": user.get("team_id"), "status": "active"}, {"_id": 0})
    if not team:
        raise HTTPException(403, detail="Active sponsored-group leadership required")
    try:
        report = await get_report(db, team, user)
    except PyMongoError as exc:
        logger.warning("Weekly group report unavailable: %s", type(exc).__name__)
        raise HTTPException(503, detail="The weekly report is unavailable. Please try again.") from exc
    from fastapi.responses import JSONResponse
    return JSONResponse(report, headers={"Cache-Control": "private, no-store"})


@router.get("/api/business/dashboard")
async def business_dashboard(request: Request):
    """Return only scopes the caller currently holds a role in.

    Membership and role checks are resolved from the account document, never
    caller-supplied scope IDs, so a member cannot enumerate another group.
    """
    user = await _get_user(request)
    team = await db.teams.find_one({"team_id": user.get("team_id"), "status": "active"}, {"_id": 0})
    if not team or user.get("user_id") not in set(team.get("member_user_ids") or []) | {team.get("team_lead_user_id")}:
        raise HTTPException(status_code=403, detail="Business account membership required")
    uid, level, setup = user["user_id"], resolve_account_level(team), _business_setup(team)
    if not setup.get("complete"):
        raise HTTPException(status_code=409, detail="Business setup must be completed before viewing dashboards")
    visibility = setup.get("visibility") or {}
    owner = uid == team.get("team_lead_user_id")
    leaders = set(setup.get("organization_leader_user_ids") or [])
    groups, units = setup.get("groups") or [], setup.get("teams") or []
    dashboards: List[Dict[str, Any]] = []
    roles: List[str] = ["account_owner"] if owner else []
    if uid in leaders:
        roles.append("organization_leader")
    if any(uid in (unit.get("lead_user_ids") or []) for unit in units):
        roles.append("team_lead")
    if any(uid in (group.get("facilitator_user_ids") or []) for group in groups):
        roles.append("group_facilitator")
    if any(uid in set(group.get("member_user_ids") or []) for group in groups):
        roles.append("group_member")

    async def add_dashboard(scope: str, scope_id: str, name: str, member_ids: List[str]) -> None:
        aggregate = await _scope_aggregate(member_ids)
        dashboards.append({"scope": scope, "scope_id": scope_id, "name": name,
                           **aggregate, "aggregate": aggregate})

    individual_to_group = visibility.get("share_individual_progress_with_group", False)
    group_to_team = visibility.get("share_group_progress_with_team", False)
    team_to_org = visibility.get("share_team_progress_with_organization", False)
    led_unit_ids = {
        unit.get("team_unit_id") for unit in units
        if uid in (unit.get("lead_user_ids") or [])
    }

    # A direct group role is the only way a facilitator/member can see a group.
    # Higher roles are traversing an actual group -> team edge, never seats.
    for group in groups:
        group_ids = list(dict.fromkeys([*(group.get("member_user_ids") or []), *(group.get("facilitator_user_ids") or [])]))
        direct = uid in group_ids
        unit_id = group.get("team_unit_id")
        upward = individual_to_group and group_to_team and (
            unit_id in led_unit_ids or owner or uid in leaders
        )
        if (direct and individual_to_group) or upward:
            await add_dashboard("group", group["group_id"], group["name"], group_ids)
    if level in ("team", "organization"):
        for unit in units:
            if not (individual_to_group and group_to_team):
                continue
            if owner or uid in leaders or uid in (unit.get("lead_user_ids") or []):
                child_ids: List[str] = []
                for group in groups:
                    if group.get("team_unit_id") == unit.get("team_unit_id"):
                        child_ids.extend(group.get("member_user_ids") or [])
                        child_ids.extend(group.get("facilitator_user_ids") or [])
                await add_dashboard("team", unit["team_unit_id"], unit["name"], child_ids)
    if level == "organization" and (owner or uid in leaders) and individual_to_group and group_to_team and team_to_org:
        organization_ids: List[str] = []
        configured_unit_ids = {unit.get("team_unit_id") for unit in units}
        for group in groups:
            if group.get("team_unit_id") in configured_unit_ids:
                organization_ids.extend(group.get("member_user_ids") or [])
                organization_ids.extend(group.get("facilitator_user_ids") or [])
        await add_dashboard("organization", team["team_id"],
                            (setup.get("profile") or {}).get("name") or team.get("team_name"),
                            organization_ids)
    return {
        "account": {"account_id": team["team_id"],
                    "name": (setup.get("profile") or {}).get("name") or team.get("team_name"),
                    "account_level": level, "setup_complete": bool(setup.get("complete")),
                    "interview": setup["interview"]},
        "viewer": {"is_account_owner": owner, "roles": roles},
        "dashboards": dashboards,
    }


@router.get("/api/teams/me/members")
async def my_team_members(request: Request):
    """Team admin only. Returns seats + member activity rollup + invite roster.

    Each member entry includes today's commitments + completion + current streak
    pulled from the same data model the solo dashboard uses.
    """
    user = await _get_user(request)
    team = await _require_admin_team(user)

    member_ids = team.get("member_user_ids", [])
    users = await db.users.find(
        {"user_id": {"$in": member_ids}},
        {
            "_id": 0,
            "user_id": 1,
            "email": 1,
            "name": 1,
            "current_streak": 1,
            "max_streak": 1,
            "last_login": 1,
            "total_sprints": 1,
            "picture": 1,
        },
    ).to_list(length=None)

    # Today's commitments per member (UTC date window, matches solo dashboard).
    today = datetime.now(timezone.utc).date().isoformat()
    today_start = f"{today}T00:00:00+00:00"
    today_end = f"{today}T23:59:59+00:00"
    today_pipeline = [
        {"$match": {
            "user_id": {"$in": member_ids},
            "due": "Today",  # cheap match; falls back to created_at below
        }},
        {"$group": {
            "_id": "$user_id",
            "total": {"$sum": 1},
            "completed": {"$sum": {"$cond": ["$completed", 1, 0]}},
        }},
    ]
    commit_rows = await db.commitments.aggregate(today_pipeline).to_list(length=None)
    commit_by_user = {r["_id"]: r for r in commit_rows}

    # Last sprint per member (visibility on whether they ran the rhythm today).
    sprint_pipeline = [
        {"$match": {
            "user_id": {"$in": member_ids},
            "completed": True,
        }},
        {"$sort": {"completed_at": -1}},
        {"$group": {
            "_id": "$user_id",
            "last_completed_at": {"$first": "$completed_at"},
            "today_count": {
                "$sum": {
                    "$cond": [
                        {"$and": [
                            {"$gte": ["$completed_at", today_start]},
                            {"$lte": ["$completed_at", today_end]},
                        ]},
                        1, 0,
                    ]
                }
            },
        }},
    ]
    sprint_rows = await db.sprint_logs.aggregate(sprint_pipeline).to_list(length=None)
    sprint_by_user = {r["_id"]: r for r in sprint_rows}

    enriched_members = []
    for u in users:
        uid = u["user_id"]
        c = commit_by_user.get(uid, {})
        s = sprint_by_user.get(uid, {})
        enriched_members.append({
            **u,
            "is_admin": uid == team["team_lead_user_id"],
            "todays_commitments_total": c.get("total", 0),
            "todays_commitments_completed": c.get("completed", 0),
            "todays_sprints_completed": s.get("today_count", 0),
            "last_completed_sprint_at": s.get("last_completed_at"),
        })
    # Sort: admin first, then most recent activity
    enriched_members.sort(
        key=lambda m: (
            0 if m["is_admin"] else 1,
            -(m.get("todays_sprints_completed") or 0),
            -(m.get("current_streak") or 0),
        )
    )

    invites = await db.team_invites.find(
        {"team_id": team["team_id"]},
        {"_id": 0, "invite_id": 1, "email": 1, "status": 1, "created_at": 1, "accepted_at": 1, "expires_at": 1}
    ).to_list(length=None)
    # Surface expired flag on each invite for the frontend.
    for inv in invites:
        inv.pop("token", None)
        inv["expired"] = _is_expired(inv) if inv.get("status") == "pending" else False

    filled = len(member_ids)
    return {
        "team_id": team["team_id"],
        "team_name": team["team_name"],
        "seat_count": team["seat_count"],
        "filled_seats": filled,
        "open_seats": max(0, team["seat_count"] - filled),
        "billing_period": team["billing_period"],
        "per_seat_cents": team.get("per_seat_cents"),
        "stripe_subscription_status": team.get("stripe_subscription_status"),
        "trial_expires_at": team.get("trial_expires_at"),
        "members": enriched_members,
        "invites": invites,
    }


@router.post("/api/teams/me/invite")
async def admin_add_invites(request: Request, payload: TeamInviteRequest):
    """Team admin only. Adds new invites for one or more emails and fires Brevo emails.

    Enforces seat count: filled + pending + new <= seat_count. The lead must grow
    seats first via /api/teams/me/seats/expand if they want to invite past the cap.
    """
    user = await _get_user(request)
    team = await _require_admin_team(user)

    new_emails = _clean_emails(payload.emails, exclude=user.get("email"))
    if not new_emails:
        raise HTTPException(status_code=400, detail="No valid emails to invite.")

    # De-dupe against already-pending invites for this team.
    existing = await db.team_invites.find(
        {"team_id": team["team_id"], "email": {"$in": new_emails}, "status": "pending"},
        {"_id": 0, "email": 1},
    ).to_list(length=None)
    existing_emails = {e["email"] for e in existing}
    new_emails = [e for e in new_emails if e not in existing_emails]
    if not new_emails:
        raise HTTPException(status_code=409, detail="All of those emails already have a pending invite.")

    # Seat math
    pending_count = await db.team_invites.count_documents(
        {"team_id": team["team_id"], "status": "pending"}
    )
    filled = len(team.get("member_user_ids", []))
    capacity = team["seat_count"] - filled - pending_count
    if len(new_emails) > capacity:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Not enough seats. You have {capacity} open seat(s) and tried to invite "
                f"{len(new_emails)}. Grow your seats first or remove pending invites."
            ),
        )

    invite_docs = [{
        **new_invite_fields(),
        "team_id": team["team_id"],
        "team_name": team["team_name"],
        "email": email,
        "status": "pending",
        "invited_by_user_id": user["user_id"],
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
    } for email in new_emails]
    await db.team_invites.insert_many(invite_docs)

    try:
        await _send_team_invites(team, invite_docs)
    except Exception as e:
        logger.error(f"Failed to send admin-added invites for team {team['team_id']}: {e}")

    return {"invited": [d["email"] for d in invite_docs]}


@router.post("/api/teams/me/invite/{token}/resend")
async def admin_resend_invite(token: str, request: Request):
    """Team admin only. Resends a pending invite email."""
    user = await _get_user(request)
    team = await _require_admin_team(user)
    invite = await db.team_invites.find_one(
        {"invite_id": token, "team_id": team["team_id"]}, {"_id": 0}
    )
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if invite["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Invite is {invite['status']}, not pending.")
    # If the invite is expired, refresh expiry on resend.
    if _is_expired(invite):
        new_expiry = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
        await db.team_invites.update_one(
            {"invite_id": token, "team_id": team["team_id"]},
            {"$set": {"expires_at": new_expiry}},
        )
        invite["expires_at"] = new_expiry
    try:
        await _send_team_invites(team, [invite])
    except Exception as e:
        logger.error(f"Failed to resend team invite: {type(e).__name__}")
        raise HTTPException(status_code=502, detail="Could not resend invite email")
    return {"resent": True, "email": invite["email"]}


@router.delete("/api/teams/me/invite/{token}")
async def admin_cancel_invite(token: str, request: Request):
    """Team admin only. Marks a pending invite as cancelled (token stops working)."""
    user = await _get_user(request)
    team = await _require_admin_team(user)
    result = await db.team_invites.update_one(
        {"invite_id": token, "team_id": team["team_id"], "status": "pending"},
        {"$set": {
            "status": "cancelled",
            "cancelled_at": datetime.now(timezone.utc).isoformat(),
            "cancelled_by_user_id": user["user_id"],
        }}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Pending invite not found")
    # Also remove the email from the team's pending_member_emails list, if present.
    invite = await db.team_invites.find_one({"invite_id": token, "team_id": team["team_id"]}, {"_id": 0, "email": 1})
    if invite:
        await db.teams.update_one(
            {"team_id": team["team_id"]},
            {"$pull": {"pending_member_emails": invite["email"]}},
        )
    return {"cancelled": True}


class SeatExpansionRequest(BaseModel):
    additional_seats: int = Field(..., ge=1, le=500)


@router.post("/api/teams/me/seats/expand")
async def admin_expand_seats(request: Request, payload: SeatExpansionRequest):
    """Team admin only. Grows the team's Stripe subscription quantity by N seats.

    Strategy: find the team's subscription, update the single line item's quantity,
    prorate on the current cycle. Updates Mongo on success. Stripe is the source
    of truth, if the API call fails, Mongo is not mutated.
    """
    import stripe

    user = await _get_user(request)
    team = await _require_admin_team(user)

    sub_id = team.get("stripe_subscription_id")
    if not sub_id:
        raise HTTPException(status_code=400, detail="This team has no active subscription yet")

    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable")
    stripe.api_key = api_key

    new_seat_count = team["seat_count"] + payload.additional_seats
    # Volume-tier price may change once we cross a threshold. Compute the new per-seat.
    new_per_seat = (
        per_seat_monthly_cents(new_seat_count)
        if team["billing_period"] == "monthly"
        else per_seat_annual_cents(new_seat_count)
    )

    try:
        sub = (await stripe.Subscription.retrieve_async(sub_id)).to_dict()
        items = sub.get("items", {}).get("data", [])
        if not items:
            raise HTTPException(status_code=500, detail="Stripe subscription has no line items")
        item_id = items[0]["id"]

        # If volume tier changed, swap the price_data; else just bump quantity.
        old_per_seat = team.get("per_seat_cents")
        if old_per_seat != new_per_seat:
            # Create a new inline price + update item to the new price + quantity.
            stripe.SubscriptionItem.modify(
                item_id,
                price_data={
                    "currency": "usd",
                    "product": items[0]["price"].get("product"),
                    "unit_amount": new_per_seat,
                    "recurring": {
                        "interval": "month" if team["billing_period"] == "monthly" else "year"
                    },
                },
                quantity=new_seat_count,
                proration_behavior="create_prorations",
            )
        else:
            stripe.SubscriptionItem.modify(
                item_id,
                quantity=new_seat_count,
                proration_behavior="create_prorations",
            )
    except stripe.error.StripeError as e:
        logger.error(f"Failed to expand seats for team {team['team_id']}: {e}")
        raise HTTPException(status_code=502, detail=f"Stripe error: {str(e)}")

    await db.teams.update_one(
        {"team_id": team["team_id"]},
        {"$set": {
            "seat_count": new_seat_count,
            "per_seat_cents": new_per_seat,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    return {
        "seat_count": new_seat_count,
        "per_seat_cents": new_per_seat,
        "added": payload.additional_seats,
    }


@router.post("/api/brokerages/rollout-request")
async def submit_brokerage_rollout(payload: BrokerageRolloutRequestPayload):
    """Public, capture a brokerage rollout inquiry. Persists + emails Peter."""
    doc = payload.model_dump()
    doc.update({
        "request_id": f"brk_{uuid.uuid4().hex[:10]}",
        "status": "new",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    await db.brokerage_rollout_requests.insert_one(doc)
    try:
        await _email_founder_brokerage_inquiry(doc)
    except Exception as e:
        logger.error(f"Failed to email founder about brokerage inquiry {doc['request_id']}: {e}")
    return {"request_id": doc["request_id"], "received": True}


# ============================================================
# Helpers
# ============================================================
def _clean_emails(emails: List[str], exclude: Optional[str] = None) -> List[str]:
    out: List[str] = []
    seen = set()
    for e in emails or []:
        e2 = (e or "").strip().lower()
        if not e2 or "@" not in e2:
            continue
        if exclude and e2 == (exclude or "").lower():
            continue
        if e2 in seen:
            continue
        seen.add(e2)
        out.append(e2)
    return out


def _is_expired(invite: Dict[str, Any]) -> bool:
    try:
        expires_at = datetime.fromisoformat(invite["expires_at"].replace("Z", "+00:00"))
        return expires_at < datetime.now(timezone.utc)
    except (ValueError, KeyError):
        return False


async def _require_admin_team(user: Dict[str, Any]) -> Dict[str, Any]:
    team_id = user.get("team_id")
    if not team_id:
        raise HTTPException(status_code=404, detail="You are not part of a team")
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    if user["user_id"] != team["team_lead_user_id"]:
        raise HTTPException(status_code=403, detail="Team admin access required")
    return team


async def _send_team_invites(team: Dict[str, Any], invites: List[Dict[str, Any]]) -> None:
    """Fire one Brevo email per pending invite. Best-effort: logs and continues on failure."""
    if not invites:
        return
    try:
        from emails.service import BrevoEmailService, EmailRecipient
    except Exception as e:
        logger.error(f"Could not import BrevoEmailService: {e}")
        return
    service = BrevoEmailService()
    base = os.environ.get("PUBLIC_BACKEND_URL", "https://upsprint.io").rstrip("/")
    lead_name = (team.get("team_lead_email") or "").split("@")[0].title()
    for inv in invites:
        delivery_token = secrets.token_urlsafe(32)
        await db.team_invites.update_one(
            {"invite_id": inv["invite_id"], "team_id": team["team_id"]},
            {"$set": {"token_hash": token_hash(delivery_token)}, "$unset": {"token": ""}},
        )
        accept_url = f"{base.replace('/api', '')}/teams/accept/{delivery_token}"
        if "/api" in base:
            accept_url = f"{base.split('/api')[0]}/teams/accept/{delivery_token}"
        subject = f"{lead_name} invited you to UpSprint.io · {team['team_name']}"
        html = _render_invite_html(team_name=team["team_name"], inviter=lead_name, accept_url=accept_url)
        service.send_email(
            to=[EmailRecipient(email=inv["email"])],
            subject=subject,
            html_content=html,
            tags=["team-invite"],
        )


def _render_invite_html(team_name: str, inviter: str, accept_url: str) -> str:
    return f"""
<!doctype html>
<html><body style="margin:0;background:#FDFAF4;font-family:Georgia, serif;color:#2C2410;">
  <div style="max-width:560px;margin:0 auto;padding:48px 32px;">
    <h1 style="font-size:28px;font-weight:600;margin:0 0 24px 0;line-height:1.2;">
      {inviter} invited you to <span style="color:#C15E5F;">UpSprint.io</span>.
    </h1>
    <p style="font-size:16px;line-height:1.7;margin:0 0 16px 0;">
      You have been added to the <strong>{team_name}</strong> team room on <span style="color:#C15E5F;">UpSprint.io</span>.
      The day runs on six 90-minute sprints. The work that closes business is on the calendar.
      Your team lead can see your daily commitments. You can see theirs.
    </p>
    <p style="margin:32px 0;">
      <a href="{accept_url}" style="display:inline-block;background:#AD893E;color:#fff;
        padding:14px 28px;border-radius:9999px;text-decoration:none;font-weight:500;">
        Accept your seat
      </a>
    </p>
    <p style="font-size:14px;color:#7a6a45;margin:24px 0 0 0;">
      This link is for {inviter}'s team. If you weren't expecting it, ignore this email.
    </p>
  </div>
</body></html>"""


async def _email_founder_brokerage_inquiry(doc: Dict[str, Any]) -> None:
    try:
        from emails.service import BrevoEmailService, EmailRecipient
    except Exception:
        return
    service = BrevoEmailService()
    lines = [
        "<p><strong>New brokerage rollout inquiry</strong></p>",
        f"<p><strong>Brokerage:</strong> {doc.get('brokerage_name')}</p>",
        f"<p><strong>Contact:</strong> {doc.get('contact_name')} &lt;{doc.get('contact_email')}&gt;</p>",
    ]
    if doc.get("contact_phone"):
        lines.append(f"<p><strong>Phone:</strong> {doc['contact_phone']}</p>")
    if doc.get("office_count"):
        lines.append(f"<p><strong>Offices:</strong> {doc['office_count']}</p>")
    if doc.get("agent_count"):
        lines.append(f"<p><strong>Agents:</strong> {doc['agent_count']}</p>")
    if doc.get("notes"):
        lines.append(f"<p><strong>Notes:</strong></p><p>{doc['notes']}</p>")
    lines.append(f"<p style='color:#7a6a45;font-size:12px;'>Request ID: {doc.get('request_id')}</p>")
    html = "<div style='font-family:Georgia,serif;color:#2C2410;'>" + "".join(lines) + "</div>"
    service.send_email(
        to=[EmailRecipient(email=SUPPORT_EMAIL, name="Peter")],
        subject=f"Brokerage inquiry · {doc.get('brokerage_name')}",
        html_content=html,
        tags=["brokerage-inquiry"],
    )

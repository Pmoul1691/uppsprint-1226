"""
Promo code redemption, POST /api/promo/redeem.

Supported codes (see PROMO_CODES):
  - BETA26     → 6 months free (a "trialing" grant that auto-expires).
  - KICKSTARTER → permanent Pro access, forever (an "active"/"pro" grant that never
                  expires).
  - FGR        → retired; Fulton Grace now uses verified-email organization access
                 (an "active"/"pro" grant restricted by email domain).

Why a "trialing" + trial_expires_at grant for BETA26 (and NOT a "pro" tier):
  /api/auth/me (server_legacy_routes.py) is the ONLY enforcement path. It auto-flips
  users whose subscription_status is "trialing"/"needs_checkout" to "expired"
  (+ requires_checkout) once trial_expires_at passes. Reusing the trial machinery
  gives exactly "6 months free, then the normal paywall" with zero new enforcement
  code, and matches the shape of a freshly-created trial user.

Why an "active"/"pro" grant for KICKSTARTER (permanent):
  /api/auth/me only downgrades users who are "trialing"/"needs_checkout" with a past
  trial_expires_at, and only gates statuses in {expired, canceled, incomplete_expired,
  unpaid}. An "active" user with NO trial_expires_at is therefore never gated and
  never expired, i.e. Pro forever. The grant clears trial_expires_at so a prior trial
  can't later flip them to expired.

Guards:
  - auth required (Bearer JWT for magic-link/email users OR session_token cookie for
    Google OAuth users)
  - code must be a known promo code (case-insensitive)
  - per-code redeem window (BETA26 ended 2026-08-11 UTC; KICKSTARTER and ONEDAY retired 2026-11-11)
  - idempotent per code via the promo_code_redeemed field (no double / extended grant)
  - refuse anyone with an active Stripe subscription, the Stripe webhook is
    authoritative for their status
  - never let a weaker (trial) code downgrade someone who already has permanent access
  - enforce any per-code email-domain restriction (FGR is @fultongrace.com only)
"""
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from datetime import datetime, timezone, timedelta
import os
import logging
import jwt

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/promo", tags=["promo"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"

# Each code defines how it grants access. "kind" drives the patch written to the user.
#   trial       → subscription_status="trialing", expires after free_days
#   pro_forever → subscription_status="active", subscription_tier="pro", never expires
PROMO_CODES = {
    "BETA26": {
        "kind": "trial",
        "free_months": 6,
        "free_days": 183,  # ~6 months
        # Redeemable through August 10, 2026 (UTC), same gate as the sprint-rooms promo.
        "redeem_until": datetime(2026, 8, 11, tzinfo=timezone.utc),
        "message": "6 months free unlocked, welcome to UpSprint.io!",
    },
    "KICKSTARTER": {
        "kind": "pro_forever",
        "free_months": None,
        # Retired 2026-11-11: the code was public in source, so anyone could
        # claim lifetime Pro. Existing grants are unaffected.
        "redeem_until": datetime(2026, 11, 11, tzinfo=timezone.utc),
        "message": "Pro access unlocked for life, welcome to UpSprint.io!",
    },
    "FGR": {
        "kind": "pro_forever",
        "free_months": None,
        "redeem_until": None,  # no deadline
        # Restricted to Fulton Grace staff, only @fultongrace.com emails may redeem.
        "email_domain": "fultongrace.com",
        "message": "Pro access unlocked for life, welcome to UpSprint.io!",
    },
    "ONEDAY": {
        "kind": "pro_forever",
        "free_months": None,
        # Retired 2026-11-11: use the HMAC monthly OneDay codes instead.
        # Existing grants and memberships are unaffected.
        "redeem_until": datetime(2026, 11, 11, tzinfo=timezone.utc),
        "cohort": "oneday",
        "message": "OneDay access unlocked, welcome to UpSprint.io!",
    },
}


class RedeemBody(BaseModel):
    code: str


async def _get_user(request: Request) -> dict:
    """Authenticate via Bearer JWT or session_token cookie.

    Magic-link / email users carry a JWT in localStorage; Google OAuth users carry a
    session_token cookie. Support both so every signup path can redeem.
    """
    token = None
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        token = auth.split(" ", 1)[1].strip()

    # Bearer JWT path
    if token:
        try:
            payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = payload.get("user_id")
            if uid:
                u = await db.users.find_one({"user_id": uid}, {"_id": 0})
                if u:
                    return u
        except jwt.PyJWTError:
            pass  # not a JWT, fall through and try it as a session token

    # Session-token path (Google OAuth cookie, or a session token sent as Bearer)
    session_token = request.cookies.get("session_token") or token
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    sess = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not sess:
        raise HTTPException(status_code=401, detail="Invalid session")

    exp = sess.get("expires_at")
    if isinstance(exp, str):
        exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
    if exp is not None:
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < datetime.now(timezone.utc):
            raise HTTPException(status_code=401, detail="Session expired")

    u = await db.users.find_one({"user_id": sess["user_id"]}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    return u


def _build_patch(code: str, cfg: dict, now: datetime) -> dict:
    """The user-doc fields to $set for a successful redemption of `code`."""
    patch = {
        "promo_code_redeemed": code,
        "promo_redeemed_at": now.isoformat(),
    }
    if cfg["kind"] == "trial":
        patch["subscription_status"] = "trialing"
        patch["subscription_tier"] = "trial"
        patch["trial_expires_at"] = (now + timedelta(days=cfg["free_days"])).isoformat()
    elif cfg["kind"] == "pro_forever":
        patch["subscription_status"] = "active"
        patch["subscription_tier"] = "pro"
        # Clear any prior trial so /auth/me can never flip this user to "expired".
        patch["trial_expires_at"] = None
    if cfg.get("cohort") == "oneday":
        # Deliberately separate from team_id: this is durable cohort membership,
        # not an organization relationship, and must survive plan changes.
        patch["oneday_cohort_member"] = True
        patch["oneday_cohort_joined_at"] = now.isoformat()
        patch["oneday_role"] = "student"
    return patch


def _state_response(code: str, cfg: dict, user: dict, already: bool) -> dict:
    return {
        "ok": True,
        "already_redeemed": already,
        "code": code,
        "kind": cfg["kind"],
        "message": cfg.get("message"),
        "free_months": cfg.get("free_months"),
        "subscription_status": user.get("subscription_status"),
        "subscription_tier": user.get("subscription_tier"),
        "trial_expires_at": user.get("trial_expires_at"),
    }


@router.post("/redeem")
async def redeem_promo(body: RedeemBody, request: Request):
    """Redeem a promo code (see PROMO_CODES)."""
    user = await _get_user(request)

    code = (body.code or "").strip().upper()
    if code == "FGR":
        raise HTTPException(410, "Fulton Grace now uses verified work email access, not a promo code.")
    cfg = PROMO_CODES.get(code)
    if not cfg:
        raise HTTPException(status_code=400, detail="That promo code isn't valid.")

    now = datetime.now(timezone.utc)
    redeem_until = cfg.get("redeem_until")
    if redeem_until and now >= redeem_until:
        raise HTTPException(status_code=410, detail="This promo has ended.")

    if cfg.get("cohort") == "oneday":
        existing_membership = await db.oneday_memberships.find_one(
            {"user_id": user["user_id"]},
            {"_id": 0, "status": 1},
        )
        if existing_membership and existing_membership.get("status") != "active":
            raise HTTPException(
                status_code=403,
                detail="Your OneDay membership is inactive. Please contact a OneDay administrator.",
            )

    # Some codes are restricted to a specific email domain (e.g. a company comp like
    # FGR for Fulton Grace). The "@" prefix prevents suffix spoofing (e.g.
    # "x@evil-fultongrace.com" does NOT match "@fultongrace.com"). Fail closed.
    required_domain = cfg.get("email_domain")
    if required_domain:
        email = (user.get("email") or "").strip().lower()
        if not email.endswith("@" + required_domain.lower()):
            raise HTTPException(
                status_code=403,
                detail=f"This code is only available to {required_domain} email addresses.",
            )

    # Idempotent, already redeemed THIS code: return current state, never re-grant.
    if user.get("promo_code_redeemed") == code:
        if cfg.get("cohort") == "oneday":
            await db.oneday_memberships.update_one(
                {"user_id": user["user_id"]},
                {"$setOnInsert": {
                    "user_id": user["user_id"], "role": "student",
                    "status": "active",
                     "setup_required": True,
                    "joined_at": user.get("oneday_cohort_joined_at") or now.isoformat(),
                    "source": "promo",
                }},
                upsert=True,
            )
        return _state_response(code, cfg, user, already=True)

    # Don't clobber a real paying Stripe subscriber, their webhook is authoritative.
    # Cohort codes may still add membership; they simply leave billing untouched.
    paid_subscriber = bool(user.get("stripe_subscription_id"))
    if paid_subscriber and not cfg.get("cohort"):
        raise HTTPException(
            status_code=409,
            detail="You already have an active subscription, so this code isn't needed.",
        )

    # Never let a weaker (trial) code downgrade someone who already has full access
    # (e.g. a KICKSTARTER lifetime grant or any other "active" user).
    if cfg["kind"] == "trial" and user.get("subscription_status") == "active":
        raise HTTPException(
            status_code=409,
            detail="You already have full access, so this code isn't needed.",
        )

    patch = _build_patch(code, cfg, now)
    if cfg.get("cohort") == "oneday" and not existing_membership:
        patch["oneday_setup_required"] = True
    if paid_subscriber:
        for field in ("subscription_status", "subscription_tier", "trial_expires_at"):
            patch.pop(field, None)
    # Conditional update, only writes if this exact code isn't already redeemed, so two
    # concurrent requests can never both grant (or extend) the same code.
    res = await db.users.update_one(
        {"user_id": user["user_id"], "promo_code_redeemed": {"$ne": code}},
        {"$set": patch},
    )
    if res.matched_count == 0:
        # A concurrent request won the race, return existing state, never re-grant.
        fresh = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0}) or user
        return _state_response(code, cfg, fresh, already=True)

    if cfg.get("cohort") == "oneday":
        await db.oneday_memberships.update_one(
            {"user_id": user["user_id"]},
            {"$setOnInsert": {
                    "user_id": user["user_id"], "role": "student",
                    "status": "active",
                     "setup_required": True,
                    "joined_at": now.isoformat(), "source": "promo",
            }},
            upsert=True,
        )

    logger.info(f"promo {code} redeemed by {user.get('email')} → {cfg['kind']}")

    return _state_response(code, cfg, {**user, **patch}, already=False)

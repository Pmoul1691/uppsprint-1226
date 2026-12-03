"""
Referral engine: one permanent personal link per user, idempotent attribution,
and a config-driven, fraud-aware reward.

Design
------
* Every user owns one `referral_code` and a permanent link  https://<base>/r/<code>.
* When someone signs up through a link we write ONE row to `db.referrals`
  (unique on invitee_id) so a retried/duplicated signup can never double-count.
* A referral is "qualified" the moment it counts toward a reward. The trigger is
  configurable:
      REFERRAL_REWARD_TRIGGER = "signup"        -> qualifies immediately (default)
      REFERRAL_REWARD_TRIGGER = "first_sprint"  -> qualifies on first sprint
                                                   (call qualify_on_first_sprint)
* Reward is referrer-only and config-driven so the value can change WITHOUT a
  code change:
      REFERRAL_MONTHS_PER_GRANT    (M, default 1)
      REFERRAL_REFERRALS_PER_GRANT (N, default 1)  -> M months per N qualified
      REFERRAL_MILESTONES          (JSON, e.g. [{"at":10,"months":3}] one-time)
      REFERRAL_REWARD_CAP_MONTHS   (optional total cap)
  earned_months(count) = (count // N) * M + sum(milestone.months where count>=at)
* Crediting is GATED by REFERRAL_REWARDS_ENABLED (default off) so attribution can
  ship and be measured before the economics are switched on. Granting is
  idempotent: we only ever apply (earned - already_granted).
"""
from __future__ import annotations

import json
import logging
import os
import secrets
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)


# --------------------------------------------------------------------------- #
# Config (env-overridable, no code change required)
# --------------------------------------------------------------------------- #
def _int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def _bool_env(name: str, default: bool = False) -> bool:
    return (os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"})


def _milestones() -> list[dict]:
    raw = os.getenv("REFERRAL_MILESTONES", "").strip()
    if not raw:
        return []
    try:
        data = json.loads(raw)
        return [m for m in data if isinstance(m, dict) and "at" in m and "months" in m]
    except (ValueError, TypeError):
        logger.warning("REFERRAL_MILESTONES is not valid JSON; ignoring")
        return []


def get_reward_config() -> Dict[str, Any]:
    """Live reward config. Read fresh so env changes take effect on next signup."""
    return {
        "enabled": _bool_env("REFERRAL_REWARDS_ENABLED", False),
        "trigger": (os.getenv("REFERRAL_REWARD_TRIGGER", "signup").strip().lower() or "signup"),
        "months_per_grant": max(0, _int_env("REFERRAL_MONTHS_PER_GRANT", 1)),
        "referrals_per_grant": max(1, _int_env("REFERRAL_REFERRALS_PER_GRANT", 1)),
        "milestones": _milestones(),
        "cap_months": _int_env("REFERRAL_REWARD_CAP_MONTHS", 0),  # 0 == no cap
    }


def earned_months(qualified_count: int, cfg: Optional[Dict[str, Any]] = None) -> int:
    """Total free months a referrer has earned for `qualified_count` referrals."""
    cfg = cfg or get_reward_config()
    n = max(1, int(cfg.get("referrals_per_grant", 1)))
    m = max(0, int(cfg.get("months_per_grant", 0)))
    months = (qualified_count // n) * m
    for milestone in cfg.get("milestones", []):
        try:
            if qualified_count >= int(milestone["at"]):
                months += int(milestone["months"])
        except (KeyError, TypeError, ValueError):
            continue
    cap = int(cfg.get("cap_months", 0) or 0)
    if cap > 0:
        months = min(months, cap)
    return months


# --------------------------------------------------------------------------- #
# Link helpers
# --------------------------------------------------------------------------- #
def generate_referral_code() -> str:
    return secrets.token_urlsafe(8)


def referral_base_url() -> str:
    return (os.getenv("REFERRAL_BASE_URL", "https://upsprint.io").strip().rstrip("/")) or "https://upsprint.io"


def referral_link(code: str) -> str:
    return f"{referral_base_url()}/r/{code}"


# --------------------------------------------------------------------------- #
# Attribution (write one idempotent row per invitee)
# --------------------------------------------------------------------------- #
async def link_referral(
    db,
    referral_code: Optional[str],
    invitee_id: str,
    invitee_email: Optional[str] = None,
) -> Optional[str]:
    """Attribute `invitee_id` to the owner of `referral_code`.

    Idempotent: a unique index on invitee_id means a duplicate signup is a no-op.
    Returns the referrer's user_id when a valid, non-self referral was recorded
    (or already existed), else None. Self-referrals and unknown codes are ignored.
    """
    code = (referral_code or "").strip()
    if not code:
        return None

    referrer = await db.users.find_one({"referral_code": code}, {"_id": 0, "user_id": 1})
    if not referrer or referrer.get("user_id") == invitee_id:
        return None
    referrer_id = referrer["user_id"]

    cfg = get_reward_config()
    status = "qualified" if cfg["trigger"] != "first_sprint" else "pending"
    now = datetime.now(timezone.utc).isoformat()

    try:
        await db.referrals.insert_one({
            "referrer_id": referrer_id,
            "referrer_code": code,
            "invitee_id": invitee_id,
            "invitee_email": invitee_email,
            "status": status,
            "trigger": cfg["trigger"],
            "created_at": now,
            "qualified_at": now if status == "qualified" else None,
        })
    except Exception as e:
        # Duplicate-key (invitee already attributed) or transient write error:
        # treat as already-linked, do not double count.
        if "duplicate key" not in str(e).lower():
            logger.warning(f"referral link insert failed for invitee={invitee_id}: {e}")
        return referrer_id

    # Stamp the invitee with who referred them (display + downstream joins).
    try:
        await db.users.update_one({"user_id": invitee_id}, {"$set": {"referred_by": referrer_id}})
    except Exception as e:
        logger.warning(f"referral referred_by stamp failed for invitee={invitee_id}: {e}")

    if status == "qualified":
        await _recompute_and_grant(db, referrer_id, cfg)
    return referrer_id


async def qualify_on_first_sprint(db, invitee_id: str) -> None:
    """Promote a 'pending' referral to 'qualified' when the invitee finishes
    their first sprint. No-op unless the trigger is configured to first_sprint."""
    res = await db.referrals.find_one_and_update(
        {"invitee_id": invitee_id, "status": "pending"},
        {"$set": {"status": "qualified", "qualified_at": datetime.now(timezone.utc).isoformat()}},
        return_document=False,
    )
    if res:
        await _recompute_and_grant(db, res["referrer_id"])


async def _recompute_and_grant(db, referrer_id: str, cfg: Optional[Dict[str, Any]] = None) -> None:
    """Recompute a referrer's qualified count + earned months and grant the delta.

    Idempotent AND atomic. The credit is applied with a compare-and-swap on
    ``referral_months_granted`` so two concurrent qualifying signups can never both
    apply the same delta (each pass only writes if that field is still what we read).

    Timed Pro is granted through the TRIAL machinery
    (``subscription_status="trialing"`` + a future ``trial_expires_at``) because
    /api/auth/me is the ONLY path that enforces expiry, it flips an expired trial
    back to free/active. (The legacy ``pro_credit_expires_at`` field is read nowhere,
    so granting via it gave free-forever Pro; we no longer touch it.) We never mutate
    a paying Stripe subscriber (the webhook owns their status) or a permanent ``pro``
    user (don't downgrade lifetime access), those still accrue the months for display.
    """
    cfg = cfg or get_reward_config()

    # Compare-and-swap retry loop. Each pass RE-READS BOTH the qualified count and
    # the referrer's already-granted months, then applies the still-owed delta ONLY
    # if referral_months_granted is unchanged. Recomputing the count *inside* the
    # loop is essential: two concurrent qualifying signups can each initially see a
    # stale count; the one that loses the CAS must re-count (not reuse a stale
    # target) or the second referral is silently never credited.
    for _attempt in range(5):
        qualified = await db.referrals.count_documents(
            {"referrer_id": referrer_id, "status": "qualified"}
        )

        referrer = await db.users.find_one({"user_id": referrer_id}, {"_id": 0})
        if not referrer:
            return

        # Keep the denormalized count fresh for display regardless of rewards toggle.
        if int(referrer.get("referrals_count", 0) or 0) != qualified:
            await db.users.update_one(
                {"user_id": referrer_id}, {"$set": {"referrals_count": qualified}}
            )

        if not cfg.get("enabled"):
            return  # attribution counts now; crediting waits on the economics switch.

        target = earned_months(qualified, cfg)
        already = int(referrer.get("referral_months_granted", 0) or 0)
        delta = target - already
        if delta <= 0:
            return

        set_fields: Dict[str, Any] = {"referral_months_granted": target}
        inc_fields: Dict[str, Any] = {"pro_credits_months": delta}

        # Only convert the reward into live Pro access for users we can safely give a
        # timed free trial to. A paying Stripe subscriber's status is owned by the
        # webhook; a permanent "pro" grant (e.g. a lifetime promo) must never be
        # downgraded to a now-expiring trial. Those users still bank the months for
        # display, but their subscription is left untouched.
        grantable = (
            not referrer.get("stripe_subscription_id")
            and referrer.get("subscription_tier") != "pro"
        )
        if grantable:
            base = datetime.now(timezone.utc)
            existing = referrer.get("trial_expires_at")
            if existing:
                try:
                    parsed = datetime.fromisoformat(str(existing).replace("Z", "+00:00"))
                    if parsed.tzinfo is None:
                        parsed = parsed.replace(tzinfo=timezone.utc)
                    if parsed > base:
                        base = parsed
                except (ValueError, TypeError):
                    pass
            set_fields["subscription_status"] = "trialing"
            set_fields["subscription_tier"] = "trial"
            set_fields["trial_expires_at"] = (base + timedelta(days=30 * delta)).isoformat()

        # CAS filter: `{field: N}` does NOT match docs where the field is absent, so
        # the from-zero case (new referrers) must also match missing/null.
        if already == 0:
            cas = {"user_id": referrer_id, "$or": [
                {"referral_months_granted": 0},
                {"referral_months_granted": None},
            ]}
        else:
            cas = {"user_id": referrer_id, "referral_months_granted": already}

        res = await db.users.update_one(cas, {"$inc": inc_fields, "$set": set_fields})
        if res.modified_count == 1:
            logger.info(
                f"referral reward: +{delta}mo to {referrer_id} "
                f"(qualified={qualified}, total={target}mo, applied_to_access={grantable})"
            )
            return
        # Lost the CAS race, another writer advanced referral_months_granted. Retry.
    logger.warning(f"referral grant CAS exhausted retries for referrer={referrer_id}")


# --------------------------------------------------------------------------- #
# Read model for in-app + email surfacing
# --------------------------------------------------------------------------- #
async def get_referral_stats(db, user: Dict[str, Any]) -> Dict[str, Any]:
    """Personal referral link + signup count + months earned, for a user doc."""
    user_id = user["user_id"]
    code = user.get("referral_code")
    if not code:
        # Backfill a code for any legacy user that predates referral codes.
        code = generate_referral_code()
        await db.users.update_one({"user_id": user_id}, {"$set": {"referral_code": code}})

    qualified = await db.referrals.count_documents({"referrer_id": user_id, "status": "qualified"})
    pending = await db.referrals.count_documents({"referrer_id": user_id, "status": "pending"})
    cfg = get_reward_config()
    return {
        "referral_code": code,
        "referral_link": referral_link(code),
        "signups": qualified,
        "pending": pending,
        "months_earned": int(user.get("referral_months_granted", 0) or 0),
        "rewards_enabled": bool(cfg.get("enabled")),
        "reward_trigger": cfg.get("trigger"),
    }

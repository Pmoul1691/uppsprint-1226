"""
Stripe catalog, Products/Prices are the source of truth for subscription pricing.

Why this exists
---------------
Historically the app sent inline ``price_data`` on every Checkout Session, so the
plans never appeared in the Stripe dashboard's Products catalog and the catalog
(when hand-edited) could silently disagree with what the app charged. We now keep
real Product/Price objects in Stripe and reference them from checkout.

How the app uses it
-------------------
Each plan/interval has a stable ``lookup_key`` (e.g. ``pro_monthly``). A
lookup_key is mode-scoped: the *same* key can exist independently in test and
live, so the app code is mode-agnostic, it just resolves the key against the
currently-configured ``STRIPE_API_KEY``. Resolved Price IDs are cached briefly.
If a required active price is missing we fail **closed** (raise ``CatalogError``,
which callers turn into a 503) so we never silently fall back to a wrong amount.

Team plans use Stripe **volume tiering** (``tiers_mode="volume"``): the per-seat
price is decided by the TOTAL seat count and applied to every seat, identical to
the per-seat math the app used before (see ``routes/teams.py``).

Managing the catalog
--------------------
``sync_catalog()`` idempotently creates the desired products/prices in whatever
mode the configured key points at. Run it as a script::

    cd backend && STRIPE_API_KEY=sk_test_... python -m services.stripe_catalog dryrun
    cd backend && STRIPE_API_KEY=sk_test_... python -m services.stripe_catalog sync
    cd backend && STRIPE_API_KEY=sk_test_... python -m services.stripe_catalog show

The live-mode catalog reuses the existing hand-made Pro products and is managed
out-of-band (dashboard / Stripe API), but the canonical numbers live in
``CATALOG`` below so both paths stay in lockstep. ``tests/test_stripe_catalog.py``
asserts the team tiers here match ``routes/teams.py``.
"""
from __future__ import annotations

import os
import time
import logging
from typing import Dict, Any, List, Optional

logger = logging.getLogger(__name__)

# Desired catalog. Amounts are in cents. ``lookup_key`` is the stable handle the
# app resolves at runtime. ``product_key`` groups prices that share one Product
# (Pro monthly+annual under one Pro product, etc.).
CATALOG: Dict[str, Dict[str, Any]] = {
    "pro_monthly": {
        "product_name": "UpSprint.io Pro - Monthly",
        "product_key": "pro_monthly",
        "interval": "month",
        "unit_amount": 2900,
    },
    "pro_annual": {
        "product_name": "UpSprint.io Pro - Annual",
        "product_key": "pro_annual",
        "interval": "year",
        "unit_amount": 26500,
    },
    "student_monthly": {
        "product_name": "UpSprint.io Teachers & Students",
        "product_key": "student",
        "interval": "month",
        "unit_amount": 1000,
    },
    "student_annual": {
        "product_name": "UpSprint.io Teachers & Students",
        "product_key": "student",
        "interval": "year",
        "unit_amount": 9600,
    },
    "team_monthly": {
        "product_name": "UpSprint.io for Teams",
        "product_key": "team",
        "interval": "month",
        # Monthly volume tiers: 5-9 $25 / 10-25 $20 / 26-49 $15 / 50+ $10.
        "tiers": [
            {"up_to": 9, "unit_amount": 2500},
            {"up_to": 25, "unit_amount": 2000},
            {"up_to": 49, "unit_amount": 1500},
            {"up_to": "inf", "unit_amount": 1000},
        ],
    },
    "team_annual": {
        "product_name": "UpSprint.io for Teams",
        "product_key": "team",
        "interval": "year",
        # Annual volume tiers: 5-9 $200 / 10-25 $175 / 26-49 $145 / 50+ $120.
        "tiers": [
            {"up_to": 9, "unit_amount": 20000},
            {"up_to": 25, "unit_amount": 17500},
            {"up_to": 49, "unit_amount": 14500},
            {"up_to": "inf", "unit_amount": 12000},
        ],
    },
}

# Customer-facing discount codes (coupon + promotion code). Each entry maps the
# stable promotion ``code`` a user types at checkout to a Stripe Coupon spec.
# Coupons get a deterministic ``coupon_id`` so re-running sync is idempotent and
# never creates duplicates (Stripe coupons are IMMUTABLE, to change the discount,
# use a NEW coupon_id).
#
# PLAN SCOPING, read before assuming a coupon is product-restricted: the pinned
# Stripe API version (2026-05-27.dahlia) SILENTLY IGNORES the coupon ``applies_to``
# param (verified: it is accepted but never stored), so we do NOT rely on it. Scope
# is enforced at CHECKOUT instead, create_checkout_session sets
# allow_promotion_codes=True ONLY on monthly Pro, so JD is the only code offered and
# only on that plan. Keep JD the sole active Stripe promotion code (see show_coupons).
COUPONS: Dict[str, Dict[str, Any]] = {
    "JD": {
        "coupon_id": "ultradia_jd_15",
        "name": "JD, $15/mo Pro (influencer)",
        "amount_off": 1400,            # $14 off the $29 monthly Pro list price => $15/mo
        "currency": "usd",
        "duration": "forever",         # discounted rate persists every month they stay subscribed
    },
}

_CACHE_TTL_SECONDS = 300
_price_cache: Dict[str, tuple] = {}  # f"{mode}:{lookup_key}" -> (price_id, expires_at)


class CatalogError(RuntimeError):
    """Raised when a required catalog price cannot be resolved or synced."""


def _mode_tag() -> str:
    key = os.environ.get("STRIPE_API_KEY", "")
    if key.startswith("sk_live_") or key.startswith("rk_live_"):
        return "live"
    return "test"


def _stripe():
    import stripe
    key = os.environ.get("STRIPE_API_KEY")
    if not key:
        raise CatalogError("STRIPE_API_KEY is not set")
    stripe.api_key = key
    return stripe


def resolve_price_id(lookup_key: str, *, force_refresh: bool = False) -> str:
    """Resolve a catalog Price ID by ``lookup_key`` for the active Stripe mode.

    Caches per-process for a short TTL. Fails closed (raises ``CatalogError``) if
    no active price exists, so callers must surface a 503 rather than charge a
    wrong/inline amount.
    """
    if lookup_key not in CATALOG:
        raise CatalogError(f"Unknown catalog lookup_key: {lookup_key}")

    cache_key = f"{_mode_tag()}:{lookup_key}"
    now = time.time()
    if not force_refresh:
        cached = _price_cache.get(cache_key)
        if cached and cached[1] > now:
            return cached[0]

    stripe = _stripe()
    try:
        prices = stripe.Price.list(lookup_keys=[lookup_key], active=True, limit=1)
    except stripe.error.StripeError as e:  # type: ignore[attr-defined]
        raise CatalogError(f"Stripe price lookup failed for '{lookup_key}': {e}") from e

    data = prices.get("data", []) if isinstance(prices, dict) else list(prices.data)
    if not data:
        raise CatalogError(
            f"No active Stripe price for lookup_key '{lookup_key}' in {_mode_tag()} mode. "
            "Run `python -m services.stripe_catalog sync` (test) or create it in the dashboard (live)."
        )
    first = data[0]
    price_id = first["id"] if isinstance(first, dict) else first.id
    _price_cache[cache_key] = (price_id, now + _CACHE_TTL_SECONDS)
    return price_id


# ============================================================
# Idempotent catalog sync (creates products/prices for the active mode)
# ============================================================
def _find_product(stripe, product_key: str, product_name: str):
    """Find an existing product by our metadata marker, else by exact name."""
    try:
        res = stripe.Product.search(
            query=f"active:'true' AND metadata['ultradia_product']:'{product_key}'",
            limit=1,
        )
        if res.data:
            return res.data[0]
    except Exception as e:  # search index may lag / be unavailable; fall back to name
        logger.warning(f"Product.search failed ({e}); falling back to name match")
    for p in stripe.Product.list(active=True, limit=100).auto_paging_iter():
        if p.name == product_name:
            return p
    return None


def _ensure_product(stripe, product_key, product_name, dry_run, cache):
    if product_key in cache:
        return cache[product_key], False
    existing = _find_product(stripe, product_key, product_name)
    if existing:
        if existing.get("metadata", {}).get("ultradia_product") != product_key and not dry_run:
            stripe.Product.modify(existing.id, metadata={"ultradia_product": product_key, "app": "ultradia"})
        cache[product_key] = existing.id
        return existing.id, False
    if dry_run:
        placeholder = f"(new product '{product_name}')"
        cache[product_key] = placeholder
        return placeholder, True
    created = stripe.Product.create(
        name=product_name,
        metadata={"ultradia_product": product_key, "app": "ultradia"},
    )
    cache[product_key] = created.id
    return created.id, True


def _price_matches(price, spec) -> bool:
    price = price if isinstance(price, dict) else price.to_dict()
    recurring = dict(price.get("recurring") or {})
    if recurring.get("interval") != spec["interval"]:
        return False
    if "tiers" in spec:
        actual = [
            {"up_to": dict(t).get("up_to") or "inf", "unit_amount": dict(t).get("unit_amount")}
            for t in (price.get("tiers") or [])
        ]
        return (
            price.get("billing_scheme") == "tiered"
            and price.get("tiers_mode") == "volume"
            and actual == spec["tiers"]
        )
    return price.get("unit_amount") == spec["unit_amount"] and price.get("billing_scheme") == "per_unit"


def _create_price(stripe, product_id, lookup_key, spec):
    params: Dict[str, Any] = {
        "product": product_id,
        "currency": "usd",
        "lookup_key": lookup_key,
        "transfer_lookup_key": True,  # steal the key from any stale price
        "recurring": {"interval": spec["interval"]},
        "metadata": {"app": "ultradia", "lookup_key": lookup_key},
    }
    if "tiers" in spec:
        params["billing_scheme"] = "tiered"
        params["tiers_mode"] = "volume"
        params["tiers"] = [
            {"up_to": t["up_to"], "unit_amount": t["unit_amount"]} for t in spec["tiers"]
        ]
    else:
        params["unit_amount"] = spec["unit_amount"]
    return stripe.Price.create(**params)


def sync_catalog(dry_run: bool = True) -> List[str]:
    """Create/refresh the desired catalog in the active Stripe mode. Idempotent."""
    stripe = _stripe()
    mode = _mode_tag()
    log: List[str] = [f"# Stripe catalog sync ({mode} mode){' [DRY RUN]' if dry_run else ''}"]
    product_cache: Dict[str, str] = {}

    for lookup_key, spec in CATALOG.items():
        product_id, created = _ensure_product(
            stripe, spec["product_key"], spec["product_name"], dry_run, product_cache
        )
        if created:
            log.append(f"product '{spec['product_name']}' -> {product_id} (created)")

        existing = stripe.Price.list(
            lookup_keys=[lookup_key], active=True, limit=1, expand=["data.tiers"]
        )
        ex = existing.data[0] if existing.data else None
        if ex and _price_matches(ex, spec):
            log.append(f"price {lookup_key}: {ex.id} (ok)")
            continue
        if dry_run:
            shape = "tiered" if "tiers" in spec else f"${spec['unit_amount']/100:.0f}"
            log.append(f"price {lookup_key}: WOULD CREATE ({shape}/{spec['interval']})")
            continue
        new_price = _create_price(stripe, product_id, lookup_key, spec)
        log.append(f"price {lookup_key}: {new_price.id} (created)")
        # Point the product's default at the monthly price for tidy dashboards.
        if spec["interval"] == "month":
            try:
                stripe.Product.modify(product_id, default_price=new_price.id)
            except Exception as e:
                logger.warning(f"Could not set default_price for {product_id}: {e}")
        _price_cache.pop(f"{mode}:{lookup_key}", None)

    return log


def show_catalog() -> List[str]:
    """Resolve every lookup_key in the active mode (read-only)."""
    out = [f"# Stripe catalog ({_mode_tag()} mode)"]
    for lookup_key in CATALOG:
        try:
            out.append(f"{lookup_key}: {resolve_price_id(lookup_key, force_refresh=True)}")
        except CatalogError as e:
            out.append(f"{lookup_key}: MISSING, {e}")
    return out


# ============================================================
# Idempotent discount-code sync (coupons + promotion codes)
# ============================================================
def _coupon_matches(coupon, spec) -> bool:
    """The economically meaningful, Stripe-stored fields must match the manifest."""
    return (
        coupon.amount_off == spec["amount_off"]
        and coupon.currency == spec["currency"]
        and coupon.duration == spec["duration"]
    )


def _promo_coupon_id(pc) -> Optional[str]:
    """Extract the coupon id a promotion code references. The pinned API version
    (dahlia) nests it under ``promotion.coupon``; older shapes used top-level
    ``coupon``. Returns the id string regardless of expansion."""
    promo = getattr(pc, "promotion", None)
    if promo is not None:
        c = getattr(promo, "coupon", None)
        if c is not None:
            return c.id if hasattr(c, "id") else c
    legacy = getattr(pc, "coupon", None)
    if legacy is not None:
        return legacy.id if hasattr(legacy, "id") else legacy
    return None


def _ensure_coupon(stripe, spec, dry_run):
    """Idempotently ensure the Coupon exists (deterministic id => no duplicates).

    Fails LOUDLY if a coupon with our id already exists but disagrees with the
    manifest, coupons are immutable, so silent reuse of a wrong amount/duration
    would mis-price. (We intentionally do not set/verify ``applies_to``: the pinned
    API version ignores it; scoping is enforced at checkout, see COUPONS docstring.)
    """
    coupon_id = spec["coupon_id"]
    try:
        existing = stripe.Coupon.retrieve(coupon_id)
    except stripe.error.InvalidRequestError:  # type: ignore[attr-defined]
        existing = None  # "No such coupon" -> create below
    if existing is not None:
        if not _coupon_matches(existing, spec):
            raise CatalogError(
                f"Coupon '{coupon_id}' exists but does not match the manifest "
                f"(live: {existing.amount_off} {existing.currency}/{existing.duration}; "
                f"want: {spec['amount_off']} {spec['currency']}/{spec['duration']}). "
                "Stripe coupons are immutable, use a NEW coupon_id to change the discount."
            )
        return existing.id, False
    if dry_run:
        return f"(new coupon '{coupon_id}')", True
    params: Dict[str, Any] = {
        "id": coupon_id,
        "name": spec["name"],
        "amount_off": spec["amount_off"],
        "currency": spec["currency"],
        "duration": spec["duration"],
        "metadata": {"app": "ultradia", "ultradia_coupon": coupon_id},
    }
    return stripe.Coupon.create(**params).id, True


def _ensure_promotion_code(stripe, code, coupon_id, dry_run):
    """Idempotently ensure an ACTIVE promotion code ``code`` -> coupon.

    Fails LOUDLY if an existing code is inactive or points at the wrong coupon,
    rather than silently reporting it ok.
    """
    existing = stripe.PromotionCode.list(code=code, limit=1)
    if existing.data:
        pc = existing.data[0]
        ref = _promo_coupon_id(pc)
        if ref != coupon_id:
            raise CatalogError(
                f"Promotion code '{code}' exists but references coupon {ref!r}, not "
                f"{coupon_id!r}. Resolve in Stripe before syncing."
            )
        if not pc.active:
            raise CatalogError(f"Promotion code '{code}' exists but is INACTIVE. Reactivate it in Stripe.")
        return pc.id, False
    if dry_run:
        return f"(new promotion_code '{code}')", True
    # Pinned API version (dahlia) nests the coupon under a ``promotion`` object
    # ({"type": "coupon", "coupon": <id>}) rather than a top-level ``coupon`` param.
    created = stripe.PromotionCode.create(
        promotion={"type": "coupon", "coupon": coupon_id},
        code=code,
        active=True,
        metadata={"app": "ultradia", "ultradia_coupon": coupon_id},
    )
    return created.id, True


def sync_coupons(dry_run: bool = True) -> List[str]:
    """Create the desired discount codes in the active Stripe mode. Idempotent:
    existing coupons (by deterministic id) and active promotion codes (by code)
    are reused, never duplicated."""
    stripe = _stripe()
    mode = _mode_tag()
    log: List[str] = [f"# Stripe coupons sync ({mode} mode){' [DRY RUN]' if dry_run else ''}"]
    for code, spec in COUPONS.items():
        coupon_id, c_created = _ensure_coupon(stripe, spec, dry_run)
        log.append(f"coupon {spec['coupon_id']}: {coupon_id} ({'created' if c_created else 'ok'})")
        pc_id, p_created = _ensure_promotion_code(stripe, code, spec["coupon_id"], dry_run)
        log.append(f"promotion_code {code}: {pc_id} ({'created' if p_created else 'ok'})")
    return log


def show_coupons() -> List[str]:
    """Show configured discount codes and their live state (read-only)."""
    stripe = _stripe()
    out = [f"# Stripe coupons ({_mode_tag()} mode)"]
    for code, spec in COUPONS.items():
        try:
            coupon = stripe.Coupon.retrieve(spec["coupon_id"])
            off = f"${(coupon.amount_off or 0)/100:.2f} off" if coupon.amount_off else f"{coupon.percent_off}% off"
            promos = stripe.PromotionCode.list(code=code, limit=1)
            if promos.data:
                pc = promos.data[0]
                promo_state = f"active={pc.active} -> {_promo_coupon_id(pc)}"
            else:
                promo_state = "MISSING"
            out.append(
                f"{code}: {spec['coupon_id']} ({off}, {coupon.duration}, valid={coupon.valid}); "
                f"promotion_code {promo_state}"
            )
        except Exception as e:
            out.append(f"{code}: ERROR, {e}")
    return out


if __name__ == "__main__":
    import sys

    logging.basicConfig(level=logging.INFO)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "show"
    if cmd == "sync":
        lines = sync_catalog(dry_run=False)
    elif cmd == "dryrun":
        lines = sync_catalog(dry_run=True)
    elif cmd == "show":
        lines = show_catalog()
    elif cmd == "coupons-sync":
        lines = sync_coupons(dry_run=False)
    elif cmd == "coupons-dryrun":
        lines = sync_coupons(dry_run=True)
    elif cmd == "coupons-show":
        lines = show_coupons()
    else:
        lines = [f"Unknown command: {cmd}. Use one of: sync, dryrun, show, coupons-sync, coupons-dryrun, coupons-show"]
    for line in lines:
        print(line)

"""
Drift guards for the Stripe catalog.

The catalog in ``services.stripe_catalog.CATALOG`` is the source of truth for what
we create in Stripe. These tests make sure it never silently diverges from:
  - the per-seat team math in ``routes.teams`` (volume tiers), and
  - the displayed tier prices in ``models.schemas.SUBSCRIPTION_TIERS``.

No Stripe network calls — pure data checks.
"""
import math

from services.stripe_catalog import CATALOG
from routes.teams import per_seat_monthly_cents, per_seat_annual_cents
from models.schemas import SUBSCRIPTION_TIERS


def _tier_unit_amount(tiers, seat_count):
    """Resolve the volume-tier unit_amount for a seat count, like Stripe does."""
    for t in tiers:
        if t["up_to"] == "inf" or seat_count <= t["up_to"]:
            return t["unit_amount"]
    raise AssertionError("no tier matched (missing inf tier?)")


def test_team_monthly_tiers_match_per_seat_math():
    tiers = CATALOG["team_monthly"]["tiers"]
    for seats in (5, 6, 9, 10, 17, 25, 26, 49, 50, 51, 100, 1000):
        assert _tier_unit_amount(tiers, seats) == per_seat_monthly_cents(seats), seats


def test_team_annual_tiers_match_per_seat_math():
    tiers = CATALOG["team_annual"]["tiers"]
    for seats in (5, 6, 9, 10, 17, 25, 26, 49, 50, 51, 100, 1000):
        assert _tier_unit_amount(tiers, seats) == per_seat_annual_cents(seats), seats


def test_team_tiers_are_volume_and_have_inf_cap():
    for key in ("team_monthly", "team_annual"):
        tiers = CATALOG[key]["tiers"]
        assert tiers[-1]["up_to"] == "inf", key
        # boundaries must be ascending
        finite = [t["up_to"] for t in tiers if t["up_to"] != "inf"]
        assert finite == sorted(finite), key


def test_catalog_sync_detects_old_monthly_tiers():
    from services.stripe_catalog import _price_matches
    price = {
        "recurring": {"interval": "month"},
        "billing_scheme": "tiered",
        "tiers_mode": "volume",
        "tiers": [
            {"up_to": 9, "unit_amount": 2500},
            {"up_to": 25, "unit_amount": 2000},
            {"up_to": None, "unit_amount": 1500},
        ],
    }
    assert not _price_matches(price, CATALOG["team_monthly"])
    price["tiers"] = [dict(t) for t in CATALOG["team_monthly"]["tiers"]]
    price["tiers"][-1]["up_to"] = None
    assert _price_matches(price, CATALOG["team_monthly"])


def test_flat_prices_match_subscription_tiers():
    expected = {
        "pro_monthly": ("pro", "price_monthly"),
        "pro_annual": ("pro", "price_annual"),
        "student_monthly": ("student", "price_monthly"),
        "student_annual": ("student", "price_annual"),
    }
    for lookup_key, (tier, field) in expected.items():
        dollars = getattr(SUBSCRIPTION_TIERS[tier], field)
        cents = int(round(dollars * 100))
        assert CATALOG[lookup_key]["unit_amount"] == cents, lookup_key


def test_lookup_keys_cover_app_checkout_paths():
    # Retain historical student catalog entries for billing reconciliation.
    # New checkout offers Pro only.
    for tier in ("pro", "student"):
        for period in ("monthly", "annual"):
            assert f"{tier}_{period}" in CATALOG
    # /teams/checkout uses these two
    assert "team_monthly" in CATALOG
    assert "team_annual" in CATALOG


def test_intervals_are_well_formed():
    for key, spec in CATALOG.items():
        assert spec["interval"] in ("month", "year"), key
        if key.endswith("_monthly"):
            assert spec["interval"] == "month", key
        if key.endswith("_annual"):
            assert spec["interval"] == "year", key


def test_jd_discount_code_nets_fifteen_dollars():
    """The "JD" influencer code must take the $29 monthly Pro list price to $15/mo.

    Guards the discount math against future Pro price changes: if pro_monthly moves,
    this fails so the coupon amount_off is reviewed instead of silently mispricing.
    """
    from services.stripe_catalog import COUPONS

    jd = COUPONS["JD"]
    # Scoping to monthly Pro is enforced at checkout (allow_promotion_codes gate), not
    # via coupon applies_to (ignored by the pinned API version), so we assert the math
    # against pro_monthly directly.
    assert CATALOG["pro_monthly"]["unit_amount"] - jd["amount_off"] == 1500, "JD must net $15/mo"
    assert jd["duration"] == "forever", "user chose the discount to last forever"
    assert jd["currency"] == "usd"
    assert jd["coupon_id"], "needs a deterministic coupon_id for idempotent sync"

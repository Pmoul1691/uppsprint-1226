"""Exercise the actual route bodies without starting Mongo or contacting Stripe."""
import ast
import asyncio
from pathlib import Path

import pytest
from fastapi import HTTPException
from models.schemas import SUBSCRIPTION_TIERS


def _route(name):
    tree = ast.parse((Path(__file__).parents[1] / "server_legacy_routes.py").read_text())
    node = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == name)
    node.decorator_list = []
    namespace = {
        "Request": object,
        "HTTPException": HTTPException,
        "SUBSCRIPTION_TIERS": SUBSCRIPTION_TIERS,
    }
    exec(compile(ast.Module(body=[node], type_ignores=[]), "<subscription route>", "exec"), namespace)
    return namespace[name]


@pytest.mark.parametrize("period", ["monthly", "annual"])
def test_retired_checkout_rejects_before_auth_or_stripe(period):
    class Request:
        async def json(self):
            return {"tier": "student", "billing_period": period, "origin_url": "https://upsprint.io"}

    # No auth/Stripe globals are supplied: reaching either would fail the test.
    with pytest.raises(HTTPException) as error:
        asyncio.run(_route("create_checkout_session")(Request()))
    assert error.value.status_code == 410
    assert "no longer available" in error.value.detail


def test_public_offers_exclude_student():
    offers = asyncio.run(_route("get_subscription_tiers")())
    assert "student" not in offers
    assert offers["pro"]["price_monthly"] == 29
    assert offers["pro"]["price_annual"] == 265


def test_historical_student_tier_retained_for_existing_billing():
    assert SUBSCRIPTION_TIERS["student"].price_monthly == 10
    assert SUBSCRIPTION_TIERS["student"].price_annual == 96

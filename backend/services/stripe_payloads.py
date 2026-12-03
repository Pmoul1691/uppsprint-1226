"""Normalize billing fields across old and current Stripe API versions."""
from collections.abc import Mapping


def stripe_id(value):
    if isinstance(value, str):
        return value or None
    if isinstance(value, Mapping):
        return value.get("id")
    return None


def invoice_subscription_id(invoice):
    legacy = stripe_id(invoice.get("subscription"))
    if legacy:
        return legacy
    parent = invoice.get("parent") or {}
    details = parent.get("subscription_details") or {}
    return stripe_id(details.get("subscription"))


def subscription_period_end(subscription):
    if subscription.get("current_period_end"):
        return subscription["current_period_end"]
    ends = [
        item["current_period_end"]
        for item in (subscription.get("items") or {}).get("data", [])
        if isinstance(item.get("current_period_end"), (int, float))
        and not isinstance(item.get("current_period_end"), bool)
    ]
    # The first item to renew is the next billing boundary.
    return min(ends) if ends else None

"""Finance-safe user classification for admin reporting.

Access level and payment status are separate concepts. A Pro, trial, coaching,
beta, or complimentary account is not revenue unless a positive Stripe payment
has been recorded.
"""

from typing import Any, Mapping


def has_stripe_payment_evidence(user: Mapping[str, Any]) -> bool:
    return bool(
        user.get("first_stripe_payment_at")
        or (user.get("stripe_paid_invoice_count") or 0) > 0
        # Compatibility for the one existing paid account. This flag was only
        # claimed after a positive invoice amount.
        or user.get("admin_paid_alert_sent") is True
    )


def classify_revenue_user(
    user: Mapping[str, Any],
    admin_emails: set[str] | frozenset[str],
) -> dict[str, Any]:
    email = str(user.get("email") or "").strip().lower()
    normalized_admins = {str(value).strip().lower() for value in admin_emails}
    is_test = bool(user.get("is_test_account") or user.get("demo_mode"))
    has_payment = has_stripe_payment_evidence(user) and not is_test
    is_internal = email in normalized_admins

    if has_payment and is_internal:
        segment = "founder_paid"
    elif has_payment:
        segment = "customer_paid"
    elif is_test:
        segment = "test"
    else:
        segment = "beta"

    return {
        "revenue_segment": segment,
        "is_stripe_paid": has_payment,
        "is_external_paying_customer": has_payment and not is_internal,
        "is_beta_user": segment == "beta",
        "is_internal_payer": has_payment and is_internal,
        "payment_evidence": "positive_stripe_invoice" if has_payment else None,
    }


def classify_access_cohort(
    finance: Mapping[str, Any],
    is_oneday_member: bool,
) -> dict[str, Any]:
    """Separate complimentary OneDay access from the general beta cohort."""
    is_oneday_free = bool(
        is_oneday_member
        and not finance.get("is_stripe_paid")
    )
    if finance.get("revenue_segment") == "test":
        cohort = "test"
    elif is_oneday_free:
        cohort = "oneday_free"
    elif finance.get("is_beta_user"):
        cohort = "general_beta"
    else:
        cohort = "paid"
    return {
        "access_cohort": cohort,
        "is_oneday_member": bool(is_oneday_member),
        "is_oneday_free_user": is_oneday_free,
        "is_general_beta_user": cohort == "general_beta",
    }

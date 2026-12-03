from services.revenue_classification import classify_access_cohort, classify_revenue_user


ADMINS = {"founder@example.com"}


def test_pro_access_without_payment_is_beta():
    result = classify_revenue_user(
        {"email": "beta@example.com", "subscription_tier": "pro", "subscription_status": "active"},
        ADMINS,
    )
    assert result["revenue_segment"] == "beta"
    assert result["is_stripe_paid"] is False


def test_trial_is_not_revenue():
    result = classify_revenue_user(
        {"email": "trial@example.com", "subscription_status": "trialing", "stripe_customer_id": "cus_123"},
        ADMINS,
    )
    assert result["is_external_paying_customer"] is False


def test_positive_invoice_marks_external_customer_paid():
    result = classify_revenue_user(
        {"email": "customer@example.com", "first_stripe_payment_at": "2026-09-21T00:00:00+00:00"},
        ADMINS,
    )
    assert result["revenue_segment"] == "customer_paid"
    assert result["is_external_paying_customer"] is True


def test_founder_payment_is_not_customer_revenue():
    result = classify_revenue_user(
        {"email": "founder@example.com", "admin_paid_alert_sent": True},
        ADMINS,
    )
    assert result["revenue_segment"] == "founder_paid"
    assert result["is_external_paying_customer"] is False
    assert result["is_internal_payer"] is True


def test_test_account_never_counts_as_paid():
    result = classify_revenue_user(
        {
            "email": "customer@example.com",
            "first_stripe_payment_at": "2026-09-21T00:00:00+00:00",
            "is_test_account": True,
        },
        ADMINS,
    )
    assert result["revenue_segment"] == "test"
    assert result["is_stripe_paid"] is False


def test_oneday_free_is_separate_from_general_beta():
    finance = classify_revenue_user({"email": "student@example.com"}, ADMINS)
    cohort = classify_access_cohort(finance, is_oneday_member=True)
    assert cohort["access_cohort"] == "oneday_free"
    assert cohort["is_oneday_free_user"] is True
    assert cohort["is_general_beta_user"] is False


def test_paid_oneday_member_is_not_counted_as_free():
    finance = classify_revenue_user(
        {"email": "student@example.com", "first_stripe_payment_at": "2026-09-21T00:00:00+00:00"},
        ADMINS,
    )
    cohort = classify_access_cohort(finance, is_oneday_member=True)
    assert cohort["access_cohort"] == "paid"
    assert cohort["is_oneday_free_user"] is False
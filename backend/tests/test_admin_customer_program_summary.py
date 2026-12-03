"""Pure and isolated-HTTP tests for the read-only Overview program summary."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import os
import uuid

import jwt
import pytest
import requests

from services import admin_customer_program_summary as summary_service
from services.admin_customer_program_summary import (
    AdminCustomerProgramSummaryLimitExceeded,
    _paid_user_ids,
    build_admin_customer_program_summary,
)


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length=None):
        assert length is not None, "Summary reads must always be explicitly bounded."
        return list(self.rows[:length])


class _Collection:
    def __init__(self, rows=()):
        self.rows = list(rows)

    def find(self, _query, _projection=None):
        return _Cursor(self.rows)


class _Database:
    def __init__(
        self,
        *,
        users=(),
        memberships=(),
        invites=(),
        sprints=(),
        invoices=(),
    ):
        self.users = _Collection(users)
        self.oneday_memberships = _Collection(memberships)
        self.oneday_invites = _Collection(invites)
        self.sprint_logs = _Collection(sprints)
        self.stripe_revenue_events = _Collection(invoices)


def _iso(value: datetime) -> str:
    return value.isoformat()


@pytest.mark.asyncio
async def test_summary_programs_payment_sources_and_exact_utc_period():
    end = datetime(2025, 6, 8, 12, tzinfo=timezone.utc)
    start = end - timedelta(days=7)
    users = [
        {
            "user_id": "oneday-paid",
            "email": "paid-one@example.test",
            "created_at": (start + timedelta(hours=1)).isoformat(),
            "stripe_customer_id": "cus_oneday_unique",
        },
        {
            "user_id": "oneday-free-pro",
            "email": "free-pro@example.test",
            "created_at": "2025-06-04T00:00:00Z",
            "subscription_tier": "pro",
        },
        {
            "user_id": "oneday-inactive",
            "email": "inactive@example.test",
            "created_at": "2025-05-01T00:00:00Z",
        },
        {
            "user_id": "oneday-legacy-paid",
            "email": "legacy@example.test",
            "oneday_cohort_member": True,
            "admin_paid_alert_sent": True,
        },
        {
            "user_id": "oneday-claim",
            "email": "claim@example.test",
        },
        {
            "user_id": "up-regular-paid",
            "email": "regular@example.test",
            "created_at": (start - timedelta(seconds=1)).isoformat(),
            "stripe_customer_id": "cus_up_unique",
            "stripe_subscription_id": "sub_up_unique",
        },
        {
            "user_id": "up-free-pro",
            "email": "up-free-pro@example.test",
            "created_at": "2025-06-07",
            "subscription_tier": "pro",
            "is_stripe_paid": True,
        },
        {
            "user_id": "up-ambiguous",
            "email": "ambiguous@example.test",
            "stripe_customer_id": "cus_shared",
        },
        {
            "user_id": "up-ambiguous-two",
            "email": "ambiguous-two@example.test",
            "stripe_customer_id": "cus_shared",
        },
        {
            "user_id": "founder",
            "email": "owner@example.test",
        },
        {
            "user_id": "test-user",
            "email": "test@example.test",
            "is_test_account": True,
        },
        {
            "user_id": "global-admin",
            "email": "platform-admin@example.test",
            "is_admin": True,
        },
    ]
    memberships = [
        {"user_id": "oneday-paid", "status": "active", "staff_role": "mentor"},
        {"user_id": "oneday-free-pro", "status": "active"},
        {"user_id": "oneday-inactive", "status": "inactive"},
        {"user_id": "global-admin", "status": "active", "staff_role": "mentor"},
    ]
    invoices = [
        # A ledger observation can link an orphan user_id through a unique
        # Stripe customer/subscription identity; repeated invoice IDs count once.
        {
            "_id": "invoice-up-orphan",
            "invoice_id": "invoice-up-orphan",
            "user_id": "deleted-user",
            "stripe_customer_id": "cus_up_unique",
            "stripe_subscription_id": "sub_up_unique",
            "amount_paid": 1900,
        },
        {
            "_id": "duplicate-document",
            "invoice_id": "invoice-up-orphan",
            "stripe_customer_id": "cus_up_unique",
            "amount_paid": 1900,
        },
        {
            "invoice_id": "invoice-oneday",
            "stripe_customer_id": "cus_oneday_unique",
            "amount_paid": 2500,
        },
        {
            "invoice_id": "zero-is-not-paid",
            "stripe_customer_id": "cus_shared",
            "amount_paid": 0,
        },
        {
            "invoice_id": "negative-is-not-paid",
            "stripe_customer_id": "cus_shared",
            "amount_paid": -100,
        },
        {
            "invoice_id": "ambiguous-owner",
            "stripe_customer_id": "cus_shared",
            "amount_paid": 1000,
        },
    ]
    sprints = [
        # Exact UTC start, expressed at a non-UTC offset, is included.
        {
            "_id": "start-sprint",
            "user_id": "oneday-paid",
            "completed": True,
            "completed_at": start.astimezone(
                timezone(timedelta(hours=5, minutes=30))
            ).isoformat(),
        },
        # Exact period end is included.
        {
            "_id": "end-sprint",
            "user_id": "up-free-pro",
            "completed": True,
            "completed_at": end.isoformat(),
        },
        # The authoritative completion time is outside the window, so the
        # in-window date fallback must not override it.
        {
            "_id": "outside-authoritative-time",
            "user_id": "up-free-pro",
            "completed": True,
            "completed_at": (start - timedelta(seconds=1)).isoformat(),
            "date": "2025-06-04",
        },
        {
            "_id": "persist-time-before-date",
            "user_id": "up-free-pro",
            "completed": True,
            "created_at": end.isoformat(),
            "date": "2025-05-01",
        },
        # Date-only activity is counted by its UTC calendar-day bucket.
        {
            "_id": "date-only-sprint",
            "user_id": "oneday-inactive",
            "completed": True,
            "date": "2025-06-04",
        },
        # Missing timestamps are never fabricated from the current time.
        {
            "_id": "missing-time-sprint",
            "user_id": "oneday-free-pro",
            "completed": True,
        },
        {
            "_id": "not-completed",
            "user_id": "up-free-pro",
            "completed": False,
            "completed_at": end.isoformat(),
        },
    ]
    database = _Database(
        users=users,
        memberships=memberships,
        invites=[
            {
                "kind": "monthly_code",
                "accepted_user_ids": ["oneday-claim", "oneday-inactive"],
            }
        ],
        sprints=sprints,
        invoices=invoices,
    )
    result = await build_admin_customer_program_summary(
        database,
        now=end,
        admin_emails={"owner@example.test"},
    )

    oneday, upsprint = result["programs"]
    assert result["period_start"] == start.isoformat().replace("+00:00", "Z")
    assert result["period_end"] == end.isoformat().replace("+00:00", "Z")
    assert result["days"] == 7
    assert oneday == {
        "customer_program": "oneday",
        "members": 5,
        "new_members": 2,
        "sprints_completed": 2,
        "members_with_completed_sprint": 2,
        "paid_members": 2,
        "active_memberships": 4,
        "inactive_memberships": 1,
    }
    assert upsprint == {
        "customer_program": "upsprint",
        "members": 4,
        "new_members": 1,
        "sprints_completed": 2,
        "members_with_completed_sprint": 1,
        "paid_members": 1,
        "active_memberships": None,
        "inactive_memberships": None,
    }
    assert result["excluded"] == {"founder": 2, "test": 1}
    assert all("email" not in row and "user_id" not in row for row in result["programs"])
    assert "subscription_tier" not in str(result)


@pytest.mark.asyncio
async def test_summary_requires_bounded_complete_user_population(monkeypatch):
    monkeypatch.setattr(summary_service, "MAX_ADMIN_PROGRAM_USERS", 1)
    database = _Database(
        users=[
            {"user_id": "one"},
            {"user_id": "two"},
        ]
    )
    with pytest.raises(AdminCustomerProgramSummaryLimitExceeded, match="safe"):
        await build_admin_customer_program_summary(database)


@pytest.mark.asyncio
async def test_positive_invoice_attribution_groups_all_observations_fail_safe():
    users = {
        "one": {"user_id": "one", "stripe_customer_id": "cus-shared"},
        "two": {"user_id": "two", "stripe_customer_id": "cus-shared"},
    }
    conflict_rows = [
        {"invoice_id": "in-conflict", "user_id": "one", "amount_paid": 500},
        {"invoice_id": "in-conflict", "user_id": "two", "amount_paid": 500},
    ]
    for rows in (conflict_rows, list(reversed(conflict_rows))):
        assert await _paid_user_ids(_Database(invoices=rows), users) == set()

    repeated_same_owner = [
        {"invoice_id": "in-repeat", "user_id": "one", "amount_paid": 500},
        {"invoice_id": "in-repeat", "user_id": "one", "amount_paid": 500},
    ]
    assert await _paid_user_ids(
        _Database(invoices=repeated_same_owner), users
    ) == {"one"}

    # The second observation is individually ambiguous and invalidates the
    # otherwise uniquely attributed observation, regardless of row order.
    ambiguous_observation = [
        {"invoice_id": "in-ambiguous-row", "user_id": "one", "amount_paid": 500},
        {
            "invoice_id": "in-ambiguous-row",
            "stripe_customer_id": "cus-shared",
            "amount_paid": 500,
        },
    ]
    for rows in (ambiguous_observation, list(reversed(ambiguous_observation))):
        assert await _paid_user_ids(_Database(invoices=rows), users) == set()

    # A normal ledger row may fall back to its stored document ID, but an
    # observation without either identity key is not verified invoice history.
    assert await _paid_user_ids(
        _Database(invoices=[{"_id": "in-document-id", "user_id": "one", "amount_paid": 500}]),
        users,
    ) == {"one"}
    assert await _paid_user_ids(
        _Database(invoices=[{"user_id": "one", "amount_paid": 500}]),
        users,
    ) == set()


def test_summary_http_auth_program_counts_and_privacy(db, local_test_server):
    base_url = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
    jwt_secret = os.environ["JWT_SECRET"]
    suffix = uuid.uuid4().hex
    admin_email = f"summary-admin-{suffix}@example.test"
    admin_id = f"summary-admin-{suffix}"
    user_ids = {
        "oneday_active": f"summary-oneday-active-{suffix}",
        "oneday_inactive": f"summary-oneday-inactive-{suffix}",
        "upsprint": f"summary-upsprint-{suffix}",
        "founder": f"summary-founder-{suffix}",
        "test": f"summary-test-{suffix}",
    }

    def headers(user_id):
        token = jwt.encode({"user_id": user_id}, jwt_secret, algorithm="HS256")
        return {"Authorization": f"Bearer {token}"}

    def get_summary(auth=None):
        return requests.get(
            f"{base_url}/admin/customer-program-summary",
            headers=auth or {},
            timeout=10,
        )

    admin_user = {
        "user_id": admin_id,
        "email": admin_email,
        "is_admin": True,
    }
    db.users.insert_one(admin_user)
    try:
        assert get_summary().status_code == 401
        admin_headers = headers(admin_id)
        baseline_response = get_summary(admin_headers)
        assert baseline_response.status_code == 200, baseline_response.text
        baseline = baseline_response.json()

        now = datetime.now(timezone.utc)
        db.users.insert_many([
            {
                "user_id": user_ids["oneday_active"],
                "email": f"active-{suffix}@example.test",
                "created_at": now.isoformat(),
            },
            {
                "user_id": user_ids["oneday_inactive"],
                "email": f"inactive-{suffix}@example.test",
                "created_at": now.isoformat(),
            },
            {
                "user_id": user_ids["upsprint"],
                "email": f"upsprint-{suffix}@example.test",
                "subscription_tier": "pro",
                "created_at": now.isoformat(),
            },
            {
                "user_id": user_ids["founder"],
                "email": f"founder-{suffix}@example.test",
                "is_admin": True,
            },
            {
                "user_id": user_ids["test"],
                "email": f"test-{suffix}@example.test",
                "is_test_account": True,
            },
        ])
        db.oneday_memberships.insert_many([
            {"user_id": user_ids["oneday_active"], "status": "active"},
            {"user_id": user_ids["oneday_inactive"], "status": "inactive"},
        ])
        db.sprint_logs.insert_many([
            {
                "log_id": f"summary-log-one-{suffix}",
                "user_id": user_ids["oneday_active"],
                "completed": True,
                "completed_at": now.isoformat(),
            },
            {
                "log_id": f"summary-log-up-{suffix}",
                "user_id": user_ids["upsprint"],
                "completed": True,
                "completed_at": now.isoformat(),
            },
        ])

        assert get_summary(headers(user_ids["upsprint"])).status_code == 403
        response = get_summary(admin_headers)
        assert response.status_code == 200, response.text
        data = response.json()
        oneday, upsprint = data["programs"]
        before_one, before_up = baseline["programs"]
        assert oneday["members"] - before_one["members"] == 2
        assert oneday["new_members"] - before_one["new_members"] == 2
        assert oneday["sprints_completed"] - before_one["sprints_completed"] == 1
        assert (
            oneday["members_with_completed_sprint"]
            - before_one["members_with_completed_sprint"]
            == 1
        )
        assert oneday["active_memberships"] - before_one["active_memberships"] == 1
        assert oneday["inactive_memberships"] - before_one["inactive_memberships"] == 1
        assert upsprint["members"] - before_up["members"] == 1
        assert upsprint["new_members"] - before_up["new_members"] == 1
        assert upsprint["sprints_completed"] - before_up["sprints_completed"] == 1
        assert upsprint["active_memberships"] is None
        assert upsprint["inactive_memberships"] is None
        assert data["excluded"]["founder"] - baseline["excluded"]["founder"] == 1
        assert data["excluded"]["test"] - baseline["excluded"]["test"] == 1
        assert set(data) == {
            "period_start", "period_end", "days", "programs", "excluded", "notes"
        }
        serialized = str(data)
        for private_value in (
            *user_ids.values(),
            admin_email,
            f"founder-{suffix}@example.test",
            f"active-{suffix}@example.test",
        ):
            assert private_value not in serialized
    finally:
        db.sprint_logs.delete_many({"user_id": {"$in": list(user_ids.values())}})
        db.oneday_memberships.delete_many({"user_id": {"$in": list(user_ids.values())}})
        db.users.delete_many(
            {"user_id": {"$in": [admin_id, *user_ids.values()]}}
        )

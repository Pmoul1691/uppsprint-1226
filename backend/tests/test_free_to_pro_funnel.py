from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from routes import analytics
from services import free_to_pro_funnel
from services.freemium import AuthoritativeOneDayResolutionLimitExceeded
from services.free_to_pro_funnel import (
    build_free_to_pro_funnel,
    parse_timestamp,
)


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length=None):
        return self.rows[:length] if length is not None else list(self.rows)


def _matches(row, query):
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches(row, clause) for clause in expected):
                return False
            continue
        if key == "$and":
            if not all(_matches(row, clause) for clause in expected):
                return False
            continue
        value = row.get(key)
        if isinstance(expected, dict):
            for operator, operand in expected.items():
                if operator == "$in" and not (
                    value in operand or isinstance(value, list) and any(v in operand for v in value)
                ):
                    return False
                if operator == "$gt" and not (value is not None and value > operand):
                    return False
                if operator == "$gte":
                    try:
                        if value is None or value < operand:
                            return False
                    except TypeError:
                        # This local fake intentionally lets Python-side timestamp
                        # parsing validate mixed BSON/string representations.
                        pass
                if operator == "$lte":
                    try:
                        if value is None or value > operand:
                            return False
                    except TypeError:
                        pass
                if operator == "$lt":
                    try:
                        if value is None or value >= operand:
                            return False
                    except TypeError:
                        pass
        elif value != expected:
            return False
    return True


class _Collection:
    def __init__(self, rows=None):
        self.rows = list(rows or [])

    def find(self, query=None, projection=None):
        matched = [row for row in self.rows if _matches(row, query or {})]
        if projection:
            included = {key for key, flag in projection.items() if flag}
            if included:
                matched = [
                    {key: value for key, value in row.items() if key in included}
                    for row in matched
                ]
        return _Cursor(matched)

    async def find_one(self, query=None, projection=None):
        rows = await self.find(query, projection).to_list(length=1)
        return rows[0] if rows else None

    async def update_one(self, query, update, upsert=False):
        for row in self.rows:
            if _matches(row, query):
                return SimpleNamespace(upserted_id=None, modified_count=0)
        if upsert:
            row = dict(update.get("$setOnInsert") or {})
            self.rows.append(row)
            return SimpleNamespace(upserted_id=row.get("_id"), modified_count=0)
        return SimpleNamespace(upserted_id=None, modified_count=0)


class _Database:
    def __init__(
        self,
        *,
        users=(),
        sprints=(),
        intents=(),
        invoices=(),
        oneday=(),
        oneday_invites=(),
        teams=(),
        partner_memberships=(),
        partner_organizations=(),
    ):
        self.users = _Collection(users)
        self.sprint_logs = _Collection(sprints)
        self.upgrade_intents = _Collection(intents)
        self.stripe_revenue_events = _Collection(invoices)
        self.oneday_memberships = _Collection(oneday)
        self.oneday_invites = _Collection(oneday_invites)
        self.teams = _Collection(teams)
        self.partner_memberships = _Collection(partner_memberships)
        self.partner_organizations = _Collection(partner_organizations)


NOW = datetime(2026, 8, 21, 12, tzinfo=timezone.utc)


def _signup(user_id, *, access="free", created=None, **fields):
    row = {
        "user_id": user_id,
        "email": f"{user_id}@example.test",
        "created_at": (created or NOW - timedelta(days=10)).isoformat(),
        "signup_access_type": access,
        "registration_source": "organic",
    }
    row.update(fields)
    return row


def _run(database, days=30):
    return asyncio.run(
        build_free_to_pro_funnel(
            database,
            days=days,
            now=NOW,
            admin_emails={"founder@example.test"},
        )
    )


def test_historical_signup_plan_is_reported_unknown_not_inferred_from_current_tier():
    database = _Database(users=[
        _signup(
            "known",
            subscription_tier="free",
            subscription_status="active",
            registration_source="untrusted_channel",
        ),
        {
            "user_id": "historical",
            "email": "historical@example.test",
            "created_at": (NOW - timedelta(days=4)).isoformat(),
            "subscription_tier": "free",
            "subscription_status": "active",
        },
    ])

    result = _run(database)

    assert result["cohort"]["free_signups"] == 1
    assert result["cohort"]["unknown_signup_plan"] == 1
    assert result["stages"][0]["count"] == 1
    source_counts = {row["source"]: row["signups"] for row in result["sources"]}
    assert source_counts["unknown"] == 1
    assert "untrusted_channel" not in source_counts


def test_iso_timezone_offset_signup_is_filtered_by_utc_instead_of_lexically():
    signup_utc = NOW - timedelta(hours=2)
    signup_offset = signup_utc.astimezone(timezone(timedelta(hours=5)))
    database = _Database(users=[
        _signup("offset_signup", created=signup_offset),
    ])

    result = _run(database)

    assert result["cohort"]["free_signups"] == 1
    assert result["period_end"] == NOW.isoformat()


def test_intents_and_invoices_are_deduped_and_customer_match_links_invoice():
    signup_at = NOW - timedelta(days=9)
    user = _signup(
        "member",
        created=signup_at,
        stripe_customer_id="cus_member",
        subscription_tier="pro",
        subscription_status="canceled",
        trial_expires_at=(NOW - timedelta(days=1)).isoformat(),
    )
    day_one = signup_at + timedelta(days=1)
    day_two = signup_at + timedelta(days=2)
    database = _Database(
        users=[user],
        intents=[
            {
                "user_id": "member",
                "feature_key": "planning",
                "surface": "feature_gate",
                "created_at": day_one,
            },
            {
                "user_id": "member",
                "feature_key": "planning",
                "surface": "feature_gate",
                "created_at": day_one.isoformat(),
            },
            {
                "user_id": "member",
                "feature_key": "rooms",
                "surface": "billing",
                "created_at": day_two.isoformat(),
            },
        ],
        invoices=[
            # A pre-signup invoice must not count.
            {
                "_id": "in_old",
                "user_id": "member",
                "amount_paid": 1200,
                "paid_at": (signup_at - timedelta(days=1)).isoformat(),
            },
            # The invoice has no linked user_id; the existing Stripe customer
            # match links it to the account. Duplicate/replayed invoice rows do
            # not inflate distinct paid members.
            {
                "_id": "in_first",
                "invoice_id": "in_first",
                "user_id": None,
                "stripe_customer_id": "cus_member",
                "amount_paid": 1200,
                "paid_at": day_two.isoformat(),
            },
            {
                "_id": "replay",
                "invoice_id": "in_first",
                "user_id": "member",
                "stripe_customer_id": "cus_member",
                "amount_paid": 1200,
                "paid_at": day_two.isoformat(),
            },
            {
                "_id": "in_renewal",
                "user_id": "member",
                "amount_paid": 1200,
                "paid_at": (day_two + timedelta(days=1)).isoformat(),
            },
            {
                "_id": "in_zero",
                "user_id": "member",
                "amount_paid": 0,
                "paid_at": (day_two + timedelta(days=1)).isoformat(),
            },
        ],
    )

    result = _run(database)

    assert result["stages"][2]["count"] == 1
    assert result["stages"][3]["count"] == 1
    features = {row["feature_key"]: row for row in result["upgrade_features"]}
    assert features["planning"] == {
        "feature_key": "planning",
        "members": 1,
        "paid_members": 1,
    }
    assert features["rooms"]["members"] == 1


def test_trial_signup_is_excluded_but_canceled_pro_tier_is_not_payment_evidence():
    database = _Database(users=[
        _signup(
            "canceled",
            subscription_tier="pro",
            subscription_status="canceled",
            stripe_subscription_id="sub_canceled",
        ),
        _signup(
            "tier_only",
            subscription_tier="team",
            subscription_status="active",
            oneday_cohort_member=True,
        ),
        _signup(
            "trial",
            access="trial",
            subscription_tier="pro",
            subscription_status="trialing",
            trial_expires_at=(NOW + timedelta(days=3)).isoformat(),
        ),
    ])

    result = _run(database)

    assert result["cohort"]["free_signups"] == 2
    assert result["cohort"]["excluded"]["other_signup_plan"] == 1
    assert result["stages"][3]["count"] == 0


def test_founder_and_test_accounts_are_excluded_from_paid_conversion():
    database = _Database(
        users=[
            _signup("founder", email="founder@example.test"),
            _signup("qa", is_test_account=True),
        ],
        invoices=[
            {
                "_id": "founder_invoice",
                "user_id": "founder",
                "amount_paid": 1000,
                "paid_at": NOW - timedelta(days=1),
            },
            {
                "_id": "qa_invoice",
                "user_id": "qa",
                "amount_paid": 1000,
                "paid_at": NOW - timedelta(days=1),
            },
        ],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["founder"] == 1
    assert result["cohort"]["excluded"]["test"] == 1
    assert result["stages"][3]["count"] == 0


def test_authoritative_oneday_complimentary_is_excluded_but_externally_paid_is_retained():
    paid_at = NOW - timedelta(days=2)
    database = _Database(
        users=[
            _signup("oneday_free"),
            _signup("oneday_paid", stripe_customer_id="cus_oneday_paid"),
        ],
        oneday=[
            {"user_id": "oneday_free", "status": "active"},
            {"user_id": "oneday_paid", "status": "active"},
        ],
        invoices=[{
            "_id": "invoice_paid",
            "stripe_customer_id": "cus_oneday_paid",
            "amount_paid": 3000,
            "paid_at": paid_at,
        }],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 1
    assert result["cohort"]["excluded"]["oneday"] == 1
    assert result["stages"][3]["count"] == 1


def test_cached_payment_flags_do_not_override_authoritative_oneday_complimentary_access():
    database = _Database(
        users=[
            _signup(
                "oneday_cached",
                first_stripe_payment_at=(NOW - timedelta(days=2)).isoformat(),
                stripe_paid_invoice_count=1,
                admin_paid_alert_sent=True,
            ),
        ],
        oneday=[{"user_id": "oneday_cached", "status": "active"}],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["oneday"] == 1
    assert result["stages"][3]["count"] == 0


def test_current_team_and_verified_other_complimentary_grants_are_excluded():
    database = _Database(
        users=[
            _signup("team_member", team_id="team_a"),
            _signup(
                "partner_member",
                coaching_entitlement="",
            ),
            _signup(
                "coach_client",
                coaching_entitlement="complimentary",
                coaching_client_active=True,
                coaching_status="active",
                coaching_request_id="ccr_approved",
                coaching_approved_by="admin",
            ),
        ],
        teams=[{
            "team_id": "team_a",
            "status": "active",
            "member_user_ids": ["team_member"],
        }],
        partner_memberships=[{
            "user_id": "partner_member",
            "organization_id": "org_a",
            "status": "active",
        }],
        partner_organizations=[{
            "organization_id": "org_a",
            "status": "active",
            "complimentary_pro": True,
        }],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["team"] == 1
    assert result["cohort"]["excluded"]["complimentary"] == 2


def test_sober_link_members_are_complimentary_without_a_code():
    database = _Database(
        users=[_signup("sober_member")],
        partner_memberships=[{
            "user_id": "sober_member", "organization_id": "sober",
            "status": "active", "role": "member", "source": "group_space_link",
        }],
        partner_organizations=[{
            "organization_id": "sober", "slug": "sober-productivity-group",
            "status": "active", "complimentary_pro": False,
        }],
    )
    result = _run(database)
    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["complimentary"] == 1


def test_existing_free_coaching_invitation_markers_are_complimentary_but_ledger_paid_is_retained():
    paid_at = NOW - timedelta(days=2)
    invitation = {
        "customer_designation": "coaching_client",
        "coaching_status": "active",
        "is_permanent_member": True,
    }
    database = _Database(
        users=[
            _signup("invited_free", **invitation),
            _signup(
                "invited_paid",
                stripe_customer_id="cus_invited_paid",
                **invitation,
            ),
        ],
        invoices=[{
            "_id": "invited_paid_invoice",
            "user_id": "invited_paid",
            "amount_paid": 2500,
            "paid_at": paid_at,
        }],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 1
    assert result["cohort"]["excluded"]["complimentary"] == 1
    assert result["stages"][3]["count"] == 1


def test_partner_membership_resolution_does_not_truncate_after_four_per_user():
    memberships = [
        {
            "user_id": "many_partner_seats",
            "organization_id": f"org_{index}",
            "status": "active",
        }
        for index in range(5)
    ]
    database = _Database(
        users=[_signup("many_partner_seats")],
        partner_memberships=memberships,
        partner_organizations=[{
            "organization_id": "org_4",
            "status": "active",
            "complimentary_pro": True,
        }],
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["complimentary"] == 1


def test_oneday_claim_resolution_includes_more_than_four_claims_per_user():
    claims = [
        {
            "kind": "monthly_code",
            "accepted_user_ids": ["many_oneday_claims"],
        }
        for _ in range(1_001)
    ]
    database = _Database(
        users=[_signup("many_oneday_claims")],
        oneday_invites=claims,
    )

    result = _run(database)

    assert result["cohort"]["free_signups"] == 0
    assert result["cohort"]["excluded"]["oneday"] == 1


def test_access_resolution_read_limits_raise_instead_of_silently_including_unknown_grants(
    monkeypatch,
):
    monkeypatch.setattr(free_to_pro_funnel, "MAX_ACCESS_ROWS", 1)
    partner_db = _Database(
        users=[_signup("partner_overflow")],
        partner_memberships=[
            {"user_id": "partner_overflow", "organization_id": "org_a", "status": "active"},
            {"user_id": "partner_overflow", "organization_id": "org_b", "status": "active"},
        ],
    )
    with pytest.raises(free_to_pro_funnel.AccessResolutionLimitExceeded):
        _run(partner_db)

    from services import freemium

    monkeypatch.setattr(freemium, "MAX_AUTHORITATIVE_ONEDAY_CLAIM_ROWS", 1)
    oneday_db = _Database(
        users=[_signup("oneday_overflow")],
        oneday_invites=[
            {"kind": "monthly_code", "accepted_user_ids": ["oneday_overflow"]},
            {"kind": "monthly_code", "accepted_user_ids": ["oneday_overflow"]},
        ],
    )
    with pytest.raises(AuthoritativeOneDayResolutionLimitExceeded):
        _run(oneday_db)


def test_only_persisted_completed_sprint_logs_count_and_timestamps_are_normalized():
    signup_at = NOW - timedelta(days=8)
    database = _Database(
        users=[_signup("sprint_member", created=signup_at)],
        sprints=[
            {"user_id": "sprint_member", "completed": True, "created_at": signup_at - timedelta(days=1)},
            {"user_id": "sprint_member", "completed": False, "created_at": NOW - timedelta(days=2)},
            {"user_id": "sprint_member", "completed": True, "date": (NOW - timedelta(days=2)).date().isoformat()},
            {"user_id": "sprint_member", "completed": True, "created_at": (NOW - timedelta(days=1)).isoformat()},
        ],
    )
    # This browser-style event deliberately is not a source for the service.
    database.analytics_events = _Collection([{
        "event": "sprint_completed",
        "user_id": "browser_only",
    }])

    result = _run(database)

    assert result["stages"][1]["count"] == 1
    assert parse_timestamp("2026-08-20T12:00:00Z") == NOW - timedelta(days=1)
    assert parse_timestamp(datetime(2026, 8, 20, 12)) == NOW - timedelta(days=1)
    assert parse_timestamp("not-a-date") is None


class _Request:
    headers = {}


def test_upgrade_intent_auth_enum_and_daily_deduplication(monkeypatch):
    database = _Database()
    state = {"mode": "unauthenticated"}

    async def getter(_request):
        if state["mode"] == "unauthenticated":
            raise HTTPException(status_code=401, detail="Authentication required")
        return {"user_id": "member", "email": "member@example.test"}

    monkeypatch.setattr(analytics, "db", database)
    monkeypatch.setattr(analytics, "get_user_from_request", getter)
    with pytest.raises(ValidationError):
        analytics.UpgradeIntentPayload(feature_key="spoofed", surface="billing")

    payload = analytics.UpgradeIntentPayload(
        feature_key="commitments",
        surface="commitment_allowance",
    )
    with pytest.raises(HTTPException) as unauthenticated:
        asyncio.run(analytics.record_upgrade_intent(_Request(), payload))
    assert unauthenticated.value.status_code == 401

    state["mode"] = "authenticated"
    first = asyncio.run(analytics.record_upgrade_intent(_Request(), payload))
    first_timestamp = database.upgrade_intents.rows[0]["created_at"]
    second = asyncio.run(analytics.record_upgrade_intent(_Request(), payload))

    assert first == {"recorded": True}
    assert second == {"recorded": False}
    assert len(database.upgrade_intents.rows) == 1
    assert database.upgrade_intents.rows[0]["created_at"] == first_timestamp


def test_funnel_admin_endpoint_returns_401_and_403_before_reading_data(monkeypatch):
    database = _Database()
    state = {"mode": "unauthenticated"}

    async def getter(_request):
        if state["mode"] == "unauthenticated":
            raise HTTPException(status_code=401, detail="Authentication required")
        return {"user_id": "member", "email": "member@example.test"}

    monkeypatch.setattr(analytics, "db", database)
    monkeypatch.setattr(analytics, "get_user_from_request", getter)
    with pytest.raises(HTTPException) as unauthenticated:
        asyncio.run(analytics.free_to_pro_funnel(_Request(), days=30))
    assert unauthenticated.value.status_code == 401

    state["mode"] = "member"
    with pytest.raises(HTTPException) as forbidden:
        asyncio.run(analytics.free_to_pro_funnel(_Request(), days=30))
    assert forbidden.value.status_code == 403


def test_http_contract_paths_auth_enums_and_admin_aggregation(monkeypatch):
    signup_now = datetime.now(timezone.utc)
    database = _Database(
        users=[_signup("member", created=signup_now - timedelta(days=2))]
    )

    async def getter(request):
        token = request.headers.get("authorization")
        if token == "Bearer admin":
            return {"user_id": "admin", "email": "admin@example.test", "is_admin": True}
        if token == "Bearer member":
            return {"user_id": "member", "email": "member@example.test"}
        raise HTTPException(status_code=401, detail="Authentication required")

    monkeypatch.setattr(analytics, "db", database)
    monkeypatch.setattr(analytics, "get_user_from_request", getter)
    app = FastAPI()
    app.include_router(analytics.router, prefix="/api")
    app.include_router(analytics.admin_analytics_router, prefix="/api")
    client = TestClient(app)

    assert client.post(
        "/api/analytics/upgrade-intent",
        json={"feature_key": "planning", "surface": "feature_gate"},
    ).status_code == 401
    assert client.post(
        "/api/analytics/upgrade-intent",
        headers={"Authorization": "Bearer member"},
        json={"feature_key": "browser_spoof", "surface": "feature_gate"},
    ).status_code == 422
    assert client.post(
        "/api/analytics/upgrade-intent",
        headers={"Authorization": "Bearer member"},
        json={
            "feature_key": "planning",
            "surface": "feature_gate",
            "user_id": "spoofed",
        },
    ).status_code == 422
    first = client.post(
        "/api/analytics/upgrade-intent",
        headers={"Authorization": "Bearer member"},
        json={"feature_key": "planning", "surface": "feature_gate"},
    )
    second = client.post(
        "/api/analytics/upgrade-intent",
        headers={"Authorization": "Bearer member"},
        json={"feature_key": "planning", "surface": "feature_gate"},
    )
    assert first.status_code == 200 and first.json() == {"recorded": True}
    assert second.status_code == 200 and second.json() == {"recorded": False}

    async def analytics_write_fails(*_args, **_kwargs):
        raise RuntimeError("local analytics write failure")

    database.upgrade_intents.update_one = analytics_write_fails
    best_effort = client.post(
        "/api/analytics/upgrade-intent",
        headers={"Authorization": "Bearer member"},
        json={"feature_key": "planning", "surface": "feature_gate"},
    )
    assert best_effort.status_code == 200
    assert best_effort.json() == {"recorded": False}

    funnel_path = "/api/admin/analytics/free-to-pro-funnel?days=7"
    assert client.get(funnel_path).status_code == 401
    assert client.get(
        funnel_path, headers={"Authorization": "Bearer member"}
    ).status_code == 403
    admin_response = client.get(
        funnel_path, headers={"Authorization": "Bearer admin"}
    )
    assert admin_response.status_code == 200
    assert admin_response.json()["cohort"]["free_signups"] == 1
    assert client.get(
        "/api/admin/analytics/free-to-pro-funnel?days=14",
        headers={"Authorization": "Bearer admin"},
    ).status_code == 422
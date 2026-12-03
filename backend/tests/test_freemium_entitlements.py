"""Focused entitlement and route-guard regression coverage."""

from __future__ import annotations

import asyncio
import os
import sys
from unittest.mock import MagicMock
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest


_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from services.freemium import has_pro_access  # noqa: E402
from server import _requires_pro_access  # noqa: E402


class _Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length=None):
        return self.rows[:length] if length is not None else list(self.rows)


class _Collection:
    def __init__(self, rows=()):
        self.rows = list(rows)

    async def find_one(self, query, projection=None):
        for row in self.rows:
            if all(
                (row.get(key) in value["$in"])
                if isinstance(value, dict) and "$in" in value
                else row.get(key) == value
                for key, value in query.items()
            ):
                return dict(row)
        return None

    def find(self, query, projection=None):
        matches = []
        for row in self.rows:
            if all(
                (value in row.get(key, []))
                if key == "accepted_user_ids"
                else row.get(key) == value
                for key, value in query.items()
            ):
                matches.append(dict(row))
        return _Cursor(matches)


class _FakeDatabase:
    def __init__(self, *, teams=(), oneday=(), invites=(), partner_memberships=(), partners=()):
        self.teams = _Collection(teams)
        self.oneday_memberships = _Collection(oneday)
        self.oneday_invites = _Collection(invites)
        self.partner_memberships = _Collection(partner_memberships)
        self.partner_organizations = _Collection(partners)


def _run(user, database=None):
    return asyncio.run(has_pro_access(user, database or _FakeDatabase()))


def _future(days=3):
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


@pytest.mark.parametrize(
    "user",
    [
        {"user_id": "u", "subscription_tier": "free", "subscription_status": "active", "coach_id": "c1"},
        {"user_id": "u", "subscription_tier": "coaching", "subscription_status": "active", "coach_id": "c1"},
        {
            "user_id": "u",
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "coaching_client_active": True,
            "coaching_status": "active",
        },
    ],
)
def test_self_service_coach_fields_do_not_grant_pro(user):
    assert _run(user) is False


@pytest.mark.parametrize(
    "user",
    [
        {"subscription_tier": "pro", "subscription_status": "active"},
        {"subscription_tier": "student", "subscription_status": "active"},
        {
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "stripe_subscription_id": "sub_paid_coaching",
        },
        {
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "is_permanent_member": True,
        },
        {
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "is_permanent_member": True,
            "coaching_entitlement": "complimentary",
            "coaching_client_active": True,
            "coaching_status": "active",
        },
        {
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "coaching_entitlement": "complimentary",
            "coaching_client_active": True,
            "coaching_status": "active",
            "coaching_assignment_source": "coach_admin",
            "coaching_assigned_by": "coach_admin_1",
        },
        {"subscription_tier": "free", "subscription_status": "expired", "is_permanent_pro": True},
        {
            "subscription_tier": "trial",
            "subscription_status": "trialing",
            "trial_expires_at": _future(),
        },
        {
            "subscription_tier": "pro",
            "subscription_status": "trialing",
            "trial_expires_at": _future(),
            "stripe_subscription_id": "sub_trial",
        },
        {
            "subscription_tier": "pro",
            "subscription_status": "needs_checkout",
            "trial_expires_at": _future(),
        },
    ],
)
def test_authoritative_paid_permanent_and_unexpired_trial_access(user):
    assert _run({"user_id": "u", **user}) is True


@pytest.mark.parametrize(
    "user",
    [
        {"subscription_tier": "trial", "subscription_status": "trialing"},
        {"subscription_tier": "trial", "subscription_status": "needs_checkout"},
        {
            "subscription_tier": "trial",
            "subscription_status": "trialing",
            "trial_expires_at": "not-a-date",
        },
        {
            "subscription_tier": "trial",
            "subscription_status": "needs_checkout",
            "trial_expires_at": "2020-01-01T00:00:00+00:00",
        },
        {"subscription_tier": "pro", "subscription_status": "trialing"},
        {
            "subscription_tier": "student",
            "subscription_status": "needs_checkout",
            "trial_expires_at": "2020-01-01T00:00:00+00:00",
        },
        {"subscription_tier": "free", "subscription_status": "needs_checkout", "trial_expires_at": _future()},
    ],
)
def test_trialing_and_checkout_pending_fail_closed_without_valid_trial_end(user):
    assert _run({"user_id": "u", **user}) is False


def test_active_team_seat_and_one_day_access_remain_entitled():
    team_db = _FakeDatabase(teams=[{
        "team_id": "t1",
        "status": "active",
        "member_user_ids": ["u"],
    }])
    assert _run({"user_id": "u", "team_id": "t1"}, team_db) is True

    inactive_team_db = _FakeDatabase(teams=[{
        "team_id": "t1",
        "status": "canceled",
        "member_user_ids": ["u"],
    }])
    assert _run({"user_id": "u", "team_id": "t1"}, inactive_team_db) is False

    active_trial_team = _FakeDatabase(teams=[{
        "team_id": "t1",
        "status": "active",
        "stripe_subscription_status": "trialing",
        "trial_expires_at": _future(),
        "member_user_ids": ["u"],
    }])
    assert _run({
        "user_id": "u",
        "team_id": "t1",
        "subscription_tier": "team",
        "subscription_status": "active",
    }, active_trial_team) is True

    expired_trial_team = _FakeDatabase(teams=[{
        "team_id": "t1",
        "status": "active",
        "stripe_subscription_status": "trialing",
        "trial_expires_at": _future(-1),
        "member_user_ids": ["u"],
    }])
    assert _run({
        "user_id": "u",
        "team_id": "t1",
        "subscription_tier": "team",
        "subscription_status": "active",
    }, expired_trial_team) is False

    missing_trial_end = _FakeDatabase(teams=[{
        "team_id": "t1",
        "status": "active",
        "stripe_subscription_status": "trialing",
        "member_user_ids": ["u"],
    }])
    assert _run({
        "user_id": "u",
        "team_id": "t1",
        "subscription_tier": "team",
        "subscription_status": "active",
    }, missing_trial_end) is False

    oneday_db = _FakeDatabase(oneday=[{"user_id": "u", "status": "active"}])
    assert _run({"user_id": "u"}, oneday_db) is True


def test_redeemed_oneday_code_keeps_pro_after_monthly_code_expiry():
    database = _FakeDatabase(invites=[{
        "kind": "monthly_code",
        "accepted_user_ids": ["u"],
        "period": "2026-01",
        "expires_at": "2026-02-01T06:00:00+00:00",
        "access_rank": 0,
        "role": "student",
    }])
    assert _run({
        "user_id": "u",
        "subscription_tier": "free",
        "subscription_status": "expired",
    }, database) is True


def test_open_access_oneday_membership_keeps_complimentary_pro():
    """OneDay stays free without codes or personal billing changes."""
    open_row = {"user_id": "u", "status": "active", "role": "student",
                "staff_role": None, "source": "oneday-open-access"}
    assert _run({"user_id": "u", "subscription_tier": "free"},
                _FakeDatabase(oneday=[open_row])) is True
    # An independent monthly-code claim still grants Pro.
    assert _run({"user_id": "u"}, _FakeDatabase(oneday=[open_row], invites=[{
        "kind": "monthly_code", "accepted_user_ids": ["u"], "access_rank": 0,
    }])) is True
    # A staff role on the row can only come from a staff grant.
    staff_row = {**open_row, "role": "admin", "staff_role": "mentor"}
    assert _run({"user_id": "u"}, _FakeDatabase(oneday=[staff_row])) is True
    # Invite/code-created rows keep Pro exactly as before.
    invited = {**open_row, "source": "monthly_code"}
    assert _run({"user_id": "u"}, _FakeDatabase(oneday=[invited])) is True


@pytest.mark.parametrize("status,expected", [("active", True), ("inactive", False)])
def test_open_oneday_access_agrees_for_member_billing_and_bulk_reports(status, expected):
    from services.freemium import (
        authoritative_oneday_user_ids,
        has_authoritative_oneday_access,
    )

    user = {"user_id": "u", "subscription_tier": "free",
            "subscription_status": "expired", "oneday_cohort_member": False}
    membership = {"user_id": "u", "status": status, "role": "student",
                  "source": "oneday-open-access"}
    # Active enrollment needs no code. Revocation must override a stale claim.
    claims = [] if expected else [{"kind": "monthly_code", "accepted_user_ids": ["u"]}]
    database = _FakeDatabase(oneday=[membership], invites=claims)
    database.oneday_memberships.find = MagicMock(return_value=_Cursor([membership]))
    database.oneday_invites.find = MagicMock(return_value=_Cursor(claims))

    assert _run(user, database) is expected
    assert asyncio.run(has_authoritative_oneday_access(user, database)) is expected
    assert asyncio.run(authoritative_oneday_user_ids(["u"], database)) == ({"u"} if expected else set())


def test_inactive_oneday_membership_overrides_stale_code_claim():
    database = _FakeDatabase(
        oneday=[{"user_id": "u", "status": "inactive"}],
        invites=[{
            "kind": "monthly_code",
            "accepted_user_ids": ["u"],
            "access_rank": 0,
            "role": "student",
        }],
    )
    assert _run({
        "user_id": "u",
        "subscription_tier": "free",
        "subscription_status": "active",
        "oneday_cohort_member": True,
    }, database) is False


def test_only_active_complimentary_partner_organization_grants_access():
    database = _FakeDatabase(
        partner_memberships=[{"user_id": "u", "organization_id": "org1", "status": "active"}],
        partners=[{"organization_id": "org1", "status": "active", "complimentary_pro": True}],
    )
    assert _run({"user_id": "u"}, database) is True

    inactive = _FakeDatabase(
        partner_memberships=[{"user_id": "u", "organization_id": "org1", "status": "inactive"}],
        partners=[{"organization_id": "org1", "status": "active", "complimentary_pro": True}],
    )
    assert _run({"user_id": "u"}, inactive) is False

    non_complimentary = _FakeDatabase(
        partner_memberships=[{"user_id": "u", "organization_id": "org1", "status": "active"}],
        partners=[{"organization_id": "org1", "status": "active", "complimentary_pro": False}],
    )
    assert _run({"user_id": "u"}, non_complimentary) is False


def test_link_joined_partner_membership_does_not_grant_complimentary_pro():
    """Other partners do not inherit Sober Founders' code-free Pro exception."""
    partners = [{"organization_id": "org1", "status": "active", "complimentary_pro": True}]
    link = {"user_id": "u", "organization_id": "org1", "status": "active",
            "role": "member", "source": "group_space_link"}
    assert _run({"user_id": "u"}, _FakeDatabase(
        partner_memberships=[link], partners=partners)) is False
    code = {**link, "source": "monthly_code"}
    assert _run({"user_id": "u"}, _FakeDatabase(
        partner_memberships=[code], partners=partners)) is True


@pytest.mark.parametrize("complimentary", [True, False])
@pytest.mark.parametrize("membership_status,organization_status,expected", [
    ("active", "active", True),
    ("inactive", "active", False),
    ("active", "archived", False),
])
def test_sober_founders_link_members_receive_indefinite_pro(
    complimentary, membership_status, organization_status, expected,
):
    database = _FakeDatabase(
        partner_memberships=[{
            "user_id": "u", "organization_id": "sober", "status": membership_status,
            "role": "member", "source": "group_space_link",
        }],
        partners=[{
            "organization_id": "sober", "slug": "sober-productivity-group",
            "status": organization_status, "complimentary_pro": complimentary,
        }],
    )
    assert _run({
        "user_id": "u", "subscription_status": "expired",
        "subscription_tier": "free", "trial_expires_at": "2020-01-01T00:00:00+00:00",
    }, database) is expected


def test_background_google_sync_reports_pro_requirement_without_provider_calls(monkeypatch):
    async def deny_free_account(user, database=None):
        return False

    monkeypatch.setattr("services.freemium.has_pro_access", deny_free_account)
    from services import google_tasks_sync

    result = asyncio.run(google_tasks_sync.reconcile({
        "user_id": "free-user",
        "google_tasks_sync_enabled": True,
    }))
    assert result == {"status": "pro_required"}


def test_expired_member_background_hooks_do_not_seed_plans_or_run_people_sync(monkeypatch):
    async def deny_free_account(user, database=None):
        return False

    monkeypatch.setattr("services.freemium.has_pro_access", deny_free_account)
    from services import operating_plan_daily

    seeded = asyncio.run(operating_plan_daily.ensure_seeded_today({
        "user_id": "former-pro",
        "subscription_tier": "trial",
        "subscription_status": "expired",
        "trial_expires_at": "2020-01-01T00:00:00+00:00",
    }))
    assert seeded == {"seeded": False, "reason": "pro_required"}

    from services import people_google_sync

    async def deny_people_sync(_user_id):
        return False

    monkeypatch.setattr(people_google_sync, "_has_pro_access", deny_people_sync)
    assert asyncio.run(people_google_sync.sync_gmail_for_user("former-pro")) == {
        "status": "pro_required"
    }
    assert asyncio.run(people_google_sync.sync_calendar_for_user("former-pro")) == {
        "status": "pro_required"
    }
    assert asyncio.run(people_google_sync.import_google_contacts("former-pro")) == {
        "status": "pro_required",
        "new": 0,
        "matched": 0,
    }
    assert asyncio.run(people_google_sync.push_next_touch_task("former-pro", "contact")) == {
        "status": "pro_required"
    }


def test_weekly_results_email_and_ai_insight_require_pro(monkeypatch):
    import weekly_results_email

    async def deny_free_account(user, database=None):
        return False

    class _Client:
        closed = False

        def close(self):
            self.closed = True

    client = _Client()
    monkeypatch.setattr("services.freemium.has_pro_access", deny_free_account)
    monkeypatch.setattr(weekly_results_email, "_get_db", lambda: (object(), client))
    user = {"user_id": "former-pro", "subscription_tier": "trial", "subscription_status": "expired"}
    assert asyncio.run(weekly_results_email.send_results_email_to_user(user)) is False
    assert client.closed is True
    assert asyncio.run(weekly_results_email._build_ai_insight(object(), user, {})) is None


def test_mcp_initialize_remains_available_but_authenticated_tool_calls_require_pro(monkeypatch):
    from fastapi import HTTPException
    import mcp_server

    async def signed_in_free_member(_request):
        return (
            {"user_id": "free-user", "subscription_tier": "free", "subscription_status": "active"},
            {"scope": ["mcp:read", "mcp:write"]},
        )

    class _Request:
        headers = {"accept": "application/json"}
        url = SimpleNamespace(
            scheme="http",
            netloc="localhost",
            hostname="localhost",
        )

        def __init__(self, payload):
            self.payload = payload

        async def json(self):
            return self.payload

    monkeypatch.setattr(mcp_server, "mcp_user", signed_in_free_member)
    monkeypatch.setattr("services.freemium.has_pro_access", lambda *args, **kwargs: False)

    initialize = asyncio.run(mcp_server.endpoint(_Request({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {"protocolVersion": "2025-11-25"},
    })))
    assert initialize.status_code == 200

    async def reject_free_access(user, database=None):
        raise HTTPException(status_code=402, detail={"code": "pro_required"})

    monkeypatch.setattr("services.freemium.ensure_pro_access", reject_free_access)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(mcp_server.endpoint(_Request({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/list",
        })))
    assert exc.value.status_code == 402


@pytest.mark.parametrize(
    "method,path,required",
    [
        ("GET", "/api/stats/community-comparison", True),
        ("GET", "/api/stats/circle-comparison", True),
        ("POST", "/api/stats/community-comparison", False),
        ("POST", "/api/stats/circle-comparison", False),
        ("GET", "/api/sprints/reflections", True),
        ("POST", "/api/sprints/reflections", False),
        ("POST", "/api/sprints/reflection", False),
        ("POST", "/api/sprints/log", False),
        ("POST", "/api/cognitive/sprint-complete", False),
        ("POST", "/api/cognitive/record-break", False),
        ("POST", "/api/coach/ask", True),
        ("POST", "/api/coach/recommend", True),
        ("POST", "/api/coach/schedule-sprint", True),
        ("GET", "/api/coach/history", True),
        ("GET", "/api/coach/results-insight", True),
        ("GET", "/api/coach/clients", False),
        ("GET", "/api/coach/admin/users", False),
        ("POST", "/api/coach/auth/google", False),
        ("GET", "/api/tasks/sync-settings", False),
        ("POST", "/api/tasks/sync-settings", True),
        ("POST", "/api/tasks/sync", True),
        ("GET", "/.well-known/oauth-authorization-server", False),
        ("POST", "/api/mcp/register", False),
        # Pro or the weekly free Room pass, enforced by the join endpoint.
        ("POST", "/api/live-rooms/study/join", False),
        ("POST", "/api/sprint-rooms/join", True),
        ("GET", "/api/live-rooms/peek", False),
    ],
)
def test_pro_route_guard_keeps_exact_feature_boundaries(method, path, required):
    assert _requires_pro_access(method, path) is required


def test_free_schedule_sprint_is_rejected_before_handler_or_google(monkeypatch):
    from fastapi import HTTPException

    import server

    called = []

    async def free_user(_request):
        return {"user_id": "free-user", "subscription_tier": "free"}

    async def reject_free_access(_user, database=None):
        raise HTTPException(status_code=402, detail={"code": "pro_required"})

    class _Downstream:
        async def __call__(self, _scope, _receive, _send):
            called.append("handler")

    monkeypatch.setattr(server, "get_user_from_request", free_user)
    monkeypatch.setattr("services.freemium.ensure_pro_access", reject_free_access)
    gate = server._ProEntitlementGate(_Downstream())
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/coach/schedule-sprint",
        "raw_path": b"/api/coach/schedule-sprint",
        "query_string": b"",
        "root_path": "",
        "headers": [],
        "client": ("127.0.0.1", 12345),
        "server": ("127.0.0.1", 80),
    }
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    asyncio.run(gate(scope, receive, send))
    assert called == []
    assert sent[0]["status"] == 402
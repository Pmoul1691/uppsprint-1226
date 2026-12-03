"""HTTP integration tests for the Free-to-Pro funnel on the local test DB.

The shared conftest removes MONGO_URL from the harness server and pins it to
local mongod. These tests create only local account/session/ledger fixtures;
they never contact Stripe or another provider.
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests


BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API_URL = f"{BASE_URL}/api"
pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.fixture
def api_client():
    client = requests.Session()
    yield client
    client.close()


@pytest.fixture
def account_factory(db):
    """Create disposable test users and opaque local session tokens."""
    inserted_user_ids = []
    tracked_user_ids = []
    inserted_session_tokens = []
    replaced_users = []

    def create(*, email=None, authenticated=False, **fields):
        suffix = uuid.uuid4().hex
        user_id = f"TEST_free_funnel_{suffix}"
        email = email or f"{user_id.lower()}@example.test"
        prior = db.users.find_one({"email": email})
        if prior:
            replaced_users.append(prior)
            user_id = prior["user_id"]
        tracked_user_ids.append(user_id)

        user = {
            "user_id": user_id,
            "email": email,
            "name": "Local Funnel Test",
            "subscription_tier": "free",
            "subscription_status": "active",
            "is_admin": False,
            # Deliberately outside all requested windows unless a funnel case
            # explicitly supplies a recent timestamp.
            "created_at": datetime(2020, 1, 1, tzinfo=timezone.utc),
            **fields,
        }
        if prior:
            user["_id"] = prior["_id"]
            db.users.replace_one({"_id": prior["_id"]}, user)
        else:
            db.users.insert_one(user)
            inserted_user_ids.append(user_id)

        token = None
        if authenticated:
            token = uuid.uuid4().hex
            inserted_session_tokens.append(token)
            db.user_sessions.insert_one({
                "user_id": user_id,
                "session_token": token,
                "expires_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
            })
        return {"user_id": user_id, "email": email, "token": token}

    yield create

    if inserted_session_tokens:
        db.user_sessions.delete_many({"session_token": {"$in": inserted_session_tokens}})
    if tracked_user_ids:
        db.upgrade_intents.delete_many({"user_id": {"$in": tracked_user_ids}})
    if inserted_user_ids:
        db.users.delete_many({"user_id": {"$in": inserted_user_ids}})
    for original in reversed(replaced_users):
        db.users.replace_one({"_id": original["_id"]}, original, upsert=True)


@pytest.fixture(autouse=True)
def isolated_signup_window(db):
    """Other suites' local members must not enter this report's exact cohort."""
    assert db.name.startswith("ultradia_test_"), "Never modify a non-test database"
    originals = list(db.users.find({}, {"_id": 1, "created_at": 1}))
    db.users.update_many(
        {},
        {"$set": {"created_at": datetime(2020, 1, 1, tzinfo=timezone.utc)}},
    )
    yield
    for original in originals:
        update = (
            {"$set": {"created_at": original["created_at"]}}
            if "created_at" in original
            else {"$unset": {"created_at": ""}}
        )
        db.users.update_one({"_id": original["_id"]}, update)


@pytest.fixture
def local_fixture_rows(db):
    """Delete ledger/activity fixtures after HTTP assertions finish."""
    inserted_ids = {}

    def insert(collection_name, document):
        result = db[collection_name].insert_one(document)
        inserted_ids.setdefault(collection_name, []).append(result.inserted_id)
        return result.inserted_id

    yield insert

    for collection_name, row_ids in inserted_ids.items():
        db[collection_name].delete_many({"_id": {"$in": row_ids}})


def _auth(account):
    return {"Authorization": f"Bearer {account['token']}"}


def test_upgrade_intent_http_auth_enum_dedupe_and_server_owned_identity(
    db, api_client, account_factory
):
    member = account_factory(authenticated=True)
    body = {"feature_key": "commitments", "surface": "commitment_allowance"}

    unauthenticated = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        json=body,
        timeout=15,
    )
    assert unauthenticated.status_code == 401

    invalid_feature = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(member),
        json={"feature_key": "browser_sprint", "surface": "billing"},
        timeout=15,
    )
    assert invalid_feature.status_code == 422
    invalid_surface = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(member),
        json={"feature_key": "rooms", "surface": "browser_surface"},
        timeout=15,
    )
    assert invalid_surface.status_code == 422
    spoofed_identity = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(member),
        json={**body, "user_id": "somebody-else"},
        timeout=15,
    )
    assert spoofed_identity.status_code == 422

    first = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(member),
        json=body,
        timeout=15,
    )
    first_record = db.upgrade_intents.find_one({"user_id": member["user_id"]})
    second = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(member),
        json=body,
        timeout=15,
    )

    assert first.status_code == 200
    assert first.json() == {"recorded": True}
    assert second.status_code == 200
    assert second.json() == {"recorded": False}
    assert first_record is not None
    assert first_record["feature_key"] == "commitments"
    assert first_record["surface"] == "commitment_allowance"
    assert first_record["user_id"] == member["user_id"]
    assert isinstance(first_record["created_at"], datetime)
    assert first_record["utc_day"] == first_record["created_at"].date().isoformat()
    assert "somebody-else" not in first_record.values()


def test_funnel_http_requires_admin_validates_window_and_returns_aggregate_only(
    api_client, account_factory
):
    member = account_factory(authenticated=True)
    admin = account_factory(authenticated=True, is_admin=True)
    path = f"{API_URL}/admin/analytics/free-to-pro-funnel"

    unauthenticated = api_client.get(path, timeout=15)
    assert unauthenticated.status_code == 401
    forbidden = api_client.get(path, headers=_auth(member), timeout=15)
    assert forbidden.status_code == 403

    for days in (7, 30, 90):
        response = api_client.get(
            path,
            params={"days": days},
            headers=_auth(admin),
            timeout=15,
        )
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["days"] == days
        assert set(payload) == {
            "days",
            "period_start",
            "period_end",
            "cohort",
            "stages",
            "sources",
            "upgrade_features",
            "notes",
        }

    invalid_range = api_client.get(
        path,
        params={"days": 14},
        headers=_auth(admin),
        timeout=15,
    )
    assert invalid_range.status_code == 422


def test_http_funnel_uses_persisted_milestones_and_verified_exclusions(
    db, api_client, account_factory, local_fixture_rows
):
    now = datetime.now(timezone.utc)
    signup = now - timedelta(days=3)
    paid = account_factory(
        authenticated=True,
        signup_access_type="free",
        created_at=signup,
        registration_source="organic",
        stripe_customer_id=f"cus_local_{uuid.uuid4().hex}",
    )
    signup_offset = (now - timedelta(hours=2)).astimezone(
        timezone(timedelta(hours=5))
    )
    browser_only = account_factory(
        signup_access_type="free",
        # The local wall time is later than UTC now, though the represented
        # instant is two hours in the past. Mongo string comparison must not
        # discard this account at the report's upper boundary.
        created_at=signup_offset.isoformat(),
        registration_source="direct",
    )
    historical_unknown = account_factory(
        created_at=now - timedelta(days=2),
        subscription_tier="free",
        subscription_status="active",
    )
    oneday_complimentary = account_factory(
        signup_access_type="free",
        created_at=now - timedelta(days=2),
        subscription_tier="pro",
        subscription_status="active",
    )
    local_fixture_rows("oneday_memberships", {
        "user_id": oneday_complimentary["user_id"],
        "status": "active",
        "role": "student",
    })

    configured_admins = [
        email.strip().lower()
        for email in os.environ.get(
            "ADMIN_EMAILS", "peter@1691inc.com"
        ).split(",")
        if email.strip()
    ]
    founder_email = (
        configured_admins[0]
        if configured_admins
        else os.environ.get("MASTER_ACCOUNT_EMAIL", "peter@1691inc.com").strip().lower()
    )
    founder = account_factory(
        email=founder_email,
        signup_access_type="free",
        created_at=now - timedelta(days=2),
    )
    trial = account_factory(
        signup_access_type="trial",
        created_at=now - timedelta(days=2),
        subscription_tier="pro",
        subscription_status="trialing",
        trial_expires_at=(now + timedelta(days=5)).isoformat(),
    )

    # The Sprint stage reads only persisted completed sprint_logs, not browser
    # analytics events or incomplete timer rows.
    local_fixture_rows("sprint_logs", {
        "user_id": paid["user_id"],
        "completed": True,
        # The event's offset-string wall time is later than UTC now, but the
        # represented UTC instant is valid and must survive the prefilter.
        "completed_at": (now - timedelta(hours=1)).astimezone(
            timezone(timedelta(hours=5))
        ).isoformat(),
    })
    local_fixture_rows("sprint_logs", {
        "user_id": paid["user_id"],
        "completed": False,
        "created_at": now - timedelta(hours=2),
    })
    local_fixture_rows("analytics_events", {
        "user_id": browser_only["user_id"],
        "event": "sprint_completed",
        "created_at": now - timedelta(days=1),
    })

    # The ledger record is already keyed to this Stripe customer but has no
    # user_id, as can happen when payment arrives before account linkage.
    invoice_id = f"in_local_{uuid.uuid4().hex}"
    local_fixture_rows("stripe_revenue_events", {
        "_id": f"{invoice_id}_original",
        "invoice_id": invoice_id,
        "user_id": None,
        "stripe_customer_id": db.users.find_one(
            {"user_id": paid["user_id"]}
        )["stripe_customer_id"],
        "amount_paid": 2500,
        "paid_at": now - timedelta(days=1),
    })
    # A replay with another storage key and a renewal both remain one paid
    # member; the $0 row never establishes paid conversion.
    for invoice in [
        {
            "_id": f"{invoice_id}_replay",
            "invoice_id": invoice_id,
            "user_id": paid["user_id"],
            "stripe_customer_id": db.users.find_one(
                {"user_id": paid["user_id"]}
            )["stripe_customer_id"],
            "amount_paid": 2500,
            "paid_at": now - timedelta(days=1),
        },
        {
            "_id": f"{invoice_id}_renewal",
            "invoice_id": f"{invoice_id}_renewal",
            "user_id": paid["user_id"],
            "amount_paid": 2500,
            "paid_at": now - timedelta(hours=12),
        },
        {
            "_id": f"{invoice_id}_zero",
            "invoice_id": f"{invoice_id}_zero",
            "user_id": paid["user_id"],
            "amount_paid": 0,
            "paid_at": now - timedelta(hours=8),
        },
        {
            "_id": f"{invoice_id}_founder",
            "invoice_id": f"{invoice_id}_founder",
            "user_id": founder["user_id"],
            "amount_paid": 12000,
            "paid_at": now - timedelta(days=1),
        },
    ]:
        local_fixture_rows("stripe_revenue_events", invoice)

    intent = api_client.post(
        f"{API_URL}/analytics/upgrade-intent",
        headers=_auth(paid),
        json={"feature_key": "rooms", "surface": "feature_gate"},
        timeout=15,
    )
    assert intent.status_code == 200
    assert intent.json() == {"recorded": True}

    admin = account_factory(authenticated=True, is_admin=True)
    response = api_client.get(
        f"{API_URL}/admin/analytics/free-to-pro-funnel",
        params={"days": 7},
        headers=_auth(admin),
        timeout=15,
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["cohort"]["free_signups"] == 2, payload["cohort"]
    assert payload["cohort"]["unknown_signup_plan"] == 1
    assert payload["cohort"]["excluded"]["oneday"] == 1
    assert payload["cohort"]["excluded"]["founder"] == 1
    assert payload["cohort"]["excluded"]["other_signup_plan"] == 1

    stages = {row["key"]: row for row in payload["stages"]}
    assert stages["signed_up"]["count"] == 2
    assert stages["first_completed_sprint"]["count"] == 1
    assert stages["upgrade_intent"]["count"] == 1
    assert stages["first_positive_invoice"]["count"] == 1
    assert all(0 <= stage["rate"] <= 100 for stage in stages.values())
    sources = {row["source"]: row for row in payload["sources"]}
    assert sources["direct"]["signups"] == 1
    features = {row["feature_key"]: row for row in payload["upgrade_features"]}
    assert features["rooms"]["members"] == 1
    assert features["rooms"]["paid_members"] == 1

    report_json = json.dumps(payload)
    for account in (paid, browser_only, historical_unknown, oneday_complimentary, founder, trial):
        assert account["email"] not in report_json
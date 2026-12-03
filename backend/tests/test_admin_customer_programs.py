"""HTTP regressions for scoped customer-program admin reporting.

These requests use the conftest local-only Mongo harness and do not contact
billing or other providers.
"""
from __future__ import annotations

import csv
import io
import os
import uuid

import jwt
import pytest
import requests


BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API_URL = f"{BASE_URL}/api"
JWT_SECRET = os.environ["JWT_SECRET"]
MASTER_EMAIL = os.environ.get("MASTER_ACCOUNT_EMAIL", "peter@1691inc.com").strip().lower()
pytestmark = pytest.mark.usefixtures("local_test_server")


def _headers(user_id):
    token = jwt.encode({"user_id": user_id}, JWT_SECRET, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def program_rows(db):
    suffix = uuid.uuid4().hex
    admin_id = f"admin-program-{suffix}"
    ids = {
        "admin": admin_id,
        "paid": f"paid-oneday-{suffix}",
        "free": f"free-oneday-{suffix}",
        "inactive": f"inactive-oneday-{suffix}",
        "claim": f"claim-oneday-{suffix}",
        "legacy": f"legacy-oneday-{suffix}",
        "upsprint": f"upsprint-search-{suffix}",
        "general_free": f"general-free-{suffix}",
        "pro": f"general-pro-{suffix}",
        "master": f"master-virtual-{suffix}",
    }
    users = [
        {
            "user_id": ids["admin"], "email": f"{admin_id}@example.test",
            "name": "Test Admin", "is_admin": True,
        },
        {
            "user_id": ids["paid"], "email": f"paid-{suffix}@example.test",
            "name": "Zed Paid", "stripe_paid_invoice_count": 1,
            "is_stripe_paid": True,
            "created_at": "2024-08-05T00:00:00+00:00",
        },
        {
            "user_id": ids["free"], "email": f"free-{suffix}@example.test",
            "name": "Ada Free", "created_at": "2024-08-02T00:00:00+00:00",
        },
        {
            "user_id": ids["inactive"], "email": f"inactive-{suffix}@example.test",
            "name": "Inactive OneDay", "oneday_cohort_member": True,
            "created_at": "2024-08-04T00:00:00+00:00",
        },
        {
            "user_id": ids["claim"], "email": f"claim-{suffix}@example.test",
            "name": "Claimed OneDay", "created_at": "2024-08-03T00:00:00+00:00",
        },
        {
            "user_id": ids["legacy"], "email": f"legacy-{suffix}@example.test",
            "name": "Legacy OneDay", "oneday_cohort_member": True,
            "created_at": "2024-08-01T00:00:00+00:00",
        },
        {
            "user_id": ids["upsprint"], "email": f"upsprint-{suffix}@example.test",
            "name": "Needle [Exact] Match", "bio": '=HYPERLINK("https://example.test")',
            "session_secret": "NEVER_EXPORT",
        },
        {
            "user_id": ids["general_free"], "email": f"general-free-{suffix}@example.test",
            "name": "General Free", "subscription_tier": "free",
        },
        {
            "user_id": ids["pro"], "email": f"general-pro-{suffix}@example.test",
            "name": "General Pro", "subscription_tier": "pro",
        },
        {
            "user_id": ids["master"], "email": MASTER_EMAIL,
            "name": "Master Virtual Admin",
        },
    ]
    db.users.insert_many(users)
    db.oneday_memberships.insert_many([
        {"user_id": ids["paid"], "status": "active", "role": "student"},
        {"user_id": ids["free"], "status": "active", "role": "student"},
        {"user_id": ids["inactive"], "status": "inactive", "role": "student"},
    ])
    db.oneday_invites.insert_one({
        "kind": "monthly_code",
        "accepted_user_ids": [ids["claim"], ids["inactive"]],
        "access_rank": 0,
    })
    yield ids
    db.users.delete_many({"user_id": {"$in": list(ids.values())}})
    db.oneday_memberships.delete_many({"user_id": {"$in": list(ids.values())}})
    db.oneday_invites.delete_many({
        "accepted_user_ids": {"$in": list(ids.values())}
    })


def test_program_filters_totals_sorting_and_search_cover_population(program_rows):
    response = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={
            "customer_program": "oneday", "sort_by": "name",
            "skip": 1, "limit": 2,
        },
        timeout=10,
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["total"] == 5
    assert data["skip"] == 1 and data["limit"] == 2
    assert [row["name"] for row in data["users"]] == [
        "Claimed OneDay", "Inactive OneDay",
    ]
    rows = {row["user_id"]: row for row in data["users"]}
    assert rows[program_rows["claim"]]["customer_program"] == "oneday"
    assert rows[program_rows["claim"]]["oneday_membership_status"] == "active"
    assert rows[program_rows["claim"]]["is_oneday_member"] is True
    assert rows[program_rows["inactive"]]["oneday_membership_status"] == "inactive"
    assert rows[program_rows["inactive"]]["is_oneday_member"] is False

    created_sort = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={
            "customer_program": "oneday", "sort_by": "created",
            "skip": 1, "limit": 2,
        },
        timeout=10,
    )
    assert created_sort.status_code == 200, created_sort.text
    assert [row["user_id"] for row in created_sort.json()["users"]] == [
        program_rows["inactive"], program_rows["claim"],
    ]

    # Search is applied to the complete population before pagination and
    # treats regex metacharacters as literal user text.
    found = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"search": "Needle [Exact]", "skip": 0, "limit": 1},
        timeout=10,
    )
    assert found.status_code == 200, found.text
    assert found.json()["total"] == 1
    assert found.json()["users"][0]["user_id"] == program_rows["upsprint"]

    legacy = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"customer_program": "oneday", "search": "legacy-"},
        timeout=10,
    )
    assert legacy.status_code == 200, legacy.text
    legacy_row = legacy.json()["users"][0]
    assert legacy_row["user_id"] == program_rows["legacy"]
    assert legacy_row["customer_program"] == "oneday"
    assert legacy_row["oneday_membership_status"] == "active"
    assert legacy_row["is_oneday_member"] is True

    complement = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"customer_program": "upsprint", "sort_by": "created"},
        timeout=10,
    )
    assert complement.status_code == 200, complement.text
    complement_rows = {row["user_id"]: row for row in complement.json()["users"]}
    assert set(complement_rows) == {
        program_rows["admin"], program_rows["upsprint"], program_rows["master"],
        program_rows["general_free"], program_rows["pro"],
    }
    assert all(row["customer_program"] == "upsprint" for row in complement_rows.values())
    assert complement_rows[program_rows["master"]]["oneday_membership_status"] is None
    assert complement_rows[program_rows["general_free"]]["customer_program"] == "upsprint"
    assert complement_rows[program_rows["pro"]]["customer_program"] == "upsprint"


def test_admin_detail_program_status_and_finance_remain_independent(program_rows):
    response = requests.get(
        f"{API_URL}/admin/users/{program_rows['paid']}",
        headers=_headers(program_rows["admin"]),
        timeout=10,
    )
    assert response.status_code == 200, response.text
    detail = response.json()["user"]
    assert detail["customer_program"] == "oneday"
    assert detail["oneday_membership_status"] == "active"

    listing = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"customer_program": "oneday", "search": "paid-"},
        timeout=10,
    ).json()
    paid = listing["users"][0]
    assert paid["customer_program"] == "oneday"
    assert paid["is_stripe_paid"] is True
    assert paid["revenue_segment"] == "customer_paid"
    assert paid["is_oneday_member"] is True

    inactive_detail = requests.get(
        f"{API_URL}/admin/users/{program_rows['inactive']}",
        headers=_headers(program_rows["admin"]),
        timeout=10,
    ).json()["user"]
    assert inactive_detail["customer_program"] == "oneday"
    assert inactive_detail["oneday_membership_status"] == "inactive"
    legacy_detail = requests.get(
        f"{API_URL}/admin/users/{program_rows['legacy']}",
        headers=_headers(program_rows["admin"]),
        timeout=10,
    ).json()["user"]
    assert legacy_detail["customer_program"] == "oneday"
    assert legacy_detail["oneday_membership_status"] == "active"


def test_csv_program_columns_formula_safety_and_auth_validation(program_rows):
    response = requests.get(
        f"{API_URL}/admin/users/export",
        headers=_headers(program_rows["admin"]),
        timeout=10,
    )
    assert response.status_code == 200, response.text
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert rows
    assert {"customer_program", "oneday_membership_status"} <= set(rows[0])
    by_id = {row["user_id"]: row for row in rows if row["user_id"] in program_rows.values()}
    assert by_id[program_rows["paid"]]["customer_program"] == "oneday"
    assert by_id[program_rows["free"]]["customer_program"] == "oneday"
    assert by_id[program_rows["claim"]]["customer_program"] == "oneday"
    assert by_id[program_rows["claim"]]["oneday_membership_status"] == "active"
    assert by_id[program_rows["inactive"]]["oneday_membership_status"] == "inactive"
    assert by_id[program_rows["upsprint"]]["bio"].startswith("'=")
    assert "NEVER_EXPORT" not in response.text

    bad_program = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"customer_program": "other"},
        timeout=10,
    )
    assert bad_program.status_code == 422
    long_search = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["admin"]),
        params={"search": "x" * 201},
        timeout=10,
    )
    assert long_search.status_code == 422
    non_admin = requests.get(
        f"{API_URL}/admin/users",
        headers=_headers(program_rows["upsprint"]),
        params={"customer_program": "invalid"},
        timeout=10,
    )
    assert non_admin.status_code == 403
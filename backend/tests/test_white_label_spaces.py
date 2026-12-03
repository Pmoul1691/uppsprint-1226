"""Read-only inventory authorization and real Mongo aggregation coverage."""
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from test_free_to_pro_funnel_http import account_factory, api_client, local_fixture_rows
from test_partner_organizations import _headers

pytestmark = pytest.mark.usefixtures("local_test_server")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api/admin/white-label-spaces"


def auth(account):
    return _headers(account["user_id"])


def owner(account_factory):
    email = os.environ.get("ADMIN_EMAILS", "peter@1691inc.com").split(",")[0].strip()
    return account_factory(email=email, authenticated=True)


def test_only_platform_admins_can_read_inventory(api_client, account_factory, local_fixture_rows):
    member = account_factory(authenticated=True)
    local_fixture_rows("partner_memberships", {
        "organization_id": "partner_org_fulton_grace", "user_id": member["user_id"],
        "role": "admin", "status": "active",
    })
    for headers, expected in (({}, 401), (auth(member), 403), (auth(owner(account_factory)), 200)):
        result = api_client.get(API, headers=headers, timeout=30)
        assert result.status_code == expected, result.text
        if expected == 200:
            assert result.headers["Cache-Control"] == "no-store"


def test_inventory_counts_unique_active_members_and_either_completion(
    api_client, account_factory, local_fixture_rows, db,
):
    admin = owner(account_factory)
    people = [account_factory(authenticated=True) for _ in range(5)]
    prefix = "inventory-" + uuid4().hex
    program, group, archived, demo, private = [prefix + suffix for suffix in ("-program", "-group", "-archived", "-demo", "-private")]
    organizations = [
        {"organization_id": program, "slug": program, "name": "Test brokerage", "status": "active",
         "branding_mode": "white_label", "complimentary_pro": True, "secret": "must-not-leak"},
        {"organization_id": group, "slug": group, "name": "Test branded space", "status": "active",
         "group_space_enabled": True, "branding_mode": "co_branded",
         "public_url": "https://example.test/space", "logo_url": "/brands/sober-founders.png"},
        {"organization_id": archived, "slug": archived, "name": "Archived program",
         "status": "archived", "branding_mode": "co_branded"},
        {"organization_id": demo, "slug": demo, "name": "Sample demo", "status": "active",
         "is_fulton_grace_demo": True},
        {"organization_id": private, "slug": private, "name": "Private Circle", "status": "active",
         "group_space_enabled": True},
    ]
    for org in organizations:
        local_fixture_rows("partner_organizations", org)
    for index, person in enumerate(people):
        local_fixture_rows("partner_memberships", {
            "organization_id": program, "user_id": person["user_id"],
            "status": "inactive" if index == 4 else "active", "role": "member",
        })
        local_fixture_rows("partner_memberships", {
            "organization_id": archived, "user_id": person["user_id"], "status": "active",
        })
    local_fixture_rows("partner_memberships", {
        "organization_id": group, "user_id": people[0]["user_id"], "status": "active",
    })
    now = datetime.now(timezone.utc)
    for index, completed, stamp in [
        (0, True, now - timedelta(hours=1)),
        (0, True, now - timedelta(hours=2)),
        (2, True, now - timedelta(days=8)),
        (3, False, now - timedelta(hours=1)),
        (4, True, now - timedelta(hours=1)),
    ]:
        local_fixture_rows("sprint_logs", {
            "user_id": people[index]["user_id"], "completed": completed,
            "date": stamp.isoformat(),
        })
    for index, stamp in [(0, now - timedelta(hours=1)), (1, now - timedelta(days=6, hours=23)),
                         (2, now - timedelta(days=7, hours=1)), (3, now + timedelta(days=1))]:
        local_fixture_rows("commitments", {
            "user_id": people[index]["user_id"], "completed": True,
            "completed_at": stamp.isoformat(), "title": "Private title",
        })
    before = [db.partner_organizations.find_one({"organization_id": org["organization_id"]}) for org in organizations]
    response = api_client.get(API, headers=auth(admin), timeout=30)
    assert response.status_code == 200, response.text
    rows = response.json()["spaces"]
    by_id = {row["id"]: row for row in rows}
    assert by_id[program]["active_members"] == 4
    assert by_id[program]["recent_active_members"] == 2
    assert by_id[program]["type"] == "Partner Program"
    assert by_id[program]["branding"] == "White label"
    assert by_id[program]["complimentary_pro"] is True
    assert by_id[group]["type"] == "Group Space"
    assert by_id[group]["active_members"] == by_id[group]["recent_active_members"] == 1
    assert by_id[group]["manage_url"] == "/group-spaces/" + group
    assert by_id[program]["manage_url"].endswith("?organization=" + program)
    assert by_id[archived]["status"] == "Archived"
    assert demo not in by_id and private not in by_id
    assert rows.index(by_id[program]) < rows.index(by_id[group]) < rows.index(by_id[archived])
    assert len(by_id) == len(rows)
    assert "must-not-leak" not in response.text and "Private title" not in response.text
    assert before == [db.partner_organizations.find_one({"organization_id": org["organization_id"]}) for org in organizations]


def test_legacy_oneday_membership_is_counted_without_reviving_removed_members(
    api_client, account_factory, local_fixture_rows, db,
):
    admin = owner(account_factory)
    before = api_client.get(API, headers=auth(admin), timeout=30).json()
    initial = next(row for row in before["spaces"] if row["slug"] == "oneday")["active_members"]
    users = [account_factory(authenticated=True) for _ in range(3)]
    for user in users:
        db.users.update_one({"user_id": user["user_id"]}, {"$set": {"oneday_cohort_member": True}})
    for index in (0, 2):
        local_fixture_rows("oneday_memberships", {
            "user_id": users[index]["user_id"], "role": "member",
            "status": "active" if index == 0 else "removed",
        })
        local_fixture_rows("partner_memberships", {
            "organization_id": "partner_org_oneday", "user_id": users[index]["user_id"], "status": "active",
        })
    result = api_client.get(API, headers=auth(admin), timeout=30)
    assert result.status_code == 200
    oneday = next(row for row in result.json()["spaces"] if row["slug"] == "oneday")
    assert oneday["active_members"] == initial + 2
    assert oneday["public_url"] == "https://oneday.upsprint.io"

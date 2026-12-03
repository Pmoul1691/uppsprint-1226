"""Integration coverage for reusable, tenant-isolated Partner Programs."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def _token(user_id):
    return jwt.encode(
        {
            "user_id": user_id,
            "email": f"{user_id}@example.com",
            "exp": datetime.now(timezone.utc) + timedelta(days=1),
        },
        JWT_SECRET,
        algorithm="HS256",
    )


def _headers(user_id):
    return {"Authorization": f"Bearer {_token(user_id)}"}


def _url(path=""):
    return f"{BASE_URL}/api/partner-organizations{path}"


@pytest.fixture
def partner_fixture(db):
    nonce = uuid.uuid4().hex[:8]
    ids = {
        "platform": f"TEST_partner_platform_{nonce}",
        "member": f"TEST_partner_member_{nonce}",
        "mentor": f"TEST_partner_mentor_{nonce}",
        "other": f"TEST_partner_other_{nonce}",
        "outsider": f"TEST_partner_outsider_{nonce}",
        "paid": f"TEST_partner_paid_{nonce}",
    }
    db.users.insert_many(
        [
            {"user_id": ids["platform"], "email": f"{ids['platform']}@example.com", "is_admin": True},
            {"user_id": ids["member"], "email": f"{ids['member']}@example.com", "name": "Member"},
            {"user_id": ids["mentor"], "email": f"{ids['mentor']}@example.com", "name": "Mentor"},
            {"user_id": ids["other"], "email": f"{ids['other']}@example.com", "name": "Other"},
            {"user_id": ids["outsider"], "email": f"{ids['outsider']}@example.com", "name": "Outsider"},
            {
                "user_id": ids["paid"],
                "email": f"{ids['paid']}@example.com",
                "stripe_subscription_id": "sub_partner_keep",
                "subscription_status": "canceled",
                "subscription_tier": "pro",
            },
        ]
    )
    yield ids
    all_ids = list(ids.values())
    db.users.delete_many({"user_id": {"$in": all_ids}})
    db.partner_organizations.delete_many({"created_by": ids["platform"]})
    db.partner_memberships.delete_many({"user_id": {"$in": all_ids}})
    db.partner_code_redemptions.delete_many({"user_id": {"$in": all_ids}})
    db.partner_cohorts.delete_many({"created_by": ids["platform"]})
    db.partner_rosters.delete_many({"user_id": {"$in": all_ids}})
    db.partner_assignments.delete_many(
        {"$or": [{"mentor_id": {"$in": all_ids}}, {"member_id": {"$in": all_ids}}]}
    )
    db.partner_help_requests.delete_many({"member_id": {"$in": all_ids}})


def _create_org(ids, slug=None, **extra):
    slug = slug or f"test-partner-{uuid.uuid4().hex[:8]}"
    body = {
        "slug": slug,
        "name": "Test Partner",
        "branding_mode": "co_branded",
        "labels": {"member": "Student", "mentor": "Mentor", "admin": "Administrator"},
        "monthly_code_limits": {"member": 10, "mentor": 2, "admin": 1},
        **extra,
    }
    response = requests.post(_url(), headers=_headers(ids["platform"]), json=body, timeout=20)
    assert response.status_code == 200, response.text
    result = response.json()
    assert "code_generations" not in response.text
    return result


def _codes(org_id, user_id):
    response = requests.get(_url(f"/{org_id}/monthly-codes"), headers=_headers(user_id), timeout=20)
    assert response.status_code == 200, response.text
    return {row["role"]: row for row in response.json()["codes"]}


def test_create_org_assigns_creator_and_sanitizes_config(partner_fixture):
    ids = partner_fixture
    org = _create_org(ids, branding_mode="white_label", primary_color="#123456")
    assert org["branding_mode"] == "white_label"
    assert "code_generations" not in org
    mine = requests.get(_url("/mine"), headers=_headers(ids["platform"]), timeout=20)
    assert mine.status_code == 200
    assert mine.json()["organizations"][0]["membership"]["role"] == "admin"
    public = requests.get(_url(f"/slug/{org['slug']}"), timeout=20)
    assert public.status_code == 200
    assert "created_by" not in public.text and "code_generations" not in public.text


def test_codes_are_private_rotatable_and_redemption_is_idempotent(partner_fixture):
    ids = partner_fixture
    org = _create_org(ids)
    codes = _codes(org["organization_id"], ids["platform"])
    assert set(codes) == {"member", "mentor", "admin"}
    forbidden = requests.get(
        _url(f"/{org['organization_id']}/monthly-codes"),
        headers=_headers(ids["mentor"]),
        timeout=20,
    )
    assert forbidden.status_code == 403
    joined = requests.post(
        _url("/codes/redeem"),
        headers=_headers(ids["member"]),
        json={"code": codes["member"]["code"]},
        timeout=20,
    )
    assert joined.status_code == 200, joined.text
    assert joined.json()["slug"] == org["slug"]
    retry = requests.post(
        _url("/codes/redeem"),
        headers=_headers(ids["member"]),
        json={"code": codes["member"]["code"]},
        timeout=20,
    )
    assert retry.status_code == 200 and retry.json().get("already_member")
    rotated = requests.post(
        _url(f"/{org['organization_id']}/monthly-codes/member/rotate"),
        headers=_headers(ids["platform"]),
        timeout=20,
    )
    assert rotated.status_code == 200
    stale = requests.post(
        _url("/codes/redeem"),
        headers=_headers(ids["other"]),
        json={"code": codes["member"]["code"]},
        timeout=20,
    )
    assert stale.status_code == 400


def test_member_help_and_assigned_mentor_scope(partner_fixture):
    ids = partner_fixture
    org = _create_org(partner_fixture)
    codes = _codes(org["organization_id"], ids["platform"])
    for role, user in (("member", "member"), ("mentor", "mentor")):
        response = requests.post(
            _url("/codes/redeem"),
            headers=_headers(ids[user]),
            json={"code": codes[role]["code"]},
            timeout=20,
        )
        assert response.status_code == 200, response.text
    cohort = requests.post(
        _url(f"/{org['organization_id']}/cohorts"),
        headers=_headers(ids["platform"]),
        json={"name": "Cohort"},
        timeout=20,
    ).json()
    cohort_id = cohort["cohort_id"]
    for user, role in (("member", "member"), ("mentor", "mentor")):
        assert requests.post(
            _url(f"/{org['organization_id']}/cohorts/{cohort_id}/roster"),
            headers=_headers(ids["platform"]),
            json={"user_id": ids[user], "role": role},
            timeout=20,
        ).status_code == 200
    assignment = requests.post(
        _url(f"/{org['organization_id']}/assignments"),
        headers=_headers(ids["platform"]),
        json={"cohort_id": cohort_id, "mentor_id": ids["mentor"], "member_id": ids["member"]},
        timeout=20,
    )
    assert assignment.status_code == 200, assignment.text
    created = requests.post(
        _url(f"/{org['organization_id']}/help-requests"),
        headers=_headers(ids["member"]),
        json={"message": "Need a next step"},
        timeout=20,
    )
    assert created.status_code == 200
    request_id = created.json()["request_id"]
    visible = requests.get(
        _url(f"/{org['organization_id']}/help-requests?status=all"),
        headers=_headers(ids["mentor"]),
        timeout=20,
    )
    assert visible.status_code == 200
    assert visible.json()["requests"][0]["member"]["name"] == "Member"
    closed = requests.patch(
        _url(f"/{org['organization_id']}/help-requests/{request_id}"),
        headers=_headers(ids["member"]),
        json={"status": "closed"},
        timeout=20,
    )
    assert closed.status_code == 200
    foreign = requests.get(
        _url(f"/{org['organization_id']}/members/{ids['other']}/progress"),
        headers=_headers(ids["mentor"]),
        timeout=20,
    )
    assert foreign.status_code == 403


def test_complimentary_access_preserves_paid_and_inactive_fails_closed(partner_fixture, db):
    ids = partner_fixture
    org = _create_org(partner_fixture, monthly_code_limits={"member": 10, "mentor": 2, "admin": 1})
    codes = _codes(org["organization_id"], ids["platform"])
    paid = requests.post(
        _url("/codes/redeem"),
        headers=_headers(ids["paid"]),
        json={"code": codes["member"]["code"]},
        timeout=20,
    )
    assert paid.status_code == 200
    user = db.users.find_one({"user_id": ids["paid"]})
    assert user["stripe_subscription_id"] == "sub_partner_keep"
    db.partner_memberships.update_one(
        {"organization_id": org["organization_id"], "user_id": ids["other"]},
        {"$set": {"status": "inactive"}},
    )
    # The inactive canonical membership must fail before a code reservation.
    db.partner_memberships.insert_one(
        {"organization_id": org["organization_id"], "user_id": ids["other"], "role": "member", "status": "inactive"}
    )
    denied = requests.post(
        _url("/codes/redeem"),
        headers=_headers(ids["other"]),
        json={"code": codes["member"]["code"]},
        timeout=20,
    )
    assert denied.status_code == 403
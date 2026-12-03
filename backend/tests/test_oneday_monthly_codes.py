"""Monthly OneDay access-code role, authorization, and lifecycle checks."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

from routes.oneday_monthly_codes import _period_window

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def _token(user_id: str, email: str) -> str:
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET,
        algorithm="HS256",
    )


def _headers(user_id: str, email: str) -> dict:
    return {"Authorization": f"Bearer {_token(user_id, email)}"}


@pytest.fixture
def monthly_code_users(db):
    nonce = uuid.uuid4().hex[:8]
    owner = {
        "user_id": f"TEST_oneday_monthly_owner_{nonce}",
        "email": "peter@1691inc.com",
        "name": "OneDay Owner",
    }
    rows = []
    for kind in ("member", "mentor", "admin", "outsider"):
        user_id = f"TEST_oneday_monthly_{kind}_{nonce}"
        email = f"{user_id}@example.com"
        rows.append({"user_id": user_id, "email": email, "name": kind.title()})
    db.users.insert_many([owner, *rows])
    yield {
        "owner": _headers(owner["user_id"], owner["email"]),
        **{
            row["name"].lower(): {
                "user_id": row["user_id"],
                "headers": _headers(row["user_id"], row["email"]),
            }
            for row in rows
        },
    }
    user_ids = [owner["user_id"], *[row["user_id"] for row in rows]]
    db.users.delete_many({"user_id": {"$in": user_ids}})
    db.oneday_memberships.delete_many({"user_id": {"$in": user_ids}})
    db.scheduled_rooms.delete_many({"owner_user_id": {"$in": user_ids}})
    db.sprints.delete_many({"user_id": {"$in": user_ids}})
    db.oneday_invites.update_many(
        {"kind": "monthly_code"},
        {"$pull": {"accepted_user_ids": {"$in": user_ids}}},
    )


def test_period_rolls_at_midnight_central():
    before = datetime(2026, 10, 1, 4, 59, tzinfo=timezone.utc)
    after = datetime(2026, 10, 1, 5, 0, tzinfo=timezone.utc)
    assert _period_window(before)[0] == "2026-09"
    assert _period_window(after)[0] == "2026-10"


def test_only_owner_can_view_codes_and_each_code_grants_its_role(db, monthly_code_users):
    denied = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["outsider"]["headers"],
        timeout=20,
    )
    assert denied.status_code == 403

    response = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["timezone"] == "America/Chicago"
    codes = {item["kind"]: item for item in payload["codes"]}
    assert set(codes) == {"member", "mentor", "admin"}
    assert all(item["max_uses"] == 200 for item in codes.values())

    expected = {
        "member": ("student", None),
        "mentor": ("admin", "mentor"),
        "admin": ("admin", "staff"),
    }
    for kind, (role, staff_role) in expected.items():
        accepted = requests.post(
            f"{BASE_URL}/api/oneday/monthly-codes/redeem",
            headers=monthly_code_users[kind]["headers"],
            json={"code": codes[kind]["code"].lower()},
            timeout=20,
        )
        assert accepted.status_code == 200, accepted.text
        membership = db.oneday_memberships.find_one(
            {"user_id": monthly_code_users[kind]["user_id"]}, {"_id": 0}
        )
        assert membership["role"] == role
        assert membership.get("staff_role") == staff_role


@pytest.mark.parametrize("kind", ["member", "mentor", "admin"])
def test_code_holders_keep_complimentary_pro_and_unlimited_commitments(
    db, monthly_code_users, kind
):
    member = monthly_code_users[kind]
    db.users.update_one(
        {"user_id": member["user_id"]},
        {"$set": {"subscription_tier": "free", "subscription_status": "active"}},
    )
    # A nonmember's normal sign-in may initialize the card-free trial before
    # they redeem an invitation. OneDay must preserve that billing state, not
    # require the obsolete pre-login Free tier to remain in the database.
    signed_in = requests.get(
        f"{BASE_URL}/api/auth/me", headers=member["headers"], timeout=20
    )
    assert signed_in.status_code == 200, signed_in.text
    billing_fields = (
        "subscription_tier", "subscription_status", "trial_expires_at",
        "workspace_trial_started_at", "stripe_subscription_id", "stripe_customer_id",
    )
    before = db.users.find_one({"user_id": member["user_id"]})
    billing_before = {field: before.get(field) for field in billing_fields}
    response = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    )
    assert response.status_code == 200, response.text
    code = next(item["code"] for item in response.json()["codes"] if item["kind"] == kind)
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=member["headers"],
        json={"code": code},
        timeout=20,
    )
    assert accepted.status_code == 200, accepted.text

    me = requests.get(f"{BASE_URL}/api/auth/me", headers=member["headers"], timeout=20)
    assert me.status_code == 200, me.text
    assert me.json()["entitlements"]["pro"] is True
    assert me.json()["entitlements"]["commitment_daily_limit"] is None
    assert me.json()["requires_checkout"] is False

    for index in range(4):
        created = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=member["headers"],
            json={
                "title": f"OneDay action {index + 1}",
                "idempotency_key": f"oneday-access:{member['user_id']}:{index}",
            },
            timeout=20,
        )
        assert created.status_code == 200, created.text

    allowance = requests.get(
        f"{BASE_URL}/api/commitments/allowance", headers=member["headers"], timeout=20
    )
    assert allowance.status_code == 200, allowance.text
    assert allowance.json()["is_pro"] is True
    assert allowance.json()["limit"] is None
    assert allowance.json()["remaining"] is None
    results = requests.get(
        f"{BASE_URL}/api/sprints/stats", headers=member["headers"], timeout=20
    )
    assert results.status_code == 200, results.text

    stored = db.users.find_one({"user_id": member["user_id"]})
    assert {field: stored.get(field) for field in billing_fields} == billing_before
    assert not stored.get("stripe_subscription_id")
    assert not stored.get("stripe_customer_id")
    # Complimentary OneDay membership must outlast any personal signup trial.
    db.users.update_one(
        {"user_id": member["user_id"]},
        {"$set": {"trial_expires_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()}},
    )
    after_trial = requests.get(
        f"{BASE_URL}/api/auth/me", headers=member["headers"], timeout=20
    )
    assert after_trial.status_code == 200, after_trial.text
    assert after_trial.json()["entitlements"]["pro"] is True
    assert after_trial.json()["requires_checkout"] is False


def test_oneday_code_does_not_rewrite_existing_paid_subscription(db, monthly_code_users):
    member = monthly_code_users["member"]
    billing = {
        "subscription_tier": "pro",
        "subscription_status": "active",
        "stripe_subscription_id": f"sub_test_oneday_{uuid.uuid4().hex}",
        "stripe_customer_id": f"cus_test_oneday_{uuid.uuid4().hex}",
    }
    db.users.update_one({"user_id": member["user_id"]}, {"$set": billing})
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    )
    assert codes.status_code == 200, codes.text
    code = next(item["code"] for item in codes.json()["codes"] if item["kind"] == "member")
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=member["headers"],
        json={"code": code},
        timeout=20,
    )
    assert accepted.status_code == 200, accepted.text
    stored = db.users.find_one({"user_id": member["user_id"]})
    assert {field: stored.get(field) for field in billing} == billing


def test_code_replay_does_not_consume_another_use(db, monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")
    before = member_code["remaining_uses"]

    first = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=monthly_code_users["member"]["headers"],
        json={"code": member_code["code"]},
        timeout=20,
    )
    replay = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=monthly_code_users["member"]["headers"],
        json={"code": member_code["code"]},
        timeout=20,
    )
    assert first.status_code == 200
    assert replay.status_code == 200
    assert replay.json()["already_member"] is True
    stored = db.oneday_invites.find_one(
        {"kind": "monthly_code", "access_kind": "member"}
    )
    assert stored["remaining_uses"] == before - 1


def test_monthly_code_cannot_cross_into_mentor_invite_route(db, monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    admin_code = next(item for item in codes if item["kind"] == "admin")["code"]

    status = requests.get(
        f"{BASE_URL}/api/oneday/mentor-invites/{admin_code}",
        timeout=20,
    )
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{admin_code}/accept",
        headers=monthly_code_users["member"]["headers"],
        timeout=20,
    )
    assert status.status_code == 200
    assert status.json()["valid"] is False
    assert accepted.status_code == 410
    assert db.oneday_memberships.find_one(
        {"user_id": monthly_code_users["member"]["user_id"]}
    ) is None


def test_concurrent_role_codes_never_downgrade_admin(db, monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    by_kind = {item["kind"]: item["code"] for item in codes}
    headers = monthly_code_users["member"]["headers"]

    def redeem(kind):
        return requests.post(
            f"{BASE_URL}/api/oneday/monthly-codes/redeem",
            headers=headers,
            json={"code": by_kind[kind]},
            timeout=20,
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(redeem, ("admin", "member")))
    assert all(response.status_code == 200 for response in responses)
    membership = db.oneday_memberships.find_one(
        {"user_id": monthly_code_users["member"]["user_id"]}, {"_id": 0}
    )
    assert membership["role"] == "admin"
    assert membership["staff_role"] == "staff"
    assert membership["access_rank"] == 2


def test_atomic_claim_remains_authoritative_without_mirror_rows(db, monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    user_id = monthly_code_users["member"]["user_id"]

    accepted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=monthly_code_users["member"]["headers"],
        json={"code": member_code},
        timeout=20,
    )
    assert accepted.status_code == 200
    db.oneday_memberships.delete_one({"user_id": user_id})
    db.users.update_one(
        {"user_id": user_id},
        {"$unset": {
            "oneday_cohort_member": "",
            "oneday_role": "",
            "oneday_staff_role": "",
        }},
    )

    auth_me = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=monthly_code_users["member"]["headers"],
        timeout=20,
    )
    assert auth_me.status_code == 200
    assert auth_me.json()["oneday_cohort_member"] is True
    assert auth_me.json()["oneday_role"] == "student"


def test_mentor_link_cannot_downgrade_monthly_admin(db, monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    admin_code = next(item for item in codes if item["kind"] == "admin")["code"]
    target = monthly_code_users["member"]
    promoted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=target["headers"],
        json={"code": admin_code},
        timeout=20,
    )
    assert promoted.status_code == 200

    invite = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites",
        headers=monthly_code_users["owner"],
        json={"expires_days": 30, "max_uses": 2},
        timeout=20,
    )
    assert invite.status_code == 200
    token = invite.json()["url"].rsplit("/", 1)[-1]
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/mentor-invites/{token}/accept",
        headers=target["headers"],
        timeout=20,
    )
    assert accepted.status_code == 200
    assert accepted.json()["staff_role"] == "staff"
    membership = db.oneday_memberships.find_one(
        {"user_id": target["user_id"]}, {"_id": 0}
    )
    assert membership["role"] == "admin"
    assert membership["staff_role"] == "staff"
    assert membership["access_rank"] == 2


def test_oneday_student_can_create_schedule_and_invite_without_paid_plan(
    db, monthly_code_users
):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    student = monthly_code_users["member"]
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=student["headers"],
        json={"code": member_code},
        timeout=20,
    )
    assert accepted.status_code == 200

    instant = requests.post(
        f"{BASE_URL}/api/scheduled-rooms/instant",
        headers=student["headers"],
        json={"duration_minutes": 45, "timed": True, "task_name": "First OneDay Sprint"},
        timeout=20,
    )
    assert instant.status_code == 200, instant.text
    assert instant.json()["join_url"]

    first_date = (datetime.now(timezone.utc) + timedelta(days=1)).date().isoformat()
    scheduled = requests.post(
        f"{BASE_URL}/api/scheduled-rooms",
        headers=student["headers"],
        json={
            "name": "OneDay working session",
            "privacy": "private",
            "recurrence": {
                "kind": "once",
                "days_of_week": [],
                "start_local_time": "15:00",
                "timezone": "America/Chicago",
                "duration_minutes": 60,
                "first_date": first_date,
            },
            "invitees": [],
        },
        timeout=20,
    )
    assert scheduled.status_code == 200, scheduled.text
    room_id = scheduled.json()["scheduled_room"]["id"]

    invited = requests.post(
        f"{BASE_URL}/api/scheduled-rooms/{room_id}/invite",
        headers=student["headers"],
        json={"emails": ["another-student@example.com"]},
        timeout=20,
    )
    assert invited.status_code == 200, invited.text


def test_oneday_student_setup_creates_one_first_commitment_and_is_retry_safe(
    db, monthly_code_users
):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    student = monthly_code_users["member"]
    accepted = requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=student["headers"],
        json={"code": member_code},
        timeout=20,
    )
    assert accepted.status_code == 200

    before = requests.get(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        timeout=20,
    )
    assert before.status_code == 200
    assert before.json()["eligible"] is True
    assert before.json()["setup_completed"] is False

    body = {
        "commitment_title": "Send the first proposal",
        "work_choice": "join_lounge",
        "work_context": "building_business",
    }
    first = requests.post(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        json=body,
        timeout=20,
    )
    replay = requests.post(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        json=body,
        timeout=20,
    )
    assert first.status_code == 200, first.text
    assert replay.status_code == 200, replay.text
    commitment_id = first.json()["commitment"]["id"]
    assert replay.json()["commitment"]["id"] == commitment_id
    assert db.commitments.count_documents({
        "user_id": student["user_id"],
        "id": commitment_id,
    }) == 1

    after = requests.get(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        timeout=20,
    )
    assert after.status_code == 200
    assert after.json()["setup_completed"] is True
    assert after.json()["eligible"] is False
    assert after.json()["work_context"] == "building_business"


def test_oneday_setup_concurrent_answers_create_one_commitment(
    db, monthly_code_users
):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    student = monthly_code_users["member"]
    assert requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=student["headers"],
        json={"code": member_code},
        timeout=20,
    ).status_code == 200

    bodies = [
        {
            "commitment_title": "Interview three customers",
            "work_choice": "join_lounge",
        },
        {
            "commitment_title": "Draft the first landing page",
            "work_choice": "work_private",
        },
    ]
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(
            lambda body: requests.post(
                f"{BASE_URL}/api/oneday/setup",
                headers=student["headers"],
                json=body,
                timeout=20,
            ),
            bodies,
        ))
    assert all(response.status_code in (200, 409) for response in responses)
    assert any(response.status_code == 200 for response in responses)
    user = db.users.find_one({"user_id": student["user_id"]}, {"_id": 0})
    assert user["oneday_setup_completed_at"]
    assert user["oneday_setup_choice"] in {"join_lounge", "work_private"}
    commitment_id = user["oneday_setup_commitment_id"]
    assert db.commitments.count_documents({
        "user_id": student["user_id"],
        "id": commitment_id,
    }) == 1


def test_existing_student_without_setup_flag_is_not_interrupted(
    db, monthly_code_users
):
    student = monthly_code_users["member"]
    db.oneday_memberships.insert_one({
        "user_id": student["user_id"],
        "role": "student",
        "access_rank": 0,
        "status": "active",
    })
    db.users.update_one(
        {"user_id": student["user_id"]},
        {"$set": {"oneday_cohort_member": True}, "$unset": {"oneday_setup_required": ""}},
    )
    status = requests.get(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        timeout=20,
    )
    assert status.status_code == 200
    assert status.json()["eligible"] is False
    assert status.json()["setup_completed"] is False


def test_oneday_setup_is_student_only(monthly_code_users):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    by_kind = {item["kind"]: item["code"] for item in codes}
    for role in ("mentor", "admin"):
        assert requests.post(
            f"{BASE_URL}/api/oneday/monthly-codes/redeem",
            headers=monthly_code_users[role]["headers"],
            json={"code": by_kind[role]},
            timeout=20,
        ).status_code == 200
    for role in ("mentor", "admin", "outsider"):
        response = requests.post(
            f"{BASE_URL}/api/oneday/setup",
            headers=monthly_code_users[role]["headers"],
            json={
                "commitment_title": "Should not be created",
                "work_choice": "work_private",
            },
            timeout=20,
        )
        assert response.status_code == 403


def test_oneday_setup_start_room_returns_a_direct_join_url(
    db, monthly_code_users
):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    student = monthly_code_users["member"]
    assert requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=student["headers"],
        json={"code": member_code},
        timeout=20,
    ).status_code == 200

    response = requests.post(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        json={
            "commitment_title": "Finish the customer interview outline",
            "work_choice": "start_room",
        },
        timeout=20,
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["next"]["kind"] == "start_room"
    assert "/join/" in payload["next"]["url"]
    assert db.scheduled_rooms.count_documents({
        "owner_user_id": student["user_id"],
        "status": "active",
    }) == 1


def test_oneday_setup_recovers_an_expired_claim(
    db, monthly_code_users
):
    codes = requests.get(
        f"{BASE_URL}/api/oneday/monthly-codes",
        headers=monthly_code_users["owner"],
        timeout=20,
    ).json()["codes"]
    member_code = next(item for item in codes if item["kind"] == "member")["code"]
    student = monthly_code_users["member"]
    assert requests.post(
        f"{BASE_URL}/api/oneday/monthly-codes/redeem",
        headers=student["headers"],
        json={"code": member_code},
        timeout=20,
    ).status_code == 200
    db.oneday_memberships.update_one(
        {"user_id": student["user_id"]},
        {"$set": {
            "setup_claimed_at": "2020-01-01T00:00:00+00:00",
            "setup_claim_token": "interrupted-worker",
        }},
    )

    response = requests.post(
        f"{BASE_URL}/api/oneday/setup",
        headers=student["headers"],
        json={
            "commitment_title": "Recover this setup",
            "work_choice": "work_private",
        },
        timeout=20,
    )
    assert response.status_code == 200, response.text
    membership = db.oneday_memberships.find_one(
        {"user_id": student["user_id"]},
        {"_id": 0},
    )
    assert membership["setup_required"] is False
    assert "setup_claimed_at" not in membership
    assert "setup_claim_token" not in membership
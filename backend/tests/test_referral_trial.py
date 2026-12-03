"""Current sign-in, seven-day trial, referral and Circle HTTP contracts.

Provider delivery is not exercised. A fixture creates a one-use email token in
the disposable database, then the real consume endpoint signs the member in.
"""
import os
import secrets
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
import pytest
import requests


BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.fixture
def sign_in(db):
    created = []

    def consume(referral_code=None):
        email = f"referral_{uuid4().hex}@example.com"
        nonce = secrets.token_urlsafe(24)
        now = datetime.now(timezone.utc)
        db.magic_email_tokens.insert_one({
            "email": email, "nonce": nonce, "status": "unused",
            "created_at": now, "expires_at": now + timedelta(minutes=15),
            "referral_code": referral_code,
        })
        token = jwt.encode({
            "email": email, "nonce": nonce, "magic_email": True,
            "exp": now + timedelta(minutes=15),
        }, os.environ["JWT_SECRET"], algorithm="HS256")
        response = requests.get(
            f"{BASE_URL}/api/auth/email-link/consume/{token}",
            allow_redirects=False, timeout=20,
        )
        assert response.status_code == 200
        member = db.users.find_one({"email": email})
        assert member is not None
        created.append((member["user_id"], email))
        # Use a test-only session to exercise real authenticated HTTP routes.
        session = jwt.encode({
            "user_id": member["user_id"], "email": email,
            "exp": now + timedelta(hours=1),
        }, os.environ["JWT_SECRET"], algorithm="HS256")
        return {**member, "headers": {"Authorization": f"Bearer {session}"}}

    yield consume
    for user_id, email in created:
        db.users.delete_one({"user_id": user_id})
        db.magic_email_tokens.delete_many({"email": email})
        db.referrals.delete_many({"$or": [{"invitee_id": user_id}, {"referrer_id": user_id}]})
        db.login_attempts.delete_many({"user_id": user_id})
        db.user_sessions.delete_many({"user_id": user_id})


def get(path, member=None):
    return requests.get(
        f"{BASE_URL}/api{path}",
        headers=member["headers"] if member else {}, timeout=15,
    )


def make_circle(member, *, public=True, circle_type="regular"):
    name = f"Local Circle {uuid4().hex}"
    response = requests.post(
        f"{BASE_URL}/api/circles", headers=member["headers"],
        json={
            "name": name, "description": "Local referral regression",
            "circle_type": circle_type, "max_members": 5, "is_public": public,
        }, timeout=15,
    )
    assert response.status_code == 200, response.text
    return response.json()


class TestRegistrationTrial:
    def test_password_signup_stays_retired(self, db):
        email = f"retired_{uuid4().hex}@example.com"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={"email": email, "password": "Local-only-test", "name": "Local member"},
            timeout=15,
        )
        assert response.status_code == 410
        assert not db.users.find_one({"email": email})

    def test_email_signup_gets_one_seven_day_workspace_trial(self, sign_in, db):
        member = sign_in()
        before = datetime.now(timezone.utc)
        response = get("/auth/me", member)
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["subscription_tier"] == "pro"
        assert data["subscription_status"] == "trialing"
        assert data["requires_checkout"] is False
        assert data["entitlements"]["pro"] is True
        expires = datetime.fromisoformat(data["trial_expires_at"])
        assert before + timedelta(days=7, seconds=-5) <= expires
        assert expires <= datetime.now(timezone.utc) + timedelta(days=7)
        assert not data.get("stripe_subscription_id")
        assert get("/auth/me", member).json()["trial_expires_at"] == data["trial_expires_at"]
        stored = db.users.find_one({"user_id": member["user_id"]})
        assert stored["trial_expires_at"] == data["trial_expires_at"]

    def test_signup_with_referral_attributes_once(self, local_member_factory, sign_in, db):
        referrer = local_member_factory(referral_code=uuid4().hex, invitations_remaining=12)
        invited = sign_in(referrer["referral_code"])
        stored = db.users.find_one({"user_id": invited["user_id"]})
        assert stored["referred_by"] == referrer["user_id"]
        for _ in range(2):
            response = requests.post(
                f"{BASE_URL}/api/referral/attribute", headers=invited["headers"],
                json={"referral_code": referrer["referral_code"]}, timeout=15,
            )
            assert response.status_code == 200, response.text
            assert response.json()["ok"] is True
        assert db.referrals.count_documents({"invitee_id": invited["user_id"]}) == 1
        assert get("/referral/me", referrer).json()["referrals_count"] == 1


class TestReferralSystem:
    def test_get_referral_info_backfills_permanent_code(self, local_member_factory):
        member = local_member_factory()
        response = get("/referral/me", member)
        assert response.status_code == 200, response.text
        data = response.json()
        assert data["referral_code"]
        assert data["referral_link"].endswith("/r/" + data["referral_code"])
        assert data["referrals_count"] == 0
        assert data["invitations_remaining"] == 12
        assert data["progress_to_reward"] == 0
        assert data["referrals_until_reward"] == 10
        assert get("/referral/me", member).json()["referral_code"] == data["referral_code"]

    def test_validate_referral_code_valid(self, local_member_factory):
        member = local_member_factory(
            referral_code=uuid4().hex, invitations_remaining=12, name="Local referrer",
        )
        response = get(f"/referral/validate/{member['referral_code']}")
        assert response.status_code == 200, response.text
        assert response.json()["valid"] is True
        assert response.json()["referrer_name"] == member["name"]

    def test_validate_referral_code_invalid(self):
        assert get(f"/referral/validate/missing-{uuid4().hex}").status_code == 404

    def test_validate_exhausted_referral_code(self, local_member_factory):
        member = local_member_factory(referral_code=uuid4().hex, invitations_remaining=0)
        assert get(f"/referral/validate/{member['referral_code']}").status_code == 400

    def test_referral_info_requires_auth(self):
        assert get("/referral/me").status_code == 401


class TestTrialStatus:
    def test_trial_status_for_legacy_trial_user(self, local_member_factory):
        member = local_member_factory(
            subscription_tier="trial", subscription_status="trialing",
            trial_expires_at=(datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
        )
        response = get("/trial/status", member)
        assert response.status_code == 200, response.text
        assert response.json()["is_trial"] is True
        assert 6 <= response.json()["days_remaining"] <= 7

    def test_trial_status_for_paid_user(self, local_member_factory):
        member = local_member_factory()
        response = get("/trial/status", member)
        assert response.status_code == 200, response.text
        assert response.json()["is_trial"] is False
        assert response.json()["subscription_tier"] == "pro"

    def test_expired_trial_cannot_restart_on_signin(self, local_member_factory, db):
        expired = "2020-01-08T00:00:00+00:00"
        member = local_member_factory(
            subscription_tier="pro", subscription_status="trialing",
            trial_expires_at=expired, workspace_trial_started_at="2020-01-01T00:00:00+00:00",
        )
        for _ in range(2):
            response = get("/auth/me", member)
            assert response.status_code == 200, response.text
            assert response.json()["requires_checkout"] is True
            assert response.json()["entitlements"]["pro"] is False
        assert db.users.find_one({"user_id": member["user_id"]})["trial_expires_at"] == expired


class TestCircleSearch:
    def test_circle_search_requires_auth(self):
        assert get("/circles/search?q=local").status_code == 401

    def test_circle_search_by_name_and_privacy(self, local_member_factory):
        owner, visitor = local_member_factory(), local_member_factory()
        public = make_circle(owner)
        private = make_circle(owner, public=False)
        public_result = get(f"/circles/search?q={public['name']}", visitor)
        assert public_result.status_code == 200, public_result.text
        assert public["circle_id"] in {row["circle_id"] for row in public_result.json()}
        private_result = get(f"/circles/search?q={private['name']}", visitor)
        assert private_result.status_code == 200, private_result.text
        assert private["circle_id"] not in {row["circle_id"] for row in private_result.json()}

    def test_circle_search_with_type_filter(self, local_member_factory):
        owner, visitor = local_member_factory(), local_member_factory()
        circle = make_circle(owner, circle_type="trial")
        response = get(f"/circles/search?circle_type=trial&q={circle['name']}", visitor)
        assert response.status_code == 200, response.text
        assert [row["circle_id"] for row in response.json()] == [circle["circle_id"]]
        assert all(row["circle_type"] == "trial" for row in response.json())

    def test_circle_search_blocks_expired_members(self, local_member_factory):
        member = local_member_factory(
            subscription_tier="free", subscription_status="needs_checkout",
            trial_expires_at="2020-01-01T00:00:00+00:00",
        )
        assert get("/circles/search", member).status_code == 402


class TestCircleInviteLinks:
    def test_join_circle_with_invite_code(self, local_member_factory):
        owner, visitor = local_member_factory(), local_member_factory()
        circle = make_circle(owner, public=False)
        response = requests.post(
            f"{BASE_URL}/api/circles/join/{circle['invite_code']}",
            headers=visitor["headers"], timeout=15,
        )
        assert response.status_code == 200, response.text
        circles = get("/circles", visitor)
        assert circles.status_code == 200, circles.text
        assert circle["circle_id"] in {row["circle_id"] for row in circles.json()}

    def test_join_circle_invalid_invite_code(self, local_member_factory):
        member = local_member_factory()
        response = requests.post(
            f"{BASE_URL}/api/circles/join/missing-{uuid4().hex}",
            headers=member["headers"], timeout=15,
        )
        assert response.status_code == 404, response.text

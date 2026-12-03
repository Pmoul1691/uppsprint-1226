"""Current seven-day trial journeys over the isolated local HTTP harness.

Historical cap arithmetic is covered separately by test_commitment_allowance.py;
it is not a promise of indefinite Free workspace access.
"""

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests


BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]


def _new_member(create):
    # Password registration is retired. Seed the same fresh state as a new
    # Google/email-link member, then exercise real auth/me trial resolution.
    data = create(subscription_tier="free", subscription_status="active")
    return data, {"Authorization": f"Bearer {data['token']}"}


def test_new_member_auth_and_coach_selection_preserve_seven_day_trial(db, local_member_factory):
    registration, headers = _new_member(local_member_factory)
    user_id = registration["user_id"]
    coach_id = f"coach_{uuid.uuid4().hex[:10]}"
    event_id = f"reflection_{uuid.uuid4().hex}"
    try:
        stored = db.users.find_one({"user_id": user_id})
        assert stored["subscription_tier"] == "free"
        assert stored["subscription_status"] == "active"
        # auth/me resolves the workspace entitlement without creating Stripe data.

        profile = requests.get(f"{BASE_URL}/api/auth/me", headers=headers, timeout=15)
        assert profile.status_code == 200, profile.text
        me = profile.json()
        assert me["requires_checkout"] is False
        assert me["entitlements"]["pro"] is True
        assert me["entitlements"]["commitment_daily_limit"] is None
        stored = db.users.find_one({"user_id": user_id})
        trial_end = stored["trial_expires_at"]
        trial_start = stored["workspace_trial_started_at"]
        assert datetime.fromisoformat(trial_end) - datetime.fromisoformat(trial_start) == timedelta(days=7)
        assert not stored.get("stripe_customer_id")
        assert not stored.get("stripe_subscription_id")

        db.coaches.insert_one({
            "coach_id": coach_id,
            "name": "Test Coach",
            "is_active": True,
        })
        selected = requests.post(
            f"{BASE_URL}/api/user/coach/select",
            headers=headers,
            json={"coach_id": coach_id, "consent_given": True},
            timeout=15,
        )
        assert selected.status_code == 200, selected.text
        stored = db.users.find_one({"user_id": user_id})
        assert stored["coach_id"] == coach_id
        assert stored["subscription_status"] == "trialing"
        assert stored["trial_expires_at"] == trial_end

        refreshed = requests.get(f"{BASE_URL}/api/auth/me", headers=headers, timeout=15)
        assert refreshed.status_code == 200, refreshed.text
        assert refreshed.json()["entitlements"]["pro"] is True

        for path in (
            "/api/stats/community-comparison",
            "/api/stats/circle-comparison",
            "/api/sprints/reflections",
        ):
            response = requests.get(f"{BASE_URL}{path}", headers=headers, timeout=15)
            assert response.status_code == 200, f"{path}: {response.status_code} {response.text}"

        reflection = requests.post(
            f"{BASE_URL}/api/sprints/reflection",
            headers=headers,
            json={
                "completion_event_id": event_id,
                "text": "Finished the important next step.",
                "local_date": "2026-05-12",
                "sprint_minutes": 25,
            },
            timeout=15,
        )
        assert reflection.status_code == 200, reflection.text

        # A trial member can disable sync without changing its saved settings.
        db.users.update_one(
            {"user_id": user_id},
            {"$set": {
                "google_tasks_sync_enabled": True,
                "google_tasks_sync_list_id": "existing-list",
                "google_tasks_sync_direction": "pull",
            }},
        )
        disabled = requests.post(
            f"{BASE_URL}/api/tasks/sync-settings",
            headers=headers,
            json={"enabled": False, "list_id": "attacker-list", "direction": "push"},
            timeout=15,
        )
        assert disabled.status_code == 200, disabled.text
        stored = db.users.find_one({"user_id": user_id})
        assert stored["google_tasks_sync_enabled"] is False
        assert stored["google_tasks_sync_list_id"] == "existing-list"
        assert stored["google_tasks_sync_direction"] == "pull"

        db.users.update_one({"user_id": user_id}, {"$set": {
            "trial_expires_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),
        }})
        enabled = requests.post(
            f"{BASE_URL}/api/tasks/sync-settings",
            headers=headers,
            json={"enabled": True},
            timeout=15,
        )
        assert enabled.status_code == 402, enabled.text

        # Restore a valid trial to check strict schema validation, not a provider.
        db.users.update_one(
            {"user_id": user_id},
            {"$set": {"subscription_tier": "pro", "subscription_status": "trialing",
                      "trial_expires_at": trial_end}},
        )
        malformed = requests.post(
            f"{BASE_URL}/api/tasks/sync-settings",
            headers=headers,
            json={"enabled": "true"},
            timeout=15,
        )
        assert malformed.status_code == 422, malformed.text
    finally:
        db.users.delete_one({"user_id": user_id})
        db.coaches.delete_one({"coach_id": coach_id})
        db.sprint_reflections.delete_many({"completion_event_id": event_id})


@pytest.mark.parametrize("access", [
    "expired_trial", "legacy_free", "paid", "paid_seat", "complimentary", "oneday",
])
def test_workspace_access_after_personal_trial_expiry(db, local_member_factory, access):
    registration, headers = _new_member(local_member_factory)
    uid = registration["user_id"]
    team_id = f"trial_team_{uuid.uuid4().hex}"
    expired = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    fields = {"subscription_tier": "pro", "subscription_status": "trialing",
              "trial_expires_at": expired}
    if access == "legacy_free":
        fields.update(subscription_tier="free", subscription_status="active")
    elif access == "paid":
        fields.update(subscription_status="active")
    elif access == "paid_seat":
        fields.update(subscription_tier="team", team_id=team_id)
        db.teams.insert_one({"team_id": team_id, "status": "active",
                             "stripe_subscription_status": "active",
                             "member_user_ids": [uid]})
    elif access == "complimentary":
        fields.update(subscription_tier="free", subscription_status="expired",
                      is_permanent_pro=True)
    elif access == "oneday":
        fields.update(subscription_tier="free", subscription_status="expired")
        db.oneday_memberships.insert_one({"user_id": uid, "status": "active", "role": "member"})
    db.users.update_one({"user_id": uid}, {"$set": fields})
    allowed = access not in {"expired_trial", "legacy_free"}
    try:
        for _ in range(2):
            me = requests.get(f"{BASE_URL}/api/auth/me", headers=headers, timeout=15)
            assert me.status_code == 200, me.text
            assert me.json()["requires_checkout"] is (not allowed)
            assert me.json()["entitlements"]["pro"] is allowed
        allowance = requests.get(f"{BASE_URL}/api/commitments/allowance", headers=headers, timeout=15)
        assert allowance.status_code == (200 if allowed else 402), allowance.text
        if allowed:
            assert allowance.json()["limit"] is None
        for method, path, body in [
            ("GET", "/api/commitments", None),
            ("POST", "/api/commitments", {"title": "Follow up with a buyer"}),
            ("GET", "/api/sprints/reflections", None),
            ("POST", "/api/sprints/quick-complete", {
                "completion_event_id": f"trial_{uuid.uuid4().hex}", "duration_minutes": 20,
                "sprint_number": 1, "date": datetime.now(timezone.utc).date().isoformat(),
            }),
        ]:
            response = requests.request(method, f"{BASE_URL}{path}", headers=headers, json=body, timeout=15)
            if allowed:
                assert response.status_code in (200, 201), response.text
            else:
                assert response.status_code == 402, response.text
                assert response.json()["detail"]["code"] == "subscription_required"
        if not allowed:
            assert db.commitments.count_documents({"user_id": uid}) == 0
            assert db.sprint_logs.count_documents({"user_id": uid}) == 0
            for path in ("/api/profile/me",):
                response = requests.get(f"{BASE_URL}{path}", headers=headers, timeout=15)
                assert response.status_code == 200, f"{path}: {response.text}"
            # No provider credentials are present in this harness. Exercise the
            # portal error honestly, never create a live checkout or subscription.
            portal = requests.post(f"{BASE_URL}/api/subscription/portal", headers=headers, json={}, timeout=15)
            assert portal.status_code == 200, portal.text
            assert portal.json()["requires_checkout"] is True
            logout = requests.post(f"{BASE_URL}/api/auth/logout", headers=headers, timeout=15)
            assert logout.status_code == 200, logout.text
            deleted = requests.post(f"{BASE_URL}/api/account/delete", headers=headers,
                                    json={"confirm": "DELETE"}, timeout=15)
            assert deleted.status_code == 200, deleted.text
            assert db.users.find_one({"user_id": uid}) is None
    finally:
        for collection in ("users", "user_sessions", "commitments", "sprint_logs", "sprint_reflections",
                           "daily_focus_stats", "daily_focus_events", "oneday_memberships"):
            db[collection].delete_many({"user_id": uid})
        db.teams.delete_one({"team_id": team_id})


@pytest.mark.parametrize("method,path,body", [
    ("GET", "/api/billing/subscription", None),
    ("GET", "/api/account/delete-preview", None),
    ("POST", "/api/tasks/sync-settings", {"enabled": False}),
])
def test_expired_trial_account_controls_remain_available(db, local_member_factory, method, path, body):
    registration, headers = _new_member(local_member_factory)
    uid = registration["user_id"]
    try:
        db.users.update_one({"user_id": uid}, {"$set": {
            "subscription_status": "expired",
            "trial_expires_at": "2020-01-01T00:00:00+00:00",
        }})
        response = requests.request(method, f"{BASE_URL}{path}", headers=headers, json=body, timeout=15)
        assert response.status_code == 200, response.text
    finally:
        db.users.delete_one({"user_id": uid})


@pytest.mark.parametrize("body", [{"enabled": True}, {"enabled": "false"}, {"enabled": 0}, {}])
def test_expired_trial_cannot_turn_sync_on_or_disguise_it(db, local_member_factory, body):
    registration, headers = _new_member(local_member_factory)
    uid = registration["user_id"]
    try:
        db.users.update_one({"user_id": uid}, {"$set": {
            "subscription_status": "expired",
            "trial_expires_at": "2020-01-01T00:00:00+00:00",
        }})
        response = requests.post(f"{BASE_URL}/api/tasks/sync-settings", headers=headers, json=body, timeout=15)
        assert response.status_code == 402, response.text
        assert db.users.find_one({"user_id": uid}).get("google_tasks_sync_enabled") is not True
    finally:
        db.users.delete_one({"user_id": uid})


def test_coach_management_keeps_coach_jwt_authentication(db, local_member_factory):
    registration = local_member_factory()
    member_headers = registration["headers"]
    user_id = registration["user_id"]
    coach_id = f"coach_{uuid.uuid4().hex[:10]}"
    coach_token = jwt.encode(
        {
            "coach_id": coach_id,
            "email": f"{coach_id}@example.com",
            "type": "coach",
            "exp": int(time.time()) + 3600,
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    db.coaches.insert_one({
        "coach_id": coach_id,
        "name": "Separate Coach Auth",
        "email": f"{coach_id}@example.com",
        "is_active": True,
    })
    try:
        member_access = requests.get(
            f"{BASE_URL}/api/coach/clients",
            headers=member_headers,
            timeout=15,
        )
        assert member_access.status_code == 401, member_access.text

        coach_access = requests.get(
            f"{BASE_URL}/api/coach/clients",
            headers={"Authorization": f"Bearer {coach_token}"},
            timeout=15,
        )
        assert coach_access.status_code == 200, coach_access.text
        assert isinstance(coach_access.json(), list)
    finally:
        db.users.delete_one({"user_id": user_id})
        db.coaches.delete_one({"coach_id": coach_id})


@pytest.mark.parametrize("stripe_subscription_id,permanent,expected", [
    (None, False, 402),
    ("sub_local_coaching", False, 403),
    (None, True, 403),
])
def test_legacy_coaching_tier_cannot_authorize_bulk_or_cross_user_email(
    db, local_member_factory, stripe_subscription_id, permanent, expected,
):
    registration = local_member_factory()
    headers = registration["headers"]
    user_id = registration["user_id"]
    target_user_id = f"target_{uuid.uuid4().hex[:12]}"
    db.users.insert_one({
        "user_id": target_user_id,
        "email": f"{target_user_id}@example.com",
        "subscription_tier": "free",
        "subscription_status": "active",
    })
    # Recreate the risky legacy state: tier/status alone must not act as an
    # admin/coach authorization signal for cross-account email operations.
    db.users.update_one(
        {"user_id": user_id},
        {"$set": {"subscription_tier": "coaching", "subscription_status": "active",
                  "stripe_subscription_id": stripe_subscription_id,
                  "is_permanent_pro": permanent}},
    )
    try:
        cross_user = requests.post(
            f"{BASE_URL}/api/email/send-digest",
            headers=headers,
            json={"user_id": target_user_id},
            timeout=15,
        )
        assert cross_user.status_code == expected, cross_user.text

        bulk = requests.post(
            f"{BASE_URL}/api/email/trigger-all-digests",
            headers=headers,
            timeout=15,
        )
        assert bulk.status_code == expected, bulk.text
    finally:
        db.users.delete_one({"user_id": user_id})
        db.users.delete_one({"user_id": target_user_id})
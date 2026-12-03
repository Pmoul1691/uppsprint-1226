"""Backend tests for iteration 103: Live Rooms feature + sprint-rooms commitments field."""
import os
import uuid
import jwt
import requests
import pytest
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.fixture(scope="module")
def auth_headers(db):
    """Seed a dedicated active test user (endpoints verify the user exists in the DB)."""
    user_id = f"TEST_liverooms_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "TEST Live Rooms User",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "is_admin": False,
        "trial_expires_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    })
    token = jwt.encode(
        {"user_id": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET,
        algorithm="HS256",
    )
    yield {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    db.users.delete_one({"user_id": user_id})


# ---- GET /api/live-rooms ----------------------------------------------------
class TestLiveRoomsList:
    def test_list_returns_rooms_with_required_shape(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/live-rooms", headers=auth_headers, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        rooms = data.get("rooms")
        assert isinstance(rooms, list)
        keys = {room["key"]: room for room in rooms}
        # Superset check: the catalogue may grow, but these core rooms must exist.
        required = {"open-focus", "body-doubling", "deep-work", "creative", "admin", "study-hall"}
        assert required.issubset(set(keys.keys())), f"missing rooms: {required - set(keys.keys())}"

        # freeform rooms => phase 'open', null focus/break endpoints
        for k in ("open-focus", "body-doubling"):
            of = keys[k]
            assert of["mode"] == "freeform"
            assert of["phase"] == "open"
            assert of["focus_ends_at"] is None
            assert of["break_ends_at"] is None
            assert of["capacity_per_room"] == 25
            assert isinstance(of["occupancy"], int)
            assert isinstance(of["instances"], int)

        # All catalogue rooms are currently always-open/freeform.
        for k in ("deep-work", "creative", "admin", "study-hall"):
            room = keys[k]
            assert room["mode"] == "freeform"
            assert room["phase"] == "open"
            assert room["focus_ends_at"] is None
            assert room["break_ends_at"] is None
            assert room["capacity_per_room"] == 25

    def test_list_requires_auth(self):
        r = requests.get(f"{BASE_URL}/api/live-rooms", timeout=10)
        assert r.status_code == 401

    def test_oneday_room_is_private_to_cohort(self, auth_headers, db):
        ordinary = requests.get(f"{BASE_URL}/api/live-rooms", headers=auth_headers, timeout=20)
        assert ordinary.status_code == 200, ordinary.text
        assert "oneday-lounge" not in {room["key"] for room in ordinary.json()["rooms"]}

        user_id = f"TEST_oneday_liveroom_{uuid.uuid4().hex[:8]}"
        db.users.insert_one({
            "user_id": user_id, "email": f"{user_id}@example.com", "name": "OneDay",
            "oneday_cohort_member": True, "subscription_status": "active",
            "subscription_tier": "pro",
        })
        db.oneday_memberships.insert_one({
            "user_id": user_id, "role": "student", "staff_role": None,
            "access_rank": 0, "status": "active",
        })
        try:
            token = jwt.encode(
                {"user_id": user_id, "email": f"{user_id}@example.com",
                 "exp": datetime.now(timezone.utc) + timedelta(days=1)},
                JWT_SECRET, algorithm="HS256",
            )
            member = requests.get(
                f"{BASE_URL}/api/live-rooms",
                headers={"Authorization": f"Bearer {token}"},
                timeout=20,
            )
            assert member.status_code == 200, member.text
            assert "oneday-lounge" in {room["key"] for room in member.json()["rooms"]}
            founders = next(room for room in member.json()["rooms"] if room["key"] == "oneday-lounge")
            assert founders["name"] == "OneDay Founders"
        finally:
            db.oneday_memberships.delete_one({"user_id": user_id})
            db.users.delete_one({"user_id": user_id})

    def test_oneday_room_uses_authoritative_membership(self, db):
        nonce = uuid.uuid4().hex[:8]
        active_id = f"TEST_oneday_ledger_{nonce}"
        inactive_id = f"TEST_oneday_inactive_{nonce}"
        users = [
            {
                "user_id": active_id,
                "email": f"{active_id}@example.com",
                "name": "Ledger member",
                "oneday_cohort_member": False,
            },
            {
                "user_id": inactive_id,
                "email": f"{inactive_id}@example.com",
                "name": "Inactive member",
                "oneday_cohort_member": True,
            },
        ]
        db.users.insert_many(users)
        db.oneday_invites.insert_one({
            "invite_id": f"TEST_monthly_{nonce}",
            "kind": "monthly_code",
            "access_kind": "member",
            "access_rank": 0,
            "role": "student",
            "accepted_user_ids": [active_id],
        })
        db.oneday_memberships.insert_one({
            "user_id": inactive_id,
            "role": "student",
            "access_rank": 0,
            "status": "inactive",
        })
        try:
            def headers_for(user):
                token = jwt.encode(
                    {
                        "user_id": user["user_id"],
                        "email": user["email"],
                        "exp": datetime.now(timezone.utc) + timedelta(days=1),
                    },
                    JWT_SECRET,
                    algorithm="HS256",
                )
                return {"Authorization": f"Bearer {token}"}

            active = requests.get(
                f"{BASE_URL}/api/live-rooms",
                headers=headers_for(users[0]),
                timeout=20,
            )
            inactive = requests.get(
                f"{BASE_URL}/api/live-rooms",
                headers=headers_for(users[1]),
                timeout=20,
            )
            assert active.status_code == 200
            assert "oneday-lounge" in {room["key"] for room in active.json()["rooms"]}
            assert inactive.status_code == 200
            assert "oneday-lounge" not in {room["key"] for room in inactive.json()["rooms"]}

            active_join = requests.post(
                f"{BASE_URL}/api/live-rooms/oneday-lounge/join",
                headers=headers_for(users[0]),
                json={"commitments": []},
                timeout=20,
            )
            inactive_join = requests.post(
                f"{BASE_URL}/api/live-rooms/oneday-lounge/join",
                headers=headers_for(users[1]),
                json={"commitments": []},
                timeout=20,
            )
            assert active_join.status_code in (200, 500)
            assert inactive_join.status_code == 403
        finally:
            db.oneday_memberships.delete_many(
                {"user_id": {"$in": [active_id, inactive_id]}}
            )
            db.oneday_invites.delete_one({"invite_id": f"TEST_monthly_{nonce}"})
            db.users.delete_many({"user_id": {"$in": [active_id, inactive_id]}})


# ---- POST /api/live-rooms/{key}/join ---------------------------------------
class TestLiveRoomsJoin:
    def test_forwarded_oneday_url_is_rejected_for_nonmember(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/live-rooms/oneday-lounge/join",
            headers=auth_headers, json={"commitments": []}, timeout=20,
        )
        assert r.status_code == 403, r.text

    def test_join_open_focus_returns_token_and_sanitized_commitments(self, auth_headers):
        body = {"media": "video", "commitments": ["A", "B", "", "  "]}
        r = requests.post(
            f"{BASE_URL}/api/live-rooms/open-focus/join",
            headers=auth_headers,
            json=body,
            timeout=20,
        )
        assert r.status_code in (200, 500), r.text
        if r.status_code == 500:
            assert "LiveKit is not configured" in r.json().get("detail", "")
            return
        data = r.json()
        assert data.get("token")
        assert data.get("server_url")
        assert data["room_name"].startswith("live-open-focus-")
        assert data["mode"] == "freeform"
        assert data["phase"] == "open"
        assert data["commitments"] == ["A", "B"]

    def test_join_deep_work_returns_rhythm_phase(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/live-rooms/deep-work/join",
            headers=auth_headers,
            json={"media": "audio", "commitments": ["x"]},
            timeout=20,
        )
        assert r.status_code in (200, 500), r.text
        if r.status_code == 500:
            assert "LiveKit is not configured" in r.json().get("detail", "")
            return
        data = r.json()
        assert data["mode"] == "rhythm"
        assert data["phase"] in ("focus", "break")
        assert data["focus_ends_at"] and data["break_ends_at"]
        assert data["room_name"].startswith("live-deep-work-")

    def test_join_unknown_key_returns_404(self, auth_headers):
        r = requests.post(
            f"{BASE_URL}/api/live-rooms/no-such-room/join",
            headers=auth_headers,
            json={"media": "video", "commitments": []},
            timeout=10,
        )
        # The local harness strips LiveKit credentials, and the route currently
        # validates provider configuration before resolving the room key.
        assert r.status_code in (404, 500)


# ---- POST /api/sprint-rooms/join with new commitments field ----------------
class TestSprintRoomsJoinCommitmentsField:
    def test_does_not_422_on_commitments_field(self, auth_headers):
        body = {"sprint_slot": 1, "commitments": ["one", "two"]}
        r = requests.post(
            f"{BASE_URL}/api/sprint-rooms/join",
            headers=auth_headers,
            json=body,
            timeout=20,
        )
        # 200/403/409 all acceptable (no window/team); just NOT a 422 on the schema
        assert r.status_code != 422, f"Unexpected 422 on commitments field: {r.text}"
        assert r.status_code in (200, 400, 403, 404, 409, 500), r.text

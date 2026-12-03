"""
Public marketplace endpoint tests: GET /api/rooms/discover
Validates anonymous access, response shape, and that a freshly created
shareable weekly room appears with the documented schema.
"""
import os
from datetime import datetime, timezone, timedelta

import httpx
import jwt
import pytest
from dotenv import load_dotenv

load_dotenv("/app/backend/.env", override=True)
load_dotenv("/app/frontend/.env", override=False)

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
DISCOVER = f"{BASE_URL}/api/rooms/discover"


def _token():
    return jwt.encode(
        {"user_id": "user_e6920b76e381", "email": "peter@1691inc.com",
         "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.fixture
def auth_headers():
    return {"Authorization": f"Bearer {_token()}"}


@pytest.fixture
def cleanup(auth_headers):
    ids = []
    yield ids
    for rid in ids:
        try:
            httpx.delete(f"{BASE_URL}/api/scheduled-rooms/{rid}",
                         headers=auth_headers, timeout=15)
        except Exception:
            pass


class TestDiscoverEndpoint:

    def test_anonymous_200_no_auth_header(self):
        r = httpx.get(DISCOVER, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "rooms" in data
        assert isinstance(data["rooms"], list)

    def test_no_auth_header_required(self):
        r = httpx.get(DISCOVER, headers={"Authorization": "Bearer invalid_token_xyz"}, timeout=15)
        # Endpoint should ignore auth header — anonymous public route
        assert r.status_code == 200, r.text

    def test_limit_param_clamped(self):
        r = httpx.get(DISCOVER, params={"limit": 9999}, timeout=15)
        assert r.status_code == 200
        assert len(r.json()["rooms"]) <= 50

        r2 = httpx.get(DISCOVER, params={"limit": 1}, timeout=15)
        assert r2.status_code == 200
        # 1 or 0 rooms
        assert len(r2.json()["rooms"]) <= 1

    def test_populated_room_appears_with_expected_shape(self, auth_headers, cleanup):
        # Create a shareable weekly room covering all 7 days starting today
        today = datetime.now(timezone.utc).date()
        body = {
            "name": "TEST_Discover_All_Days",
            "description": "Marketplace integration test",
            "privacy": "shareable",
            "recurrence": {
                "kind": "daily",
                "start_local_time": "09:00",
                "first_date": today.isoformat(),
                "end_date": (today + timedelta(days=30)).isoformat(),
                "timezone": "UTC",
                "duration_minutes": 90,
            },
            "invitees": [],
        }
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json=body, timeout=20)
        assert c.status_code == 200, c.text
        rid = c.json()["scheduled_room"]["id"]
        cleanup.append(rid)

        # Hit the anonymous discover endpoint
        d = httpx.get(DISCOVER, timeout=15)
        assert d.status_code == 200
        rooms = d.json()["rooms"]
        match = next((r for r in rooms if r["id"] == rid), None)
        assert match is not None, f"created room {rid} not in /api/rooms/discover"

        # Required shape per review_request (iter83 enrichment)
        for key in ("id", "name", "description", "recurrence",
                    "next_occurrences", "owner_name", "owner_picture",
                    "join_url", "owner_title", "owner_timezone",
                    "owner_member_since", "owner_total_sprints",
                    "owner_current_streak", "duration_minutes"):
            assert key in match, f"missing key {key} in marketplace room"

        assert match["name"] == "TEST_Discover_All_Days"
        assert isinstance(match["next_occurrences"], list)
        assert len(match["next_occurrences"]) >= 1
        assert "/join/" in match["join_url"]
        # Owner name should be Peter (per test credentials)
        assert match["owner_name"], "owner_name must be non-empty"
        # Iter83 enrichment field type checks
        assert isinstance(match["owner_total_sprints"], int)
        assert isinstance(match["owner_current_streak"], int)
        assert isinstance(match["duration_minutes"], int)
        assert match["duration_minutes"] == 90
        # owner_member_since should be populated for Peter (existing user)
        assert match["owner_member_since"] is not None, "owner_member_since must be populated for known user"
        # The disposable member has no completed Sprints, unlike the old live fixture.
        assert match["owner_total_sprints"] == 0

    def test_private_rooms_excluded(self, auth_headers, cleanup):
        today = datetime.now(timezone.utc).date()
        body = {
            "name": "TEST_Discover_Private",
            "privacy": "private",
            "recurrence": {
                "kind": "daily",
                "start_local_time": "09:00",
                "first_date": today.isoformat(),
                "timezone": "UTC",
                "duration_minutes": 90,
            },
            "invitees": ["x@example.com"],
        }
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json=body, timeout=20)
        assert c.status_code == 200
        rid = c.json()["scheduled_room"]["id"]
        cleanup.append(rid)

        d = httpx.get(DISCOVER, timeout=15)
        assert d.status_code == 200
        ids = [r["id"] for r in d.json()["rooms"]]
        assert rid not in ids, "private rooms must not appear in public marketplace"

    def test_room_with_only_far_future_occurrence_excluded(self, auth_headers, cleanup):
        # First occurrence beyond 14-day window — must be filtered out
        body = {
            "name": "TEST_Discover_FarFuture",
            "privacy": "shareable",
            "recurrence": {
                "kind": "once",
                "start_local_time": "09:00",
                "first_date": "2099-01-15",
                "timezone": "UTC",
                "duration_minutes": 90,
            },
        }
        c = httpx.post(f"{BASE_URL}/api/scheduled-rooms",
                       headers=auth_headers, json=body, timeout=20)
        assert c.status_code == 200
        rid = c.json()["scheduled_room"]["id"]
        cleanup.append(rid)

        d = httpx.get(DISCOVER, timeout=15)
        ids = [r["id"] for r in d.json()["rooms"]]
        assert rid not in ids, "room with first occurrence >14d away must be filtered out"

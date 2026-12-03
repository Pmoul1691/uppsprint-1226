"""
Iteration 84: Favorites + Category filter + Onboarding checklist
Tests the three new backend feature pillars:
  1. /api/rooms/{id}/favorite POST/DELETE + /api/rooms/favorites GET
  2. /api/rooms/discover ?category= filter & ?prefer_favorites= sorting
  3. /api/onboarding/checklist 4-step state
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

USER_ID = "user_e6920b76e381"
EMAIL = "peter@1691inc.com"


def _token(user_id=USER_ID, email=EMAIL):
    return jwt.encode(
        {"user_id": user_id, "email": email,
         "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.fixture
def auth_headers():
    return {"Authorization": f"Bearer {_token()}"}


def _create_room(auth_headers, name, category=None):
    """Create a shareable scheduled room. Returns the room id."""
    dt = datetime.now(timezone.utc) + timedelta(days=1)
    body = {
        "name": name,
        "description": "iter84 test",
        "privacy": "shareable",
        "recurrence": {
            "kind": "weekly",
            "first_date": dt.strftime("%Y-%m-%d"),
            "start_local_time": "09:00",
            "timezone": "America/Chicago",
            "duration_minutes": 90,
            "days_of_week": [dt.weekday()],
        },
    }
    if category is not None:
        body["category"] = category
    r = httpx.post(f"{BASE_URL}/api/scheduled-rooms", json=body,
                   headers=auth_headers, timeout=15)
    assert r.status_code in (200, 201), r.text
    j = r.json()
    room = j.get("scheduled_room") or j
    return room["id"], room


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
    # Best-effort delete favorites collection entries for this user via
    # public DELETE on each created room — already handled above when room
    # was deleted, but in case a fav remained:
    for rid in ids:
        try:
            httpx.delete(f"{BASE_URL}/api/rooms/{rid}/favorite",
                         headers=auth_headers, timeout=10)
        except Exception:
            pass


# ============================================================
# 1. Category field on room creation
# ============================================================
class TestRoomCreationCategory:
    def test_create_with_valid_category(self, auth_headers, cleanup):
        rid, body = _create_room(auth_headers, "TEST_iter84_cat_ok", category="heads_down")
        cleanup.append(rid)
        assert body.get("category") == "heads_down"

    def test_create_with_invalid_category_returns_422(self, auth_headers):
        dt = datetime.now(timezone.utc) + timedelta(days=1)
        body = {
            "name": "TEST_iter84_cat_bad",
            "privacy": "shareable",
            "category": "foobar_not_valid",
            "recurrence": {
                "kind": "weekly",
                "first_date": dt.strftime("%Y-%m-%d"),
                "start_local_time": "09:00",
                "timezone": "America/Chicago",
                "duration_minutes": 90,
                "days_of_week": [dt.weekday()],
            },
        }
        r = httpx.post(f"{BASE_URL}/api/scheduled-rooms", json=body,
                       headers=auth_headers, timeout=15)
        assert r.status_code == 422, r.text

    def test_create_with_no_category_stores_null(self, auth_headers, cleanup):
        rid, body = _create_room(auth_headers, "TEST_iter84_cat_null")
        cleanup.append(rid)
        assert body.get("category") is None
        # Verify it surfaces as null in discover
        d = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15).json()
        match = next((r for r in d["rooms"] if r["id"] == rid), None)
        assert match is not None
        assert match.get("category") is None


# ============================================================
# 2. Discover endpoint: category filter + prefer_favorites + is_favorite
# ============================================================
class TestDiscoverCategoryFilter:
    def test_category_filter_returns_only_matching(self, auth_headers, cleanup):
        rid_cold, _ = _create_room(auth_headers, "TEST_iter84_disc_cold", category="cold_calling")
        rid_admin, _ = _create_room(auth_headers, "TEST_iter84_disc_admin", category="admin")
        cleanup.extend([rid_cold, rid_admin])

        r = httpx.get(f"{BASE_URL}/api/rooms/discover?category=cold_calling", timeout=15)
        assert r.status_code == 200
        rooms = r.json()["rooms"]
        ids = [room["id"] for room in rooms]
        assert rid_cold in ids
        assert rid_admin not in ids
        # All rooms returned must have cold_calling category
        for room in rooms:
            assert room.get("category") == "cold_calling"

    def test_invalid_category_returns_empty(self, auth_headers):
        # Pydantic on the route-level Query won't validate enum here;
        # mongo just returns no match.
        r = httpx.get(f"{BASE_URL}/api/rooms/discover?category=not_a_real_category", timeout=15)
        assert r.status_code == 200
        assert r.json()["rooms"] == []

    def test_anonymous_is_favorite_false(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_disc_anon", category="misc")
        cleanup.append(rid)
        r = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        assert r.status_code == 200
        match = next((x for x in r.json()["rooms"] if x["id"] == rid), None)
        assert match is not None
        assert match["is_favorite"] is False

    def test_authed_is_favorite_reflects_state(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_disc_authed", category="misc")
        cleanup.append(rid)
        # Pre-favorite check
        r = httpx.get(f"{BASE_URL}/api/rooms/discover", headers=auth_headers, timeout=15)
        match = next((x for x in r.json()["rooms"] if x["id"] == rid), None)
        assert match is not None and match["is_favorite"] is False
        # Favorite it
        f = httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        assert f.status_code == 200
        # Re-discover, must show is_favorite True
        r2 = httpx.get(f"{BASE_URL}/api/rooms/discover", headers=auth_headers, timeout=15)
        match2 = next((x for x in r2.json()["rooms"] if x["id"] == rid), None)
        assert match2["is_favorite"] is True

    def test_prefer_favorites_sorts_favorites_first(self, auth_headers, cleanup):
        rid_fav, _ = _create_room(auth_headers, "TEST_iter84_pref_fav", category="misc")
        rid_other, _ = _create_room(auth_headers, "TEST_iter84_pref_other", category="misc")
        cleanup.extend([rid_fav, rid_other])
        # Favorite only rid_fav
        httpx.post(f"{BASE_URL}/api/rooms/{rid_fav}/favorite", headers=auth_headers, timeout=15)
        # Discover with prefer_favorites=true
        r = httpx.get(f"{BASE_URL}/api/rooms/discover?prefer_favorites=true",
                      headers=auth_headers, timeout=15)
        rooms = r.json()["rooms"]
        ids = [x["id"] for x in rooms]
        if rid_fav in ids and rid_other in ids:
            assert ids.index(rid_fav) < ids.index(rid_other), \
                "Favorited room must appear before non-favorited"


# ============================================================
# 3. Favorites endpoints
# ============================================================
class TestFavoritesEndpoints:
    def test_favorite_requires_auth(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_fav_auth", category="misc")
        cleanup.append(rid)
        r = httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", timeout=10)
        assert r.status_code == 401

    def test_favorites_list_requires_auth(self):
        r = httpx.get(f"{BASE_URL}/api/rooms/favorites", timeout=10)
        assert r.status_code == 401

    def test_unfavorite_requires_auth(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_unfav_auth", category="misc")
        cleanup.append(rid)
        r = httpx.delete(f"{BASE_URL}/api/rooms/{rid}/favorite", timeout=10)
        assert r.status_code == 401

    def test_favorite_idempotent(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_idem", category="misc")
        cleanup.append(rid)
        r1 = httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        r2 = httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json() == {"ok": True, "is_favorite": True}
        assert r2.json() == {"ok": True, "is_favorite": True}
        # Confirm favorites list has only one entry for this room
        favs = httpx.get(f"{BASE_URL}/api/rooms/favorites", headers=auth_headers, timeout=15).json()["rooms"]
        ids = [x["id"] for x in favs]
        assert ids.count(rid) == 1

    def test_unfavorite_flips_state(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_unfav", category="misc")
        cleanup.append(rid)
        httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        r = httpx.delete(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        assert r.json() == {"ok": True, "is_favorite": False}
        # GET favorites should NOT include rid
        favs = httpx.get(f"{BASE_URL}/api/rooms/favorites", headers=auth_headers, timeout=15).json()["rooms"]
        assert rid not in [x["id"] for x in favs]

    def test_favorites_list_returns_enriched_with_is_favorite_true(self, auth_headers, cleanup):
        rid, _ = _create_room(auth_headers, "TEST_iter84_listfav", category="listing_prep")
        cleanup.append(rid)
        httpx.post(f"{BASE_URL}/api/rooms/{rid}/favorite", headers=auth_headers, timeout=15)
        r = httpx.get(f"{BASE_URL}/api/rooms/favorites", headers=auth_headers, timeout=15)
        assert r.status_code == 200
        favs = r.json()["rooms"]
        match = next((x for x in favs if x["id"] == rid), None)
        assert match is not None
        # Validate enrichment shape parity with /discover
        for key in ("name", "category", "recurrence", "duration_minutes",
                    "next_occurrences", "owner_name", "owner_total_sprints",
                    "owner_current_streak", "is_favorite", "join_url"):
            assert key in match, f"missing key {key}"
        assert match["is_favorite"] is True
        assert match["category"] == "listing_prep"

    def test_favorite_nonexistent_room_404(self, auth_headers):
        r = httpx.post(f"{BASE_URL}/api/rooms/does_not_exist_xyz/favorite",
                       headers=auth_headers, timeout=10)
        assert r.status_code == 404


# ============================================================
# 4. Onboarding checklist
# ============================================================
class TestOnboardingChecklist:
    def test_unauth_returns_401(self):
        r = httpx.get(f"{BASE_URL}/api/onboarding/checklist", timeout=10)
        assert r.status_code == 401

    def test_authed_returns_5_items_with_required_shape(self, auth_headers):
        r = httpx.get(f"{BASE_URL}/api/onboarding/checklist", headers=auth_headers, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "items" in data and "done" in data and "total" in data and "complete" in data
        assert data["total"] == 5
        assert len(data["items"]) == 5
        keys = {it["key"] for it in data["items"]}
        assert keys == {"profile_complete", "first_sprint", "first_commitment", "first_room", "joined_room"}
        for it in data["items"]:
            for k in ("label", "blurb", "done", "cta_label", "cta_route"):
                assert k in it, f"item {it.get('key')} missing {k}"
            assert isinstance(it["done"], bool)
        assert isinstance(data["done"], int)
        assert isinstance(data["complete"], bool)
        assert 0 <= data["done"] <= 5
        # Complete flag consistent with done count
        assert data["complete"] == (data["done"] == 5)

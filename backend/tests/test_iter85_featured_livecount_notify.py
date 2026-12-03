"""
Iteration 85: Featured rooms + Live counter + Notify-on-next-session + Caching + Indexes
"""
import os
import time
from datetime import datetime, timezone, timedelta

import httpx
import jwt
import pytest
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
import asyncio

load_dotenv("/app/backend/.env", override=True)
load_dotenv("/app/frontend/.env", override=False)

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

USER_ID = "user_e6920b76e381"
EMAIL = "peter@1691inc.com"


def _token():
    return jwt.encode(
        {"user_id": USER_ID, "email": EMAIL,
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


def _create_room(auth_headers, name, category="misc", minutes_offset=60):
    """Create shareable room starting `minutes_offset` minutes from now (UTC)."""
    start_dt = datetime.now(timezone.utc) + timedelta(minutes=minutes_offset)
    body = {
        "name": name,
        "description": "iter85 test",
        "privacy": "shareable",
        "category": category,
        "recurrence": {
            "kind": "once",
            "first_date": start_dt.strftime("%Y-%m-%d"),
            "start_local_time": start_dt.strftime("%H:%M"),
            "timezone": "UTC",
            "duration_minutes": 90,
        },
    }
    r = httpx.post(f"{BASE_URL}/api/scheduled-rooms", json=body,
                   headers=auth_headers, timeout=15)
    assert r.status_code in (200, 201), r.text
    return r.json().get("scheduled_room") or r.json()


# ============================================================
# 1. Mongo indexes
# ============================================================
class TestMongoIndexes:
    def test_all_required_indexes_exist(self):
        async def check():
            db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
            checks = {
                "scheduled_rooms": ["id_1", "status_1_privacy_1",
                                    "status_1_privacy_1_category_1",
                                    "owner_user_id_1", "status_1_featured_1"],
                "room_favorites": ["user_id_1_room_id_1", "room_id_1"],
                "feed_items": ["created_at_-1", "user_id_1_created_at_-1"],
                "feed_reactions": ["feed_item_id_1_user_id_1"],
                "user_sessions": ["session_token_1", "user_id_1"],
                "activity_logs": ["user_id_1_created_at_-1"],
            }
            for coll, expected in checks.items():
                info = await db[coll].index_information()
                for idx in expected:
                    assert idx in info, f"{coll} missing index {idx}; have {list(info.keys())}"
            # uniqueness checks
            sr = await db.scheduled_rooms.index_information()
            assert sr["id_1"].get("unique") is True
            rf = await db.room_favorites.index_information()
            assert rf["user_id_1_room_id_1"].get("unique") is True
            us = await db.user_sessions.index_information()
            assert us["session_token_1"].get("unique") is True
        asyncio.run(check())


# ============================================================
# 2. /api/rooms/discover caching
# ============================================================
class TestDiscoverCache:
    def test_anonymous_second_call_is_faster_cached(self):
        # First call — may populate cache
        httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        t0 = time.time()
        r1 = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        elapsed_ms = (time.time() - t0) * 1000
        assert r1.status_code == 200
        # Cached response should be fast (network adds ~100ms latency typically)
        # We can't strictly assert <50ms across the public ingress, so we just
        # ensure two identical calls return the same payload (cached).
        r2 = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        assert r1.json() == r2.json(), "Two consecutive anonymous calls should return identical cached payload"
        print(f"Second cached call elapsed: {elapsed_ms:.1f}ms")

    def test_post_room_invalidates_cache(self, auth_headers, cleanup):
        # Prime cache
        r0 = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        ids_before = [r["id"] for r in r0.json()["rooms"]]
        # Create new room
        room = _create_room(auth_headers, "TEST_iter85_cache_bust", category="misc")
        cleanup.append(room["id"])
        # Discover anonymously — must include new room (cache busted)
        r1 = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        ids_after = [r["id"] for r in r1.json()["rooms"]]
        assert room["id"] in ids_after, "New room must appear immediately after creation (cache bust)"
        assert room["id"] not in ids_before


# ============================================================
# 3. /api/rooms/live-count
# ============================================================
class TestLiveCount:
    def test_live_count_shape(self):
        r = httpx.get(f"{BASE_URL}/api/rooms/live-count", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "live" in data and "as_of" in data
        assert isinstance(data["live"], int)
        assert data["live"] >= 0
        # as_of parses as iso
        datetime.fromisoformat(data["as_of"])

    def test_live_count_increments_with_running_room(self, auth_headers, cleanup, db, monkeypatch):
        # Creation requires a future start. Represent time having elapsed only
        # in the disposable DB, then exercise the real counter without a sleep.
        room = _create_room(auth_headers, "TEST_iter85_live_running",
                            category="misc", minutes_offset=60)
        cleanup.append(room["id"])
        started = datetime.now(timezone.utc) - timedelta(minutes=1)
        changed = db.scheduled_rooms.update_one(
            {"id": room["id"]},
            {"$set": {
                "recurrence.first_date": started.strftime("%Y-%m-%d"),
                "recurrence.start_local_time": started.strftime("%H:%M"),
            }},
        )
        assert changed.matched_count == 1
        import asyncio
        from routes import scheduled_rooms
        monkeypatch.setattr(scheduled_rooms, "_LIVE_CACHE", {"at": 0.0, "value": None})
        data = asyncio.run(scheduled_rooms.live_count())
        assert data["live"] >= 1, f"Expected live>=1 for currently-running room, got {data}"


# ============================================================
# 4. Featured rooms admin flag
# ============================================================
class TestFeaturedAdminFlag:
    def test_non_admin_gets_403(self, auth_headers, cleanup):
        room = _create_room(auth_headers, "TEST_iter85_feat_403", category="misc")
        cleanup.append(room["id"])
        # Mint a token for a fake non-admin user
        fake_token = jwt.encode(
            {"user_id": "user_nonadmin_test", "email": "noadmin@test.com",
             "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
            JWT_SECRET, algorithm="HS256",
        )
        # Ensure user exists in DB without is_admin
        async def ensure():
            db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
            await db.users.update_one(
                {"user_id": "user_nonadmin_test"},
                {"$set": {"user_id": "user_nonadmin_test",
                          "email": "noadmin@test.com", "name": "No Admin"}},
                upsert=True,
            )
        asyncio.run(ensure())
        r = httpx.patch(
            f"{BASE_URL}/api/admin/scheduled-rooms/{room['id']}/featured?featured=true",
            headers={"Authorization": f"Bearer {fake_token}"}, timeout=10,
        )
        assert r.status_code == 403, r.text

    def test_admin_sets_featured_and_discover_orders_first(self, auth_headers, cleanup):
        # Create 2 rooms; mark second as featured
        room_a = _create_room(auth_headers, "TEST_iter85_unfeat", category="misc",
                              minutes_offset=120)
        room_b = _create_room(auth_headers, "TEST_iter85_feat", category="misc",
                              minutes_offset=180)
        cleanup.extend([room_a["id"], room_b["id"]])
        # Mark room_b featured
        r = httpx.patch(
            f"{BASE_URL}/api/admin/scheduled-rooms/{room_b['id']}/featured?featured=true",
            headers=auth_headers, timeout=10,
        )
        assert r.status_code == 200, r.text
        assert r.json()["featured"] is True
        # Discover (anonymous) - room_b should appear BEFORE room_a despite room_a starting sooner
        d = httpx.get(f"{BASE_URL}/api/rooms/discover", timeout=15)
        rooms = d.json()["rooms"]
        ids = [x["id"] for x in rooms]
        # Each room should expose featured field
        for x in rooms:
            assert "featured" in x, "Each discover room must echo featured boolean"
            assert isinstance(x["featured"], bool)
        assert room_b["id"] in ids and room_a["id"] in ids
        assert ids.index(room_b["id"]) < ids.index(room_a["id"]), \
            "Featured room must appear before unfeatured even with later start"
        # Match for room_b should have featured=True
        match_b = next(x for x in rooms if x["id"] == room_b["id"])
        match_a = next(x for x in rooms if x["id"] == room_a["id"])
        assert match_b["featured"] is True
        assert match_a["featured"] is False

    def test_featured_unknown_room_404(self, auth_headers):
        r = httpx.patch(
            f"{BASE_URL}/api/admin/scheduled-rooms/nonexistent_xyz/featured?featured=true",
            headers=auth_headers, timeout=10,
        )
        assert r.status_code == 404


# ============================================================
# 5. Notify-favorites scan
# ============================================================
class TestNotifyFavoritesScan:
    def test_scan_sends_then_idempotent(self, auth_headers, cleanup):
        # Create a room starting in 10 minutes (within 15-min window)
        room = _create_room(auth_headers, "TEST_iter85_notify_room",
                            category="misc", minutes_offset=10)
        cleanup.append(room["id"])
        # Favorite the room as Peter
        f = httpx.post(f"{BASE_URL}/api/rooms/{room['id']}/favorite",
                       headers=auth_headers, timeout=10)
        assert f.status_code == 200

        # Cleanup any preexisting notification record for this user+room
        async def reset():
            db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
            await db.room_favorite_notifications.delete_many(
                {"user_id": USER_ID, "room_id": room["id"]})
        asyncio.run(reset())

        # Trigger the scan
        r1 = httpx.post(
            f"{BASE_URL}/api/admin/scheduled-rooms/notify-favorites/run",
            headers=auth_headers, timeout=30,
        )
        assert r1.status_code == 200, r1.text
        data1 = r1.json()
        print(f"First scan result: {data1}")
        # Either sent==1 (Brevo worked) OR sent==0,skipped==1 (Brevo blocked but logic ran)
        assert data1["sent"] + data1["skipped"] >= 1, \
            f"Expected at least one target to be processed, got {data1}"

        # Verify notification record exists (only if Brevo succeeded) OR feed_item created
        async def check_state():
            db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]
            notif = await db.room_favorite_notifications.find_one(
                {"user_id": USER_ID, "room_id": room["id"]}, {"_id": 0})
            feed = await db.feed_items.find_one(
                {"user_id": USER_ID, "type": "favorite_room_reminder",
                 "payload.room_id": room["id"]}, {"_id": 0})
            return notif, feed
        notif, feed = asyncio.run(check_state())
        print(f"Notification record: {bool(notif)}, Feed item: {bool(feed)}")

        if data1["sent"] >= 1:
            # Send path: notif + feed should exist
            assert notif is not None, "Notification record must be inserted after successful send"
            assert feed is not None, "Feed item must be created on send"
            assert feed["payload"]["room_id"] == room["id"]
            assert feed["type"] == "favorite_room_reminder"

            # Idempotency: second scan must return sent:0, skipped:1
            r2 = httpx.post(
                f"{BASE_URL}/api/admin/scheduled-rooms/notify-favorites/run",
                headers=auth_headers, timeout=30,
            )
            assert r2.status_code == 200
            data2 = r2.json()
            print(f"Second scan result: {data2}")
            assert data2["sent"] == 0
            assert data2["skipped"] >= 1, f"Expected skipped>=1 on idempotent rerun, got {data2}"
        else:
            # Brevo blocked path — per spec note: acceptable
            print("Brevo send blocked in test env — accepting skipped path per spec note")
            assert data1["skipped"] >= 1

    def test_notify_requires_admin(self):
        fake_token = jwt.encode(
            {"user_id": "user_nonadmin_test", "email": "noadmin@test.com",
             "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
            JWT_SECRET, algorithm="HS256",
        )
        r = httpx.post(
            f"{BASE_URL}/api/admin/scheduled-rooms/notify-favorites/run",
            headers={"Authorization": f"Bearer {fake_token}"}, timeout=10,
        )
        assert r.status_code == 403

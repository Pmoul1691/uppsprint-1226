"""Public activity counts must not reveal members' names or photos."""
import os
from datetime import datetime, timezone

import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
DEMO_ID = "__pytest_avatar_room__"


def test_live_counter_counts_members_without_exposing_photos(db, local_member_factory, monkeypatch):
    """Public proof stays aggregate even when an active member has a photo."""
    import asyncio
    import routes.coworking as coworking
    member = local_member_factory(name="Private Member", picture="https://example.com/private-photo.png")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    monkeypatch.setattr(coworking, "_LIVE_COUNTER_CACHE", {"value": None, "expires_at": 0.0})
    db.sprint_rooms.insert_one({
        "_id": DEMO_ID, "room_id": DEMO_ID, "date": today, "phase": "focus",
        "status": "active", "joined_user_ids": [member["user_id"]], "sprint_slot": 1,
    })
    try:
        data = asyncio.run(coworking.coworking_live_counter())
        assert data["live_now"] >= 1
        assert data["avatars"] == []
        assert member["picture"] not in str(data)
        assert member["name"] not in str(data)
    finally:
        db.sprint_rooms.delete_one({"_id": DEMO_ID})


def test_live_counter_shape_no_seed():
    """Endpoint always returns the four keys (graceful, public, no auth)."""
    r = requests.get(f"{BASE_URL}/api/coworking/live-counter", timeout=10)
    assert r.status_code == 200
    j = r.json()
    for k in ("live_now", "sprinted_today", "completed_24h", "avatars"):
        assert k in j
    assert isinstance(j["avatars"], list)

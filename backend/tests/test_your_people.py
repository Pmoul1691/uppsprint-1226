"""Suggestions require explicit preview access and real overlapping Sprint facts."""
import asyncio
from datetime import datetime, timedelta, timezone
import uuid

import pytest
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorClient
from starlette.requests import Request

from services.your_people import focus_interval, live_focus, suggestions

NOW = datetime(2026, 12, 1, 18, tzinfo=timezone.utc)


def session(uid, room="room", start=-60, end=-15, **values):
    return {"user_id": uid, "room_id": room, "mode": "room", "status": "active",
            "started_at": (NOW + timedelta(minutes=start)).isoformat(),
            "focus_ends_at": (NOW + timedelta(minutes=end)).isoformat(), **values}


@pytest.fixture
def people(db, monkeypatch):
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "allowlist")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", "preview@example.test")
    prefix = "TEST_people_" + uuid.uuid4().hex[:10]
    uids = [f"{prefix}_{i}" for i in range(12)]
    users = [{"user_id": uid, "name": f"Person {i}",
              "email": "preview@example.test" if i == 0 else f"{i}@example.test"}
             for i, uid in enumerate(uids)]
    db.users.insert_many(users)

    def query(user=None):
        async def run():
            host, port = db.client.address
            client = AsyncIOMotorClient(host=host, port=port)
            try:
                req = Request({"type": "http", "method": "GET", "path": "/",
                               "headers": [(b"host", b"upsprint.io")],
                               "scheme": "https", "server": ("upsprint.io", 443)})
                return await suggestions(client[db.name], user or users[0], req, now=NOW)
            finally:
                client.close()
        return asyncio.run(run())
    yield db, uids, query
    for collection, field in [(db.users, "user_id"), (db.member_favorites, "user_id"),
                              (db.sprint_day_sessions, "user_id"), (db.partner_memberships, "user_id"),
                              (db.personal_room_clocks, "user_id")]:
        collection.delete_many({field: {"$in": uids}})
    db.member_blocks.delete_many({"$or": [{"blocker_user_id": {"$in": uids}},
                                         {"blocked_user_id": {"$in": uids}}]})
    db.partner_organizations.delete_many({"organization_id": {"$regex": f"^{prefix}"}})


def test_flag_is_not_an_admin_bypass(people):
    _, ids, query = people
    with pytest.raises(HTTPException) as exc:
        query({"user_id": ids[1], "email": "other@example.test", "is_admin": True,
               "feature_flags": {"meet_room_layout": True}})
    assert exc.value.status_code == 404


def test_empty_is_not_directory_discovery(people):
    assert people[2]()["people"] == []


def test_favorites_first_then_recent_overlap_and_deduplicate(people):
    db, ids, query = people
    db.member_favorites.insert_one({"user_id": ids[0], "favorite_user_id": ids[1]})
    db.sprint_day_sessions.insert_many([
        session(ids[0]), session(ids[1]), session(ids[2], start=-30),
        session(ids[3], start=-12, end=-1),  # Same room/day, but no overlap.
        session(ids[4], room="different"),
    ])
    result = query()["people"]
    assert [p["user_id"] for p in result] == [ids[1], ids[2]]
    assert result[0]["is_favorite"] and not result[1]["is_favorite"]
    assert all(set(p) <= {"user_id", "name", "picture", "is_favorite", "is_sprinting"}
               for p in result)


def test_join_bucket_without_sprint_evidence_does_not_count(people):
    db, ids, query = people
    db.live_room_joins.insert_many([{"user_id": uid, "room_key": "same",
                                  "joined_at": NOW.isoformat()} for uid in ids[:2]])
    try:
        assert query()["people"] == []
    finally:
        db.live_room_joins.delete_many({"user_id": {"$in": ids}})


def test_eight_max_excludes_self_deleted_and_both_block_directions(people):
    db, ids, query = people
    db.member_favorites.insert_many([{"user_id": ids[0], "favorite_user_id": uid}
                                    for uid in ids])
    db.users.delete_one({"user_id": ids[1]})
    db.member_blocks.insert_many([{"blocker_user_id": ids[0], "blocked_user_id": ids[2]},
                                 {"blocker_user_id": ids[3], "blocked_user_id": ids[0]}])
    result = query()["people"]
    assert len(result) == 8
    assert not set(ids[:4]) & {p["user_id"] for p in result}


def test_live_dot_requires_current_unpaused_focus(people):
    db, ids, query = people
    db.member_favorites.insert_many([{"user_id": ids[0], "favorite_user_id": uid}
                                    for uid in ids[1:5]])
    db.sprint_day_sessions.insert_many([
        session(ids[1], start=-10, end=35),
        session(ids[2], start=-10, end=35, solo_paused=True),
        session(ids[3], start=-10, end=35, result="done"),
        session(ids[4], start=-10, end=-1),
    ])
    assert {p["user_id"] for p in query()["people"] if p["is_sprinting"]} == {ids[1]}


def test_private_org_boundary_also_applies_to_favorites(people):
    db, ids, query = people
    org = ids[0] + "_org"
    db.partner_organizations.insert_one({"organization_id": org, "status": "active"})
    db.partner_memberships.insert_many([{"organization_id": org, "status": "active", "user_id": uid}
                                        for uid in [ids[0], ids[1]]])
    db.member_favorites.insert_many([{"user_id": ids[0], "favorite_user_id": uid}
                                    for uid in ids[1:3]])
    assert [p["user_id"] for p in query()["people"]] == [ids[1]]


def test_early_leave_and_malformed_intervals_fail_closed():
    assert focus_interval(session("a", start=-60, end=-15, left_at=(NOW-timedelta(minutes=50)).isoformat()), NOW)[1] == NOW-timedelta(minutes=50)
    assert focus_interval(session("a", focus_ends_at="invalid"), NOW) is None
    assert focus_interval(session("a", start=10, end=30), NOW) is None
    assert not live_focus(session("a", start=-10, end=1000), NOW)


def test_room_clock_requires_current_verified_roster_and_focus_not_recovery(people, monkeypatch):
    from routes import live_rooms
    db, ids, query = people
    db.member_favorites.insert_one({"user_id": ids[0], "favorite_user_id": ids[1]})
    db.personal_room_clocks.insert_one({
        "user_id": ids[1], "room_id": "open-focus",
        "started_at": (NOW-timedelta(minutes=5)).isoformat(),
        "focus_ends_at": (NOW+timedelta(minutes=40)).isoformat(),
    })
    async def present():
        return {"open-focus": [{"user_id": ids[1]}]}
    monkeypatch.setattr(live_rooms, "_all_room_occupants", present)
    assert query()["people"][0]["is_sprinting"] is True
    async def absent():
        return {}
    monkeypatch.setattr(live_rooms, "_all_room_occupants", absent)
    assert query()["people"][0]["is_sprinting"] is False
    monkeypatch.setattr(live_rooms, "_all_room_occupants", present)
    db.personal_room_clocks.update_one({"user_id": ids[1]}, {"$set": {
        "focus_ends_at": (NOW-timedelta(seconds=1)).isoformat()}})
    assert query()["people"][0]["is_sprinting"] is False


def test_joined_community_sprints_also_supply_real_overlap(people):
    db, ids, query = people
    db.sprint_day_sessions.insert_many([
        session(ids[0], mode="community"), session(ids[1], mode="community"),
    ])
    assert [p["user_id"] for p in query()["people"]] == [ids[1]]


def test_cohort_clock_uses_separate_authorized_presence_without_public_listing(people, monkeypatch):
    from services import your_people
    from routes import live_rooms
    db, ids, query = people
    assert "fulton-grace" not in {r["key"] for r in live_rooms.LIVE_ROOMS}
    db.member_favorites.insert_one({"user_id": ids[0], "favorite_user_id": ids[1]})
    db.personal_room_clocks.insert_one({
        "user_id": ids[1], "room_id": "fulton-grace",
        "started_at": (NOW-timedelta(minutes=5)).isoformat(),
        "focus_ends_at": (NOW+timedelta(minutes=40)).isoformat(),
    })
    async def present(user, keys):
        assert user["user_id"] == ids[0] and keys == {"fulton-grace"}
        return {"fulton-grace": [{"user_id": ids[1]}]}
    monkeypatch.setattr(your_people, "cohort_occupants", present)
    assert query()["people"][0]["is_sprinting"] is True
    async def unavailable(*args):
        raise TimeoutError()
    monkeypatch.setattr(your_people, "cohort_occupants", unavailable)
    assert query()["people"][0]["is_sprinting"] is False


def test_private_presence_requires_access_and_only_reads_authorized_instances(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, Mock
    from routes import live_rooms as rooms
    from services.your_people import cohort_occupants
    api = SimpleNamespace(room=SimpleNamespace(
        list_rooms=AsyncMock(return_value=SimpleNamespace(rooms=[
            SimpleNamespace(name="live-fulton-grace-0", num_participants=1),
            SimpleNamespace(name="live-sober-founders-0", num_participants=1),
            SimpleNamespace(name="live-fulton-grace-1", num_participants=0),
        ])),
        list_participants=AsyncMock(return_value=SimpleNamespace(participants=[SimpleNamespace(identity="peer")]))
    ), aclose=AsyncMock())
    factory = Mock(return_value=api)
    monkeypatch.setattr(rooms, "LiveKitAPI", factory)
    monkeypatch.setattr(rooms, "_ensure_livekit", lambda: None)
    monkeypatch.setattr(rooms, "_LIVEKIT_AVAILABLE", True)
    access = AsyncMock(return_value=False)
    monkeypatch.setattr(rooms, "_can_access_private_room", access)
    assert asyncio.run(cohort_occupants({"user_id": "viewer"}, {"fulton-grace"})) == {}
    factory.assert_not_called()
    access.return_value = True
    assert asyncio.run(cohort_occupants({"user_id": "viewer"}, {"fulton-grace"})) == {"fulton-grace": [{"user_id": "peer"}]}
    assert api.room.list_participants.call_args.args[0].room == "live-fulton-grace-0"
    assert api.room.list_participants.call_count == 1
    api.aclose.assert_awaited_once()

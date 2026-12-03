"""Free weekly Room pass, Room vibes and first-name rosters, without Mongo or LiveKit."""
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _BACKEND not in sys.path:
    sys.path.insert(0, _BACKEND)

from services import room_pass  # noqa: E402


def run(coro):
    return asyncio.run(coro)


class _Passes:
    """Just enough of a motor collection: unique _id on insert."""

    def __init__(self):
        self.docs = {}

    async def insert_one(self, doc):
        if doc["_id"] in self.docs:
            raise DuplicateKeyError("E11000 duplicate key")
        self.docs[doc["_id"]] = dict(doc)

    async def find_one(self, query, projection=None):
        doc = self.docs.get(query["_id"])
        return dict(doc) if doc else None

    async def delete_one(self, query):
        self.docs.pop(query["_id"], None)

    async def update_one(self, query, update):
        if query["_id"] in self.docs:
            self.docs[query["_id"]].update(update["$set"])


def fake_db():
    return SimpleNamespace(
        room_passes=_Passes(),
        analytics_events=SimpleNamespace(insert_one=AsyncMock()),
    )


FREE = {"user_id": "free-member"}
# Wednesday 2026-11-11 10:00 UTC; its week starts Monday 2026-11-09.
WEDNESDAY = datetime(2026, 11, 11, 10, 0, tzinfo=timezone.utc)


@pytest.fixture
def clock(monkeypatch):
    state = {"now": WEDNESDAY}
    monkeypatch.setattr(room_pass, "_now", lambda: state["now"])
    monkeypatch.setattr(room_pass, "has_pro_access", AsyncMock(return_value=False))
    return state


def test_week_starts_monday_midnight_utc():
    assert room_pass.week_start(WEDNESDAY) == datetime(2026, 11, 9, tzinfo=timezone.utc)
    monday = datetime(2026, 11, 9, 0, 0, tzinfo=timezone.utc)
    assert room_pass.week_start(monday) == monday
    sunday_late = datetime(2026, 11, 15, 23, 59, tzinfo=timezone.utc)
    assert room_pass.week_start(sunday_late) == monday
    assert room_pass.resets_at(WEDNESDAY) == datetime(2026, 11, 16, tzinfo=timezone.utc)
    assert room_pass.pass_id("u", WEDNESDAY) == "u:2026-11-09T00:00:00+00:00"


def test_claims_once_per_week_and_records_analytics(clock):
    db = fake_db()
    before = run(room_pass.status(FREE, db))
    assert before == {"pro": False, "available": True,
                      "resets_at": "2026-11-16T00:00:00+00:00"}

    claim = run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))
    assert claim == "free-member:2026-11-09T00:00:00+00:00"
    stored = db.room_passes.docs[claim]
    assert stored["room_key"] == "live:open-focus"
    assert stored["user_id"] == "free-member"
    db.analytics_events.insert_one.assert_awaited_once()
    assert db.analytics_events.insert_one.call_args.args[0]["event"] == "room_pass_used"

    after = run(room_pass.status(FREE, db))
    assert after["available"] is False
    assert after["room_key"] == "live:open-focus"


def test_second_different_room_same_week_is_402(clock):
    db = fake_db()
    run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))
    clock["now"] = WEDNESDAY + timedelta(minutes=10)
    with pytest.raises(HTTPException) as exc:
        run(room_pass.ensure_room_access(FREE, db, room_key="live:deep-work"))
    assert exc.value.status_code == 402
    assert exc.value.detail["code"] == "room_pass_used"
    assert exc.value.detail["message"] == (
        "Your free Room Sprint this week is used. It renews Monday.")
    assert exc.value.detail["resets_at"] == "2026-11-16T00:00:00+00:00"


def test_community_sprint_and_room_share_one_pass(clock):
    db = fake_db()
    run(room_pass.ensure_room_access(FREE, db, room_key="sprint:op-123"))
    with pytest.raises(HTTPException) as exc:
        run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))
    assert exc.value.detail["code"] == "room_pass_used"


def test_reentry_same_room_within_three_hours(clock):
    db = fake_db()
    run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))
    clock["now"] = WEDNESDAY + timedelta(hours=2, minutes=59)
    assert run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus")) is None
    assert db.analytics_events.insert_one.await_count == 1

    clock["now"] = WEDNESDAY + timedelta(hours=3, minutes=1)
    with pytest.raises(HTTPException):
        run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))


def test_no_room_key_never_reenters(clock):
    db = fake_db()
    run(room_pass.ensure_room_access(FREE, db))
    with pytest.raises(HTTPException):
        run(room_pass.ensure_room_access(FREE, db))


def test_pass_renews_next_monday(clock):
    db = fake_db()
    run(room_pass.ensure_room_access(FREE, db, room_key="live:open-focus"))
    clock["now"] = datetime(2026, 11, 16, 0, 0, 1, tzinfo=timezone.utc)
    assert run(room_pass.status(FREE, db))["available"] is True
    assert run(room_pass.ensure_room_access(FREE, db, room_key="live:deep-work"))


def test_pro_bypasses_pass(clock, monkeypatch):
    monkeypatch.setattr(room_pass, "has_pro_access", AsyncMock(return_value=True))
    db = fake_db()
    for key in ("live:a", "live:b", "sprint:c"):
        assert run(room_pass.ensure_room_access(FREE, db, room_key=key)) is None
    assert db.room_passes.docs == {}
    assert run(room_pass.status(FREE, db)) == {
        "pro": True, "available": True, "resets_at": None}


def test_release_gives_the_week_back(clock):
    db = fake_db()
    claim = run(room_pass.ensure_room_access(FREE, db, room_key="sprint:op-1"))
    run(room_pass.release(claim, db))
    assert run(room_pass.status(FREE, db))["available"] is True
    run(room_pass.release(None, db))  # no-op for Pro / re-entry


def test_session_attachment(clock):
    db = fake_db()
    claim = run(room_pass.ensure_room_access(FREE, db, room_key="sprint:op-1"))
    run(room_pass.attach_session(claim, "session-1", db))
    assert run(room_pass.covers_session(FREE, "session-1", db)) is True
    assert run(room_pass.covers_session(FREE, "session-2", db)) is False


# ---- free_core_path ---------------------------------------------------------

def test_trial_policy_keeps_billing_and_free_workspace_entry_reachable():
    from services import workspace_trial as policy

    assert policy.trial_gate_exempt("/api/subscription/status")
    assert policy.trial_gate_exempt("/api/oneday/access")
    assert policy.trial_gate_exempt("/api/group-spaces/group_space_sober-productivity-group/join")
    assert not policy.trial_gate_exempt("/api/live-rooms/open-focus/join")
    assert not policy.trial_gate_exempt("/api/circle-layer/feed")


def test_pro_route_guard_leaves_live_room_join_to_endpoint():
    from server import _requires_pro_access

    assert _requires_pro_access("POST", "/api/live-rooms/open-focus/join") is False
    assert _requires_pro_access("POST", "/api/sprint-rooms/join") is True


# ---- live rooms -------------------------------------------------------------

def test_every_room_has_a_known_vibe():
    import routes.live_rooms as lr

    for room in [*lr.LIVE_ROOMS, *lr.COHORT_ROOMS]:
        assert room.get("vibe") in lr.VIBES, room["key"]


def test_live_rooms_list_returns_first_names_and_vibe(monkeypatch):
    import routes.live_rooms as lr

    monkeypatch.setattr(lr, "_get_user", AsyncMock(return_value={"user_id": "viewer"}))
    monkeypatch.setattr(lr, "_can_access_private_room", AsyncMock(return_value=False))
    monkeypatch.setattr(lr, "_list_instance_counts", AsyncMock(return_value={1: 2}))
    monkeypatch.setattr(lr, "_all_room_occupants", AsyncMock(return_value={
        "open-focus": [
            {"user_id": "a", "name": "Ada Lovelace King", "picture": "p.png"},
            {"user_id": "b", "name": "  ", "picture": None},
        ],
    }))
    monkeypatch.setattr(lr, "_current_slot_scheduled", AsyncMock(return_value={
        "open-focus": [{"user_id": "c", "name": "Grace Hopper", "picture": None,
                        "looking_for_partner": True}],
    }))
    result = run(lr.list_live_rooms(SimpleNamespace(headers={})))
    rooms = {r["key"]: r for r in result["rooms"]}
    focus = rooms["open-focus"]
    assert [o["name"] for o in focus["occupants"]] == ["Ada", "Member"]
    assert focus["scheduled"] == [{"name": "Grace", "picture": None,
                                   "looking_for_partner": True}]
    assert focus["vibe"] == "quiet"
    assert focus["vibe_description"] == lr.VIBES["quiet"]
    assert rooms["admin"]["vibe"] == "chatty"
    assert all("user_id" not in o for r in rooms.values() for o in r["occupants"])


def test_unknown_room_join_never_spends_the_pass(monkeypatch):
    import routes.live_rooms as lr

    claim = AsyncMock()
    monkeypatch.setattr(room_pass, "ensure_room_access", claim)
    monkeypatch.setattr(lr, "_get_user", AsyncMock(return_value={"user_id": "free"}))
    with pytest.raises(HTTPException) as exc:
        run(lr.join_live_room("no-such-room", lr.LiveJoinRequest(), SimpleNamespace(headers={})))
    assert exc.value.status_code == 404
    claim.assert_not_awaited()


def test_live_room_join_uses_room_pass_not_pro_wall(monkeypatch):
    import routes.live_rooms as lr

    used = HTTPException(402, {"code": "room_pass_used"})
    claim = AsyncMock(side_effect=used)
    monkeypatch.setattr(room_pass, "ensure_room_access", claim)
    monkeypatch.setattr(lr, "_get_user", AsyncMock(return_value={"user_id": "free"}))
    monkeypatch.setattr(lr, "_check_livekit_configured", lambda: None)
    with pytest.raises(HTTPException) as exc:
        run(lr.join_live_room("open-focus", lr.LiveJoinRequest(), SimpleNamespace(headers={})))
    assert exc.value.detail["code"] == "room_pass_used"
    assert claim.call_args.kwargs["room_key"] == "live:open-focus"


# ---- community Sprint start -------------------------------------------------

def _start_body(mode="community"):
    return SimpleNamespace(mode=mode, scope="public", operation_id="op-1234567890abcdef")


def _patch_start(monkeypatch, start_session):
    import routes.sprint_days as sd

    monkeypatch.setattr(sd, "_get_user", AsyncMock(return_value={"user_id": "free"}))
    monkeypatch.setattr(sd, "_is_platform", AsyncMock(return_value=False))
    monkeypatch.setattr(sd.service, "scope_access", AsyncMock())
    monkeypatch.setattr(sd.service, "start_session", start_session)
    import services.circle_layer as circle_layer
    monkeypatch.setattr(circle_layer, "post_start", AsyncMock())
    return sd


def test_community_start_claims_pass_and_attaches_session(monkeypatch):
    claim = AsyncMock(return_value="free:week")
    attach = AsyncMock()
    monkeypatch.setattr(room_pass, "ensure_room_access", claim)
    monkeypatch.setattr(room_pass, "attach_session", attach)
    sd = _patch_start(monkeypatch, AsyncMock(return_value={"id": "s1", "room": None}))
    run(sd.start(_start_body(), SimpleNamespace(headers={})))
    assert claim.call_args.kwargs["room_key"] == "sprint:op-1234567890abcdef"
    assert attach.call_args.args[:2] == ("free:week", "s1")


def test_failed_community_start_releases_pass(monkeypatch):
    monkeypatch.setattr(room_pass, "ensure_room_access", AsyncMock(return_value="free:week"))
    release = AsyncMock()
    monkeypatch.setattr(room_pass, "release", release)
    sd = _patch_start(monkeypatch, AsyncMock(side_effect=HTTPException(409, "busy")))
    with pytest.raises(HTTPException):
        run(sd.start(_start_body(), SimpleNamespace(headers={})))
    assert release.call_args.args[0] == "free:week"


def test_solo_start_never_touches_pass(monkeypatch):
    claim = AsyncMock()
    monkeypatch.setattr(room_pass, "ensure_room_access", claim)
    sd = _patch_start(monkeypatch, AsyncMock(return_value={"id": "s1", "room": None}))
    run(sd.start(_start_body("solo"), SimpleNamespace()))
    claim.assert_not_awaited()

"""Tests for the unified Sprint + Room model (routes/unified_sprints.py).

Run via the shared harness (see conftest.py — it starts a local uvicorn on
port 8001 backed by local MongoDB so seeded users are found). Because HTTP
integration tests here talk to that harness server, run with MONGO_URL unset
per .agents/memory/dev-test-harness-env.md:

    cd backend && env -u MONGO_URL python -m pytest tests/test_unified_sprints.py -q

Never run plain ``pytest`` without this conftest active.

LiveKit is never configured in dev (env vars unset), so every LiveKit call in
the endpoints is a no-op best-effort path — no mocking required for the room
teardown to succeed. The tests assert the DB-level invariants ("Sprint owns
Room") which are the source of truth regardless of LiveKit availability.
"""
import os
import time
import uuid

import jwt
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

pytestmark = pytest.mark.usefixtures("local_test_server")


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def sprint_user(db):
    """A paying test user (needed to create rooms)."""
    user_id = f"TEST_uspr_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "Casey Sprinter",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "is_admin": False,
        "created_at": "2026-01-01T00:00:00+00:00",
        "timezone": "UTC",
    })
    yield {"user_id": user_id, "email": email}
    db.users.delete_one({"user_id": user_id})
    db.sprints.delete_many({"owner_user_id": user_id})
    db.scheduled_rooms.delete_many({"owner_user_id": user_id})


@pytest.fixture(scope="module")
def other_user(db):
    user_id = f"TEST_uspr_other_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    db.users.insert_one({
        "user_id": user_id,
        "email": email,
        "name": "Riley Other",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "is_admin": False,
        "created_at": "2026-01-01T00:00:00+00:00",
        "timezone": "UTC",
    })
    yield {"user_id": user_id, "email": email}
    db.users.delete_one({"user_id": user_id})


def _token(user):
    return jwt.encode(
        {"user_id": user["user_id"], "email": user["email"], "exp": int(time.time()) + 3600},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.fixture(scope="module")
def hdr(sprint_user):
    return {"Authorization": f"Bearer {_token(sprint_user)}"}


@pytest.fixture(scope="module")
def other_hdr(other_user):
    return {"Authorization": f"Bearer {_token(other_user)}"}


def _create_sprint(hdr, **body):
    payload = {"task_name": "Ship the thing", **body}
    return requests.post(f"{BASE_URL}/api/sprints", json=payload, headers=hdr)


def _seed_sprint(db, user, *, task_name, status="live", room_id=None):
    """Insert a sprint straight into Mongo (bypassing the create endpoint's
    one-active supersede). Used by attach-sprint contract tests that need a
    SECOND coexisting sprint — attach-sprint (rooms spanning back-to-back
    sprints) is a distinct flow from the newest-start-wins create path."""
    sid = f"spr_seed_{uuid.uuid4().hex[:10]}"
    db.sprints.insert_one({
        "sprint_id": sid,
        "task_name": task_name,
        "focus_duration_min": 75,
        "break_duration_min": 15,
        "scheduled_start_at": None,
        "started_at": "2026-01-01T00:00:00+00:00" if status == "live" else None,
        "ended_at": None,
        "status": status,
        "work_type": "generative",
        "room_id": room_id,
        "owner_user_id": user["user_id"],
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    })
    return sid


def _seed_room(db, user, *, sprint_id=None):
    """Insert an active shareable scheduled_rooms doc directly (no create-path
    supersede). Used by attach-sprint contract tests needing coexisting rooms."""
    rid = f"sched_seed_{uuid.uuid4().hex[:10]}"
    db.scheduled_rooms.insert_one({
        "id": rid,
        "owner_user_id": user["user_id"],
        "owner_team_id": None,
        "name": "Seeded room",
        "description": None,
        "category": None,
        "privacy": "shareable",
        "recurrence": {
            "kind": "once", "days_of_week": [], "start_local_time": "00:00",
            "timezone": "UTC", "duration_minutes": 90,
            "first_date": "2026-01-01", "end_date": None,
        },
        "share_token": uuid.uuid4().hex,
        "invitees": [],
        "participants": [],
        "sprint_id": sprint_id,
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
        "status": "active",
        "instant": True,
        "timed": True,
    })
    return rid


# ---------------------------------------------------------------------------
# task_name validation
# ---------------------------------------------------------------------------
def test_create_requires_auth():
    r = requests.post(f"{BASE_URL}/api/sprints", json={"task_name": "x"})
    assert r.status_code in (401, 403)


@pytest.mark.parametrize("bad", ["", "   ", "(untitled)", "untitled", "  (untitled) "])
def test_task_name_rejected(hdr, bad):
    r = _create_sprint(hdr, task_name=bad)
    assert r.status_code == 422, f"expected 422 for {bad!r}, got {r.status_code}: {r.text}"


def test_create_ok(hdr):
    r = _create_sprint(hdr, task_name="Draft Q3 plan")
    assert r.status_code == 200, r.text
    s = r.json()["sprint"]
    assert s["sprint_id"].startswith("spr_")
    assert s["task_name"] == "Draft Q3 plan"
    assert s["status"] == "pending"
    assert s["room_id"] is None


def test_create_start_now_is_live(hdr):
    r = _create_sprint(hdr, task_name="Live now", start_now=True)
    assert r.status_code == 200, r.text
    s = r.json()["sprint"]
    assert s["status"] == "live"
    assert s["started_at"] is not None


# ---------------------------------------------------------------------------
# active + start
# ---------------------------------------------------------------------------
def test_active_and_start(hdr, db, sprint_user):
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})
    r = _create_sprint(hdr, task_name="Focus block")
    sid = r.json()["sprint"]["sprint_id"]

    a = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a.status_code == 200
    assert a.json()["sprint"]["sprint_id"] == sid

    s = requests.post(f"{BASE_URL}/api/sprints/{sid}/start", headers=hdr)
    assert s.status_code == 200
    assert s.json()["sprint"]["status"] == "live"


# ---------------------------------------------------------------------------
# end-sprint-ends-room
# ---------------------------------------------------------------------------
def test_end_sprint_ends_room(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="Coworked sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]

    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    assert rr.status_code == 200, rr.text
    room_id = rr.json()["room"]["id"]
    assert rr.json()["join_url"]

    # sprint now points at the room
    doc = db.sprints.find_one({"sprint_id": sid})
    assert doc["room_id"] == room_id

    e = requests.post(f"{BASE_URL}/api/sprints/{sid}/end", headers=hdr)
    assert e.status_code == 200, e.text
    assert e.json()["room_ended"] is True
    assert e.json()["sprint"]["status"] == "ended"

    # Both sides of the link are cleared when the sprint ends the room.
    ended_sprint = db.sprints.find_one({"sprint_id": sid})
    assert ended_sprint["status"] == "ended"
    assert ended_sprint.get("room_id") is None
    ended_room = db.scheduled_rooms.find_one({"id": room_id})
    assert ended_room["status"] == "ended"
    assert ended_room.get("sprint_id") is None
    # Response mirrors the cleared link.
    assert e.json()["sprint"].get("room_id") is None


# ---------------------------------------------------------------------------
# leave-room-keeps-sprint
# ---------------------------------------------------------------------------
def test_leave_room_keeps_sprint(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="Leave test", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]

    lv = requests.post(f"{BASE_URL}/api/rooms/{room_id}/leave", headers=hdr)
    assert lv.status_code == 200, lv.text
    assert lv.json()["ok"] is True
    assert lv.json()["room_status"] == "active"

    # sprint survives and room is NOT ended by a leave
    assert db.sprints.find_one({"sprint_id": sid})["status"] == "live"
    assert db.scheduled_rooms.find_one({"id": room_id})["status"] == "active"


# ---------------------------------------------------------------------------
# room end keeps sprint live solo
# ---------------------------------------------------------------------------
def test_room_end_keeps_sprint_live_solo(hdr, other_hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="Room end test", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]

    # non-owner is forbidden
    forbidden = requests.post(f"{BASE_URL}/api/rooms/{room_id}/end", headers=other_hdr)
    assert forbidden.status_code == 403

    e = requests.post(f"{BASE_URL}/api/rooms/{room_id}/end", headers=hdr)
    assert e.status_code == 200, e.text
    assert e.json()["room_status"] == "ended"

    # room ended, but sprint survives solo (room_id nulled, status still live)
    s = db.sprints.find_one({"sprint_id": sid})
    assert s["status"] == "live"
    assert s["room_id"] is None
    assert db.scheduled_rooms.find_one({"id": room_id})["status"] == "ended"


# ---------------------------------------------------------------------------
# attach-sprint moves linkage
# ---------------------------------------------------------------------------
def test_attach_sprint_moves_linkage(hdr, db, sprint_user):
    r1 = _create_sprint(hdr, task_name="First sprint", start_now=True)
    sid1 = r1.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid1}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]

    # A second sprint must COEXIST with sid1's live room to exercise attach.
    # Creating it via POST /api/sprints would supersede sid1 and end its room
    # (one-active invariant), so seed it directly — attach-sprint is a distinct
    # back-to-back-sprint flow.
    sid2 = _seed_sprint(db, sprint_user, task_name="Second sprint", status="live")

    at = requests.post(
        f"{BASE_URL}/api/rooms/{room_id}/attach-sprint",
        json={"sprint_id": sid2}, headers=hdr,
    )
    assert at.status_code == 200, at.text
    assert at.json()["previous_sprint_id"] == sid1

    assert db.scheduled_rooms.find_one({"id": room_id})["sprint_id"] == sid2
    assert db.sprints.find_one({"sprint_id": sid2})["room_id"] == room_id
    # previous sprint dropped its room linkage
    assert db.sprints.find_one({"sprint_id": sid1})["room_id"] is None


# ---------------------------------------------------------------------------
# ended sprint cannot create a room (orphan guard)
# ---------------------------------------------------------------------------
def test_ended_sprint_cannot_create_room(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="Ended sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    e = requests.post(f"{BASE_URL}/api/sprints/{sid}/end", headers=hdr)
    assert e.status_code == 200
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    assert rr.status_code == 409, rr.text


def test_room_creation_clears_stale_link(hdr, db, sprint_user):
    """A sprint whose room_id points at a non-active room should get a fresh
    room, not be blocked on the dead link."""
    r = _create_sprint(hdr, task_name="Stale link sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    old_room_id = rr.json()["room"]["id"]
    # Force the room inactive out-of-band (simulates it having ended elsewhere).
    db.scheduled_rooms.update_one({"id": old_room_id}, {"$set": {"status": "ended"}})
    rr2 = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    assert rr2.status_code == 200, rr2.text
    new_room_id = rr2.json()["room"]["id"]
    assert new_room_id != old_room_id
    assert db.sprints.find_one({"sprint_id": sid})["room_id"] == new_room_id


# ---------------------------------------------------------------------------
# attach-sprint lifecycle guards
# ---------------------------------------------------------------------------
def test_attach_rejects_ended_room(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="AR room sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]
    db.scheduled_rooms.update_one({"id": room_id}, {"$set": {"status": "ended"}})

    r2 = _create_sprint(hdr, task_name="AR other sprint", start_now=True)
    sid2 = r2.json()["sprint"]["sprint_id"]
    at = requests.post(
        f"{BASE_URL}/api/rooms/{room_id}/attach-sprint",
        json={"sprint_id": sid2}, headers=hdr,
    )
    assert at.status_code == 409, at.text


def test_attach_rejects_ended_sprint(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="AES room sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]

    r2 = _create_sprint(hdr, task_name="AES ended sprint", start_now=True)
    sid2 = r2.json()["sprint"]["sprint_id"]
    requests.post(f"{BASE_URL}/api/sprints/{sid2}/end", headers=hdr)  # end it

    at = requests.post(
        f"{BASE_URL}/api/rooms/{room_id}/attach-sprint",
        json={"sprint_id": sid2}, headers=hdr,
    )
    assert at.status_code == 409, at.text


def test_reattach_clears_both_prior_links_bidirectionally(hdr, db, sprint_user):
    """Sprint B already owns room2. Attaching B to room1 must:
      - null room1's previous sprint (A)'s room_id
      - null room2's sprint_id (B moved away from it)
      - set room1.sprint_id=B and B.room_id=room1

    This scenario needs TWO live sprints each owning an active room at the same
    time; the one-active create path would supersede, so seed both pairs
    directly (attach-sprint is a distinct back-to-back-sprint flow).
    """
    sid_a = _seed_sprint(db, sprint_user, task_name="Sprint A", status="live")
    room1 = _seed_room(db, sprint_user, sprint_id=sid_a)
    db.sprints.update_one({"sprint_id": sid_a}, {"$set": {"room_id": room1}})

    sid_b = _seed_sprint(db, sprint_user, task_name="Sprint B", status="live")
    room2 = _seed_room(db, sprint_user, sprint_id=sid_b)
    db.sprints.update_one({"sprint_id": sid_b}, {"$set": {"room_id": room2}})

    at = requests.post(
        f"{BASE_URL}/api/rooms/{room1}/attach-sprint",
        json={"sprint_id": sid_b}, headers=hdr,
    )
    assert at.status_code == 200, at.text
    body = at.json()
    assert body["previous_sprint_id"] == sid_a
    assert body["previous_room_id"] == room2

    # room1 now owns B; B owns room1
    assert db.scheduled_rooms.find_one({"id": room1})["sprint_id"] == sid_b
    assert db.sprints.find_one({"sprint_id": sid_b})["room_id"] == room1
    # A dropped its room link (room1's previous sprint)
    assert db.sprints.find_one({"sprint_id": sid_a})["room_id"] is None
    # room2 dropped its sprint link (B moved away from it)
    assert db.scheduled_rooms.find_one({"id": room2})["sprint_id"] is None


# ---------------------------------------------------------------------------
# participants contract: join registers, leave removes
# ---------------------------------------------------------------------------
def test_join_registers_participant_and_leave_removes(hdr, other_hdr, other_user, db, sprint_user):
    """Contract test for the participants array.

    join_scheduled_room requires LiveKit; the dev harness has LiveKit
    unconfigured so a real join returns 503. We therefore exercise the SAME
    registration path the endpoint uses via the shared
    register_room_participant helper (imported from the router module, run in
    this process against the same local mongo), then assert the real HTTP
    /leave endpoint removes the entry. This is the actual logic under test —
    no faked pass.
    """
    import asyncio
    import sys
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from routes.scheduled_rooms import register_room_participant

    r = _create_sprint(hdr, task_name="Participants sprint", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]
    assert db.scheduled_rooms.find_one({"id": room_id})["participants"] == []

    uid = other_user["user_id"]

    async def _run():
        # idempotent: two calls => exactly one entry
        await register_room_participant(room_id, uid, "Riley Other")
        await register_room_participant(room_id, uid, "Riley Other")

    asyncio.run(_run())

    parts = db.scheduled_rooms.find_one({"id": room_id})["participants"]
    assert [p["user_id"] for p in parts] == [uid], parts

    # HTTP /leave pulls the participant, does NOT end the room or sprint.
    lv = requests.post(f"{BASE_URL}/api/rooms/{room_id}/leave", headers=other_hdr)
    assert lv.status_code == 200, lv.text
    after = db.scheduled_rooms.find_one({"id": room_id})
    assert uid not in [p["user_id"] for p in after["participants"]]
    assert after["status"] == "active"
    assert db.sprints.find_one({"sprint_id": sid})["status"] == "live"


# ---------------------------------------------------------------------------
# instant room auto-creates a sprint
# ---------------------------------------------------------------------------
def test_instant_room_autocreates_sprint(hdr, db, sprint_user):
    r = requests.post(
        f"{BASE_URL}/api/scheduled-rooms/instant",
        json={"duration_minutes": 90, "timed": True, "task_name": "Prepare the client brief"}, headers=hdr,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    sid = body["sprint_id"]
    room_id = body["room_id"]
    assert sid.startswith("spr_")
    # default name derives from owner first name (not "Instant room")
    assert body["scheduled_room"]["name"] == "Casey's sprint room"
    sprint = db.sprints.find_one({"sprint_id": sid})
    assert sprint is not None
    assert sprint["room_id"] == room_id
    assert sprint["task_name"] == "Prepare the client brief"
    assert db.scheduled_rooms.find_one({"id": room_id})["sprint_id"] == sid


# ---------------------------------------------------------------------------
# join window: a freshly created instant room (via BOTH creation endpoints)
# must be immediately joinable — "now" falls inside the resolved session window.
# ---------------------------------------------------------------------------
def _assert_freshly_joinable(db, room_id):
    """Resolve the join window with the SAME helper the /join endpoint uses and
    assert now ∈ [start-grace, end+grace]. This is the real time-gate logic;
    join itself may 503 when LiveKit is unconfigured in the harness (that check
    runs before room lookup), so we exercise the window helper directly against
    the persisted room doc — no faked pass."""
    import sys
    from datetime import datetime, timezone, timedelta
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from routes.scheduled_rooms import resolve_session_window, _JOIN_GRACE_MIN

    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room is not None
    # The concrete anchor must be persisted on instant rooms.
    assert room.get("session_start_utc"), "instant room must persist session_start_utc"

    window = resolve_session_window(room)
    assert window is not None, "no session window resolved for a fresh instant room"
    start_utc, end_utc = window
    now = datetime.now(timezone.utc)
    grace = timedelta(minutes=_JOIN_GRACE_MIN)
    assert start_utc - grace <= now <= end_utc + grace, (
        f"fresh room not joinable: now={now.isoformat()} "
        f"window=[{(start_utc - grace).isoformat()}, {(end_utc + grace).isoformat()}]"
    )
    # And specifically it must NOT be gated as 'not yet open' or 'already ended'.
    assert now >= start_utc - grace, "gated as not-yet-open immediately after create"
    assert now <= end_utc + grace, "gated as already-ended immediately after create"


def test_instant_endpoint_room_is_immediately_joinable(hdr, db, sprint_user):
    r = requests.post(
        f"{BASE_URL}/api/scheduled-rooms/instant",
        json={"duration_minutes": 90, "timed": True}, headers=hdr,
    )
    assert r.status_code == 200, r.text
    _assert_freshly_joinable(db, r.json()["room_id"])


def test_sprint_room_endpoint_room_is_immediately_joinable(hdr, db, sprint_user):
    cr = _create_sprint(hdr, task_name="Joinable now", start_now=True)
    assert cr.status_code == 200, cr.text
    sid = cr.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    assert rr.status_code == 200, rr.text
    _assert_freshly_joinable(db, rr.json()["room"]["id"])


# ---------------------------------------------------------------------------
# failure injection: a sprint-persist failure must be ATOMIC from the API's
# perspective — the just-created room is rolled back (cancelled, not active) so
# no joinable orphan room without its owning sprint survives, there is no
# dangling link, and the helper RAISES (endpoint errors, does not return a room).
# ---------------------------------------------------------------------------
def test_instant_room_sprint_persist_failure_rolls_back_room_and_raises(db, sprint_user):
    """Force the sprint insert to fail (duplicate sprint_id via the unique
    index on db.sprints.sprint_id) and assert the NEW atomic contract:
      * persist_sprint_and_link raises HTTPException(503) — no room returned;
      * the just-created room is cancelled (NOT active/joinable) — no orphan;
      * no dangling room->sprint link (room.sprint_id is None);
      * no second sprint doc was created.
    No faked pass — the real helper runs against the same local mongo.
    """
    import asyncio
    import sys
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    import routes.scheduled_rooms as sr
    from routes.scheduled_rooms import create_instant_room_doc, persist_sprint_and_link
    from fastapi import HTTPException

    # Unique index on sprint_id is what makes the second insert of the same id
    # raise DuplicateKeyError — a clean, deterministic failure injection.
    db.sprints.create_index("sprint_id", unique=True)

    user = db.users.find_one({"user_id": sprint_user["user_id"]}, {"_id": 0})

    # Pre-seed a sprint with a fixed id so the room's pre-generated sprint_id
    # collides and the auto-create insert is guaranteed to fail.
    dup_sid = f"spr_dup_{uuid.uuid4().hex[:8]}"
    db.sprints.insert_one({
        "sprint_id": dup_sid,
        "task_name": "Pre-existing",
        "focus_duration_min": 75,
        "break_duration_min": 15,
        "scheduled_start_at": None,
        "started_at": None,
        "ended_at": None,
        "status": "live",
        "work_type": "generative",
        "room_id": None,
        "owner_user_id": sprint_user["user_id"],
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    })

    # Motor binds its client to the loop of its first op; earlier asyncio.run
    # tests may have closed that loop. Run on a dedicated fresh loop with a
    # fresh motor client bound to it, temporarily swapping the module-level
    # `db` the helper closes over. This exercises the REAL helper — no fakes.
    from motor.motor_asyncio import AsyncIOMotorClient

    loop = asyncio.new_event_loop()
    orig_db = sr.db
    mclient = AsyncIOMotorClient(os.environ["MONGO_URL"])

    async def _run():
        room_doc, _join = await create_instant_room_doc(
            user, name="Orphan guard", duration_minutes=90, timed=True,
            sprint_id=dup_sid, name_explicit=True,
        )
        raised = None
        try:
            await persist_sprint_and_link(
                room=room_doc, user=user, sprint_id=dup_sid,
                duration_minutes=90, timed=True,
            )
        except HTTPException as e:
            raised = e
        return room_doc["id"], raised

    try:
        asyncio.set_event_loop(loop)
        sr.db = mclient[os.environ.get("DB_NAME", "ultradia")]
        room_id, raised = loop.run_until_complete(_run())
    finally:
        sr.db = orig_db
        mclient.close()
        loop.close()
        asyncio.set_event_loop(None)

    # Helper must RAISE (endpoint errors instead of returning a joinable room).
    assert raised is not None, "expected persist_sprint_and_link to raise on sprint insert failure"
    assert raised.status_code in (500, 503), f"unexpected status: {raised.status_code}"

    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room is not None
    # No active, joinable orphan survives — the room was rolled back.
    assert room.get("status") == "cancelled", f"orphan room left in state {room.get('status')!r}"
    # No dangling room->sprint link.
    assert room.get("sprint_id") is None, f"dangling room->sprint link persisted: {room.get('sprint_id')!r}"
    # The pre-existing sprint is the ONLY one with that id (no second insert).
    assert db.sprints.count_documents({"sprint_id": dup_sid}) == 1

    # cleanup
    db.sprints.delete_one({"sprint_id": dup_sid})
    db.scheduled_rooms.delete_one({"id": room_id})


# ---------------------------------------------------------------------------
# one-active-sprint invariant: a new create supersedes any prior pending|live
# sprint (and ends its still-active room). Newest start wins.
# ---------------------------------------------------------------------------
def test_new_sprint_supersedes_prior_and_ends_its_room(hdr, db, sprint_user):
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})

    r1 = _create_sprint(hdr, task_name="Supersede S1", start_now=True)
    sid1 = r1.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid1}/room", headers=hdr)
    assert rr.status_code == 200, rr.text
    room_id = rr.json()["room"]["id"]
    assert db.scheduled_rooms.find_one({"id": room_id})["status"] == "active"

    r2 = _create_sprint(hdr, task_name="Supersede S2", start_now=True)
    assert r2.status_code == 200, r2.text
    sid2 = r2.json()["sprint"]["sprint_id"]
    assert sid2 != sid1

    # S1 ended, room_id nulled; S2 is the only live one.
    s1 = db.sprints.find_one({"sprint_id": sid1})
    assert s1["status"] == "ended"
    assert s1["room_id"] is None
    assert db.sprints.find_one({"sprint_id": sid2})["status"] == "live"

    # S1's room ended with sprint_id nulled.
    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room["status"] == "ended"
    assert room.get("sprint_id") is None

    # Exactly one pending|live sprint remains for this owner.
    assert db.sprints.count_documents(
        {"owner_user_id": sprint_user["user_id"], "status": {"$in": ["pending", "live"]}}
    ) == 1

    # GET /active is deterministic: returns S2.
    a = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a.status_code == 200, a.text
    assert a.json()["sprint"]["sprint_id"] == sid2


# ---------------------------------------------------------------------------
# idempotency: same client_key => same sprint, one doc, second is existing:true
# ---------------------------------------------------------------------------
def test_client_key_idempotency(hdr, db, sprint_user):
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})
    # The idempotency guard relies on the sparse compound unique index; create
    # it here so the test is self-sufficient regardless of harness startup.
    db.sprints.create_index(
        [("owner_user_id", 1), ("client_key", 1)],
        unique=True,
        partialFilterExpression={"client_key": {"$exists": True}},
    )

    key = f"ck_{uuid.uuid4().hex[:12]}"
    r1 = _create_sprint(hdr, task_name="Idem one", start_now=True, client_key=key)
    assert r1.status_code == 200, r1.text
    sid = r1.json()["sprint"]["sprint_id"]

    r2 = _create_sprint(hdr, task_name="Idem two", start_now=True, client_key=key)
    assert r2.status_code == 200, r2.text
    body2 = r2.json()
    assert body2["sprint"]["sprint_id"] == sid, "same client_key must return the same sprint"
    assert body2.get("existing") is True

    # Exactly one doc carries that client_key for this owner.
    assert db.sprints.count_documents(
        {"owner_user_id": sprint_user["user_id"], "client_key": key}
    ) == 1


# ---------------------------------------------------------------------------
# reload-recovery: stale live sprints seeded directly are superseded on create
# ---------------------------------------------------------------------------
def test_reload_recovery_supersedes_stale_live_sprints(hdr, db, sprint_user):
    uid = sprint_user["user_id"]
    db.sprints.delete_many({"owner_user_id": uid})

    stale_ids = []
    for i in range(2):
        sid = f"spr_stale_{uuid.uuid4().hex[:8]}"
        stale_ids.append(sid)
        db.sprints.insert_one({
            "sprint_id": sid,
            "task_name": f"Stale {i}",
            "focus_duration_min": 75,
            "break_duration_min": 15,
            "scheduled_start_at": None,
            "started_at": "2026-01-01T00:00:00+00:00",
            "ended_at": None,
            "status": "live",
            "work_type": "generative",
            "room_id": None,
            "owner_user_id": uid,
            "created_at": "2026-01-01T00:00:00+00:00",
            "updated_at": "2026-01-01T00:00:00+00:00",
        })

    r = _create_sprint(hdr, task_name="Fresh after reload", start_now=True)
    assert r.status_code == 200, r.text
    new_sid = r.json()["sprint"]["sprint_id"]

    for sid in stale_ids:
        assert db.sprints.find_one({"sprint_id": sid})["status"] == "ended"

    assert db.sprints.count_documents(
        {"owner_user_id": uid, "status": {"$in": ["pending", "live"]}}
    ) == 1
    a = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a.status_code == 200, a.text
    assert a.json()["sprint"]["sprint_id"] == new_sid


# ---------------------------------------------------------------------------
# instant-room path also enforces the one-active invariant
# ---------------------------------------------------------------------------
def test_instant_room_supersedes_prior_live_sprint(hdr, db, sprint_user):
    uid = sprint_user["user_id"]
    db.sprints.delete_many({"owner_user_id": uid})

    r = _create_sprint(hdr, task_name="Prior live sprint", start_now=True)
    assert r.status_code == 200, r.text
    prior_sid = r.json()["sprint"]["sprint_id"]

    ir = requests.post(
        f"{BASE_URL}/api/scheduled-rooms/instant",
        json={"duration_minutes": 90, "timed": True}, headers=hdr,
    )
    assert ir.status_code == 200, ir.text
    instant_sid = ir.json()["sprint_id"]
    assert instant_sid != prior_sid

    # Prior sprint superseded (ended); only the instant room's sprint is live.
    assert db.sprints.find_one({"sprint_id": prior_sid})["status"] == "ended"
    assert db.sprints.find_one({"sprint_id": instant_sid})["status"] == "live"
    assert db.sprints.count_documents(
        {"owner_user_id": uid, "status": {"$in": ["pending", "live"]}}
    ) == 1


# ---------------------------------------------------------------------------
# cancelling a linked room detaches it — the sprint survives solo
# ---------------------------------------------------------------------------
def test_cancel_linked_room_detaches_sprint(hdr, db, sprint_user):
    r = _create_sprint(hdr, task_name="Cancel test", start_now=True)
    sid = r.json()["sprint"]["sprint_id"]
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    room_id = rr.json()["room"]["id"]

    c = requests.delete(f"{BASE_URL}/api/scheduled-rooms/{room_id}", headers=hdr)
    assert c.status_code == 200, c.text

    # Room dead, sprint alive with the link cleared on BOTH sides.
    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room["status"] == "cancelled"
    assert room.get("sprint_id") is None
    s = db.sprints.find_one({"sprint_id": sid})
    assert s["status"] == "live"
    assert s["room_id"] is None

    # Active-sprint retrieval stays consistent: sprint returned, no dead room.
    a = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a.status_code == 200, a.text
    body = a.json()
    assert body["sprint"]["sprint_id"] == sid
    assert body["room"] is None


# ---------------------------------------------------------------------------
# Focus-tab contract: work_type "solo" is a first-class sprint kind
# ---------------------------------------------------------------------------
def test_focus_solo_work_type_persists_sprint(hdr, db, sprint_user):
    """The Focus tab posts work_type='solo' (see useFocusState.openUnifiedSprint);
    the API must accept it and persist a live sprint the client can later
    attach a room to or end."""
    r = _create_sprint(hdr, task_name="Focus solo sprint", start_now=True, work_type="solo")
    assert r.status_code == 200, r.text
    sid = r.json()["sprint"]["sprint_id"]
    doc = db.sprints.find_one({"sprint_id": sid})
    assert doc is not None
    assert doc["work_type"] == "solo"
    assert doc["status"] == "live"

    # And the full Focus lifecycle works: attach a room, then end.
    rr = requests.post(f"{BASE_URL}/api/sprints/{sid}/room", headers=hdr)
    assert rr.status_code == 200, rr.text
    room_id = rr.json()["room"]["id"]
    e = requests.post(f"{BASE_URL}/api/sprints/{sid}/end", headers=hdr)
    assert e.status_code == 200, e.text
    s = db.sprints.find_one({"sprint_id": sid})
    assert s["status"] == "ended" and s.get("room_id") is None
    assert db.scheduled_rooms.find_one({"id": room_id}).get("sprint_id") is None


# ---------------------------------------------------------------------------
# a freshly created timed instant room reads as LIVE on the public join page
# ---------------------------------------------------------------------------
def test_public_detail_shows_instant_room_live_now(hdr, db, sprint_user):
    """RoomJoinPage relies on public-detail `instant`/`live_now` to render the
    'Live now — join any time' state. A default timed instant room must expose
    instant=True and live_now=True immediately after creation."""
    r = requests.post(f"{BASE_URL}/api/scheduled-rooms/instant", headers=hdr, json={})
    assert r.status_code == 200, r.text
    body = r.json()
    room_id = body["room_id"]
    token = body["share_token"]

    pub = requests.get(f"{BASE_URL}/api/scheduled-rooms/public/{room_id}", params={"t": token})
    assert pub.status_code == 200, pub.text
    p = pub.json()
    assert p["instant"] is True
    assert p["live_now"] is True
    assert p["session_start_utc"]
    assert "owner_first_name" in p


# ---------------------------------------------------------------------------
# Schedule tab: POST /api/scheduled-rooms creates an OWNING pending sprint.
# "Sprint owns Room" must hold for scheduled/recurring rooms too — no active
# room may exist without an owning db.sprints record. A future booking's sprint
# is PENDING with a future scheduled_start_at and must NOT be treated as the
# current sprint (not superseded by today's Focus start, never returned by
# GET /active).
# ---------------------------------------------------------------------------
def _future_weekly_body(name="Weekly booked room"):
    """A weekly recurrence whose first occurrence is comfortably in the future
    (7 days out, same weekday) so scheduled_start_at is unambiguously future."""
    from datetime import datetime, timezone, timedelta

    future = datetime.now(timezone.utc) + timedelta(days=7)
    return {
        "name": name,
        "privacy": "shareable",
        "recurrence": {
            "kind": "weekly",
            "days_of_week": [future.weekday()],
            "start_local_time": "09:00",
            "timezone": "UTC",
            "duration_minutes": 90,
            "first_date": future.strftime("%Y-%m-%d"),
            "end_date": None,
        },
    }


def test_scheduled_room_creates_owning_pending_sprint(hdr, db, sprint_user):
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})

    r = requests.post(f"{BASE_URL}/api/scheduled-rooms", json=_future_weekly_body(), headers=hdr)
    assert r.status_code == 200, r.text
    body = r.json()
    sid = body["sprint_id"]
    room_id = body["scheduled_room"]["id"]
    assert sid.startswith("spr_")

    # Room carries sprint_id; sprint owns the room, is pending, future-scheduled.
    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room["sprint_id"] == sid
    sprint = db.sprints.find_one({"sprint_id": sid})
    assert sprint is not None
    assert sprint["status"] == "pending"
    assert sprint["room_id"] == room_id
    assert sprint["scheduled_start_at"], "owning sprint must carry a future scheduled_start_at"

    # Bidirectional link both ways.
    from datetime import datetime, timezone
    assert sprint["scheduled_start_at"] > datetime.now(timezone.utc).isoformat()


def test_focus_start_does_not_supersede_future_scheduled_sprint(hdr, db, sprint_user):
    """Booking next week must survive starting a Focus sprint today. The future
    pending sprint (and its room) must NOT be ended by supersede."""
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})

    r = requests.post(f"{BASE_URL}/api/scheduled-rooms", json=_future_weekly_body("Survives Focus"), headers=hdr)
    assert r.status_code == 200, r.text
    future_sid = r.json()["sprint_id"]
    future_room = r.json()["scheduled_room"]["id"]

    # Start a Focus sprint today (start_now => live). This runs supersede.
    f = _create_sprint(hdr, task_name="Today's focus", start_now=True)
    assert f.status_code == 200, f.text
    focus_sid = f.json()["sprint"]["sprint_id"]
    assert focus_sid != future_sid

    # The FUTURE booking is untouched: sprint still pending, room still active.
    fs = db.sprints.find_one({"sprint_id": future_sid})
    assert fs["status"] == "pending", "future booking must not be superseded"
    assert fs["room_id"] == future_room
    assert db.scheduled_rooms.find_one({"id": future_room})["status"] == "active"

    # Today's focus sprint is live.
    assert db.sprints.find_one({"sprint_id": focus_sid})["status"] == "live"


def test_active_never_returns_future_scheduled_sprint(hdr, db, sprint_user):
    """GET /api/sprints/active must never surface a future booking as the
    current sprint (the Focus client would otherwise adopt it)."""
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})

    r = requests.post(f"{BASE_URL}/api/scheduled-rooms", json=_future_weekly_body("Hidden from active"), headers=hdr)
    assert r.status_code == 200, r.text
    future_sid = r.json()["sprint_id"]

    # With only the future booking present, /active returns nothing.
    a = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a.status_code == 200, a.text
    assert a.json()["sprint"] is None, "future booking must not be the active sprint"

    # After starting a Focus sprint, /active returns THAT one, never the future.
    f = _create_sprint(hdr, task_name="Active focus", start_now=True)
    focus_sid = f.json()["sprint"]["sprint_id"]
    a2 = requests.get(f"{BASE_URL}/api/sprints/active", headers=hdr)
    assert a2.status_code == 200, a2.text
    assert a2.json()["sprint"]["sprint_id"] == focus_sid


def test_cancel_scheduled_room_ends_owning_pending_sprint(hdr, db, sprint_user):
    """Cancelling a scheduled room ends its owning PENDING sprint (a pending
    sprint whose room is gone must not linger orphaned) and clears links both
    sides."""
    db.sprints.delete_many({"owner_user_id": sprint_user["user_id"]})

    r = requests.post(f"{BASE_URL}/api/scheduled-rooms", json=_future_weekly_body("Cancel me"), headers=hdr)
    assert r.status_code == 200, r.text
    sid = r.json()["sprint_id"]
    room_id = r.json()["scheduled_room"]["id"]

    c = requests.delete(f"{BASE_URL}/api/scheduled-rooms/{room_id}", headers=hdr)
    assert c.status_code == 200, c.text

    room = db.scheduled_rooms.find_one({"id": room_id})
    assert room["status"] == "cancelled"
    assert room.get("sprint_id") is None
    s = db.sprints.find_one({"sprint_id": sid})
    assert s["status"] == "ended", "owning pending sprint must end, not linger"
    assert s["room_id"] is None
    assert s.get("ended_at")

"""Adding a Room to a running daily Sprint preserves its work and clock."""
from datetime import datetime, timedelta, timezone

from test_sprint_days import people, call, start
from test_circle_layer import make_room
from routes.scheduled_rooms import resolve_session_window


def admit(db, room_id, *users):
    window, _ = resolve_session_window(db.scheduled_rooms.find_one({"id": room_id}))
    db.scheduled_room_sessions.insert_one({
        "room_id": room_id, "session_start": window.isoformat(), "identities": list(users),
    })


def test_room_continues_existing_solo_sprint_once(people, db):
    users, _ = people
    uid = users["one"]
    session = start(uid).json()["session"]
    rid = make_room(db, uid)
    body = {"room_id": rid, "intention": session["intention"],
            "source_session_id": session["id"], "commitment_id": session["commitment_id"]}
    try:
        assert call("/api/sprint-days/attach", uid, "post", json=body).status_code == 403
        admit(db, rid, uid)
        response = call("/api/sprint-days/attach", uid, "post", json=body)
        assert response.status_code == 200, response.text
        moved = response.json()["session"]
        assert moved["id"] == session["id"]
        assert moved["ordinal"] == session["ordinal"]
        assert moved["commitment_id"] == session["commitment_id"]
        assert moved["focus_ends_at"] == session["focus_ends_at"]
        assert moved["started_at"] == session["started_at"]
        assert moved["mode"] == "room" and moved["room_id"] == rid
        assert call("/api/sprint-days/attach", uid, "post", json=body).json()["session"]["id"] == session["id"]
        assert db.sprint_day_sessions.count_documents({"user_id": uid}) == 1
        assert db.commitments.count_documents({"user_id": uid}) == 1
        clock = call("/api/sprint-days/room-clock", uid, "post", json={"room_id": rid}).json()["clock"]
        assert clock["focus_ends_at"] == session["focus_ends_at"]
        board = call(f"/api/sprint-days/{session['id']}/room", uid).json()
        assert board["participants"][0]["intention"] == session["intention"]
        # The original solo timer remains the sole writer of its focus-time log.
        db.sprint_day_sessions.update_one({"id": session["id"]}, {"$set": {
            "focus_ends_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()}})
        assert call(f"/api/sprint-days/{session['id']}/result", uid, "post", json={"result": "done"}).status_code == 200
        assert db.sprint_logs.count_documents({"user_id": uid}) == 0
    finally:
        db.personal_room_clocks.delete_many({"room_id": rid})
        db.scheduled_room_sessions.delete_many({"room_id": rid})
        db.scheduled_rooms.delete_one({"id": rid})


def test_room_handoff_cannot_take_another_members_or_a_paused_sprint(people, db):
    users, _ = people
    uid = users["one"]
    session = start(uid).json()["session"]
    rid = make_room(db, uid)
    try:
        admit(db, rid, uid, users["two"])
        body = {"room_id": rid, "intention": session["intention"], "source_session_id": session["id"]}
        assert call("/api/sprint-days/attach", users["two"], "post", json=body).status_code == 409
        db.sprint_day_sessions.update_one({"id": session["id"]}, {"$set": {"solo_paused": True}})
        assert call("/api/sprint-days/attach", uid, "post", json=body).status_code == 409
        original = db.sprint_day_sessions.find_one({"id": session["id"]})
        assert original["mode"] == "solo"
        assert original["focus_ends_at"] == session["focus_ends_at"]
    finally:
        db.personal_room_clocks.delete_many({"room_id": rid})
        db.scheduled_room_sessions.delete_many({"room_id": rid})
        db.scheduled_rooms.delete_one({"id": rid})

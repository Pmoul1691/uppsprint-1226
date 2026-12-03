"""Real local API checks for independent, persistent Room countdowns."""
from datetime import datetime, timedelta, timezone
from test_sprint_days import people, call
from test_circle_layer import make_room


def test_personal_room_clock_is_authorized_independent_and_restored(people, db):
    users, _ = people
    one, two = users["one"], users["two"]
    rid = make_room(db, one)
    try:
        body = {"room_id": rid}
        assert call("/api/sprint-days/room-clock", one, "post", json=body).status_code == 403
        from routes.scheduled_rooms import resolve_session_window
        start, _ = resolve_session_window(db.scheduled_rooms.find_one({"id": rid}))
        db.scheduled_room_sessions.insert_one({
            "room_id": rid, "session_start": start.isoformat(), "identities": [one, two]})
        first = call("/api/sprint-days/room-clock", one, "post", json=body)
        assert first.status_code == 200, first.text
        clock = first.json()["clock"]
        assert datetime.fromisoformat(clock["focus_ends_at"]) - datetime.fromisoformat(clock["started_at"]) == timedelta(minutes=75)
        assert datetime.fromisoformat(clock["ends_at"]) - datetime.fromisoformat(clock["focus_ends_at"]) == timedelta(minutes=15)
        # Simulate five minutes elapsed for one member, while another joins now.
        earlier = {field: (datetime.fromisoformat(clock[field]) - timedelta(minutes=5)).isoformat()
                   for field in ("started_at", "focus_ends_at", "ends_at")}
        db.personal_room_clocks.update_one({"user_id": one, "room_id": rid}, {"$set": earlier})
        second = call("/api/sprint-days/room-clock", two, "post", json=body).json()["clock"]
        restored = call("/api/sprint-days/room-clock", one, "post", json=body).json()["clock"]
        assert restored["focus_ends_at"] == earlier["focus_ends_at"]
        assert datetime.fromisoformat(second["focus_ends_at"]) > datetime.fromisoformat(restored["focus_ends_at"]) + timedelta(minutes=4)
        assert db.personal_room_clocks.count_documents({"user_id": one, "room_id": rid}) == 1
        assert call("/api/sprint-days/room-clock", users["outside"], "post", json=body).status_code == 403
        assert call("/api/sprint-days/room-clock", None, "post", json=body).status_code == 401
        # Recovery also survives another browser restoring the Room.
        focus_past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        db.personal_room_clocks.update_one({"user_id": one, "room_id": rid}, {"$set": {"focus_ends_at": focus_past}})
        assert call("/api/sprint-days/room-clock", one, "post", json=body).json()["clock"]["focus_ends_at"] == focus_past
        # Rituals and the closing guard use this member's clock, not the room clock.
        attached = call("/api/sprint-days/attach", one, "post", json={"room_id": rid, "intention": "Finish the proposal"})
        assert attached.status_code == 200, attached.text
        session = attached.json()["session"]
        assert session["focus_ends_at"] == focus_past
        outcome = call(f"/api/sprint-days/{session['id']}/result", one, "post", json={"result": "done"})
        assert outcome.status_code == 200, outcome.text
        # A private invitation being removed also revokes clock access.
        db.scheduled_rooms.update_one({"id": rid}, {"$set": {"invitees": [{"email": one + "@example.com"}]}})
        assert call("/api/sprint-days/room-clock", two, "post", json=body).status_code == 403
    finally:
        db.personal_room_clocks.delete_many({"room_id": rid})
        db.scheduled_rooms.delete_one({"id": rid})
        db.scheduled_room_sessions.delete_many({"room_id": rid})

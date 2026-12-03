"""Local-only HTTP checks for the Sprint backbone and organization boundary."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

pytestmark = pytest.mark.usefixtures("local_test_server")
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")


def call(path, uid=None, method="get", **kwargs):
    headers = {}
    if uid:
        token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                           os.environ["JWT_SECRET"], algorithm="HS256")
        headers["Authorization"] = f"Bearer {token}"
    return getattr(requests, method)(BASE + path, headers=headers, timeout=25, **kwargs)


@pytest.fixture
def people(db):
    prefix = "TEST_sprint_days_" + uuid.uuid4().hex[:10]
    users = {name: prefix + name for name in ("one", "two", "outside", "admin")}
    db.users.insert_many([{"user_id": uid, "email": uid + "@example.com", "name": name,
                          "timezone": "America/Chicago", "is_admin": name == "admin",
                          "subscription_status": "active", "subscription_tier": "pro"}
                         for name, uid in users.items()])
    org = prefix + "_org"
    db.partner_organizations.insert_one({"organization_id": org, "name": "Test group", "status": "active"})
    db.partner_memberships.insert_many([{"organization_id": org, "user_id": users[name],
                                        "role": "admin" if name == "one" else "member", "status": "active"}
                                       for name in ("one", "two")])
    yield users, org
    ids = list(users.values())
    db.sprint_day_sessions.delete_many({"user_id": {"$in": ids}})
    db.sprint_logs.delete_many({"user_id": {"$in": ids}})
    db.sprint_day_slots.delete_many({"_id": {"$in": [
        __import__("services.sprint_days", fromlist=["key"]).key(uid,
          datetime.now(__import__("zoneinfo").ZoneInfo("America/Chicago")).date().isoformat(), ordinal)
        for uid in ids for ordinal in range(1, 7)]}})
    db.daily_sprint_choices.delete_many({"user_id": {"$in": ids}})
    db.commitments.delete_many({"user_id": {"$in": ids}})
    db.partner_memberships.delete_many({"organization_id": org})
    db.partner_organizations.delete_one({"organization_id": org})
    db.community_sprint_schedules.delete_one({"_id": org})
    db.scheduled_rooms.delete_many({"community_scope": org})
    db.users.delete_many({"user_id": {"$in": ids}})


def start(uid, **overrides):
    body = {"count": 2, "intention": "Finish the client proposal", "mode": "solo",
            "operation_id": str(uuid.uuid4())}
    body.update(overrides)
    return call("/api/sprint-days/start", uid, "post", json=body)


def test_daily_plan_and_idempotent_start(people, db):
    users, _ = people
    uid = users["one"]
    assert call("/api/sprint-days/today").status_code == 401
    day = call("/api/sprint-days/today", uid).json()
    assert day["chosen"] is False and day["completed_count"] == 0
    assert call("/api/sprint-days/plan", uid, "put", json={"count": 4}).json()["count"] == 4
    operation = str(uuid.uuid4())
    first = start(uid, count=4, operation_id=operation)
    assert first.status_code == 200, first.text
    session = first.json()["session"]
    assert session["ordinal"] == 1 and session["result"] is None
    assert (datetime.fromisoformat(session["focus_ends_at"]) -
            datetime.fromisoformat(session["started_at"])).total_seconds() == 4500
    assert (datetime.fromisoformat(session["ends_at"]) -
            datetime.fromisoformat(session["focus_ends_at"])).total_seconds() == 900
    retry = start(uid, count=4, operation_id=operation)
    assert retry.json()["session"]["id"] == session["id"]
    assert db.commitments.count_documents({"user_id": uid}) == 1
    assert start(uid, count=4).status_code == 409
    reload = call("/api/sprint-days/today", uid).json()
    assert reload["chosen"] and reload["count"] == 4
    assert reload["sessions"][0]["commitment_id"] == session["commitment_id"]


def test_closing_ritual_is_private_timed_and_idempotent(people, db):
    users, _ = people
    uid = users["one"]
    session = start(uid).json()["session"]
    sid = session["id"]
    endpoint = f"/api/sprint-days/{sid}/result"
    assert call(endpoint, users["outside"], "post", json={"result": "done"}).status_code == 404
    assert call(endpoint, uid, "post", json={"result": "done"}).status_code == 409
    db.sprint_day_sessions.update_one({"id": sid}, {"$set": {
        "focus_ends_at": (datetime.now(timezone.utc) - timedelta(seconds=2)).isoformat(),
        "focus_completed_at": datetime.now(timezone.utc).isoformat()}})
    for _ in range(2):
        result = call(endpoint, uid, "post", json={"result": "done"})
        assert result.status_code == 200, result.text
    assert db.commitments.find_one({"id": session["commitment_id"]})["completed"] is True
    assert call(endpoint, uid, "post", json={"result": "not_done"}).status_code == 409
    state = call("/api/sprint-days/today", uid).json()
    assert state["completed_count"] == 1
    assert start(uid).json()["session"]["ordinal"] == 2


def test_not_done_leaves_commitment_open(people, db):
    users, _ = people
    uid = users["one"]
    cid = "TEST_existing_" + uuid.uuid4().hex
    db.commitments.insert_one({"id": cid, "user_id": uid, "title": "Existing action", "completed": False})
    session = start(uid, commitment_id=cid).json()["session"]
    assert db.commitments.count_documents({"user_id": uid}) == 1
    db.sprint_day_sessions.update_one({"id": session["id"]}, {"$set": {
        "focus_ends_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat(),
        "focus_completed_at": datetime.now(timezone.utc).isoformat()}})
    response = call(f"/api/sprint-days/{session['id']}/result", uid, "post", json={"result": "not_done"})
    assert response.status_code == 200
    assert db.commitments.find_one({"id": cid})["completed"] is False
    assert start(users["two"], commitment_id=cid).status_code == 404
    assert start(uid, intention="   ").status_code == 422


def test_organization_schedule_cannot_be_read_or_joined_by_outsiders(people, db):
    users, org = people
    assert call(f"/api/sprint-days/today?scope={org}", users["outside"]).status_code == 403
    state = call(f"/api/sprint-days/today?scope={org}", users["one"])
    assert state.status_code == 200, state.text
    room = state.json()["next_room"]
    assert room["scope"] == org
    assert call("/api/sprint-days/schedule?scope=" + org, users["one"]).json()["is_admin"]
    assert call("/api/sprint-days/schedule", users["two"], "put", json={
        "scope": org, "times": ["08:00", "10:00"]}).status_code == 403
    assert call("/api/sprint-days/schedule", users["one"], "put", json={
        "scope": org, "times": ["08:00", "10:00"]}).status_code == 200
    room = call(f"/api/sprint-days/today?scope={org}", users["one"]).json()["next_room"]
    for endpoint in (f"/api/scheduled-rooms/public/{room['id']}",):
        assert call(endpoint).status_code == 401
        assert call(endpoint, users["outside"]).status_code == 403
        assert call(endpoint, users["one"]).status_code == 200
    assert call("/api/scheduled-rooms/join", users["outside"], "post",
                json={"scheduled_room_id": room["id"]}).status_code == 403
    assert call("/api/scheduled-rooms/join", None, "post",
                json={"scheduled_room_id": room["id"], "guest_name": "Guest",
                      "guest_email": "guest@example.com"}).status_code == 401


def test_public_schedule_admin_and_time_validation(people):
    users, _ = people
    assert call("/api/sprint-days/schedule", users["one"], "put",
                json={"times": ["08:00"]}).status_code == 403
    config = call("/api/sprint-days/schedule", users["one"]).json()
    assert config["timezone"] == "America/Chicago"
    assert config["times"] == ["08:00", "09:30", "11:00", "13:00", "14:30"]
    assert call("/api/sprint-days/schedule", users["admin"], "put",
                json={"times": ["25:00"]}).status_code == 422
    assert call("/api/sprint-days/schedule", users["admin"], "put",
                json={"times": ["08:00", "08:30"]}).status_code == 422


def test_community_opening_and_closing_are_shared_only_in_same_room(people, db):
    users, org = people
    one = start(users["one"], mode="community", scope=org)
    two = start(users["two"], mode="community", scope=org, intention="Finish the listing")
    assert one.status_code == two.status_code == 200
    a, b = one.json()["session"], two.json()["session"]
    assert a["room_id"] == b["room_id"] and a["occurrence_start"] == b["occurrence_start"]
    db.scheduled_room_sessions.insert_one({
        "room_id": a["room_id"], "session_start": a["occurrence_start"],
        "identities": [users["one"], users["two"]]})
    room = call(f"/api/sprint-days/{a['id']}/room", users["one"]).json()
    assert {p["intention"] for p in room["participants"]} == {
        "Finish the client proposal", "Finish the listing"}
    assert call(f"/api/sprint-days/{a['id']}/room", users["two"]).status_code == 404
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    joined = (datetime.fromisoformat(past) - timedelta(minutes=75)).isoformat()
    db.sprint_day_sessions.update_one({"id": a["id"]},
        {"$set": {"focus_ends_at": past, "joined_at": joined}})
    for _ in range(2):
        assert call(f"/api/sprint-days/{a['id']}/result", users["one"], "post",
                    json={"result": "done"}).status_code == 200
    peer_room = call(f"/api/sprint-days/{b['id']}/room", users["two"]).json()
    assert next(p for p in peer_room["participants"] if p["session_id"] == a["id"])["result"] == "done"
    assert db.sprint_logs.count_documents({"user_id": users["one"]}) == 1
    assert db.sprint_logs.find_one({"user_id": users["one"]})["duration_minutes"] == 75
    db.sprint_day_sessions.update_one({"id": b["id"]}, {"$set": {"focus_ends_at": past}})
    assert call(f"/api/sprint-days/{b['id']}/result", users["two"], "post",
                json={"result": "not_done"}).status_code == 200
    assert db.sprint_logs.count_documents({"user_id": users["two"]}) == 0
    db.scheduled_room_sessions.delete_many({"room_id": a["room_id"]})


def test_inactive_oneday_members_cannot_use_cohort_schedule(people, db):
    users, _ = people
    uid = users["one"]
    db.users.update_one({"user_id": uid}, {"$set": {"oneday_cohort_member": True}})
    assert call("/api/sprint-days/today?scope=oneday", uid).status_code == 200
    db.oneday_memberships.insert_one({"user_id": uid, "status": "inactive", "role": "student"})
    try:
        assert call("/api/sprint-days/today?scope=oneday", uid).status_code == 403
    finally:
        db.oneday_memberships.delete_one({"user_id": uid})


def test_weekday_and_dst_windows():
    from services.sprint_days import DEFAULT_TIMES, next_window
    # Friday after the final start rolls to Monday, across the fall DST change.
    friday = datetime(2026, 10, 30, 22, 0, tzinfo=timezone.utc)
    assert next_window(DEFAULT_TIMES, friday) == datetime(2026, 11, 2, 14, 0, tzinfo=timezone.utc)
    summer = datetime(2026, 7, 6, 11, 0, tzinfo=timezone.utc)
    assert next_window(DEFAULT_TIMES, summer) == datetime(2026, 7, 6, 13, 0, tzinfo=timezone.utc)


def test_new_start_closes_only_sprints_nothing_is_running(people, db):
    users, _ = people
    uid = users["one"]
    call("/api/sprint-days/plan", uid, "put", json={"count": 4})
    first = start(uid, count=4).json()["session"]
    # A timer still reporting from another tab keeps its Sprint open.
    live = start(uid, count=4)
    assert live.status_code == 409 and "still running" in live.json()["detail"]
    assert db.sprint_day_sessions.find_one({"id": first["id"]})["result"] is None
    # Focus finished but the closing card went unanswered: the next start saves it as skipped.
    db.commitments.update_one({"id": first["commitment_id"]}, {"$set": {"completed": True}})
    db.sprint_day_sessions.update_one({"id": first["id"]}, {"$set": {
        "focus_completed_at": datetime.now(timezone.utc).isoformat()}})
    second = start(uid, count=4, intention="Call three leads")
    assert second.status_code == 200, second.text
    closed = db.sprint_day_sessions.find_one({"id": first["id"]})
    assert closed["result"] == "skipped" and closed["auto_resolved"] is True
    # A timer nobody has reported for a while (lost tab or other device) closes as skipped.
    sid = second.json()["session"]["id"]
    old = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    db.sprint_day_sessions.update_one({"id": sid}, {"$set": {"created_at": old}})
    third = start(uid, count=4, intention="Write the listing")
    assert third.status_code == 200, third.text
    assert third.json()["session"]["ordinal"] == 3
    assert db.sprint_day_sessions.find_one({"id": sid})["result"] == "skipped"
    assert db.commitments.find_one({"id": second.json()["session"]["commitment_id"]})["completed"] is False

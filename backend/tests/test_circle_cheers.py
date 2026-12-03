"""Local-only HTTP coverage for Circle "Done" posts, cheers and the weekly recap."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from test_sprint_days import people, call, start  # noqa: F401 (people is a fixture)
from test_circle_layer import finish

pytestmark = pytest.mark.usefixtures("local_test_server")


def provision(users):
    """Both organization members land in the same (small) organization Circle."""
    one = call("/api/circle-layer/me", users["one"])
    assert one.status_code == 200, one.text
    two = call("/api/circle-layer/me", users["two"]).json()
    assert two["circle"]["circle_id"] == one.json()["circle"]["circle_id"]
    return one.json()["circle"]["circle_id"]


def notice(db, sid, uid):
    return db.circle_notifications.find_one({"_id": f"done:{sid}:{uid}"})


def week_start():
    today = datetime.now(timezone.utc).date()
    monday = today - timedelta(days=today.weekday())
    return datetime(monday.year, monday.month, monday.day, tzinfo=timezone.utc)


def insert_session(db, uid, result="done", started_at=None, ordinal=1):
    sid = "TEST_circle_week_" + uuid.uuid4().hex
    db.sprint_day_sessions.insert_one({
        "_id": sid, "id": sid, "user_id": uid, "mode": "solo", "ordinal": ordinal,
        "intention": "Private seeded intention", "result": result, "status": "finished",
        "commitment_id": "TEST_commitment_" + sid,
        "started_at": (started_at or datetime.now(timezone.utc)).isoformat()})
    return sid


def test_done_post_uses_first_name_and_respects_intention_opt_in(people, db):
    users, _ = people
    db.users.update_one({"user_id": users["one"]}, {"$set": {"name": "Maya Lopez"}})
    provision(users)
    first = start(users["one"], intention="Send the investor update").json()["session"]
    finish(users["one"], first)
    note = notice(db, first["id"], users["two"])
    assert note and note["text"] == "Maya finished sprint 1"  # no opt-in: no text
    assert note["kind"] == "done" and note["read"] is False
    # Never posted to the member herself or to someone outside the Circle.
    assert notice(db, first["id"], users["one"]) is None
    assert notice(db, first["id"], users["outside"]) is None
    # Re-recording the same result is idempotent.
    again = call(f"/api/sprint-days/{first['id']}/result", users["one"], "post", json={"result": "done"})
    assert again.status_code == 200
    assert db.circle_notifications.count_documents({"_id": {"$regex": f"^done:{first['id']}:"}}) == 1
    board = call("/api/circle-layer/me", users["two"]).json()
    assert "Maya finished sprint 1" in [n["text"] for n in board["notifications"]]

    assert call("/api/circle-layer/preferences", users["one"], "post",
                json={"share_intentions": True}).status_code == 200
    second = start(users["one"], intention="Send the investor update").json()["session"]
    finish(users["one"], second)
    assert notice(db, second["id"], users["two"])["text"] == \
        "Maya finished sprint 2: Send the investor update"


def test_not_done_is_never_posted(people, db):
    users, _ = people
    provision(users)
    session = start(users["one"]).json()["session"]
    finish(users["one"], session, result="not_done")
    # The "started sprint" notice is expected; no "finished" notice may exist.
    assert db.circle_notifications.count_documents(
        {"session_id": session["id"], "kind": "done"}) == 0


def test_done_post_and_cheer_respect_shared_commitment_visibility(people, db):
    users, org = people
    db.partner_organizations.update_one({"organization_id": org}, {"$set": {"group_space_enabled": True}})
    provision(users)
    session = start(users["one"]).json()["session"]
    finish(users["one"], session)
    # Group-space Circles only share a session once its Commitment is shared this week.
    assert notice(db, session["id"], users["two"]) is None
    denied = call("/api/circle-layer/cheer", users["two"], "post", json={"session_id": session["id"]})
    assert denied.status_code == 403
    assert db.circle_cheers.count_documents({"session_id": session["id"]}) == 0


def test_cheer_permissions_idempotence_and_board_counts(people, db):
    users, _ = people
    db.users.update_one({"user_id": users["two"]}, {"$set": {"name": "Sam Rivera"}})
    provision(users)
    session = start(users["one"]).json()["session"]
    endpoint = "/api/circle-layer/cheer"
    body = {"session_id": session["id"]}
    # Only finished (Done) Sprints can be cheered.
    assert call(endpoint, users["two"], "post", json=body).status_code == 409
    finish(users["one"], session)
    assert call(endpoint, None, "post", json=body).status_code == 401
    assert call(endpoint, users["outside"], "post", json=body).status_code == 403
    assert call(endpoint, users["one"], "post", json=body).status_code == 400
    assert call(endpoint, users["two"], "post",
                json={"session_id": "missing_" + uuid.uuid4().hex}).status_code == 404
    for _ in range(2):
        cheered = call(endpoint, users["two"], "post", json=body)
        assert cheered.status_code == 200, cheered.text
        assert cheered.json() == {"session_id": session["id"], "cheered_by_me": True, "cheers": 1}
    assert db.circle_cheers.count_documents({"session_id": session["id"]}) == 1
    assert db.circle_cheers.find_one({"_id": f"{session['id']}:{users['two']}"})
    notes = list(db.circle_notifications.find({"recipient_id": users["one"], "kind": "cheer"}))
    assert [n["text"] for n in notes] == ["Sam cheered your sprint"]

    def entry(viewer):
        board = call("/api/circle-layer/me", viewer).json()
        member = next(m for m in board["members"] if m["user_id"] == users["one"])
        return next(i for i in member["intentions"] if i["session_id"] == session["id"]), board

    seen, _ = entry(users["two"])
    assert seen["cheers"] == 1 and seen["cheered_by_me"] is True
    own, board = entry(users["one"])
    assert own["cheers"] == 1 and own["cheered_by_me"] is False
    assert "Sam cheered your sprint" in [n["text"] for n in board["notifications"]]


def test_board_week_recap_and_slot(people, db):
    users, org = people
    cid = provision(users)
    monday = week_start()
    seeded = [
        insert_session(db, users["one"], started_at=monday + timedelta(seconds=1)),
        insert_session(db, users["one"], ordinal=2),
        insert_session(db, users["two"]),
        insert_session(db, users["two"], result="not_done", ordinal=2),
        insert_session(db, users["one"], started_at=monday - timedelta(hours=1)),  # last week
        insert_session(db, users["outside"]),  # not on the roster
    ]
    try:
        board = call("/api/circle-layer/me", users["two"]).json()
        assert board["circle"]["week"] == {"sprints_done": 3, "members_active": 2}
        assert board["circle"]["slot"] is None
        db.circles.update_one({"circle_id": cid}, {"$set": {"slot": "09:00"}})
        assert call("/api/circle-layer/me", users["two"]).json()["circle"]["slot"] == "09:00"
        db.circles.update_one({"circle_id": cid}, {"$set": {"slot": "ritual_" + uuid.uuid4().hex}})
        assert call("/api/circle-layer/me", users["two"]).json()["circle"]["slot"] is None
        # Group-space privacy: unshared sessions of others are not counted for the viewer.
        db.partner_organizations.update_one({"organization_id": org}, {"$set": {"group_space_enabled": True}})
        board = call("/api/circle-layer/me", users["two"]).json()
        assert board["circle"]["week"] == {"sprints_done": 1, "members_active": 1}
    finally:
        db.sprint_day_sessions.delete_many({"id": {"$in": seeded}})


@pytest.fixture(autouse=True)
def cleanup_circle_cheers(people, db):
    users, org = people
    yield
    ids = list(users.values())
    circles = list(db.circles.find({"$or": [{"organization_id": org}, {"owner_id": {"$in": ids}}]}))
    cids = [c["circle_id"] for c in circles]
    db.circle_memberships.delete_many({"circle_id": {"$in": cids}})
    db.circles.delete_many({"circle_id": {"$in": cids}})
    db.circle_exposures.delete_many({"user_id": {"$in": ids}})
    db.circle_notifications.delete_many({"recipient_id": {"$in": ids}})
    db.circle_cheers.delete_many({"$or": [{"cheerer_id": {"$in": ids}}, {"owner_id": {"$in": ids}}]})

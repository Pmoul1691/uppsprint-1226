"""Local-only HTTP coverage for the Stage 2 authorization and persistence boundary."""
from datetime import datetime, timedelta, timezone
import uuid
import pytest
from test_sprint_days import people, call, start


def finish(uid, session, result="done"):
    sync = call(f"/api/sprint-days/{session['id']}/solo-state", uid, "post",
                json={"phase": "recovery", "remaining_seconds": 0, "paused": False})
    assert sync.status_code == 200, sync.text
    response = call(f"/api/sprint-days/{session['id']}/result", uid, "post", json={"result": result})
    assert response.status_code == 200, response.text
    return response.json()["session"]


def test_small_organization_reuses_one_circle_and_preserves_private_work(people, db):
    users, org = people
    db.partner_organizations.update_one({"organization_id": org}, {"$set": {"group_space_enabled": True}})
    board = call("/api/circle-layer/me", users["one"])
    assert board.status_code == 200, board.text
    cid = board.json()["circle"]["circle_id"]
    assert board.json()["circle"]["name"] == "Test group"
    other = call("/api/circle-layer/me", users["two"]).json()
    assert other["circle"]["circle_id"] == cid
    session = start(users["one"]).json()["session"]
    finish(users["one"], session)
    other = call("/api/circle-layer/me", users["two"]).json()
    own = next(m for m in other["members"] if m["user_id"] == users["one"])
    assert own["intentions"] == []  # opt-in sharing, even with a new Circle
    orgdoc = db.partner_organizations.find_one({"organization_id": org})
    from zoneinfo import ZoneInfo
    day = datetime.now(ZoneInfo(orgdoc.get("timezone") or "America/Chicago")).date()
    week = (day - timedelta(days=day.weekday())).isoformat()
    db.group_space_commitments.insert_one({
        "space_id": org, "user_id": users["one"], "commitment_id": session["commitment_id"], "week_start": week})
    other = call("/api/circle-layer/me", users["two"]).json()
    own = next(m for m in other["members"] if m["user_id"] == users["one"])
    assert own["intentions"][0]["result"] == "done"
    assert call(f"/api/circles/{cid}/live-status", users["two"]).status_code == 410
    db.group_space_commitments.delete_many({"space_id": org})


def test_solo_deadline_does_not_unlock_result_while_paused(people, db):
    users, _ = people
    session = start(users["outside"]).json()["session"]
    db.sprint_day_sessions.update_one({"id": session["id"]},
        {"$set": {"focus_ends_at": "2020-01-01T00:00:00+00:00"}})
    assert call(f"/api/sprint-days/{session['id']}/result", users["outside"], "post",
                json={"result": "done"}).status_code == 409
    assert call(f"/api/sprint-days/{session['id']}/solo-state", users["outside"], "post",
                json={"phase": "focus", "remaining_seconds": 3400, "paused": True}).status_code == 200
    active = call("/api/sprint-days/active", users["outside"]).json()["session"]
    assert active["solo_paused"] is True
    assert active["solo_remaining_seconds"] == 3400
    finish(users["outside"], session)


def test_first_done_match_partner_invite_boundaries_and_notice_dedupe(people, db):
    users, org = people
    uid = users["outside"]
    assert call("/api/circle-layer/match", uid, "post", json={"kind": "partner"}).status_code == 409
    first = start(uid).json()["session"]
    finish(uid, first)
    matched = call("/api/circle-layer/match", uid, "post", json={"kind": "partner"})
    assert matched.status_code == 200, matched.text
    circle = matched.json()["circle"]
    assert circle["kind"] == "partner"
    assert db.circle_memberships.find_one({"circle_id": circle["circle_id"], "user_id": uid})["is_anchor"]
    # An organization invite cannot be used by someone outside that organization.
    orgboard = call("/api/circle-layer/me", users["one"]).json()
    denied = call("/api/circle-layer/join", uid, "post",
                  json={"code": orgboard["circle"]["invite_code"]})
    assert denied.status_code == 403
    assert call("/api/circle-layer/preferences", uid, "post",
                json={"recap_enabled": False}).json() == {"recap_enabled": False}
    assert call("/api/circle-layer/me", uid).json()["recap_enabled"] is False
    assert call("/api/circle-layer/admin/metrics", uid).status_code == 403
    metrics = call("/api/circle-layer/admin/metrics", users["admin"])
    assert metrics.status_code == 200, metrics.text
    assert "room_sprints_per_active_member" in metrics.json()


def make_room(db, uid):
    from zoneinfo import ZoneInfo
    clock = datetime.now(ZoneInfo("UTC")) - timedelta(minutes=1)
    room_id = "ritual_" + uuid.uuid4().hex
    db.scheduled_rooms.insert_one({
        "id": room_id, "name": "Private review", "owner_user_id": uid,
        "active": True, "privacy": "private", "timed": True, "invitees": [],
        "session_start_utc": clock.isoformat(),
        "recurrence": {"frequency": "daily", "days_of_week": list(range(7)),
            "start_time": clock.strftime("%H:%M"), "timezone": "UTC",
            "duration_minutes": 90, "first_date": clock.date().isoformat(),
            "end_date": (clock + timedelta(days=1)).date().isoformat()}})
    return room_id


def test_private_room_ritual_requires_join_proof_restores_without_browser_storage(people, db):
    users, _ = people
    uid = users["one"]
    rid = make_room(db, uid)
    payload = {"room_id": rid, "intention": "Finish the private meeting plan"}
    try:
        assert call("/api/sprint-days/attach", uid, "post", json=payload).status_code == 403
        # This is the same server attendance row written by successful token minting.
        room = db.scheduled_rooms.find_one({"id": rid})
        from routes.scheduled_rooms import resolve_session_window
        beginning, end = resolve_session_window(room)
        db.scheduled_room_sessions.insert_one({
            "room_id": rid, "session_start": beginning.isoformat(), "identities": [uid]})
        attached = call("/api/sprint-days/attach", uid, "post", json=payload)
        assert attached.status_code == 200, attached.text
        sid = attached.json()["session"]["id"]
        restored = call("/api/sprint-days/active?room_id=" + rid, uid)
        assert restored.json()["session"]["id"] == sid
        assert call("/api/sprint-days/attach", uid, "post", json=payload).json()["session"]["id"] == sid
        assert call("/api/sprint-days/active?room_id=" + rid, users["two"]).json()["session"] is None
        assert call(f"/api/sprint-days/{sid}/room", users["two"]).status_code == 404
        assert call(f"/api/sprint-days/{sid}/room", uid).status_code == 200
        db.scheduled_room_sessions.update_one({"room_id": rid},
            {"$addToSet": {"identities": users["two"]}})
        invited = call("/api/sprint-days/attach", users["two"], "post",
            json={"room_id": rid, "intention": "Finish the invited review"})
        assert invited.status_code == 200, invited.text
        invited_id = invited.json()["session"]["id"]
        assert len(call(f"/api/sprint-days/{invited_id}/room", users["two"]).json()["participants"]) == 2
        # Two real authenticated API clients share intentions and closing
        # results. Advancing the persisted deadline simulates elapsed focus.
        db.sprint_day_sessions.update_many({"room_id": rid}, {"$set": {
            "focus_ends_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()}})
        for member, identifier, outcome in [(uid, sid, "done"), (users["two"], invited_id, "not_done")]:
            response = call(f"/api/sprint-days/{identifier}/result", member, "post", json={"result": outcome})
            assert response.status_code == 200, response.text
            assert call("/api/sprint-days/active?room_id=" + rid, member).json()["session"]["result"] == outcome
        for member, identifier in [(uid, sid), (users["two"], invited_id)]:
            board = call(f"/api/sprint-days/{identifier}/room", member).json()["participants"]
            assert {row["result"] for row in board} == {"done", "not_done"}
            assert {row["intention"] for row in board} == {payload["intention"], "Finish the invited review"}
        db.scheduled_rooms.update_one({"id": rid}, {"$set": {
            "invitees": [{"email": users["one"] + "@example.com"}]}})
        assert call(f"/api/sprint-days/{invited_id}/room", users["two"]).status_code == 403
    finally:
        db.scheduled_rooms.delete_one({"id": rid})
        db.scheduled_room_sessions.delete_many({"room_id": rid})


def test_ten_member_organization_gets_two_private_circles(people, db):
    users, org = people
    extra = [f"{org}_extra_{n}" for n in range(8)]
    db.users.insert_many([{"user_id": uid, "name": "Extra member", "timezone": "America/Chicago"}
                          for uid in extra])
    db.partner_memberships.insert_many([{"organization_id": org, "user_id": uid, "status": "active"}
                                       for uid in extra])
    try:
        response = call("/api/circle-layer/me", users["one"])
        assert response.status_code == 200, response.text
        circles = list(db.circles.find({"organization_id": org, "status": "active"}))
        assert len(circles) == 2
        assert sorted(db.circle_memberships.count_documents({
            "circle_id": c["circle_id"], "status": "active"}) for c in circles) == [5, 5]
        cid = response.json()["circle"]["circle_id"]
        assert all(m["user_id"] in db.circle_memberships.distinct("user_id", {
            "circle_id": cid, "status": "active"}) for m in response.json()["members"])
    finally:
        db.users.delete_many({"user_id": {"$in": extra}})
        db.partner_memberships.delete_many({"user_id": {"$in": extra}})


def test_guest_capability_can_only_post_to_its_room_and_does_not_create_member_work(people, db):
    import hashlib
    import requests
    from test_sprint_days import BASE
    users, _ = people
    rid = make_room(db, users["one"])
    token = "test-guest-" + uuid.uuid4().hex
    identity = "guest_" + uuid.uuid4().hex
    digest = hashlib.sha256(token.encode()).hexdigest()
    db.room_ritual_capabilities.insert_one({
        "_id": digest, "room_id": rid, "user_id": identity, "name": "Guest",
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=2)})
    headers = {"Authorization": "Bearer " + token}
    try:
        response = requests.post(BASE + "/api/sprint-days/attach", headers=headers,
            json={"room_id": rid, "intention": "Finish the guest worksheet"}, timeout=20)
        assert response.status_code == 200, response.text
        session = response.json()["session"]
        assert session["commitment_id"] is None
        assert requests.get(BASE + "/api/sprint-days/active?room_id=" + rid,
                            headers=headers, timeout=20).json()["session"]["id"] == session["id"]
        denied = requests.post(BASE + "/api/sprint-days/attach", headers=headers,
            json={"room_id": "another-room", "intention": "Not allowed"}, timeout=20)
        assert denied.status_code == 403
        assert db.commitments.count_documents({"user_id": identity}) == 0
        db.sprint_day_sessions.update_one({"id": session["id"]}, {"$set": {
            "focus_ends_at": "2020-01-01T00:00:00+00:00"}})
        result = requests.post(BASE + f"/api/sprint-days/{session['id']}/result",
            headers=headers, json={"result": "done"}, timeout=20)
        assert result.status_code == 200, result.text
    finally:
        db.sprint_day_sessions.delete_many({"user_id": identity})
        db.room_ritual_capabilities.delete_one({"_id": digest})
        db.scheduled_rooms.delete_one({"id": rid})


def test_day_seven_metric_uses_exposure_at_the_time_not_current_membership(people, db):
    users, _ = people
    signup = datetime.now(timezone.utc) - timedelta(days=9)
    for uid in (users["outside"], users["two"]):
        db.users.update_one({"user_id": uid}, {"$set": {"created_at": signup.isoformat()}})
    db.circle_exposures.insert_one({"_id": users["outside"], "user_id": users["outside"],
        "first_joined_at": (signup + timedelta(days=1)).isoformat()})
    sid = uuid.uuid4().hex
    db.sprint_day_sessions.insert_one({"_id": sid, "id": sid, "user_id": users["outside"],
        "mode": "solo", "started_at": (signup + timedelta(days=7, hours=2)).isoformat()})
    metrics = call("/api/circle-layer/admin/metrics", users["admin"]).json()
    assert metrics["day7"]["circle"] == {"eligible": 1, "returned": 1, "rate": 100.0}
    assert metrics["day7"]["solo"] == {"eligible": 1, "returned": 0, "rate": 0.0}


@pytest.mark.asyncio
async def test_matching_notice_is_idempotent_and_recap_retries_without_spam(people, db, monkeypatch):
    from motor.motor_asyncio import AsyncIOMotorClient
    from services import circle_layer as layer, circle_lifecycle as lifecycle
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    monkeypatch.setattr(layer, "db", client[db.name])
    monkeypatch.setattr(lifecycle, "db", client[db.name])
    users, _ = people
    a, b = users["outside"], users["admin"]
    # Use two public members, not members of an unrelated organization.
    first = start(a).json()["session"]
    finish(a, first)
    second = start(b).json()["session"]
    finish(b, second)
    ca = call("/api/circle-layer/match", a, "post", json={"kind": "circle"}).json()["circle"]
    cb = call("/api/circle-layer/match", b, "post", json={"kind": "circle"}).json()["circle"]
    assert ca["circle_id"] == cb["circle_id"]
    session = start(a, intention="Finish another proposal").json()["session"]
    await layer.post_start(session)
    await layer.post_start(session)
    assert db.circle_notifications.count_documents({"recipient_id": b, "session_id": session["id"]}) == 1
    # D3: intention text is opt-in. Presence/session stays visible; text does not.
    member_a = next(m for m in call("/api/circle-layer/me", b).json()["members"] if m["user_id"] == a)
    assert member_a["intentions"] and all(i["intention"] is None for i in member_a["intentions"])
    assert call("/api/circle-layer/preferences", a, "post",
                json={"share_intentions": True}).json() == {"share_intentions": True}
    assert call("/api/circle-layer/me", a).json()["share_intentions"] is True
    from zoneinfo import ZoneInfo
    evening = datetime.now(ZoneInfo("America/Chicago")).replace(hour=18, minute=5)
    monkeypatch.setattr(layer, "now", lambda: evening.astimezone(timezone.utc))
    deliveries = []

    async def failing(*args):
        return {"status": "error"}

    async def success(user, text, html, key):
        deliveries.append((text, html, key))
        return {"status": "sent"}

    try:
        user = db.users.find_one({"user_id": b})
        assert await lifecycle.recap(user, failing) is False
        assert await lifecycle.recap(user, success) is True
        assert await lifecycle.recap(user, success) is False
        assert len(deliveries) == 1
        assert "Finish another proposal" in deliveries[0][0]
        assert "Unsubscribe" in deliveries[0][1]
    finally:
        client.close()


@pytest.mark.asyncio
async def test_inactive_removal_and_small_circle_merge_are_tenant_safe(people, db, monkeypatch):
    from motor.motor_asyncio import AsyncIOMotorClient
    from services import circle_layer as layer, circle_lifecycle as lifecycle
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    monkeypatch.setattr(layer, "db", client[db.name])
    monkeypatch.setattr(lifecycle, "db", client[db.name])
    users, org = people
    old = (datetime.now(timezone.utc) - timedelta(days=9)).isoformat()
    a = await layer.new_circle("circle_test_" + uuid.uuid4().hex, "First Circle", users["outside"])
    b = await layer.new_circle("circle_test_" + uuid.uuid4().hex, "Second Circle", users["admin"])
    await layer.enroll(a["circle_id"], users["outside"], anchor=True)
    await layer.enroll(b["circle_id"], users["admin"], anchor=True)
    # A different tenant can never be used as the merge target.
    scoped = await layer.new_circle("circle_test_" + uuid.uuid4().hex, "Private Circle", users["one"], org)
    await layer.enroll(scoped["circle_id"], users["one"])
    await layer.enroll(scoped["circle_id"], users["two"])
    db.circle_memberships.update_one({"circle_id": scoped["circle_id"], "user_id": users["two"]},
                                     {"$set": {"joined_at": old}})
    try:
        await lifecycle.maintain()
        assert db.circle_memberships.find_one({
            "circle_id": scoped["circle_id"], "user_id": users["two"]})["status"] == "inactive"
        assert db.circle_notifications.find_one({"recipient_id": users["two"], "kind": "membership"})
        assert db.circle_memberships.count_documents({
            "circle_id": scoped["circle_id"], "status": "active"}) == 1
        public_ids = {a["circle_id"], b["circle_id"]}
        active = list(db.circle_memberships.find({"circle_id": {"$in": list(public_ids)}, "status": "active"}))
        assert len({m["circle_id"] for m in active}) == 1
    finally:
        client.close()


@pytest.fixture(autouse=True)
def cleanup_stage2(people, db):
    users, org = people
    yield
    ids = list(users.values())
    circles = list(db.circles.find({"$or": [{"organization_id": org}, {"owner_id": {"$in": ids}}]}))
    cids = [c["circle_id"] for c in circles]
    db.circle_memberships.delete_many({"circle_id": {"$in": cids}})
    db.circles.delete_many({"circle_id": {"$in": cids}})
    db.circle_exposures.delete_many({"user_id": {"$in": ids}})
    db.circle_notifications.delete_many({"recipient_id": {"$in": ids}})
    db.circle_email_deliveries.delete_many({"_id": {"$regex": "circle-recap:stage1-"}})

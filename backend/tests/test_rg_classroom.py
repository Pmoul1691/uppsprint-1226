"""Classroom uses the existing real local HTTP pilot harness, never live data."""
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from test_coaching_week import pilot, call  # noqa: F401


def item(pilot, **changes):
    ids, _, _ = pilot
    payload = {
        "kind": "lesson", "title": "Existing pilot material", "material_kind": "presentation",
        "position": 2, "source_url": "https://example.com/original-presentation",
        "next_action": "Practice one follow-up", "assigned_member_ids": [ids["member"]],
        **changes,
    }
    key = uuid.uuid4().hex
    response = call(pilot, "coach", "PUT", f"/classroom/items/{key}", json=payload)
    assert response.status_code == 200, response.text
    return key, payload


def test_link_only_scope_and_arrangement(pilot, db):
    ids, org_id, _ = pilot
    key, payload = item(pilot)
    path = f"/classroom/items/{key}"
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 0
    member = call(pilot, "member", "GET", "/classroom").json()
    assert member["items"][0]["title"] == payload["title"]
    assert "source_url" not in member["items"][0]
    assert "assigned_member_ids" not in member["items"][0]
    assert call(pilot, "member", "POST", path + "/open").json()["url"] == payload["source_url"]
    assert call(pilot, "coach", "POST", path + "/open").json()["url"] == payload["source_url"]
    for role in ("other", "leader", "outsider"):
        assert call(pilot, role, "POST", path + "/open").status_code in (403, 404)
        assert call(pilot, role, "PUT", path, json=payload).status_code == 403
    assert call(pilot, "other", "GET", "/classroom").json()["items"] == []
    for bad in ("javascript:alert(1)", "http://example.com", "https://user:password@example.com"):
        assert call(pilot, "coach", "PUT", path, json={**payload, "source_url": bad}).status_code == 422
    assert call(pilot, "coach", "PUT", path, json={**payload, "assigned_member_ids": [ids["other"]]}).status_code == 403
    assert call(pilot, "coach", "PUT", path, json={**payload, "position": 1}).status_code == 200
    assert call(pilot, "coach", "GET", "/classroom").json()["items"][0]["position"] == 1
    assert call(pilot, "member", "POST", path + "/complete", json={"completed": True}).status_code == 200
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 0
    leader = call(pilot, "leader", "GET", "/classroom").json()
    assert leader["items"] == [] and leader["members"] == []
    participation = next(p for p in leader["participation"] if p["user_id"] == ids["member"])
    assert participation == {"user_id": ids["member"], "name": "Member", "assigned": 1, "completed": 1, "joined": 0}
    assert call(pilot, "coach", "PUT", path, json={**payload, "status": "archived"}).status_code == 200
    assert call(pilot, "member", "GET", "/classroom").json()["items"] == []
    assert call(pilot, "member", "POST", path + "/open").status_code == 404


def test_acceptance_is_explicit_frozen_and_retry_safe(pilot, db):
    ids, _, _ = pilot
    key, _ = item(pilot)
    path = f"/classroom/items/{key}/accept"
    choice = {"title": "My edited action", "due": "2026-11-01"}
    for role in ("coach", "leader", "other"):
        assert call(pilot, role, "POST", path, json=choice).status_code == 404
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: call(pilot, "member", "POST", path, json=choice), range(4)))
    assert all(r.status_code == 200 for r in results), [r.text for r in results]
    assert len({r.json()["commitment_id"] for r in results}) == 1
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 1
    assert call(pilot, "member", "POST", path, json={**choice, "title": "Changed"}).status_code == 409
    progress = call(pilot, "member", "GET", "/classroom").json()["items"][0]["progress"]
    assert progress["status"] == "accepted" and progress["acceptance"] == choice
    leader = call(pilot, "leader", "GET", "/classroom").json()
    assert "My edited action" not in str(leader) and "commitment_id" not in str(leader)


def test_live_join_time_and_revocation(pilot, db):
    ids, org_id, _ = pilot
    current = datetime.now(timezone.utc)
    key, payload = item(pilot, kind="live", starts_at=(current - timedelta(minutes=1)).isoformat(),
                        ends_at=(current + timedelta(hours=1)).isoformat())
    path = f"/classroom/items/{key}"
    assert call(pilot, "member", "POST", path + "/open").status_code == 200
    assert call(pilot, "member", "POST", path + "/complete", json={"completed": True}).status_code == 422
    leader = call(pilot, "leader", "GET", "/classroom").json()
    assert next(p for p in leader["participation"] if p["user_id"] == ids["member"])["joined"] == 1
    future = {**payload, "starts_at": (current + timedelta(days=1)).isoformat(),
              "ends_at": (current + timedelta(days=1, hours=1)).isoformat()}
    assert call(pilot, "coach", "PUT", path, json=future).status_code == 200
    assert call(pilot, "member", "POST", path + "/open").status_code == 409
    assert call(pilot, "coach", "PUT", path, json={**payload, "starts_at": "2026-11-01T10:00:00"}).status_code == 422
    db.partner_assignments.update_one({"organization_id": org_id}, {"$set": {"status": "inactive"}})
    assert call(pilot, "member", "POST", path + "/open").status_code == 404
    assert call(pilot, "member", "GET", "/classroom").json()["items"] == []
    db.partner_memberships.update_one({"organization_id": org_id, "user_id": ids["member"]},
                                     {"$set": {"status": "inactive"}})
    assert call(pilot, "member", "GET", "/classroom").status_code == 403


def test_disabled_pilot_fails_closed(pilot, db):
    key, _ = item(pilot)
    db.coaching_week_settings.update_one({"_id": "rg-weekly-coaching-pilot"}, {"$set": {"enabled": False}})
    for role in ("member", "coach", "leader", "platform"):
        assert call(pilot, role, "GET", "/classroom").status_code == 404
        assert call(pilot, role, "POST", f"/classroom/items/{key}/open").status_code == 404


def test_saved_acceptance_survives_interruption_and_action_edit(pilot, db):
    ids, org_id, _ = pilot
    key, payload = item(pilot)
    from routes.coaching_week import stable_id
    ikey = stable_id("rgi_", org_id, key)
    pkey = stable_id("rgp_", ikey, ids["member"])
    choice = {"title": "My saved choice", "due": None}
    db.rg_classroom_progress.insert_one({
        "_id": pkey, "item_key": ikey, "user_id": ids["member"], "organization_id": org_id,
        "status": "accepting", "acceptance": choice,
    })
    # A coach removing the suggestion must not erase the member's saved choice.
    assert call(pilot, "coach", "PUT", f"/classroom/items/{key}",
                json={**payload, "next_action": ""}).status_code == 200
    response = call(pilot, "member", "POST", f"/classroom/items/{key}/accept", json=choice)
    assert response.status_code == 200, response.text
    # Recover even if the final status write were interrupted after insertion.
    db.rg_classroom_progress.update_one({"_id": pkey}, {"$set": {"status": "accepting"},
                                                       "$unset": {"commitment_id": ""}})
    retried = call(pilot, "member", "POST", f"/classroom/items/{key}/accept", json=choice)
    assert retried.json() == response.json()
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 1


def test_other_coach_cannot_edit_and_archiving_survives_revocation(pilot, db):
    ids, org_id, _ = pilot
    key, payload = item(pilot)
    path = f"/classroom/items/{key}"
    db.partner_memberships.update_one({"organization_id": org_id, "user_id": ids["other"]},
                                     {"$set": {"role": "mentor"}})
    db.partner_assignments.insert_one({
        "organization_id": org_id, "mentor_id": ids["other"], "member_id": ids["member"],
        "status": "active",
    })
    assert call(pilot, "other", "PUT", path, json=payload).status_code == 403
    assert call(pilot, "other", "POST", path + "/open").status_code == 404
    db.partner_memberships.update_one({"organization_id": org_id, "user_id": ids["member"]},
                                     {"$set": {"status": "inactive"}})
    archived = call(pilot, "coach", "PUT", path, json={**payload, "status": "archived"})
    assert archived.status_code == 200, archived.text
    assert call(pilot, "coach", "PUT", path, json=payload).status_code == 403

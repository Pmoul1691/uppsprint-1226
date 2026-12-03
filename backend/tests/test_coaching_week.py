"""Real local HTTP/database coverage for the RG weekly coaching pilot."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

pytestmark = pytest.mark.usefixtures("local_test_server")
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")


def headers(user_id):
    token = jwt.encode(
        {"user_id": user_id, "email": f"{user_id}@example.com",
         "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        os.environ["JWT_SECRET"], algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def pilot(db):
    prefix = "TEST_cw_" + uuid.uuid4().hex[:10]
    ids = {role: f"{prefix}_{role}" for role in ("platform", "coach", "leader", "member", "other", "outsider")}
    org_id = prefix + "_org"
    other_org = prefix + "_other_org"
    original = db.coaching_week_settings.find_one({"_id": "rg-weekly-coaching-pilot"})
    db.users.insert_many([
        {"user_id": uid, "name": role.title(), "email": f"{uid}@example.com",
         "is_admin": role == "platform", "subscription_status": "active", "subscription_tier": "pro"}
        for role, uid in ids.items()
    ])
    db.partner_organizations.insert_many([
        {"organization_id": org_id, "name": "The RG Group", "slug": prefix.lower(), "status": "active"},
        {"organization_id": other_org, "name": "Other organization", "status": "active"},
    ])
    db.partner_memberships.insert_many([
        {"organization_id": org_id, "user_id": ids[key], "status": "active",
         "role": {"coach": "mentor", "leader": "admin"}.get(key, "member")}
        for key in ("coach", "leader", "member", "other")
    ])
    db.partner_memberships.insert_one({
        "organization_id": other_org, "user_id": ids["outsider"], "status": "active", "role": "admin",
    })
    db.partner_assignments.insert_one({
        "organization_id": org_id, "mentor_id": ids["coach"], "member_id": ids["member"], "status": "active",
    })
    db.coaching_week_settings.replace_one(
        {"_id": "rg-weekly-coaching-pilot"},
        {"_id": "rg-weekly-coaching-pilot", "organization_id": org_id, "enabled": True}, upsert=True,
    )
    yield ids, org_id, other_org
    db.coaching_week_settings.delete_one({"_id": "rg-weekly-coaching-pilot"})
    if original:
        db.coaching_week_settings.insert_one(original)
    user_ids = list(ids.values())
    for collection in ("users", "commitments", "sprint_logs", "commitment_daily_usage", "coaching_objectives"):
        db[collection].delete_many({"user_id": {"$in": user_ids}})
    db.partner_memberships.delete_many({"organization_id": {"$in": [org_id, other_org]}})
    db.partner_organizations.delete_many({"organization_id": {"$in": [org_id, other_org]}})
    db.partner_assignments.delete_many({"organization_id": org_id})
    db.coaching_weeks.delete_many({"organization_id": org_id})
    db.rg_classroom_items.delete_many({"organization_id": org_id})
    db.rg_classroom_progress.delete_many({"organization_id": org_id})
    db.coaching_summary_drafts.delete_many({"user_id": {"$in": user_ids}})


def call(pilot, role, method, path, **kwargs):
    ids, _, _ = pilot
    return requests.request(method, BASE + "/api/coaching-week" + path, headers=headers(ids[role]), timeout=20, **kwargs)


def create_week(pilot, **updates):
    ids, _, _ = pilot
    payload = {
        "request_id": uuid.uuid4().hex, "session_date": "2026-10-27", "next_session_date": "2026-11-03",
        "objective_title": "Build a consistent follow-up practice", "shared_priority": "Client follow-through",
        "report_text": "PRIVATE leadership and coaching discussion. Do not expose this to brokerage reports.",
        "proposals": [{"title": "Call five prospects", "due": "2026-10-30"}],
        **updates,
    }
    response = call(pilot, "coach", "POST", f"/members/{ids['member']}/weeks", json=payload)
    assert response.status_code == 200, response.text
    return response.json(), payload


def test_context_and_pilot_scope(pilot):
    ids, org_id, other_org = pilot
    assert not call(pilot, "outsider", "GET", "/context").json()["enabled"]
    assert call(pilot, "member", "GET", "/context").json()["role"] == "member"
    coach = call(pilot, "coach", "GET", "/context").json()
    assert [p["user_id"] for p in coach["members"]] == [ids["member"]]
    assert call(pilot, "outsider", "GET", f"/members/{ids['member']}").status_code == 403
    assert call(pilot, "coach", "GET", f"/members/{ids['other']}").status_code == 403
    assert call(pilot, "member", "GET", "/admin/setup").status_code == 403
    rejected = call(pilot, "platform", "PUT", "/admin/setup", json={"organization_id": other_org, "enabled": True})
    assert rejected.status_code == 422
    assert call(pilot, "leader", "PUT", "/admin/setup", json={"organization_id": org_id, "enabled": False}).status_code == 403
    assert call(pilot, "platform", "PUT", "/admin/setup", json={"organization_id": org_id, "enabled": False}).status_code == 200
    assert not call(pilot, "member", "GET", "/context").json()["enabled"]
    assert call(pilot, "member", "GET", f"/members/{ids['member']}").status_code == 404
    legacy = requests.get(
        BASE + f"/api/partner-organizations/{org_id}/members/{ids['member']}/progress",
        headers=headers(ids["leader"]), timeout=20,
    )
    assert legacy.status_code == 404  # disabling must not reopen account-wide leader access


def test_proposals_do_not_create_commitments_and_week_retry_is_immutable(pilot, db):
    ids, org_id, _ = pilot
    week, payload = create_week(pilot)
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 0
    again = call(pilot, "coach", "POST", f"/members/{ids['member']}/weeks", json=payload)
    assert again.json()["week_id"] == week["week_id"]
    assert db.coaching_weeks.count_documents({"organization_id": org_id}) == 1
    changed = {**payload, "report_text": "Different report"}
    assert call(pilot, "coach", "POST", f"/members/{ids['member']}/weeks", json=changed).status_code == 409
    assert call(pilot, "member", "POST", f"/members/{ids['member']}/weeks", json=payload).status_code == 403
    assert call(pilot, "leader", "POST", f"/members/{ids['member']}/weeks", json=payload).status_code == 403
    invalid = {**payload, "request_id": uuid.uuid4().hex, "proposals": [{"title": "  "}]}
    assert call(pilot, "coach", "POST", f"/members/{ids['member']}/weeks", json=invalid).status_code == 422
    assert call(pilot, "leader", "GET", f"/members/{ids['member']}").json()["weeks"] == []


def test_accept_adjust_sprint_progress_and_privacy(pilot, db):
    ids, org_id, _ = pilot
    week, _ = create_week(pilot)
    pid = week["proposals"][0]["proposal_id"]
    accepted = {"title": "Call three prospects and record next steps", "due": "2026-10-31"}
    for other in ("leader", "coach", "other"):
        assert call(pilot, other, "POST", f"/proposals/{pid}/accept", json=accepted).status_code == 403
    db.commitments.insert_one({
        "id": ids["member"] + "_private", "user_id": ids["member"],
        "title": "PRIVATE unrelated Commitment", "completed": True,
    })
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(
            lambda _: call(pilot, "member", "POST", f"/proposals/{pid}/accept", json=accepted), range(4),
        ))
    assert all(r.status_code == 200 for r in responses), [r.text for r in responses]
    cid = responses[0].json()["commitment_id"]
    assert len({r.json()["commitment_id"] for r in responses}) == 1
    assert db.commitments.count_documents({"user_id": ids["member"], "source": "coaching_week"}) == 1
    doc = db.commitments.find_one({"id": cid})
    assert doc["title"] == accepted["title"] and doc["coaching_organization_id"] == org_id
    assert doc["coaching_objective_id"]
    assert call(pilot, "member", "POST", f"/proposals/{pid}/accept", json={**accepted, "title": "Conflict"}).status_code == 409
    assert call(pilot, "coach", "POST", f"/proposals/{pid}/withdraw").status_code == 409
    # Real existing Commitment endpoint: this is the same completion path used by the app.
    complete = requests.put(BASE + f"/api/commitments/{cid}", headers=headers(ids["member"]),
                            json={"completed": True}, timeout=20)
    assert complete.status_code == 200, complete.text
    assert call(pilot, "member", "POST", f"/proposals/{pid}/help", json={"needs_help": True}).status_code == 200
    leader = call(pilot, "leader", "GET", f"/members/{ids['member']}").json()
    serialized = str(leader)
    assert "PRIVATE" not in serialized
    assert leader["account_progress"] is None and leader["weeks"][0]["report_text"] is None
    assert leader["weeks"][0]["proposals"][0]["title"] == accepted["title"]
    assert leader["commitments"][0]["completed"] is True
    summary = call(pilot, "leader", "GET", "/summary").json()
    assert summary["totals"] == {"accepted": 1, "completed": 1, "needs_help": 1}
    coach = call(pilot, "coach", "GET", f"/members/{ids['member']}").json()
    assert "PRIVATE" in coach["weeks"][0]["report_text"]
    assert any(c["title"] == "PRIVATE unrelated Commitment" for c in coach["account_progress"]["commitments"])
    legacy = requests.get(BASE + f"/api/partner-organizations/{org_id}/members/{ids['member']}/progress",
                          headers=headers(ids["leader"]), timeout=20)
    assert legacy.status_code == 200, legacy.text
    assert "PRIVATE" not in legacy.text
    own_commitments = requests.get(BASE + "/api/commitments", headers=headers(ids["member"]), timeout=20)
    assert own_commitments.status_code == 200
    assert any(c["id"] == cid for c in own_commitments.json())


def test_decline_withdraw_and_revocation(pilot, db):
    ids, org_id, _ = pilot
    week, _ = create_week(pilot, proposals=[{"title": "First action"}, {"title": "Second action"}])
    p1, p2 = [p["proposal_id"] for p in week["proposals"]]
    assert call(pilot, "member", "POST", f"/proposals/{p1}/decline").status_code == 200
    assert call(pilot, "coach", "POST", f"/proposals/{p2}/withdraw").status_code == 200
    for pid in (p1, p2):
        assert call(pilot, "member", "POST", f"/proposals/{pid}/accept", json={"title": "No longer available"}).status_code == 409
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 0
    db.partner_assignments.update_one({"organization_id": org_id}, {"$set": {"status": "inactive"}})
    assert call(pilot, "coach", "GET", f"/members/{ids['member']}").status_code == 403
    db.partner_memberships.update_one({"organization_id": org_id, "user_id": ids["member"]}, {"$set": {"status": "inactive"}})
    assert call(pilot, "member", "GET", f"/members/{ids['member']}").status_code == 403


def test_extract_report_and_guard_legacy_direct_assignment(pilot, db):
    ids, _, _ = pilot
    extracted = call(pilot, "coach", "POST", "/extract-report",
                     files={"report": ("progress.txt", b"Reviewed report with agreed actions.", "text/plain")})
    assert extracted.status_code == 200, extracted.text
    assert "agreed actions" in extracted.json()["report_text"]
    assert call(pilot, "leader", "POST", "/extract-report",
                files={"report": ("progress.txt", b"Private", "text/plain")}).status_code == 403
    draft_id = "TEST_cw_" + uuid.uuid4().hex
    db.coaching_summary_drafts.insert_one({"draft_id": draft_id, "user_id": ids["member"], "content": {}})
    response = requests.post(
        BASE + f"/api/admin/coaching-clients/drafts/{draft_id}/approve",
        headers=headers(ids["platform"]), json={"selected_action_numbers": [1]}, timeout=20,
    )
    assert response.status_code == 409 and "member must accept" in response.text


def test_acceptance_resumes_after_frozen_claim(pilot, db):
    ids, _, _ = pilot
    week, _ = create_week(pilot)
    pid = week["proposals"][0]["proposal_id"]
    snapshot = {"title": "Already confirmed action", "due": None}
    db.coaching_weeks.update_one(
        {"_id": week["week_id"]},
        {"$set": {"proposals.0.status": "accepting", "proposals.0.acceptance": snapshot}},
    )
    response = call(pilot, "member", "POST", f"/proposals/{pid}/accept", json=snapshot)
    assert response.status_code == 200, response.text
    assert db.commitments.count_documents({"user_id": ids["member"]}) == 1


def test_other_assigned_mentor_sees_execution_not_another_coachs_private_report(pilot, db):
    ids, org_id, _ = pilot
    create_week(pilot)
    db.partner_memberships.update_one(
        {"organization_id": org_id, "user_id": ids["other"]}, {"$set": {"role": "mentor"}},
    )
    db.partner_assignments.insert_one({
        "organization_id": org_id, "mentor_id": ids["other"],
        "member_id": ids["member"], "status": "active",
    })
    view = call(pilot, "other", "GET", f"/members/{ids['member']}")
    assert view.status_code == 200, view.text
    assert view.json()["account_progress"] is not None
    assert view.json()["weeks"][0]["report_text"] is None


def test_acceptance_recovers_commitment_insert_before_final_status_write(pilot, db):
    from routes.coaching_week import stable_id
    ids, org_id, _ = pilot
    week, _ = create_week(pilot)
    pid = week["proposals"][0]["proposal_id"]
    snapshot = {"title": "Confirmed before interruption", "due": "2026-10-30"}
    cid = stable_id("cwc_", pid, ids["member"])
    db.coaching_weeks.update_one(
        {"_id": week["week_id"]},
        {"$set": {"proposals.0.status": "accepting", "proposals.0.acceptance": snapshot}},
    )
    db.commitments.insert_one({
        "_id": f"commitment:{ids['member']}:{cid}", "id": cid, "user_id": ids["member"],
        "title": snapshot["title"], "due": snapshot["due"], "completed": False,
        "coaching_organization_id": org_id, "source": "coaching_week", "created_at": datetime.now(timezone.utc).isoformat(),
    })
    own = call(pilot, "member", "GET", f"/members/{ids['member']}").json()
    assert own["weeks"][0]["proposals"][0]["acceptance"] == snapshot
    response = call(pilot, "member", "POST", f"/proposals/{pid}/accept", json=snapshot)
    assert response.status_code == 200, response.text
    assert db.commitments.count_documents({"id": cid}) == 1
    assert db.coaching_weeks.find_one({"_id": week["week_id"]})["proposals"][0]["status"] == "accepted"

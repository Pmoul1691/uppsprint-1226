"""Pilot mentor scheduling through the isolated local HTTP/Mongo harness."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest

from test_coaching_week import pilot, call

pytestmark = pytest.mark.usefixtures("local_test_server")
BOOKING = "https://calendly.com/pilot-mentor/one-on-one"
MEETING = "https://meet.google.com/pilot-office"


@pytest.fixture(autouse=True)
def cleanup_schedule(pilot, db):
    yield
    for name in ("mentor_settings", "mentor_office_hours", "mentor_participation",
                 "mentor_appointments", "mentor_sync_checks", "mentor_sync_locks"):
        db[name].delete_many({"organization_id": pilot[1]})


def set_link(pilot):
    response = call(pilot, "coach", "PUT", "/mentors/settings", json={"calendly_url": BOOKING})
    assert response.status_code == 200, response.text


def create_session(pilot):
    start = datetime.now(timezone.utc) + timedelta(hours=1)
    response = call(pilot, "coach", "POST", "/mentors/office-hours", json={
        "starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=1)).isoformat(),
        "join_url": MEETING,
    })
    assert response.status_code == 200, response.text
    return response.json()["session_id"]


def test_settings_and_assigned_schedule(pilot):
    set_link(pilot)
    sid = create_session(pilot)
    own = call(pilot, "coach", "GET", "/mentors/schedule").json()
    assert own["can_manage"] and own["own_settings"]["calendly_url"] == BOOKING
    assert own["own_sessions"][0]["session_id"] == sid
    member = call(pilot, "member", "GET", "/mentors/schedule").json()
    assert member["mentors"][0]["booking_available"]
    assert member["office_hours"][0]["session_id"] == sid
    assert BOOKING not in str(member) and MEETING not in str(member)
    assert pilot[0]["other"] not in str(member)
    assert not call(pilot, "other", "GET", "/mentors/schedule").json()["mentors"]
    assert call(pilot, "outsider", "GET", "/mentors/schedule").status_code == 403
    assert call(pilot, "member", "PUT", "/mentors/settings", json={"calendly_url": BOOKING}).status_code == 403
    assert call(pilot, "leader", "PUT", "/mentors/settings", json={"calendly_url": BOOKING}).status_code == 403


def test_url_and_time_validation(pilot):
    for url in ("javascript:alert(1)", "https://calendly.com.evil.com/host/event",
                "https://calendly.com/host", "https://calendly.com/host/event?email=private",
                "https://user:password@calendly.com/host/event"):
        assert call(pilot, "coach", "PUT", "/mentors/settings", json={"calendly_url": url}).status_code == 422
    start = datetime.now(timezone.utc) + timedelta(hours=1)
    body = {"starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=1)).isoformat(), "join_url": MEETING}
    for patch in ({"starts_at": start.replace(tzinfo=None).isoformat()},
                  {"ends_at": (start - timedelta(minutes=1)).isoformat()},
                  {"join_url": "javascript:alert(1)"},
                  {"ends_at": (start + timedelta(hours=9)).isoformat()}):
        response = call(pilot, "coach", "POST", "/mentors/office-hours", json={**body, **patch})
        assert response.status_code == 422, response.text


def test_booking_requests_are_idempotent_and_not_confirmations(pilot, db):
    mentor = pilot[0]["coach"]
    assert call(pilot, "member", "POST", f"/mentors/{mentor}/booking").status_code == 409
    set_link(pilot)
    with ThreadPoolExecutor(max_workers=4) as pool:
        replies = list(pool.map(lambda _: call(pilot, "member", "POST", f"/mentors/{mentor}/booking"), range(8)))
    assert all(r.status_code == 200 and r.json() == {"url": BOOKING} for r in replies)
    assert db.mentor_participation.count_documents({"organization_id": pilot[1], "kind": "booking_request"}) == 1
    assert call(pilot, "other", "POST", f"/mentors/{mentor}/booking").status_code == 403
    assert call(pilot, "leader", "POST", f"/mentors/{mentor}/booking").status_code == 403
    assert call(pilot, "coach", "PUT", "/mentors/settings", json={"calendly_url": ""}).status_code == 200
    assert call(pilot, "member", "POST", f"/mentors/{mentor}/booking").status_code == 409


def test_office_hour_join_time_cancellation_and_privacy(pilot, db):
    sid = create_session(pilot)
    path = f"/mentors/office-hours/{sid}/join"
    assert call(pilot, "member", "POST", path).status_code == 409
    assert call(pilot, "other", "POST", path).status_code == 403
    current = datetime.now(timezone.utc)
    db.mentor_office_hours.update_one({"_id": sid}, {"$set": {
        "starts_at": (current - timedelta(minutes=1)).isoformat(),
        "ends_at": (current + timedelta(minutes=20)).isoformat(),
    }})
    for _ in range(2):
        assert call(pilot, "member", "POST", path).json() == {"url": MEETING}
    assert db.mentor_participation.count_documents({"organization_id": pilot[1], "kind": "office_hour_join"}) == 1
    assert call(pilot, "member", "GET", "/mentors/schedule").json()["office_hours"][0]["joined"]
    assert call(pilot, "member", "DELETE", f"/mentors/office-hours/{sid}").status_code == 403
    assert call(pilot, "coach", "DELETE", f"/mentors/office-hours/{sid}").status_code == 200
    assert call(pilot, "member", "POST", path).status_code == 404
    assert call(pilot, "member", "GET", "/mentors/schedule").json()["office_hours"] == []


@pytest.mark.parametrize("revoke", ["assignment", "mentor", "member", "pilot", "cohort", "roster"])
def test_revoked_access_blocks_every_member_entry(pilot, db, revoke):
    set_link(pilot)
    sid = create_session(pilot)
    uid, org_id, _ = pilot
    if revoke in ("cohort", "roster"):
        db.partner_assignments.update_one({"organization_id": org_id}, {"$set": {"cohort_id": "cohort"}})
        db.partner_cohorts.insert_one({"organization_id": org_id, "cohort_id": "cohort", "status": "active"})
        db.partner_rosters.insert_many([
            {"organization_id": org_id, "cohort_id": "cohort", "status": "active",
             "user_id": uid[role], "role": actual}
            for role, actual in (("coach", "mentor"), ("member", "member"))
        ])
        assert call(pilot, "member", "GET", "/mentors/schedule").json()["mentors"]
    if revoke == "assignment":
        db.partner_assignments.update_many({"organization_id": org_id}, {"$set": {"status": "inactive"}})
    elif revoke in ("mentor", "member"):
        db.partner_memberships.update_one({"organization_id": org_id, "user_id": uid["coach" if revoke == "mentor" else "member"]},
                                          {"$set": {"status": "inactive"}})
    elif revoke == "pilot":
        db.coaching_week_settings.update_one({"_id": "rg-weekly-coaching-pilot"}, {"$set": {"enabled": False}})
    elif revoke == "cohort":
        db.partner_cohorts.update_one({"organization_id": org_id}, {"$set": {"status": "inactive"}})
    else:
        db.partner_rosters.update_one({"organization_id": org_id, "user_id": uid["member"]}, {"$set": {"status": "inactive"}})
    response = call(pilot, "member", "GET", "/mentors/schedule")
    assert response.status_code in (403, 404) or (not response.json()["mentors"] and not response.json()["office_hours"])
    assert call(pilot, "member", "POST", f"/mentors/{uid['coach']}/booking").status_code in (403, 404)
    assert call(pilot, "member", "POST", f"/mentors/office-hours/{sid}/join").status_code in (403, 404)


def test_leader_reports_contain_only_participation(pilot):
    set_link(pilot)
    create_session(pilot)
    assert call(pilot, "member", "POST", f"/mentors/{pilot[0]['coach']}/booking").status_code == 200
    data = call(pilot, "leader", "GET", "/mentors/schedule").json()
    assert data["participation"] == {"office_hour_joins": 0, "booking_requests": 1,
                                      "verified_bookings": {"booked": 0, "canceled": 0, "rescheduled": 0}}
    assert not data["mentors"] and not data["office_hours"] and not data["own_sessions"]
    assert BOOKING not in str(data) and MEETING not in str(data)
    summary = call(pilot, "leader", "GET", "/summary").json()
    assert summary["mentor_participation"] == data["participation"]
    assert BOOKING not in str(summary) and MEETING not in str(summary)


def test_other_mentor_cannot_manage_sessions(pilot, db):
    sid = create_session(pilot)
    db.partner_memberships.update_one(
        {"organization_id": pilot[1], "user_id": pilot[0]["other"]}, {"$set": {"role": "mentor"}},
    )
    assert call(pilot, "other", "DELETE", f"/mentors/office-hours/{sid}").status_code == 404
    own = call(pilot, "other", "GET", "/mentors/schedule").json()
    assert own["own_sessions"] == [] and own["own_settings"]["calendly_url"] == ""

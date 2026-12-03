"""Local-only report, tenant/privacy boundaries, and mocked email delivery."""
import asyncio
import json
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient

from services import leader_weekly_email as delivery
from services import leader_weekly_report as reporting


@pytest.fixture
def sponsored_group(db):
    key = "TEST_weekly_" + uuid4().hex[:10]
    uid = key + "_owner"
    members = [key + f"_{index}" for index in range(6)]
    team = {"team_id": key, "team_name": "Test brokerage", "status": "active",
            "team_lead_user_id": uid, "member_user_ids": members,
            "created_at": "2026-01-01T00:00:00+00:00"}
    lead = {"user_id": uid, "name": "Private leader", "email": key + "@example.com",
            "team_id": key, "timezone": "America/Chicago", "subscription_tier": "pro",
            "subscription_status": "active"}
    db.teams.insert_one(dict(team))
    db.users.insert_many([dict(lead)] + [
        {"user_id": member, "name": "SECRET member", "email": member + "@example.com", "team_id": key,
         "subscription_tier": "pro", "subscription_status": "active"}
        for member in members
    ])
    start, end = reporting.week_window(datetime.now(timezone.utc), "America/Chicago")
    previous, _ = reporting.week_window(start, "America/Chicago")
    for index, member in enumerate(members):
        for beginning in (previous, start):
            when = beginning + timedelta(days=2, hours=12)
            for sprint in range(2):
                db.sprint_logs.insert_one({
                    "log_id": f"{key}:{member}:{beginning.isoformat()}:{sprint}",
                    "user_id": member, "completed": True, "duration_minutes": 30,
                    "completed_at": when if index % 2 else when.isoformat(),
                    "goal": "SECRET sprint content",
                })
            db.commitments.insert_one({
                "id": str(uuid4()), "user_id": member, "completed": True,
                "completed_at": when.isoformat(), "title": "SECRET commitment",
            })
    db.sprint_logs.insert_one({"user_id": key + "_outsider", "completed": True, "duration_minutes": 100,
                              "completed_at": (start + timedelta(days=1)).isoformat()})
    yield team, lead, members, start, end
    db.teams.delete_one({"team_id": key})
    db.users.delete_many({"user_id": {"$in": [uid, *members]}})
    db.sprint_logs.delete_many({"user_id": {"$in": [*members, key + "_outsider"]}})
    db.commitments.delete_many({"user_id": {"$in": members}})
    db.team_invites.delete_many({"team_id": key})
    db.leader_weekly_reports.delete_many({"_id": {"$regex": "^" + key + ":"}})
    # Delivery records are non-PII hashed keys, removed by the disposable database teardown.


def auth(user):
    token = jwt.encode(
        {"user_id": user["user_id"], "email": user.get("email", "member@example.com"),
         "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        os.environ["JWT_SECRET"], algorithm="HS256",
    )
    return {"Authorization": "Bearer " + token}


def test_completed_calendar_week_keeps_local_midnight_across_dst():
    start, end = reporting.week_window(datetime(2026, 11, 2, 15, tzinfo=timezone.utc), "America/Chicago")
    assert start.isoformat() == "2026-10-26T05:00:00+00:00"
    assert end.isoformat() == "2026-11-02T06:00:00+00:00"
    assert (end - start).total_seconds() / 3600 == 169


def test_http_reports_only_sponsored_group_and_does_not_expose_people(sponsored_group):
    team, lead, members, _, _ = sponsored_group
    url = os.environ["REACT_APP_BACKEND_URL"] + "/api/business/weekly-report"
    response = requests.get(url, headers=auth(lead), params={"team_id": "foreign-team"}, timeout=30)
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["metrics"] == {
        "sponsored_members": 6, "participating_members": 6, "participation_percent": 100,
        "sprints_completed": 12, "active_focus_minutes": 360, "commitments_completed": 6,
        "repeat_participants": 6,
    }
    assert report["comparison"]["sprints_completed_change"] == 0
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "SECRET" not in response.text
    assert "Private leader" not in response.text
    assert all(member not in response.text for member in members)
    assert lead["email"] not in response.text
    ordinary = {"user_id": members[0], "email": members[0] + "@example.com"}
    assert requests.get(url, headers=auth(ordinary), timeout=15).status_code == 403
    assert requests.get(url, timeout=15).status_code == 401


@pytest.mark.asyncio
async def test_snapshot_is_stable_and_membership_changes_suppress_it(db, sponsored_group):
    team, lead, members, start, _ = sponsored_group
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    database = client[db.name]
    try:
        first, concurrent = await asyncio.gather(
            reporting.get_report(database, team, lead), reporting.get_report(database, team, lead)
        )
        assert first == concurrent
        assert await database.leader_weekly_reports.count_documents({"_id": {"$regex": "^" + team["team_id"]}}) == 1
        await database.commitments.insert_one({"user_id": members[0], "completed": True,
                                               "completed_at": start + timedelta(days=3)})
        again = await reporting.get_report(database, team, lead)
        assert again == first  # fixed weekly snapshot, not a moving query
        team["member_user_ids"] = members[:-1]
        changed = await reporting.get_report(database, team, lead)
        assert changed["metrics"] is None
        assert changed["comparison"] is None
        assert "changed" in changed["privacy"]["message"]
    finally:
        client.close()


def test_metric_suppression_is_not_zero_and_small_previous_week_is_not_comparable():
    make = lambda count: {str(index): {"n": 1, "minutes": 20, "duration_n": 1} for index in range(count)}
    current = {"sprint_logs": make(5), "commitments": make(1)}
    previous = {"sprint_logs": make(3), "commitments": make(1)}
    metrics, comparison = reporting.protected_metrics(current, previous, 8)
    assert metrics["sprints_completed"] == 5
    assert metrics["commitments_completed"] is None
    assert metrics["repeat_participants"] is None
    assert comparison["sprints_completed_change"] is None
    empty = {"sprint_logs": {}, "commitments": {}}
    assert reporting.protected_metrics(previous, empty, 8) == (None, None)


@pytest.mark.asyncio
async def test_sponsorship_start_excludes_earlier_work(db, sponsored_group):
    team, lead, members, start, _ = sponsored_group
    db.team_invites.insert_one({
        "team_id": team["team_id"], "email": members[0] + "@example.com",
        "status": "accepted", "accepted_at": (start + timedelta(days=4)).isoformat(),
    })
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    try:
        report = await reporting.get_report(client[db.name], team, lead)
        assert report["metrics"]["participating_members"] == 5
        assert report["metrics"]["sprints_completed"] == 10
        assert report["metrics"]["active_focus_minutes"] == 300
    finally:
        client.close()


def test_lead_scope_follows_assignments_and_visibility_without_member_drilldown():
    team = {
        "team_id": "business", "account_level": "organization", "team_lead_user_id": "owner",
        "member_user_ids": ["leader", "a", "b", "c"],
        "business_setup": {
            "complete": True,
            "organization_leader_user_ids": [],
            "teams": [{"team_unit_id": "one", "lead_user_ids": ["leader"]},
                      {"team_unit_id": "two", "lead_user_ids": []}],
            "groups": [{"group_id": "g1", "team_unit_id": "one", "member_user_ids": ["a", "b"]},
                       {"group_id": "g2", "team_unit_id": "two", "member_user_ids": ["c"]}],
            "visibility": {"share_individual_progress_with_group": True,
                           "share_group_progress_with_team": True, "share_team_progress_with_organization": True},
        },
    }
    ids, _ = reporting.leader_scope(team, {"user_id": "leader", "team_id": "business"})
    assert ids == ["a", "b"]
    team["business_setup"]["visibility"]["share_group_progress_with_team"] = False
    assert reporting.leader_scope(team, {"user_id": "leader", "team_id": "business"})[0] == []


@pytest.mark.asyncio
async def test_email_failure_can_retry_and_success_is_deduplicated(db, sponsored_group, monkeypatch):
    team, lead, _, _, _ = sponsored_group
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    payloads = []
    status = ["disabled", "sent"]
    from emails import service
    class Sender:
        def send_email(self, **kwargs):
            payloads.append(kwargs)
            return {"status": status.pop(0)}
    monkeypatch.setattr(service, "BrevoEmailService", Sender)
    try:
        assert await delivery.send_report(client[db.name], team, lead) is False
        assert await delivery.send_report(client[db.name], team, lead) is True
        assert await delivery.send_report(client[db.name], team, lead) is False
        assert len(payloads) == 2
        assert payloads[0]["idempotency_key"] == payloads[1]["idempotency_key"]
        assert "12" in payloads[1]["html_content"]
        assert "Sprints completed: 12" in payloads[1]["text_content"]
        assert "SECRET" not in payloads[1]["html_content"]
        assert "Private leader" not in payloads[1]["html_content"]
        assert "/business" in payloads[1]["html_content"]
        await client[db.name].users.update_one({"user_id": lead["user_id"]},
                                               {"$set": {"notifications.team_scoreboard": False}})
        lead["notifications"] = {"team_scoreboard": False}
        assert await delivery.send_report(client[db.name], team, lead) is False
        assert len(payloads) == 2
    finally:
        client.close()


@pytest.mark.asyncio
async def test_automated_loop_does_not_send_from_development(monkeypatch):
    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    calls = []
    sleeps = []
    async def sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) > 1:
            raise asyncio.CancelledError
    async def run_round(database):
        calls.append(database)
    monkeypatch.setattr(delivery.asyncio, "sleep", sleep)
    monkeypatch.setattr(delivery, "run_round", run_round)
    with pytest.raises(asyncio.CancelledError):
        await delivery.run_loop(object())
    assert calls == []

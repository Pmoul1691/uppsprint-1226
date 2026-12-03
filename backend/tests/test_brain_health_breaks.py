"""HTTP coverage of actual effort and recovery, not retired brain percentages.

The detailed readiness/time-of-day calculations have fixed-date unit coverage
in test_cognitive_popup.py. These checks verify persistence and the live API.
"""
import os
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"]


@pytest.fixture(scope="module")
def test_user(local_member_factory):
    return local_member_factory(name="Recovery test member")


@pytest.fixture(autouse=True)
def fresh_day(test_user, db):
    db.daily_focus_stats.delete_many({"user_id": test_user["user_id"]})
    db.cognitive_sessions.delete_many({"user_id": test_user["user_id"]})


def status(member):
    response = requests.get(
        f"{BASE_URL}/api/cognitive/post-sprint-status",
        headers=member["headers"], params={"tz": "UTC"}, timeout=10,
    )
    assert response.status_code == 200, response.text
    return response.json()


def seed_effort(db, member, *, sprints=3, minutes=225, breaks=0):
    db.daily_focus_stats.insert_one({
        "user_id": member["user_id"],
        "local_date": datetime.now(timezone.utc).date().isoformat(),
        "sprints_completed": sprints, "total_focus_minutes": minutes,
        "breaks_taken": breaks,
    })


@pytest.mark.parametrize("path", ["post-sprint-status", "record-break"])
def test_recovery_endpoints_require_auth(path):
    send = requests.post if path == "record-break" else requests.get
    assert send(f"{BASE_URL}/api/cognitive/{path}", timeout=10).status_code == 401


def test_status_has_honest_readiness_without_invented_energy(test_user):
    data = status(test_user)
    assert data["sprints_today"] == 0
    assert data["total_focus_minutes"] == 0
    assert data["breaks_taken"] == 0
    assert data["body_clock"]["band"]
    assert data["readiness"]["state"]
    assert data["next_sprint"]["category"]
    assert data["recommendation"]["break_mandatory"] is True
    assert not {"brain_energy", "brain_state", "depletion_breakdown"} & data.keys()


def test_reads_actual_daily_effort_not_legacy_counters(test_user, db):
    seed_effort(db, test_user)
    db.cognitive_sessions.insert_one({
        "user_id": test_user["user_id"],
        "date": datetime.now(timezone.utc).date().isoformat(),
        "sprints_completed": 999, "total_focus_minutes": 99999,
    })
    data = status(test_user)
    assert data["sprints_today"] == 3
    assert data["total_focus_minutes"] == 225
    assert data["break_debt"] == 2
    assert data["break_is_due"] is True


def test_recovery_is_recorded_and_clears_break_debt(test_user, db):
    seed_effort(db, test_user)
    for count, debt in ((1, 1), (2, 0), (3, 0)):
        response = requests.post(
            f"{BASE_URL}/api/cognitive/record-break",
            headers=test_user["headers"], json={"timezone": "UTC"}, timeout=10,
        )
        assert response.status_code == 200, response.text
        result = response.json()
        assert result["success"] is True
        assert result["breaks_taken"] == count
        assert result["break_debt"] == debt
        assert result["break_debt_cleared"] is (debt == 0)
        assert "energy_recovered" not in result
    assert status(test_user)["break_is_due"] is False
    assert db.daily_focus_stats.find_one(
        {"user_id": test_user["user_id"]}
    )["breaks_taken"] == 3


def test_effort_and_recovery_stay_private(test_user, local_member_factory, db):
    other = local_member_factory()
    seed_effort(db, other, sprints=6, minutes=450)
    assert status(test_user)["sprints_today"] == 0
    response = requests.post(
        f"{BASE_URL}/api/cognitive/record-break",
        headers=test_user["headers"], json={"timezone": "UTC"}, timeout=10,
    )
    assert response.status_code == 200
    assert db.daily_focus_stats.find_one(
        {"user_id": other["user_id"]}
    )["breaks_taken"] == 0

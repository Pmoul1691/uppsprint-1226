"""Real admin authentication and flag-only mutations on the local HTTP harness."""
import csv
import io
import os
from datetime import datetime, timedelta, timezone

import pytest

from test_free_to_pro_funnel_http import account_factory, api_client, local_fixture_rows

pytestmark = pytest.mark.usefixtures("local_test_server")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api/admin/analytics/retention-report"
AS_OF = "2026-10-30"


def headers(account):
    return {"Authorization": f"Bearer {account['token']}"}


def test_new_measurements_are_in_authenticated_csv_and_report(
    db, api_client, account_factory, local_fixture_rows,
):
    owner = admin(account_factory)
    member = account_factory()
    start = datetime(2026, 10, 30, 10, tzinfo=timezone.utc)
    local_fixture_rows("sprint_logs", {
        "user_id": member["user_id"], "completed": True, "date": AS_OF,
        "started_at": start, "completion_event_id": "csv-measured-event",
    })
    local_fixture_rows("sprint_reflections", {
        "user_id": member["user_id"], "date": AS_OF, "text": "A private result",
        "completion_event_id": "csv-measured-event", "created_at": start + timedelta(hours=1),
    })
    local_fixture_rows("automated_message_sends", {
        "user_id": member["user_id"], "channel": "email", "status": "accepted",
        "message_type": "daily-briefing", "sent_at": start - timedelta(hours=1),
    })
    response = api_client.get(API + ".csv", headers=headers(owner), params={"as_of": AS_OF}, timeout=30)
    assert response.status_code == 200
    row = next(r for r in csv.DictReader(io.StringIO(response.text)) if r["email"] == member["email"])
    assert row["results_written_this_week"] == "1"
    assert row["reminder_driven_active_days_this_week"] == "1"
    assert row["own_active_days_this_week"] == "0"
    response = api_client.get(API, headers=headers(owner), params={"as_of": AS_OF}, timeout=30)
    assert response.status_code == 200
    assert "A private result" not in response.text
    assert response.json()["details"]["measurements"]["results_written"] >= 1


def admin(account_factory):
    email = os.environ.get("ADMIN_EMAILS", "peter@1691inc.com").split(",")[0].strip()
    return account_factory(email=email, authenticated=True)


def test_all_retention_routes_require_existing_admin_authorization(api_client, account_factory):
    owner = admin(account_factory)
    member = account_factory(authenticated=True)
    for suffix in ("", ".csv", "/exclusions"):
        url = API + suffix
        for auth, expected in (({}, 401), (headers(member), 403), (headers(owner), 200)):
            response = api_client.get(url, headers=auth, timeout=30)
            assert response.status_code == expected, response.text
            if expected == 200:
                assert response.headers["Cache-Control"] == "no-store"
    for auth, expected in (({}, 401), (headers(member), 403)):
        response = api_client.put(
            API + "/exclusions", headers=auth,
            json={"emails": [member["email"]], "exclude": True}, timeout=15,
        )
        assert response.status_code == expected


def test_exclude_include_are_case_insensitive_and_mutate_only_one_flag(
    db, api_client, account_factory,
):
    owner = admin(account_factory)
    member = account_factory(email="MiXeD.Retention@example.test")
    before = db.users.find_one({"user_id": member["user_id"]})
    owner_before = db.users.find_one({"user_id": owner["user_id"]})
    for exclude in (True, False):
        response = api_client.put(API + "/exclusions", headers=headers(owner), json={
            "emails": [" mixed.retention@EXAMPLE.test ", member["email"], owner["email"].upper(), "not-a-user@example.test"],
            "exclude": exclude,
        }, timeout=20)
        assert response.status_code == 200, response.text
        assert response.json() == {
            "matched": 1, "modified": 1, "not_found": ["not-a-user@example.test"],
            "admins_unchanged": [owner["email"].strip().lower()],
        }
        after = db.users.find_one({"user_id": member["user_id"]})
        assert after == {**before, "exclude_from_metrics": exclude}
        assert db.users.find_one({"user_id": owner["user_id"]}) == owner_before
        excluded = api_client.get(API + "/exclusions", headers=headers(owner), timeout=20).json()
        account = [a for a in excluded["accounts"] if a["email"] == member["email"].lower()]
        assert bool(account) is exclude
        if exclude:
            assert account[0]["reason"] == "manual"
    assert db.users.count_documents({"email": "not-a-user@example.test"}) == 0


def test_csv_is_complete_excludes_non_real_users_and_escapes_formulas(
    db, api_client, account_factory, local_fixture_rows,
):
    owner = admin(account_factory)
    member = account_factory(name="=1+1")
    excluded = account_factory(exclude_from_metrics=True)
    local_fixture_rows("sprint_logs", {
        "user_id": member["user_id"], "date": AS_OF, "completed": True,
    })
    local_fixture_rows("sprint_logs", {
        "user_id": member["user_id"], "date": AS_OF, "completed": True,
    })
    local_fixture_rows("sprint_logs", {
        "user_id": member["user_id"], "date": AS_OF, "completed": False,
    })
    response = api_client.get(API + ".csv", params={"as_of": AS_OF}, headers=headers(owner), timeout=30)
    assert response.status_code == 200, response.text
    assert "text/csv" in response.headers["Content-Type"]
    assert AS_OF in response.headers["Content-Disposition"]
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert excluded["email"] not in {r["email"] for r in rows}
    assert owner["email"].lower() not in {r["email"] for r in rows}
    row = next(r for r in rows if r["email"] == member["email"])
    assert row["name"] == "'=1+1"
    assert row["activation_date"] == row["last_sprint_date"] == AS_OF
    assert row["active_days_this_week"] == "1"
    assert row["completed_sprints_this_week"] == "2"
    assert row["group"] == "Occasional"
    assert row["room_user"] == "no"
    summary = api_client.get(API, params={"as_of": AS_OF}, headers=headers(owner), timeout=30).json()
    assert summary["total"] == len(rows) == sum(summary["groups"].values())


def test_dates_default_to_today_utc_and_bad_inputs_fail_explicitly(api_client, account_factory):
    owner = admin(account_factory)
    response = api_client.get(API, headers=headers(owner), timeout=30)
    assert response.status_code == 200, response.text
    assert response.json()["as_of"] == datetime.now(timezone.utc).date().isoformat()
    for value in ("not-a-date", "2026-02-30", "0001-01-01", "2999-01-01"):
        response = api_client.get(API, params={"as_of": value}, headers=headers(owner), timeout=30)
        assert response.status_code == 422, response.text
    for payload in (
        {"emails": [], "exclude": True},
        {"emails": ["not-an-email"], "exclude": False},
        {"emails": ["a@example.test"], "exclude": True, "subscription_tier": "pro"},
    ):
        assert api_client.put(
            API + "/exclusions", headers=headers(owner), json=payload, timeout=15,
        ).status_code == 422

"""Local-only preview, calendar, concurrency and private-note regressions."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from math import ceil
from uuid import uuid4
import asyncio

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from motor.motor_asyncio import AsyncIOMotorClient
import pytest

from services.outreach_calendar import daily_schedule, distribute, federal_holidays, working_dates
from services.feature_flags import enabled


def plan(ids, dates, goal=None):
    goal = goal or len(ids)
    return {"goal": goal, "contact_ids": ids, "working_dates": dates,
            "base_quota": ceil(goal / len(dates)), "assignments": distribute(ids, dates)}


def test_observed_holidays_and_member_exclusions():
    days = working_dates(date(2026, 12, 1), ["2026-12-02"])
    assert "2026-12-25" not in days and "2026-12-02" not in days
    assert "2026-12-05" not in days
    assert date(2021, 12, 31) in federal_holidays(2021)  # 2022 New Year observed
    assert date(2026, 6, 19) in federal_holidays(2026)
    assert date(2026, 11, 26) in federal_holidays(2026)


def test_list_order_and_even_initial_assignment():
    assert distribute(list("abcde"), ["1", "2", "3"]) == {
        "a": "1", "b": "1", "c": "2", "d": "2", "e": "3"}


def test_done_progress_does_not_shrink_the_daily_denominator():
    p = plan(list("abcdefghij"), ["2026-12-01", "2026-12-02"])
    result = daily_schedule(p, "2026-12-01",
                            [{"contact_id": "a", "local_date": "2026-12-01"}], {}, set(p["contact_ids"]))
    assert result["target"] == 5
    assert result["ids"] == list("bcde")
    assert result["month_done"] == 1


def test_overdue_rolls_first_and_all_days_respect_cap():
    ids = [str(i) for i in range(200)]
    days = working_dates(date(2026, 12, 1))
    p = plan(ids, days)
    result = daily_schedule(p, days[-3], [], {}, set(ids))
    cap = ceil(p["base_quota"] * 1.5)
    assert len(result["ids"]) <= cap
    assert result["ids"][0] == "0"
    assert result["carried_over"] > 0
    for day in set(result["dates"].values()):
        assert list(result["dates"].values()).count(day) <= cap


def test_skip_honors_next_workday_and_month_ends():
    p = plan(list("abcd"), ["2026-12-24", "2026-12-28"])
    result = daily_schedule(p, "2026-12-24", [], {"a": "2026-12-28"}, set("abcd"))
    assert "a" not in result["ids"]
    assert result["dates"]["a"] == "2026-12-28"
    ended = daily_schedule(p, "2027-01-01", [], {}, set("abcd"))
    assert not ended["ids"] and not ended["dates"]


def test_non_workday_has_no_today_quota():
    p = plan(list("ab"), ["2026-12-28"])
    result = daily_schedule(p, "2026-12-26", [], {}, set("ab"))
    assert not result["ids"] and result["target"] == 0


def test_runner_is_inert_when_preview_is_off(monkeypatch):
    from services.outreach_runner import rebalance_due_users
    import routes.outreach as routes
    monkeypatch.setenv("OUTREACH_NOTES_MODE", "off")
    monkeypatch.setattr(routes, "db", object())  # Any accidental access fails.
    asyncio.run(rebalance_due_users())


@pytest.fixture
def api(db, monkeypatch):
    import routes.outreach as routes
    prefix = "TEST_outreach_" + uuid4().hex
    users = {key: {"user_id": prefix + key, "email": key + "@example.test",
                   "enable_people": True} for key in ("owner", "other", "admin")}
    users["admin"]["is_admin"] = True
    users["admin"]["feature_flags"] = {"outreach_notes": True}
    monkeypatch.setenv("OUTREACH_NOTES_MODE", "allowlist")
    monkeypatch.setenv("OUTREACH_NOTES_EMAILS", "owner@example.test")
    monkeypatch.setattr(routes, "_local_today", lambda _zone: date(2026, 12, 1))
    mongo = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
    monkeypatch.setattr(routes, "db", mongo[db.name])

    async def authenticate(request):
        user = users.get(request.headers.get("x-user"))
        if not user:
            raise HTTPException(401, "Not authenticated")
        return user
    monkeypatch.setattr(routes, "_get_user", authenticate)
    app = FastAPI()
    app.include_router(routes.router)
    uid = users["owner"]["user_id"]
    db.contacts.insert_many([{"id": f"{prefix}-{i}", "user_id": uid,
                              "name": f"Contact {i}", "phone": "+15555550100", "notes": f"Legacy {i}"}
                             for i in range(24)])
    ids = [f"{prefix}-{i}" for i in range(24)]
    with TestClient(app) as client:
        def call(path, method="get", user="owner", **kwargs):
            return getattr(client, method)("/api/outreach" + path, headers={"x-user": user}, **kwargs)
        yield call, db, uid, ids, users
    mongo.close()
    for name in ("contacts", "contact_activities", "contact_emails", "outreach_plans",
                 "outreach_plan_history", "outreach_locks", "private_notes", "commitments",
                 "sprint_reflections", "sprint_logs", "room_session_notes"):
        db[name].delete_many({"user_id": {"$in": [u["user_id"] for u in users.values()]}})


def begin(api, goal=24, **values):
    call, _, _, ids, _ = api
    return call("/plans", "post", json={"contact_ids": ids, "goal": goal,
                                       "timezone": "America/Chicago", **values})


def test_preview_fails_closed_and_never_grants_admin_bypass(api, monkeypatch):
    call, _, _, _, users = api
    assert call("/state", user="missing").status_code == 401
    assert call("/state", user="admin").status_code == 403
    assert call("/notes", user="other").status_code == 403
    monkeypatch.setenv("OUTREACH_NOTES_MODE", "off")
    assert call("/state").status_code == 403
    assert enabled(users["owner"], "outreach_notes") is False


def test_plan_caps_goal_and_rejects_second_active_plan(api):
    response = begin(api, goal=200)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["plan"]["goal"] == 24 and payload["plan"]["original_goal"] == 200
    assert payload["plan"]["base_quota"] == 2
    assert begin(api).status_code == 409
    assert api[0]("/state").json()["plan"]["id"] == payload["plan"]["id"]


def test_selected_contacts_require_ownership_and_people_access(api):
    call, database, uid, ids, users = api
    database.contacts.insert_one({"id": "somebody-elses-contact", "user_id": users["other"]["user_id"]})
    assert call("/plans", "post", json={"contact_ids": ["somebody-elses-contact"], "goal": 1}).status_code == 404
    users["owner"]["enable_people"] = False
    assert call("/contacts").status_code == 403
    assert database.outreach_plans.count_documents({"user_id": uid}) == 0


def test_done_is_idempotent_with_note_and_survives_reload(api):
    call, database, uid, ids, _ = api
    assert begin(api).status_code == 200
    body = {"action": "done", "kind": "call", "body": "Left a detailed message"}
    for _ in range(3):
        response = call(f"/contacts/{ids[0]}/action", "post", json=body)
        assert response.status_code == 200, response.text
    loaded = call("/state").json()
    assert loaded["month_done"] == 1
    assert loaded["today_done"] == 1 and loaded["today_target"] == 2
    assert database.contact_activities.count_documents({"user_id": uid, "outreach_done": True}) == 1
    assert ids[0] not in [c["id"] for c in loaded["today_contacts"]]
    assert database.contacts.find_one({"id": ids[0]})["next_touch_date"] is None


def test_oldest_last_touch_order_and_explicit_calendar_dates(api):
    call, database, uid, ids, _ = api
    database.contact_activities.insert_many([
        {"user_id": uid, "contact_id": ids[0], "occurred_at": "2026-11-10"},
        {"user_id": uid, "contact_id": ids[1], "occurred_at": "2026-11-20"}])
    result = begin(api, order="oldest", excluded_dates=["2026-12-02"]).json()
    assert result["plan"]["contact_ids"][:2] == ids[2:4]
    assert result["plan"]["contact_ids"][-2:] == ids[:2]
    assert "2026-12-02" not in result["plan"]["working_dates"]
    assert "2026-12-25" not in result["plan"]["working_dates"]


def test_partial_assignment_failure_is_repaired_without_second_plan(api, monkeypatch):
    from motor.motor_asyncio import AsyncIOMotorCollection
    original = AsyncIOMotorCollection.bulk_write
    failed = False

    async def fail_once(collection, *args, **kwargs):
        nonlocal failed
        if collection.name == "contacts" and not failed:
            failed = True
            raise RuntimeError("Simulated stopped process during assignment")
        return await original(collection, *args, **kwargs)
    monkeypatch.setattr(AsyncIOMotorCollection, "bulk_write", fail_once)
    with pytest.raises(RuntimeError):
        begin(api)
    result = api[0]("/state")
    assert result.status_code == 200
    assert len(result.json()["today_contacts"]) == 2
    assert api[1].outreach_plans.count_documents({"user_id": api[2]}) == 1
    assert api[1].contacts.count_documents(
        {"user_id": api[2], "next_touch_date": {"$type": "string"}}) == 24


def test_concurrent_done_counts_contact_once(api):
    call, database, uid, ids, _ = api
    begin(api)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: call(f"/contacts/{ids[0]}/action", "post",
                                               json={"action": "done"}), range(4)))
    assert all(row.status_code == 200 for row in results)
    assert database.contact_activities.count_documents({"user_id": uid, "outreach_done": True}) == 1


def test_skip_and_note_do_not_count_as_done(api):
    call, database, uid, ids, _ = api
    begin(api)
    skipped = call(f"/contacts/{ids[0]}/action", "post", json={"action": "skip"}).json()
    assert skipped["month_done"] == 0
    assert ids[0] not in [c["id"] for c in skipped["today_contacts"]]
    for _ in range(2):
        response = call(f"/contacts/{ids[1]}/action", "post",
                        json={"action": "note", "kind": "meeting", "body": "Private follow-up", "request_id": "retry-key"})
        assert response.status_code == 200
    assert database.contact_activities.count_documents({"user_id": uid, "body": "Private follow-up"}) == 1
    assert call("/state").json()["month_done"] == 0


def test_month_end_keeps_history_and_never_carries_contacts(api, monkeypatch):
    import routes.outreach as routes
    call, database, uid, ids, _ = api
    begin(api)
    monkeypatch.setattr(routes, "_local_today", lambda _: date(2027, 1, 4))
    ended = call("/state").json()
    assert ended["plan"]["status"] == "ended" and ended["today_contacts"] == []
    assert ended["summary"]
    assert call(f"/contacts/{ids[0]}/action", "post", json={"action": "done"}).status_code == 409
    assert begin(api).status_code == 200
    assert database.outreach_plan_history.count_documents({"user_id": uid}) == 1


def test_existing_notes_all_sources_search_filters_and_privacy(api):
    call, database, uid, ids, users = api
    database.sprint_reflections.insert_one({"user_id": uid, "reflection_id": "reflection",
        "text": "Sprint reflection zebra", "created_at": "2026-11-01T10:00:00+00:00", "commitment_id": "commit"})
    database.commitments.insert_one({"user_id": uid, "id": "commit", "title": "Commitment context",
        "description": "Legacy Commitment note", "created_at": "2026-11-02T10:00:00Z"})
    database.room_session_notes.insert_one({"user_id": uid, "id": "room-note",
        "text": "Private Room note", "created_at": "2026-11-03T10:00:00Z"})
    database.sprint_reflections.insert_one({"user_id": users["other"]["user_id"], "reflection_id": "secret",
        "text": "Must never appear", "created_at": "2026-12-01T12:00:00Z"})
    rows = call("/notes").json()
    assert all("Must never" not in row["text"] for row in rows["notes"])
    assert any(row["text"] == "Legacy 0" for row in rows["notes"])
    assert call("/notes?q=zebra").json()["total"] == 1
    assert call("/notes?commitment_id=commit").json()["total"] == 2
    assert call("/notes?person_id=" + ids[0]).json()["total"] == 1
    assert call("/notes?from_date=2026-11-02&to_date=2026-11-03").json()["total"] == 2
    assert call("/notes?offset=0&limit=1").json()["notes"][0]["source"] == "room_note"
    assert call("/note-items/sprint/secret").status_code == 404
    assert call("/note-items/commitment/commit").json()["item"]["title"] == "Commitment context"
    assert database.sprint_reflections.find_one({"reflection_id": "reflection"})["text"].endswith("zebra")


def test_new_note_validates_source_and_preserves_old_fields(api):
    call, database, uid, ids, users = api
    database.commitments.insert_one({"id": "other-commit", "user_id": users["other"]["user_id"]})
    assert call("/notes", "post", json={"text": "No access", "commitment_id": "other-commit"}).status_code == 404
    assert call("/notes", "post", json={"text": "A new private note", "person_id": ids[0]}).status_code == 200
    assert call("/notes?person_id=" + ids[0]).json()["total"] == 2
    assert database.contacts.find_one({"id": ids[0]})["notes"] == "Legacy 0"

"""Fixed UTC dates, disposable Mongo, no providers and no production data."""
from datetime import datetime, time, timedelta, timezone
import json

import pytest

from test_retention_report import AS_OF, database, person, report
from services.retention_report import csv_pipeline


async def completion(db, uid, *, day=AS_OF, event=None, hour=10, completed=True):
    at = datetime.combine(day, time(hour), timezone.utc)
    row = {"user_id": uid, "date": day.isoformat(), "completed": completed, "started_at": at.isoformat()}
    if event:
        row["completion_event_id"] = event
    await db.sprint_logs.insert_one(row)
    return at


async def note(db, uid, *, day=AS_OF, event=None, text="Private result"):
    row = {"user_id": uid, "date": day.isoformat(), "text": text,
           "created_at": datetime.combine(day, time(23), timezone.utc).isoformat()}
    if event:
        row["completion_event_id"] = event
    await db.sprint_reflections.insert_one(row)


async def message(db, uid, at, **fields):
    await db.automated_message_sends.insert_one({
        "user_id": uid, "channel": "email", "message_type": "daily-briefing",
        "status": "accepted", "sent_at": at, **fields,
    })


@pytest.mark.asyncio
@pytest.mark.parametrize("hours,micros,expected", [
    (24, 0, 1), (24, 1, 0), (0, 0, 0), (0, 1, 1), (-1, 0, 0),
])
async def test_reminder_window_includes_24_hours_but_excludes_start_and_later(database, hours, micros, expected):
    await person(database, "member")
    start = await completion(database, "member")
    await message(database, "member", start - timedelta(hours=hours, microseconds=micros))
    got = (await report(database))["details"]["measurements"]
    assert got["reminder_active_days"] == expected
    assert got["own_active_days"] == 1 - expected


@pytest.mark.asyncio
async def test_first_start_includes_unfinished_and_actual_unified_sprints(database):
    await person(database, "member")
    await completion(database, "member", hour=15)
    await completion(database, "member", hour=9, completed=False)
    at = datetime.combine(AS_OF, time(12), timezone.utc)
    await message(database, "member", at)
    assert (await report(database))["details"]["measurements"]["reminder_active_days"] == 0
    await database.sprints.insert_one({
        "owner_user_id": "member", "started_at": datetime.combine(AS_OF, time(7), timezone.utc).isoformat(),
    })
    await message(database, "member", datetime.combine(AS_OF, time(8), timezone.utc))
    assert (await report(database))["details"]["measurements"]["reminder_active_days"] == 0
    await message(database, "member", datetime.combine(AS_OF, time(6), timezone.utc))
    got = (await report(database))["details"]["measurements"]
    assert got["reminder_active_days"] == 1
    assert got["completed_sprints"] == 1


@pytest.mark.asyncio
async def test_multiple_messages_count_one_person_day_not_sends_or_completions(database):
    await person(database, "one")
    await person(database, "other")
    start = await completion(database, "one")
    await completion(database, "one", hour=16)
    for back in (1, 2, 3):
        await message(database, "one", start - timedelta(hours=back))
    await message(database, "other", start - timedelta(hours=1))
    got = (await report(database))["details"]["measurements"]
    assert got["reminder_active_days"] == 1
    assert got["own_active_days"] == 0
    assert got["completed_sprints"] == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("collection,fields", [
    ("sms_reminder_log", {"status": "queued", "sid": "SM-test", "kind": "morning"}),
    ("email_nudge_log", {"status": "sent", "kind": "room_nudge"}),
    ("cowork_reminder_log", {"status": "sent", "kind": "session_reminder"}),
    ("circle_email_deliveries", {"status": "sent"}),
    ("cowork_match_notified", {"status": "sent"}),
    ("meeting_report_deliveries", {"status": "sent", "recipient_user_id": "member"}),
    ("meeting_report_digest_log", {"status": "sent"}),
])
async def test_existing_successful_logs_are_reused_without_copying(database, collection, fields):
    await person(database, "member")
    start = await completion(database, "member")
    await database[collection].insert_one({"user_id": "member", "sent_at": start - timedelta(hours=1), **fields})
    assert (await report(database))["details"]["measurements"]["reminder_active_days"] == 1
    assert await database.automated_message_sends.count_documents({}) == 0


@pytest.mark.asyncio
async def test_reservations_failures_unknown_handoffs_and_other_users_do_not_attribute(database):
    await person(database, "member")
    start = await completion(database, "member")
    for status in ("pending", "failed", "disabled", "error", "undelivered"):
        await database.sms_reminder_log.insert_one({
            "user_id": "member", "sid": "not-success", "sent_at": start - timedelta(hours=1), "status": status,
        })
        await database.email_nudge_log.insert_one({
            "user_id": "member", "sent_at": start - timedelta(hours=1), "status": status,
        })
    await message(database, "someone-else", start - timedelta(hours=1))
    await message(database, "member", start - timedelta(hours=1), status="unconfirmed")
    got = (await report(database))["details"]["measurements"]
    assert got["reminder_active_days"] == 0
    assert got["own_active_days"] == 1


@pytest.mark.asyncio
async def test_before_signup_invitation_can_match_email_but_not_another_account(database):
    await person(database, "member", email="MiXeD@example.test")
    start = await completion(database, "member")
    await message(database, None, start - timedelta(hours=1), recipient_email="mixed@example.test")
    assert (await report(database))["details"]["measurements"]["reminder_active_days"] == 1


@pytest.mark.asyncio
async def test_results_match_exact_ids_across_dates_without_matching_known_wrong_ids(database):
    await person(database, "member")
    await completion(database, "member", event="a")
    await completion(database, "member", event="b", hour=14)
    await note(database, "member", event="a", day=AS_OF - timedelta(days=1))
    await note(database, "member", event="unrelated")
    await note(database, "another-person", event="b")
    got = await report(database)
    assert got["details"]["measurements"]["results_written"] == 1
    assert "Private result" not in json.dumps(got)


@pytest.mark.asyncio
async def test_legacy_matches_are_one_to_one_and_blank_notes_never_count(database):
    await person(database, "member")
    for _ in range(3):
        await completion(database, "member")
    await note(database, "member", event="legacy-note")
    await note(database, "member", text=" \n ")
    got = (await report(database))["details"]["measurements"]
    assert got["results_written"] == 1
    await note(database, "member", text="second")
    await note(database, "member", text="third")
    await note(database, "member", text="extra")
    assert (await report(database))["details"]["measurements"]["results_written"] == 3


@pytest.mark.asyncio
async def test_exact_matches_are_not_reused_for_an_unkeyed_sprint_on_another_day(database):
    await person(database, "member")
    old = AS_OF - timedelta(days=10)
    await completion(database, "member", day=old, event="old-event")
    await completion(database, "member")
    await note(database, "member", event="old-event")
    assert (await report(database))["details"]["measurements"]["results_written"] == 0


@pytest.mark.asyncio
async def test_strict_week4_requires_three_distinct_result_days_and_csv_agrees(database):
    activation = AS_OF - timedelta(days=30)
    for uid, notes in (("strict", 3), ("two_notes", 2)):
        await person(database, uid)
        await completion(database, uid, day=activation)
        for index, offset in enumerate((21, 23, 27)):
            at = activation + timedelta(days=offset)
            await completion(database, uid, day=at, event=f"{uid}-{offset}")
            if index < notes:
                await note(database, uid, day=at, event=f"{uid}-{offset}")
    await person(database, "current")
    start = await completion(database, "current", event="current")
    await note(database, "current", event="current")
    await message(database, "current", start - timedelta(hours=1))
    got = await report(database)
    assert got["week4"] == {"eligible": 2, "qualifying": 2}
    assert got["details"]["measurements"]["week4_strict"] == {"eligible": 2, "sustained": 2, "qualifying": 1}
    rows = await database.users.aggregate(csv_pipeline(AS_OF, ())).to_list(None)
    current = next(row for row in rows if row["name"] == "current")
    assert current["results_written_this_week"] == 1
    assert current["reminder_driven_active_days_this_week"] == 1
    assert current["own_active_days_this_week"] == 0
    for row in rows:
        assert row["results_written_this_week"] <= row["completed_sprints_this_week"]
        assert row["reminder_driven_active_days_this_week"] + row["own_active_days_this_week"] == row["active_days_this_week"]

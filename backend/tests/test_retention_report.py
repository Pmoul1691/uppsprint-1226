"""Fixed-date analytics against disposable loopback Mongo, never production."""
from datetime import date, datetime, time, timedelta, timezone
import uuid

import pytest
import pytest_asyncio
from motor.motor_asyncio import AsyncIOMotorClient

from services.retention_report import build_report, csv_pipeline, exclusions_pipeline

AS_OF = date(2026, 11, 20)


@pytest_asyncio.fixture
async def database():
    client = AsyncIOMotorClient("mongodb://127.0.0.1:27017", serverSelectionTimeoutMS=3000)
    await client.admin.command("ping")
    database = client[f"retention_test_{uuid.uuid4().hex}"]
    yield database
    await client.drop_database(database.name)
    client.close()


async def person(db, uid, **fields):
    await db.users.insert_one({
        "user_id": uid, "name": uid, "email": f"{uid}@example.test",
        "created_at": "2020-01-01T00:00:00Z", **fields,
    })


async def sprint(db, uid, day, *, n=1, completed=True):
    value = day.isoformat() if isinstance(day, date) else day
    await db.sprint_logs.insert_many([
        {"user_id": uid, "date": value, "completed": completed, "log_id": str(uuid.uuid4())}
        for _ in range(n)
    ])


async def report(db, as_of=AS_OF, admins=()):
    return await build_report(db, as_of, admins)


@pytest.mark.asyncio
async def test_group_boundaries_distinct_days_total_and_csv_agree(database):
    plans = {
        "regular3": [0, 1, 6], "regular7": list(range(7)),
        "occasional1": [6, 6, 6], "occasional2": [0, 1],
        "slipping7": [7], "slipping13": [13],
        "lapsed14": [14], "lapsed200": [200],
        "never": [], "unfinished": [], "future": [],
    }
    for uid, offsets in plans.items():
        await person(database, uid)
        for offset in offsets:
            await sprint(database, uid, AS_OF - timedelta(days=offset))
    await sprint(database, "unfinished", AS_OF, completed=False)
    await sprint(database, "future", AS_OF + timedelta(days=1))
    await person(database, "not_signed_up_yet", created_at="2026-11-21T00:00:00Z")
    got = await report(database)
    assert got["total"] == 11
    assert got["groups"] == {
        "regular": 2, "occasional": 2, "slipping": 2, "lapsed": 2, "never_started": 3,
    }
    assert sum(got["groups"].values()) == got["total"]
    assert got["active_people"] == 4
    assert got["details"]["active_days"] == [
        {"days": 1, "count": 1}, {"days": 2, "count": 1}, {"days": 3, "count": 1},
        {"days": 4, "count": 0}, {"days": 5, "count": 0}, {"days": 6, "count": 0},
        {"days": 7, "count": 1},
    ]
    rows = await database.users.aggregate(csv_pipeline(AS_OF, ())).to_list(None)
    assert len(rows) == got["total"]
    row = next(r for r in rows if r["name"] == "occasional1")
    assert row["active_days_this_week"] == 1
    assert row["completed_sprints_this_week"] == 3
    assert row["last_sprint_date"] == (AS_OF - timedelta(days=6)).isoformat()
    assert next(r for r in rows if r["name"] == "never")["activation_date"] == ""


@pytest.mark.asyncio
async def test_week4_requires_28_day_eligibility_and_days_21_through_27(database):
    cases = {
        "qualifies": (28, [21, 24, 27]),
        "too_new": (27, [21, 23, 25]),
        "too_early_or_late": (29, [20, 21, 22, 28]),
        "one_day_three_sprints": (40, [21, 21, 21]),
        "qualifies_older": (60, [21, 22, 23]),
    }
    for uid, (age, days) in cases.items():
        await person(database, uid)
        activation = AS_OF - timedelta(days=age)
        await sprint(database, uid, activation)
        for offset in days:
            await sprint(database, uid, activation + timedelta(days=offset))
    got = await report(database)
    assert got["week4"] == {"eligible": 4, "qualifying": 2}


@pytest.mark.asyncio
async def test_start_week_uses_monday_not_seven_days_after_each_activation(database):
    await person(database, "sunday")
    await person(database, "monday")
    for day in (date(2026, 10, 11), date(2026, 10, 12), date(2026, 10, 13), date(2026, 10, 14)):
        await sprint(database, "sunday", day, n=2)
    for day in (date(2026, 10, 5), date(2026, 10, 6), date(2026, 10, 7)):
        await sprint(database, "monday", day)
    got = await report(database, date(2026, 10, 14))
    assert got["details"]["start_weeks"] == [{
        "week": "2026-10-05", "size": 2, "weeks": [
            {"offset": 0, "week": "2026-10-05", "active": 2, "regular": 1, "partial": False},
            {"offset": 1, "week": "2026-10-12", "active": 1, "regular": 1, "partial": True},
        ],
    }]
    sunday = await report(database, date(2026, 10, 18))
    assert sunday["details"]["start_weeks"][0]["weeks"][-1]["partial"] is False


@pytest.mark.asyncio
async def test_today_is_partial_even_on_sunday(database, monkeypatch):
    import services.retention_report as retention

    class SundayClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 10, 18, 12, tzinfo=timezone.utc)

    monkeypatch.setattr(retention, "datetime", SundayClock)
    await person(database, "sunday_member")
    await sprint(database, "sunday_member", date(2026, 10, 18))
    got = await report(database, date(2026, 10, 18))
    assert got["details"]["start_weeks"][0]["weeks"][-1]["partial"] is True


@pytest.mark.asyncio
async def test_exclusions_admin_email_case_and_missing_flag_are_consistent(database):
    for uid, fields in (
        ("included", {}), ("explicit_false", {"exclude_from_metrics": False}),
        ("manual", {"exclude_from_metrics": True}), ("admin", {"is_admin": True}),
        ("email_admin", {"email": " OWNER@Example.Test "}),
    ):
        await person(database, uid, **fields)
        await sprint(database, uid, AS_OF)
    before = await database.users.find({}).to_list(None)
    got = await report(database, admins=("Owner@example.test",))
    assert got["total"] == 2
    assert got["excluded_count"] == 3
    assert got["groups"]["occasional"] == 2
    assert got["details"]["start_weeks"][0]["size"] == 2
    assert len(await database.users.aggregate(csv_pipeline(AS_OF, ("owner@example.test",))).to_list(None)) == 2
    excluded = await database.users.aggregate(exclusions_pipeline(("owner@example.test",))).to_list(None)
    assert {r["email"]: r["reason"] for r in excluded} == {
        "manual@example.test": "manual", "admin@example.test": "admin", "owner@example.test": "admin",
    }
    assert await database.users.find({}).to_list(None) == before


@pytest.mark.asyncio
async def test_room_sources_exact_28_day_window_no_bookings_or_guests(database):
    for uid in ("live", "teamroom", "scheduled", "old", "future", "booked", "owner"):
        await person(database, uid)
        await sprint(database, uid, AS_OF)
    oldest = AS_OF - timedelta(days=27)
    await database.live_room_joins.insert_many([
        {"user_id": "live", "joined_at": datetime.combine(oldest, time.min, timezone.utc)},
        {"user_id": "old", "joined_at": (oldest - timedelta(days=1)).isoformat()},
        {"user_id": "future", "joined_at": (AS_OF + timedelta(days=1)).isoformat()},
    ])
    await database.sprint_rooms.insert_one({"date": AS_OF.isoformat(), "joined_user_ids": ["teamroom"]})
    await database.scheduled_room_sessions.insert_one({
        "session_start": AS_OF.isoformat(), "identities": ["scheduled", "guest_booked"],
    })
    await database.scheduled_rooms.insert_one({"owner_user_id": "owner"})
    await database.room_favorites.insert_one({"user_id": "booked"})
    await database.cowork_bookings.insert_one({"user_id": "booked", "date": AS_OF.isoformat()})
    got = await report(database)
    room, solo = got["details"]["room_vs_solo"]
    assert room["total"] == 3
    assert room["groups"]["occasional"] == 3
    assert solo["total"] == 4
    rows = await database.users.aggregate(csv_pipeline(AS_OF, ())).to_list(None)
    assert {r["name"] for r in rows if r["room_user"] == "yes"} == {"live", "teamroom", "scheduled"}


@pytest.mark.asyncio
async def test_week4_metric_also_splits_by_room_use(database):
    for uid in ("room", "solo"):
        await person(database, uid)
        await sprint(database, uid, AS_OF - timedelta(days=28))
        for offset in (7, 5, 1):
            await sprint(database, uid, AS_OF - timedelta(days=offset))
    await database.live_room_joins.insert_one({"user_id": "room", "joined_at": AS_OF.isoformat()})
    got = await report(database)
    assert [r["week4"] for r in got["details"]["room_vs_solo"]] == [
        {"eligible": 1, "qualifying": 1}, {"eligible": 1, "qualifying": 1},
    ]


@pytest.mark.asyncio
async def test_teams_roster_profile_owner_and_exclusions_no_duplicate_people(database):
    for uid, fields in (
        ("regular", {"team_id": "t1"}), ("occasional", {}), ("owner", {}),
        ("individual", {}), ("excluded", {"exclude_from_metrics": True}),
        ("admin", {"is_admin": True}),
    ):
        await person(database, uid, **fields)
    for day in range(3):
        await sprint(database, "regular", AS_OF - timedelta(days=day))
    await sprint(database, "occasional", AS_OF)
    await database.teams.insert_many([
        {"team_id": "t1", "team_name": "First", "member_user_ids": ["regular", "occasional", "excluded", "admin"], "owner_user_id": "owner"},
        {"team_id": "t2", "team_name": "Second", "member_user_ids": ["regular"]},
        {"team_id": "empty", "name": "Empty"},
    ])
    got = await report(database)
    assert got["details"]["teams"] == [
        {"team_id": "empty", "name": "Empty", "members": 0, "regular": 0, "occasional": 0},
        {"team_id": "t1", "name": "First", "members": 3, "regular": 1, "occasional": 1},
        {"team_id": "t2", "name": "Second", "members": 1, "regular": 1, "occasional": 0},
    ]
    members, individuals = got["details"]["team_vs_individual"]
    assert members["total"] == 3 and individuals["total"] == 1
    assert sum(members["groups"].values()) + sum(individuals["groups"].values()) == got["total"] == 4
    rows = await database.users.aggregate(csv_pipeline(AS_OF, ())).to_list(None)
    assert next(r for r in rows if r["name"] == "regular")["team_name"] == "First; Second"


@pytest.mark.asyncio
async def test_bson_dates_offsets_and_invalid_dates_never_guessed(database):
    await person(database, "dates")
    await sprint(database, "dates", "2026-11-21T00:30:00+02:00")
    await database.sprint_logs.insert_one({
        "user_id": "dates", "date": datetime(2026, 11, 20, 12, tzinfo=timezone.utc), "completed": True,
    })
    await sprint(database, "dates", "not-a-date")
    await database.sprint_logs.insert_one({"user_id": "dates", "completed": True})
    got = await report(database)
    assert got["groups"]["occasional"] == 1
    assert got["details"]["active_days"][0]["count"] == 1
    row = (await database.users.aggregate(csv_pipeline(AS_OF, ())).to_list(None))[0]
    assert row["completed_sprints_this_week"] == 2
    assert row["activation_date"] == "2026-11-20"


@pytest.mark.asyncio
async def test_empty_population_is_honest_zero(database):
    got = await report(database)
    assert got["total"] == sum(got["groups"].values()) == 0
    assert got["week4"] == {"eligible": 0, "qualifying": 0}
    assert got["details"]["start_weeks"] == []
    assert all(r["count"] == 0 for r in got["details"]["active_days"])

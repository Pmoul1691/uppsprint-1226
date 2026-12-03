"""Read-only retention analytics. All person-level calculations run in MongoDB.

UTC calendar days are inclusive of as_of. Completion is defined solely by
sprint_logs.completed, not a ritual result, subscription, or user counter.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any

GROUPS = ("regular", "occasional", "slipping", "lapsed", "never_started")
MAX_TIME_MS = 60_000


def bounds(as_of: date) -> dict:
    end = datetime.combine(as_of + timedelta(days=1), time.min, timezone.utc)
    return {
        "end": end, "week": end - timedelta(days=7),
        "previous": end - timedelta(days=14), "room": end - timedelta(days=28),
        "day": end - timedelta(days=1),
    }


def mongo_date(value: Any) -> dict:
    # Ignore malformed legacy dates explicitly, never turn them into today's date.
    return {"$convert": {"input": value, "to": "date", "onError": None, "onNull": None}}


def normalized_email() -> dict:
    return {"$toLower": {"$trim": {"input": {
        "$convert": {"input": "$email", "to": "string", "onError": "", "onNull": ""}
    }}}}


def admin_condition(admin_emails) -> dict:
    return {"$or": [
        {"$eq": ["$is_admin", True]},
        {"$in": [normalized_email(), sorted({e.strip().lower() for e in admin_emails if e.strip()})]},
    ]}


def excluded_condition(admin_emails) -> dict:
    return {"$or": [admin_condition(admin_emails), {"$eq": ["$exclude_from_metrics", True]}]}


def exclusions_pipeline(admin_emails) -> list:
    return [
        {"$match": {"$expr": excluded_condition(admin_emails)}},
        {"$project": {
            "_id": 0, "name": {"$ifNull": ["$name", ""]},
            "email": normalized_email(),
            "reason": {"$cond": [admin_condition(admin_emails), "admin", "manual"]},
        }},
        {"$sort": {"email": 1, "name": 1}},
    ]


def _day_filter(start, end) -> dict:
    return {"$filter": {"input": "$_days", "as": "d", "cond": {
        "$and": [{"$gte": ["$$d.day", start]}, {"$lt": ["$$d.day", end]}]
    }}}


def _sum_if(condition) -> dict:
    return {"$sum": {"$cond": [condition, 1, 0]}}


def _group_counts() -> dict:
    return {key: _sum_if({"$eq": ["$_group", key]}) for key in GROUPS}


def _totals() -> dict:
    return {
        "total": {"$sum": 1}, **_group_counts(),
        "eligible": _sum_if("$_week4_eligible"),
        "qualifying": _sum_if("$_week4_qualifying"),
        "results_written": {"$sum": "$_results_written"},
        "completed": {"$sum": "$_completed"},
        "reminder_days": {"$sum": "$_reminder_days"},
        "active_person_days": {"$sum": "$_active_days"},
        "strict_qualifying": _sum_if("$_week4_strict"),
    }


def _room_lookup(collection, uid_match, timestamp, b) -> dict:
    return {"$lookup": {
        "from": collection, "let": {"uid": "$user_id"},
        "pipeline": [
            {"$match": {"$expr": {"$and": [
                {"$ne": ["$$uid", None]}, uid_match,
            ]}}},
            {"$set": {"_at": timestamp}},
            {"$match": {"_at": {"$gte": b["room"], "$lt": b["end"]}}},
            {"$limit": 1}, {"$project": {"_id": 0, "found": {"$literal": True}}},
        ],
        "as": f"_{collection}",
    }}


def people_pipeline(as_of: date, admin_emails) -> list:
    """One Mongo pipeline, shared by report and CSV, with no per-user API reads."""
    b = bounds(as_of)
    pipeline = [
        {"$match": {"$expr": {"$not": [excluded_condition(admin_emails)]}}},
        {"$set": {"_signup": mongo_date("$created_at")}},
        # Historical views do not include people who had not yet signed up.
        {"$match": {"$or": [{"_signup": None}, {"_signup": {"$lt": b["end"]}}]}},
        {"$lookup": {
            "from": "sprint_logs", "let": {"uid": "$user_id"},
            "pipeline": [
                {"$match": {"completed": True, "$expr": {"$and": [
                    {"$ne": ["$$uid", None]}, {"$eq": ["$user_id", "$$uid"]},
                ]}}},
                {"$set": {"_day": {"$dateTrunc": {
                    "date": mongo_date("$date"), "unit": "day", "timezone": "UTC",
                }}}},
                {"$match": {"_day": {"$ne": None, "$lt": b["end"]}}},
                {"$group": {"_id": "$_day", "count": {"$sum": 1}}},
                {"$group": {
                    "_id": None, "activation": {"$min": "$_id"},
                    "last": {"$max": "$_id"},
                    "days": {"$push": {"day": "$_id", "count": "$count"}},
                }},
                {"$project": {"_id": 0}},
            ],
            "as": "_sprints",
        }},
        {"$set": {
            "_days": {"$ifNull": [{"$first": "$_sprints.days"}, []]},
            "_activation": {"$ifNull": [{"$first": "$_sprints.activation"}, None]},
            "_last": {"$ifNull": [{"$first": "$_sprints.last"}, None]},
        }},
        {"$set": {
            "_this_week": _day_filter(b["week"], b["end"]),
            "_previous_week": _day_filter(b["previous"], b["week"]),
            "_activation_week": {"$dateTrunc": {
                "date": "$_activation", "unit": "week", "startOfWeek": "monday", "timezone": "UTC",
            }},
            "_week4_days": _day_filter(
                {"$dateAdd": {"startDate": "$_activation", "unit": "day", "amount": 21}},
                {"$dateAdd": {"startDate": "$_activation", "unit": "day", "amount": 28}},
            ),
            "_week4_eligible": {"$and": [
                {"$ne": ["$_activation", None]},
                {"$lte": ["$_activation", b["day"] - timedelta(days=28)]},
            ]},
        }},
        {"$set": {
            "_active_days": {"$size": "$_this_week"},
            "_completed": {"$sum": "$_this_week.count"},
            "_week4_qualifying": {"$and": [
                "$_week4_eligible", {"$gte": [{"$size": "$_week4_days"}, 3]},
                {"$gte": [{"$sum": "$_week4_days.count"}, 3]},
            ]},
            "_group": {"$switch": {"branches": [
                {"case": {"$gte": [{"$size": "$_this_week"}, 3]}, "then": "regular"},
                {"case": {"$gt": [{"$size": "$_this_week"}, 0]}, "then": "occasional"},
                {"case": {"$gt": [{"$size": "$_previous_week"}, 0]}, "then": "slipping"},
                {"case": {"$ne": ["$_activation", None]}, "then": "lapsed"},
            ], "default": "never_started"}},
        }},
    ]
    # These are the three existing join writers. Bookings and invitations do
    # not count. Legacy session/day records have no per-person join timestamp.
    pipeline.extend([
        _room_lookup("live_room_joins", {"$eq": ["$user_id", "$$uid"]},
                     mongo_date("$joined_at"), b),
        _room_lookup("sprint_rooms", {"$in": ["$$uid", {"$ifNull": ["$joined_user_ids", []]}]},
                     {"$ifNull": [mongo_date("$date"), mongo_date("$created_at")]}, b),
        _room_lookup("scheduled_room_sessions", {"$in": ["$$uid", {"$ifNull": ["$identities", []]}]},
                     {"$ifNull": [mongo_date("$session_start"), mongo_date("$created_at")]}, b),
        {"$set": {"_room": {"$gt": [{"$add": [
            {"$size": "$_live_room_joins"}, {"$size": "$_sprint_rooms"},
            {"$size": "$_scheduled_room_sessions"},
        ]}, 0]}}},
        {"$lookup": {
            "from": "teams", "let": {"uid": "$user_id", "tid": "$team_id"},
            "pipeline": [
                {"$match": {"team_id": {"$type": "string", "$ne": ""}, "$expr": {"$or": [
                    {"$and": [{"$ne": ["$$tid", None]}, {"$eq": ["$team_id", "$$tid"]}]},
                    {"$and": [{"$ne": ["$$uid", None]}, {"$or": [
                        {"$in": ["$$uid", {"$ifNull": ["$member_user_ids", []]}]},
                        {"$eq": ["$owner_user_id", "$$uid"]}, {"$eq": ["$owner_id", "$$uid"]},
                    ]}]},
                ]}}},
                {"$project": {"_id": 0, "team_id": 1, "name": {
                    "$ifNull": ["$team_name", {"$ifNull": ["$name", "$team_id"]}],
                }}},
                {"$sort": {"name": 1, "team_id": 1}},
            ], "as": "_teams",
        }},
    ])
    from services.retention_measurements import measurement_stages
    pipeline.extend(measurement_stages(b))
    return pipeline


def _bucket(row, label) -> dict:
    row = row or {}
    return {
        "label": label, "total": row.get("total", 0),
        "groups": {key: row.get(key, 0) for key in GROUPS},
        "week4": {"eligible": row.get("eligible", 0), "qualifying": row.get("qualifying", 0)},
    }


async def build_report(database, as_of: date, admin_emails) -> dict:
    pipeline = people_pipeline(as_of, admin_emails) + [{"$facet": {
        "summary": [{"$group": {"_id": None, **_totals()}}],
        "active_days": [
            {"$match": {"_active_days": {"$gt": 0}}},
            {"$group": {"_id": "$_active_days", "count": {"$sum": 1}}},
        ],
        "cohort_sizes": [
            {"$match": {"_activation": {"$ne": None}}},
            {"$group": {"_id": "$_activation_week", "size": {"$sum": 1}}},
            {"$sort": {"_id": 1}},
        ],
        "cohort_activity": [
            {"$unwind": "$_days"},
            {"$set": {"_calendar_week": {"$dateTrunc": {
                "date": "$_days.day", "unit": "week", "startOfWeek": "monday", "timezone": "UTC",
            }}}},
            {"$group": {"_id": {
                "start": "$_activation_week", "week": "$_calendar_week", "user": "$user_id",
            }, "days": {"$sum": 1}}},
            {"$group": {"_id": {"start": "$_id.start", "week": "$_id.week"},
                        "active": {"$sum": 1}, "regular": _sum_if({"$gte": ["$days", 3]})}},
        ],
        "rooms": [{"$group": {"_id": "$_room", **_totals()}}],
        "membership": [{"$group": {"_id": {"$gt": [{"$size": "$_teams"}, 0]}, **_totals()}}],
        "teams": [
            {"$unwind": "$_teams"},
            {"$group": {"_id": "$_teams.team_id", "members": {"$sum": 1},
                        "regular": _group_counts()["regular"], "occasional": _group_counts()["occasional"]}},
        ],
    }}]
    rows = await database.users.aggregate(
        pipeline, allowDiskUse=True, maxTimeMS=MAX_TIME_MS
    ).to_list(length=1)
    data = rows[0]
    total = _bucket(next(iter(data["summary"]), {}), "")
    distribution = {row["_id"]: row["count"] for row in data["active_days"]}
    # These loops assemble already-aggregated cohort cells, never individual users.
    activity = {
        (row["_id"]["start"].date(), row["_id"]["week"].date()): row
        for row in data["cohort_activity"]
    }
    current_monday = as_of - timedelta(days=as_of.weekday())
    today_utc = datetime.now(timezone.utc).date()
    cohorts = []
    for cohort in data["cohort_sizes"]:
        monday = cohort["_id"].date()
        weeks = []
        for offset in range((current_monday - monday).days // 7 + 1):
            week = monday + timedelta(weeks=offset)
            cell = activity.get((monday, week), {})
            weeks.append({
                "offset": offset, "week": week.isoformat(), "active": cell.get("active", 0),
                "regular": cell.get("regular", 0),
                "partial": week == current_monday and (as_of.weekday() != 6 or as_of >= today_utc),
            })
        cohorts.append({"week": monday.isoformat(), "size": cohort["size"], "weeks": weeks})
    team_counts = {row["_id"]: row for row in data["teams"]}
    teams = await database.teams.aggregate([
        {"$match": {"team_id": {"$type": "string", "$ne": ""}}},
        {"$project": {"_id": 0, "team_id": 1, "name": {
            "$ifNull": ["$team_name", {"$ifNull": ["$name", "$team_id"]}],
        }}},
        {"$sort": {"name": 1, "team_id": 1}},
    ], maxTimeMS=MAX_TIME_MS).to_list(length=None)
    for team in teams:
        counts = team_counts.get(team["team_id"], {})
        team.update({key: counts.get(key, 0) for key in ("members", "regular", "occasional")})
    excluded = await database.users.aggregate([
        {"$match": {"$expr": excluded_condition(admin_emails)}}, {"$count": "count"},
    ], maxTimeMS=MAX_TIME_MS).to_list(length=1)
    rooms = {row["_id"]: row for row in data["rooms"]}
    membership = {row["_id"]: row for row in data["membership"]}
    return {
        "as_of": as_of.isoformat(), "total": total["total"], "groups": total["groups"],
        "active_people": total["groups"]["regular"] + total["groups"]["occasional"],
        "regular_people": total["groups"]["regular"], "week4": total["week4"],
        "excluded_count": excluded[0]["count"] if excluded else 0,
        "details": {
            "measurements": {
                "results_written": (data["summary"] or [{}])[0].get("results_written", 0),
                "completed_sprints": (data["summary"] or [{}])[0].get("completed", 0),
                "reminder_active_days": (data["summary"] or [{}])[0].get("reminder_days", 0),
                "own_active_days": ((data["summary"] or [{}])[0].get("active_person_days", 0)
                                    - (data["summary"] or [{}])[0].get("reminder_days", 0)),
                "week4_strict": {
                    "qualifying": (data["summary"] or [{}])[0].get("strict_qualifying", 0),
                    "sustained": total["week4"]["qualifying"],
                    "eligible": total["week4"]["eligible"],
                },
            },
            "active_days": [{"days": n, "count": distribution.get(n, 0)} for n in range(1, 8)],
            "start_weeks": cohorts,
            "room_vs_solo": [_bucket(rooms.get(True), "Room users"), _bucket(rooms.get(False), "Solo users")],
            "teams": teams,
            "team_vs_individual": [
                _bucket(membership.get(True), "Team members"), _bucket(membership.get(False), "Individuals"),
            ],
        },
        "caveats": [
            "Written results match completion event IDs first, including across local-day labels. Unkeyed records fall back to same-user same-day matching, capped at one note per completed Sprint; known mismatched IDs do not match.",
            "After a reminder means any recorded automated email or SMS accepted in the 24 hours before the day's first recorded Sprint start, including unfinished starts, not proof it caused a return. Start times use unified Sprints and Sprint logs: started_at, then completed_at, then created_at, then midnight UTC only when no timestamp exists. Some quick-complete paths record completion time as started_at. Historical send logs are incomplete; no recorded message is not proof none was sent.",
            "Dates are UTC and include the selected day. Weeks in the start-week table begin Monday.",
            "Week 4 includes people whose first completed Sprint was at least 28 days earlier. Qualifying means 3+ completed Sprints on 3+ distinct days during days 21 through 27 after that first Sprint.",
            "Only completed Sprint logs with a valid date count. Missing or invalid dates are not guessed.",
            "Room use means a recorded join in the 28 days ending on the selected day, not confirmed video attendance or time spent.",
            "Room records: live_room_joins.joined_at; sprint_rooms.joined_user_ids with its date; scheduled_room_sessions.identities with session_start. Legacy session dates are not individual join times.",
            "Solo means no recorded Room join in that window. Room and solo comparisons are descriptive, not proof of cause.",
            "Team membership and account exclusions reflect current records, including in historical views. A person in multiple teams appears in each team's count.",
        ],
    }


def csv_pipeline(as_of: date, admin_emails) -> list:
    def day(value):
        return {"$dateToString": {"date": value, "format": "%Y-%m-%d", "timezone": "UTC", "onNull": ""}}
    return people_pipeline(as_of, admin_emails) + [
        {"$project": {
            "_id": 0, "name": {"$ifNull": ["$name", ""]}, "email": normalized_email(),
            "signup_date": day("$_signup"), "activation_date": day("$_activation"),
            "group": {"$switch": {
                "branches": [{"case": {"$eq": ["$_group", key]}, "then": key.replace("_", " ").capitalize()}
                             for key in GROUPS],
                "default": "",
            }},
            "active_days_this_week": "$_active_days",
            "completed_sprints_this_week": "$_completed", "last_sprint_date": day("$_last"),
            "results_written_this_week": "$_results_written",
            "reminder_driven_active_days_this_week": "$_reminder_days",
            "own_active_days_this_week": {"$subtract": ["$_active_days", "$_reminder_days"]},
            "room_user": {"$cond": ["$_room", "yes", "no"]},
            "team_name": {"$reduce": {
                "input": "$_teams.name", "initialValue": "", "in": {"$concat": [
                    "$$value", {"$cond": [{"$eq": ["$$value", ""]}, "", "; "]}, "$$this",
                ]},
            }},
        }},
        {"$sort": {"email": 1, "name": 1}},
    ]

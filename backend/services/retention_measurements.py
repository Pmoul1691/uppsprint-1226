"""Aggregation-only result and automated-message measurements.

No private reflection text leaves its lookup. Exact completion IDs take
precedence; legacy same-day matches are capped one-to-one, never one note
counted as several written results.
"""
from datetime import timedelta


def as_date(value):
    return {"$convert": {"input": value, "to": "date", "onError": None, "onNull": None}}


def day(value):
    return {"$dateTrunc": {"date": value, "unit": "day", "timezone": "UTC"}}


def measurement_stages(b):
    stages = [
        {"$lookup": {
            "from": "sprint_reflections", "let": {"uid": "$user_id"}, "pipeline": [
                {"$match": {"$expr": {"$and": [
                    {"$ne": ["$$uid", None]}, {"$eq": ["$user_id", "$$uid"]},
                    {"$eq": [{"$type": "$text"}, "string"]},
                    {"$ne": [{"$trim": {"input": {"$convert": {
                        "input": "$text", "to": "string", "onNull": "", "onError": "",
                    }}}}, ""]},
                ]}}},
                {"$set": {"_created": as_date("$created_at")}},
                {"$match": {"$or": [{"_created": None}, {"_created": {"$lt": b["end"]}}]}},
                {"$project": {"_id": 0, "day": day(as_date("$date")), "event": {
                    "$ifNull": ["$completion_event_id", ""],
                }}},
            ], "as": "_written",
        }},
        {"$lookup": {
            "from": "sprint_logs", "let": {"uid": "$user_id"}, "pipeline": [
                {"$match": {"completed": True, "$expr": {"$and": [
                    {"$ne": ["$$uid", None]}, {"$eq": ["$user_id", "$$uid"]},
                ]}}},
                {"$set": {"_date": as_date("$date")}},
                {"$match": {"_date": {"$ne": None, "$lt": b["end"]}}},
                {"$project": {"_id": 0, "day": day("$_date"),
                    "event": {"$ifNull": ["$completion_event_id", ""]},
                    "at": {"$ifNull": [
                        as_date("$started_at"), {"$ifNull": [
                            as_date("$completed_at"),
                            {"$ifNull": [as_date("$created_at"), day("$_date")]},
                        ]},
                    ]},
                }},
            ], "as": "_completion_rows",
        }},
        {"$set": {
            "_written_events": {"$setDifference": ["$_written.event", ["", None]]},
            "_log_events": {"$setDifference": ["$_completion_rows.event", ["", None]]},
        }},
    ]
    # Find the day's FIRST recorded start, including unfinished Sprints, rather
    # than treating a later completion as a fresh return after an intervening
    # reminder. The unified Sprint object often has the actual timer start.
    for collection, owner, date_value in (
        ("sprint_logs", "user_id", "$date"),
        ("sprints", "owner_user_id", "$started_at"),
    ):
        stages.append({"$lookup": {
            "from": collection, "let": {"uid": "$user_id"}, "pipeline": [
                {"$match": {"$expr": {"$and": [
                    {"$ne": ["$$uid", None]}, {"$eq": [f"${owner}", "$$uid"]},
                ]}}},
                {"$project": {"_id": 0, "day": day(as_date(date_value)), "at": {"$ifNull": [
                    as_date("$started_at"), {"$ifNull": [as_date("$completed_at"), as_date("$created_at")]},
                ]}}},
                {"$match": {"day": {"$gte": b["week"], "$lt": b["end"]}, "at": {"$ne": None}}},
                {"$group": {"_id": "$day", "at": {"$min": "$at"}}},
            ], "as": f"_starts_{collection}",
        }})
    stages.append({"$set": {"_starts": {"$concatArrays": ["$_starts_sprint_logs", "$_starts_sprints"]}}})
    # Existing logs are reused, not rewritten or backfilled. Reservations and
    # failed/disabled sends do not qualify; queued SMS means provider acceptance.
    sources = [
        ("automated_message_sends", {"status": "accepted", "channel": {"$in": ["email", "sms"]}}),
        ("sms_reminder_log", {"status": {"$in": ["queued", "accepted", "sending", "sent", "delivered"]},
                              "sid": {"$nin": [None, ""]}}),
        ("email_nudge_log", {"status": "sent"}),
        ("cowork_reminder_log", {"status": {"$in": ["queued", "accepted", "sending", "sent", "delivered"]}}),
        ("circle_email_deliveries", {"status": "sent"}),
        ("cowork_match_notified", {"status": "sent"}),
        ("meeting_report_deliveries", {"status": "sent"}),
        ("meeting_report_digest_log", {"status": "sent"}),
    ]
    for index, (collection, success) in enumerate(sources):
        uid_field = "$recipient_user_id" if collection == "meeting_report_deliveries" else "$user_id"
        identity = {"$and": [{"$ne": ["$$uid", None]}, {"$eq": [uid_field, "$$uid"]}]}
        if collection == "automated_message_sends":
            identity = {"$or": [identity, {"$and": [
                {"$eq": [{"$ifNull": ["$user_id", None]}, None]},
                {"$ne": ["$$email", ""]}, {"$eq": ["$recipient_email", "$$email"]},
            ]}]}
        stages.append({"$lookup": {
            "from": collection, "let": {"uid": "$user_id", "email": {"$toLower": {"$trim": {
                "input": {"$convert": {"input": "$email", "to": "string", "onError": "", "onNull": ""}},
            }}}},
            "pipeline": [
                {"$match": {**success, "$expr": identity}},
                {"$project": {"_id": 0, "at": as_date("$sent_at")}},
                {"$match": {"at": {"$gte": b["week"] - timedelta(days=1), "$lt": b["end"]}}},
            ], "as": f"_messages_{index}",
        }})
    stages.append({"$set": {"_messages": {"$concatArrays": [
        f"$_messages_{i}" for i in range(len(sources))
    ]}}})

    # $let scopes are intentionally nested: sibling vars cannot refer to one
    # another in Mongo. Match known event IDs across dates (local-day labels can
    # differ), then allow same-day fallback only where at least one ID is absent.
    stats = {"$let": {"vars": {
        "logs": {"$filter": {"input": "$_completion_rows", "as": "r", "cond": {"$eq": ["$$r.day", "$$d.day"]}}},
        "refs": {"$filter": {"input": "$_written", "as": "r", "cond": {"$and": [
            {"$eq": ["$$r.day", "$$d.day"]}, {"$not": [{"$in": ["$$r.event", "$_log_events"]}]},
        ]}}},
    }, "in": {"$let": {"vars": {
        "exact": {"$size": {"$setIntersection": [
            {"$map": {"input": "$$logs", "as": "r", "in": "$$r.event"}}, "$_written_events",
        ]}},
        "unkeyed": {"$size": {"$filter": {"input": "$$logs", "as": "r", "cond": {
            "$in": ["$$r.event", ["", None]],
        }}}},
        "keyed_refs": {"$size": {"$filter": {"input": "$$refs", "as": "r", "cond": {
            "$not": [{"$in": ["$$r.event", ["", None]]}],
        }}}},
        "unkeyed_refs": {"$size": {"$filter": {"input": "$$refs", "as": "r", "cond": {
            "$in": ["$$r.event", ["", None]],
        }}}},
        "first": {"$ifNull": [{"$min": {"$map": {
            "input": {"$filter": {"input": "$_starts", "as": "s", "cond": {"$eq": ["$$s._id", "$$d.day"]}}},
            "as": "s", "in": "$$s.at",
        }}}, "$$d.day"]},
    }, "in": {"$let": {"vars": {"legacy": {"$min": ["$$unkeyed", "$$keyed_refs"]}},
        "in": {"$mergeObjects": ["$$d", {
            "results": {"$add": ["$$exact", "$$legacy", {"$min": [
                "$$unkeyed_refs", {"$subtract": ["$$d.count", {"$add": ["$$exact", "$$legacy"]}]},
            ]}]},
            "after_reminder": {"$gt": [{"$size": {"$filter": {
                "input": "$_messages", "as": "m", "cond": {"$and": [
                    {"$gte": ["$$m.at", {"$dateSubtract": {"startDate": "$$first", "unit": "hour", "amount": 24}}]},
                    {"$lt": ["$$m.at", "$$first"]},
                ]},
            }}}, 0]},
        }]},
    }}}}}}
    stages.extend([
        {"$set": {"_measured_days": {"$map": {"input": "$_days", "as": "d", "in": stats}}}},
        {"$set": {
            "_measured_week": {"$filter": {"input": "$_measured_days", "as": "d", "cond": {"$and": [
                {"$gte": ["$$d.day", b["week"]]}, {"$lt": ["$$d.day", b["end"]]},
            ]}}},
            "_strict_days": {"$filter": {"input": "$_measured_days", "as": "d", "cond": {"$and": [
                {"$gte": ["$$d.day", {"$dateAdd": {"startDate": "$_activation", "unit": "day", "amount": 21}}]},
                {"$lt": ["$$d.day", {"$dateAdd": {"startDate": "$_activation", "unit": "day", "amount": 28}}]},
                {"$gt": ["$$d.results", 0]},
            ]}}},
        }},
        {"$set": {
            "_results_written": {"$sum": "$_measured_week.results"},
            "_reminder_days": {"$size": {"$filter": {"input": "$_measured_week", "as": "d", "cond": "$$d.after_reminder"}}},
            "_week4_strict": {"$and": ["$_week4_qualifying", {"$gte": [{"$size": "$_strict_days"}, 3]}]},
        }},
    ])
    return stages

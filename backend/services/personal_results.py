"""Private personal Results shared by Today and its matching Results view."""
from datetime import datetime, timedelta, timezone
from math import isfinite
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def timestamp(value):
    try:
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
    except (ValueError, TypeError):
        return None


def minutes(value):
    try:
        number = float(value)
        return max(0, number) if isfinite(number) else 0
    except (ValueError, TypeError):
        return 0


def period_bounds(user, period, now=None):
    try:
        zone = ZoneInfo(user.get("timezone") or "America/Chicago")
    except (ZoneInfoNotFoundError, TypeError):
        zone = ZoneInfo("America/Chicago")
    local = (now or datetime.now(timezone.utc)).astimezone(zone)
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "week":
        start -= timedelta(days=start.weekday())
    end = start + timedelta(days=7 if period == "week" else 1)
    return start, end, local


def union_seconds(intervals):
    total, previous_end = 0, None
    for start, end in sorted(intervals):
        total += max(0, (end - max(start, previous_end or start)).total_seconds())
        previous_end = max(previous_end or end, end)
    return total


def summarize(user, period, logs, commitments, now=None):
    start, end, local = period_bounds(user, period, now)
    zone = start.tzinfo
    cutoff = min(end.astimezone(timezone.utc), local.astimezone(timezone.utc))
    daily = {}
    for i in range((end.date() - start.date()).days):
        day = (start + timedelta(days=i)).date().isoformat()
        daily[day] = {"date": day, "sprints_completed": 0, "commitments_completed": 0, "focus_minutes": 0}
    seen, history, intervals, unplaced = set(), [], [], {}
    for index, log in enumerate(logs):
        if not log.get("completed"):
            continue
        finished = timestamp(log.get("completed_at") or log.get("created_at"))
        if not finished or not start <= finished.astimezone(zone) < end or finished > cutoff:
            continue
        # Retry/recovery writers retain these identities. Do not merge distinct
        # sessions merely because they share a title, slot or completion time.
        identity = str(log.get("completion_event_id") or log.get("log_id") or log.get("id") or log.get("_id") or f"row-{index}")
        if identity in seen:
            continue
        seen.add(identity)
        day = finished.astimezone(zone).date().isoformat()
        duration = minutes(log.get("duration_minutes"))
        daily[day]["sprints_completed"] += 1
        history.append({"id": identity, "completed_at": finished.isoformat(),
                        "duration_minutes": duration, "title": log.get("commitment_title") or log.get("task_title") or "Sprint"})
        # Only place recorded focus in wall time when the record supports it.
        # Quick-complete sets started_at == completed_at; pauses may leave gaps.
        # Neither is evidence that duration_minutes describes a continuous span.
        recorded = []
        for span in log.get("focus_intervals") or []:
            if not isinstance(span, dict):
                continue
            left, right = timestamp(span.get("started_at")), timestamp(span.get("ended_at"))
            if left and right and right > left:
                recorded.append((max(left, start.astimezone(timezone.utc)), min(right, cutoff)))
        began = timestamp(log.get("started_at"))
        if not recorded and began and duration > 0 and 0 < (finished - began).total_seconds() and abs((finished - began).total_seconds() - duration * 60) <= 2:
            recorded = [(max(began, start.astimezone(timezone.utc)), finished)]
        recorded = [(a, b) for a, b in recorded if b > a]
        if recorded:
            # Never exceed the recorded focus duration, even if historical
            # interval metadata is inconsistent.
            remaining = duration * 60
            for left, right in sorted(recorded):
                right = min(right, left + timedelta(seconds=remaining))
                if right > left:
                    intervals.append((left, right))
                    remaining -= (right - left).total_seconds()
        else:
            unplaced[day] = unplaced.get(day, 0) + duration
    completed_ids = set()
    for index, item in enumerate(commitments):
        if not (item.get("completed") or item.get("status") in ("done", "completed")):
            continue
        finished = timestamp(item.get("completed_at") or item.get("completedAt"))
        identity = str(item.get("id") or item.get("_id") or f"row-{index}")
        if finished and start <= finished.astimezone(zone) < end and finished <= cutoff and identity not in completed_ids:
            completed_ids.add(identity)
            daily[finished.astimezone(zone).date().isoformat()]["commitments_completed"] += 1
    for day, row in daily.items():
        left = datetime.fromisoformat(day).replace(tzinfo=zone).astimezone(timezone.utc)
        right = (datetime.fromisoformat(day).replace(tzinfo=zone) + timedelta(days=1)).astimezone(timezone.utc)
        spans = [(max(a, left), min(b, right)) for a, b in intervals if a < right and b > left]
        row["focus_minutes"] = round(union_seconds(spans) / 60 + unplaced.get(day, 0), 2)
    goal = user.get("weekly_sprint_goal")
    goal = goal if isinstance(goal, int) and not isinstance(goal, bool) and goal > 0 else None
    return {"period": period, "start_date": start.date().isoformat(),
            "end_date": end.date().isoformat(), "timezone": str(zone),
            "sprints_completed": len(seen), "commitments_completed": len(completed_ids),
            "focus_minutes": round(sum(row["focus_minutes"] for row in daily.values()), 2),
            "weekly_goal": goal, "history": sorted(history, key=lambda row: row["completed_at"], reverse=True),
            "daily": list(daily.values())}


async def personal_results_for(db, user, period, now=None):
    start, end, _ = period_bounds(user, period, now)
    def recorded_range(primary, fallback):
        converted = {"$convert": {"input": {"$ifNull": [f"${primary}", f"${fallback}"]},
                                 "to": "date", "onError": None, "onNull": None}}
        return {"$and": [{"$gte": [converted, start]}, {"$lt": [converted, end]}]}
    # Scope identity on the server, never from query/body fields. Iterate the
    # whole bounded period instead of silently truncating at an arbitrary cap.
    logs = [row async for row in db.sprint_logs.find(
        {"user_id": user["user_id"], "completed": True,
         "$expr": recorded_range("completed_at", "created_at")},
        {"completed": 1, "completed_at": 1, "created_at": 1, "started_at": 1,
         "duration_minutes": 1, "focus_intervals": 1, "completion_event_id": 1,
         "log_id": 1, "id": 1, "commitment_title": 1, "task_title": 1})]
    commitments = [row async for row in db.commitments.find(
        {"user_id": user["user_id"],
         "$or": [{"completed": True}, {"status": {"$in": ["done", "completed"]}}],
         "$expr": recorded_range("completed_at", "completedAt")},
        {"id": 1, "completed": 1, "status": 1, "completed_at": 1, "completedAt": 1})]
    return summarize(user, period, logs, commitments, now)

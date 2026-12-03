"""Personal ultradian rhythm detection from sprint history.

Deterministic (no LLM): buckets a user's sprint logs by user-local hour of day
and finds their strongest / weakest focus windows. Consumed by the Friday
Results email insight prompt and (later) in-app suggestions.

Design notes:
- Counts source of truth is db.sprint_logs with completed=True (user.total_sprints
  is a phantom counter, never use it).
- started_at is stored as an ISO string by the live start path, but this module
  accepts datetime objects too (defensive against legacy rows).
- Recovery-phase logs are excluded; only execution sprints describe focus.
- Timezone resolution mirrors weekly_results_email.py: user["timezone"] with an
  America/New_York fallback on missing/invalid values.
"""

from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

DEFAULT_TZ = "America/New_York"
MIN_SAMPLE = 10          # completed sprints needed before we claim a pattern
WINDOW_HOURS = 3         # sliding window width for best/worst detection
MIN_WINDOW_COMPLETED = 3  # a "best window" must have at least this many completions
MIN_WINDOW_STARTED = 3   # a "worst window" needs this many attempts to be meaningful

# Coarse day-part buckets (user-local hours, [start, end) )
DAY_PARTS = [
    ("morning", 5, 12),
    ("afternoon", 12, 17),
    ("evening", 17, 22),
    ("night", 22, 29),  # 22:00–05:00, hours >= 24 wrap
]


def _resolve_tz(tz_name: Optional[str]) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or DEFAULT_TZ)
    except Exception:
        return ZoneInfo(DEFAULT_TZ)


def _parse_dt(value: Any) -> Optional[datetime]:
    """Accept ISO strings or datetime objects; return an aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value)
        except ValueError:
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _fmt_hour(hour: int) -> str:
    h = hour % 24
    if h == 0:
        return "12am"
    if h < 12:
        return f"{h}am"
    if h == 12:
        return "12pm"
    return f"{h - 12}pm"


def _window_label(start_hour: int, end_hour: int) -> str:
    return f"{_fmt_hour(start_hour)}\u2013{_fmt_hour(end_hour)}"


def compute_rhythm_stats(
    logs: List[Dict[str, Any]],
    tz_name: Optional[str],
    now: Optional[datetime] = None,
    weeks: int = 8,
) -> Dict[str, Any]:
    """Compute rhythm stats from raw sprint_log dicts.

    Pure function: pass logs (any superset; filtered here), the user's IANA tz
    name, and optionally a fixed `now` for testability.
    """
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    since = now - timedelta(weeks=weeks)
    tz = _resolve_tz(tz_name)

    by_hour: Dict[int, Dict[str, int]] = {}
    total_started = 0
    total_completed = 0

    for log in logs:
        if (log.get("phase") or "execution") == "recovery":
            continue
        started_at = _parse_dt(log.get("started_at"))
        if started_at is None or started_at < since or started_at > now:
            continue
        local_hour = started_at.astimezone(tz).hour
        bucket = by_hour.setdefault(local_hour, {"started": 0, "completed": 0})
        bucket["started"] += 1
        total_started += 1
        if log.get("completed") is True:
            bucket["completed"] += 1
            total_completed += 1

    # Coarse day-part completion counts (for the LLM prompt).
    day_parts: Dict[str, Dict[str, int]] = {}
    for name, start, end in DAY_PARTS:
        started = completed = 0
        for h in range(start, end):
            b = by_hour.get(h % 24)
            if b:
                started += b["started"]
                completed += b["completed"]
        day_parts[name] = {"started": started, "completed": completed}

    sufficient = total_completed >= MIN_SAMPLE

    best_window = None
    worst_window = None
    if sufficient:
        candidates = []
        for start in range(0, 24):
            hours = [(start + i) % 24 for i in range(WINDOW_HOURS)]
            started = sum(by_hour.get(h, {}).get("started", 0) for h in hours)
            completed = sum(by_hour.get(h, {}).get("completed", 0) for h in hours)
            rate = (completed / started) if started else 0.0
            candidates.append({
                "start_hour": start,
                "end_hour": (start + WINDOW_HOURS) % 24,
                "label": _window_label(start, start + WINDOW_HOURS),
                "started": started,
                "completed": completed,
                "completion_rate": round(rate, 3),
            })

        eligible_best = [c for c in candidates if c["completed"] >= MIN_WINDOW_COMPLETED]
        if eligible_best:
            best_window = max(
                eligible_best,
                key=lambda c: (c["completed"], c["completion_rate"]),
            )

        eligible_worst = [
            c for c in candidates
            if c["started"] >= MIN_WINDOW_STARTED
            and (best_window is None or c["start_hour"] != best_window["start_hour"])
        ]
        if eligible_worst:
            worst_window = min(
                eligible_worst,
                key=lambda c: (c["completion_rate"], -c["started"]),
            )
            # A "weak spot" that completes nearly everything isn't a weak spot.
            if worst_window["completion_rate"] >= 0.8:
                worst_window = None

    return {
        "weeks_analyzed": weeks,
        "timezone": str(tz),
        "total_started": total_started,
        "total_completed": total_completed,
        "sufficient_data": sufficient,
        "by_hour": {h: dict(b) for h, b in sorted(by_hour.items())},
        "day_parts": day_parts,
        "best_window": best_window,
        "worst_window": worst_window,
    }


async def get_user_rhythm_stats(db, user: Dict[str, Any], weeks: int = 8) -> Dict[str, Any]:
    """Fetch this user's recent sprint logs and compute rhythm stats.

    Fetches by user_id only and filters dates in Python, started_at is stored
    as an ISO string on the live path but legacy rows may hold BSON dates, and
    a typed Mongo range query would silently skip the other type.
    """
    cursor = db.sprint_logs.find(
        {"user_id": user["user_id"]},
        {"_id": 0, "started_at": 1, "completed": 1, "phase": 1},
    ).sort("created_at", -1).limit(3000)
    logs = await cursor.to_list(3000)
    return compute_rhythm_stats(logs, user.get("timezone"), weeks=weeks)

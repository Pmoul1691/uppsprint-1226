"""Fixed-week, leader-scoped summaries. No individual work leaves this service."""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

MIN_CONTRIBUTORS = 5
MAX_MEMBERS = 10000


def as_utc(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def leader_scope(team, user):
    # Reuse the existing hierarchy and its legacy-account compatibility rules.
    from routes.teams import _business_setup, resolve_account_level
    setup = _business_setup(team)
    uid = user["user_id"]
    sponsored = set(team.get("member_user_ids") or [])
    if user.get("team_id") != team["team_id"] or uid not in sponsored | {team.get("team_lead_user_id")}:
        raise HTTPException(403, "Business leadership access required")
    if not setup.get("complete"):
        raise HTTPException(409, "Complete business setup before viewing the weekly report.")
    flags = setup.get("visibility") or {}
    owner = uid == team.get("team_lead_user_id")
    organization_lead = uid in (setup.get("organization_leader_user_ids") or [])
    units = setup.get("teams") or []
    led_units = {u.get("team_unit_id") for u in units if uid in (u.get("lead_user_ids") or [])}
    groups = setup.get("groups") or []
    facilitator = any(uid in (g.get("facilitator_user_ids") or []) for g in groups)
    if not (owner or organization_lead or led_units or facilitator):
        raise HTTPException(403, "Business leadership access required")
    allowed = set()
    level = resolve_account_level(team)
    for group in groups:
        direct = uid in (group.get("facilitator_user_ids") or [])
        unit = group.get("team_unit_id")
        # Higher scopes follow real hierarchy edges and every visibility gate.
        unit_exists = unit in {u.get("team_unit_id") for u in units}
        team_access = unit_exists and flags.get("share_group_progress_with_team") and (
            unit in led_units or (owner and level in ("team", "organization"))
        )
        organization_access = (
            level == "organization" and (owner or organization_lead) and unit_exists
            and flags.get("share_group_progress_with_team")
            and flags.get("share_team_progress_with_organization")
        )
        group_owner = owner and level == "group"
        if flags.get("share_individual_progress_with_group") and (direct or team_access or organization_access or group_owner):
            allowed.update(group.get("member_user_ids") or [])
            allowed.update(group.get("facilitator_user_ids") or [])
    return sorted(allowed & sponsored), "Your sponsored members" if owner else "Your assigned groups"


def week_window(now, tz_name):
    tz = ZoneInfo(tz_name)
    local = now.astimezone(tz)
    this_monday = (local - timedelta(days=local.weekday())).date()
    end = datetime.combine(this_monday, datetime.min.time(), tzinfo=tz)
    start = datetime.combine(this_monday - timedelta(days=7), datetime.min.time(), tzinfo=tz)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


async def account_timezone(database, team):
    owner = await database.users.find_one(
        {"user_id": team.get("team_lead_user_id")}, {"timezone": 1, "_id": 0}
    )
    name = team.get("timezone") or (owner or {}).get("timezone") or "America/Chicago"
    try:
        ZoneInfo(name)
    except (ValueError, KeyError, TypeError):
        name = "America/Chicago"
    return name


async def _cohort(database, team, ids, start):
    if len(ids) > MAX_MEMBERS:
        raise HTTPException(503, "This group is too large to report safely right now.")
    users = await database.users.find(
        {"user_id": {"$in": ids}, "team_id": team["team_id"]},
        {"user_id": 1, "email": 1, "_id": 0},
    ).to_list(MAX_MEMBERS + 1)
    joined = {}
    # An accepted seat invitation gives a defensible sponsorship start date.
    invitations = await database.team_invites.find(
        {"team_id": team["team_id"], "status": "accepted"},
        {"email": 1, "accepted_at": 1, "_id": 0},
    ).to_list(MAX_MEMBERS + 1)
    if len(invitations) > MAX_MEMBERS:
        raise HTTPException(503, "Membership history is too large to report safely right now.")
    for invitation in invitations:
        at = as_utc(invitation.get("accepted_at"))
        email = (invitation.get("email") or "").lower()
        if at and (email not in joined or at > joined[email]):
            joined[email] = at
    account_start = as_utc(team.get("created_at")) or start
    return {
        user["user_id"]: max(account_start, joined.get((user.get("email") or "").lower(), account_start))
        for user in users
    }


async def _activity(database, cohort, start, end):
    """Aggregate only timestamps/numeric duration, never titles, notes, or profiles."""
    groups = {}
    for name in ("sprint_logs", "commitments"):
        pipeline = [
            {"$match": {"user_id": {"$in": list(cohort)}, "completed": True}},
            {"$project": {
                "user_id": 1,
                "at": {"$convert": {"input": "$completed_at", "to": "date", "onError": None, "onNull": None}},
                "minutes": {"$convert": {"input": "$duration_minutes", "to": "double", "onError": None, "onNull": None}},
            }},
            {"$match": {"at": {"$gte": start, "$lt": end}}},
            {"$group": {"_id": {"user_id": "$user_id", "at": "$at"}, "n": {"$sum": 1},
                        "minutes": {"$sum": {"$cond": [
                            {"$and": [{"$gte": ["$minutes", 1]}, {"$lte": ["$minutes", 180]}]},
                            "$minutes", 0,
                        ]}},
                        "duration_n": {"$sum": {"$cond": [
                            {"$and": [{"$gte": ["$minutes", 1]}, {"$lte": ["$minutes", 180]}]}, 1, 0,
                        ]}}}},
        ]
        # A bounded result is an explicit failure, never a partial-looking total.
        rows = await database[name].aggregate(pipeline, maxTimeMS=10000).to_list(100001)
        if len(rows) > 100000:
            raise HTTPException(503, "Activity volume is too large to report safely right now.")
        per_user = {}
        for row in rows:
            uid, at = row["_id"]["user_id"], as_utc(row["_id"]["at"])
            if at < cohort[uid]:
                continue
            record = per_user.setdefault(uid, {"n": 0, "minutes": 0, "duration_n": 0})
            record["n"] += row["n"]
            record["minutes"] += row["minutes"]
            record["duration_n"] += row["duration_n"]
        groups[name] = per_user
    return groups


def protected_metrics(activity, previous, member_count):
    sprints, commitments = activity["sprint_logs"], activity["commitments"]
    participants = set(sprints) | set(commitments)
    if len(participants) < MIN_CONTRIBUTORS:
        return None, None
    previous_participants = set(previous["sprint_logs"]) | set(previous["commitments"])
    repeat = participants & previous_participants
    tracked = [row for row in sprints.values() if row["duration_n"] > 0]
    metrics = {
        "sponsored_members": member_count,
        "participating_members": len(participants),
        "participation_percent": round(100 * len(participants) / member_count) if member_count else 0,
        "sprints_completed": sum(row["n"] for row in sprints.values()) if len(sprints) >= MIN_CONTRIBUTORS else None,
        "active_focus_minutes": round(sum(row["minutes"] for row in tracked)) if len(tracked) >= MIN_CONTRIBUTORS else None,
        "commitments_completed": sum(row["n"] for row in commitments.values()) if len(commitments) >= MIN_CONTRIBUTORS else None,
        "repeat_participants": len(repeat) if len(repeat) >= MIN_CONTRIBUTORS else None,
    }
    prior_sprints, prior_commitments = previous["sprint_logs"], previous["commitments"]
    comparison = {
        "participating_members_change": len(participants) - len(previous_participants) if len(previous_participants) >= MIN_CONTRIBUTORS else None,
        "sprints_completed_change": (
            metrics["sprints_completed"] - sum(row["n"] for row in prior_sprints.values())
            if metrics["sprints_completed"] is not None and len(prior_sprints) >= MIN_CONTRIBUTORS else None
        ),
        "commitments_completed_change": (
            metrics["commitments_completed"] - sum(row["n"] for row in prior_commitments.values())
            if metrics["commitments_completed"] is not None and len(prior_commitments) >= MIN_CONTRIBUTORS else None
        ),
    }
    return metrics, comparison


async def get_report(database, team, user, *, now=None):
    ids, scope_label = leader_scope(team, user)
    tz_name = await account_timezone(database, team)
    now = now or datetime.now(timezone.utc)
    start, end = week_window(now, tz_name)
    previous_start, _ = week_window(start, tz_name)
    cohort = await _cohort(database, team, ids, previous_start)
    fingerprint = hashlib.sha256(json.dumps({
        "timezone": tz_name,
        "members": [(uid, floor.isoformat()) for uid, floor in sorted(cohort.items())],
    }).encode()).hexdigest()
    week_id = start.astimezone(ZoneInfo(tz_name)).date().isoformat()
    key = f"{team['team_id']}:{user['user_id']}:{week_id}"
    snapshot = await database.leader_weekly_reports.find_one({"_id": key})
    if snapshot is None:
        current = await _activity(database, cohort, start, end)
        # Preserve local calendar-week boundaries through DST.
        previous = await _activity(database, cohort, previous_start, start)
        metrics, comparison = protected_metrics(current, previous, len(cohort))
        snapshot = {
            "_id": key, "cohort_fingerprint": fingerprint,
            "metrics": metrics, "comparison": comparison,
            "created_at": datetime.now(timezone.utc),
        }
        try:
            await database.leader_weekly_reports.insert_one(snapshot)
        except DuplicateKeyError:
            snapshot = await database.leader_weekly_reports.find_one({"_id": key})
    changed = snapshot["cohort_fingerprint"] != fingerprint
    metrics = None if changed else snapshot["metrics"]
    tz = ZoneInfo(tz_name)
    report = {
        "account_name": team.get("team_name") or "Your group",
        "scope_label": scope_label,
        "period": {"start": start.isoformat(), "end": end.isoformat(), "timezone": tz_name, "week_id": week_id,
                   "label": f"{start.astimezone(tz).strftime('%b %-d')} to {(end.astimezone(tz) - timedelta(days=1)).strftime('%b %-d, %Y')}"},
        "privacy": {
            "suppressed": metrics is None, "minimum_contributors": MIN_CONTRIBUTORS,
            "message": (
                "Your reporting group changed. This week's figures are hidden to protect member privacy."
                if changed else
                "Figures appear only when at least five members contributed. Each activity total also needs five contributors."
            ),
        },
        "metrics": metrics,
        "comparison": None if metrics is None else snapshot["comparison"],
        "email": {"enabled": (user.get("notifications") or {}).get("team_scoreboard") is not False,
                  "schedule": f"Mondays at 8 AM ({tz_name})", "settings_url": "/settings/notifications"},
        "definitions": [
            "Participation means completing at least one Sprint or Commitment during the reported week.",
            "Repeat participation means contributing in both this week and the previous week.",
            "Focus time uses recorded Sprint minutes only. Missing or invalid durations are not estimated.",
            "This is combined app activity for current sponsored members, not a measure of sales results.",
            "No names, work titles, coaching content, daily breakdowns, or individual rankings are included.",
        ],
    }
    return report

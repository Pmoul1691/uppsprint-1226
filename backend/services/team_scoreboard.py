"""Weekly leader email entry points.

Automated delivery uses the privacy-protected report. The older rendering
helpers remain here for historical compatibility tests, not email delivery.
"""

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

from db import db as _db

SCOREBOARD_WEEKDAY = 4  # Friday (Mon=0)
SCOREBOARD_HOUR = 16    # 4 PM local


async def get_admins_for_team_scoreboard() -> List[Dict[str, Any]]:
    """Return active team-lead user docs where it's Friday 4pm in their tz."""
    utc_now = datetime.now(timezone.utc)
    teams = await _db.teams.find(
        {"status": {"$in": ["active", "trialing"]}},
        {"_id": 0},
    ).to_list(1000)

    out = []
    for team in teams:
        lead_id = team.get("team_lead_user_id")
        if not lead_id:
            continue
        lead = await _db.users.find_one({"user_id": lead_id}, {"_id": 0})
        if not lead or not lead.get("email"):
            continue
        if lead.get("notifications", {}).get("team_scoreboard") is False:
            continue
        tz_str = lead.get("timezone", "America/New_York")
        try:
            local = utc_now.astimezone(ZoneInfo(tz_str))
            if local.weekday() == SCOREBOARD_WEEKDAY and local.hour == SCOREBOARD_HOUR:
                out.append({"lead": lead, "team": team})
        except Exception:
            continue
    return out


async def _build_member_rows(team: Dict[str, Any]) -> List[Dict[str, Any]]:
    member_ids = team.get("member_user_ids", [])
    if not member_ids:
        return []
    users = await _db.users.find(
        {"user_id": {"$in": member_ids}},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1, "current_streak": 1},
    ).to_list(length=None)

    # Sprint completions this week.
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    sprint_pipeline = [
        {"$match": {"user_id": {"$in": member_ids}, "completed": True, "completed_at": {"$gte": week_ago}}},
        {"$group": {"_id": "$user_id", "n": {"$sum": 1}}},
    ]
    sprint_rows = {r["_id"]: r["n"] for r in await _db.sprint_logs.aggregate(sprint_pipeline).to_list(length=None)}

    commit_pipeline = [
        {"$match": {"user_id": {"$in": member_ids}, "completed": True, "completed_at": {"$gte": week_ago}}},
        {"$group": {"_id": "$user_id", "n": {"$sum": 1}}},
    ]
    commit_rows = {r["_id"]: r["n"] for r in await _db.commitments.aggregate(commit_pipeline).to_list(length=None)}

    rows = []
    for u in users:
        uid = u["user_id"]
        rows.append({
            "name": u.get("name") or (u.get("email") or "").split("@")[0],
            "email": u.get("email"),
            "sprints": sprint_rows.get(uid, 0),
            "commitments": commit_rows.get(uid, 0),
            "streak": u.get("current_streak", 0),
        })
    rows.sort(key=lambda r: (-r["sprints"], -r["commitments"], -r["streak"]))
    return rows


async def _build_room_digest(team: Dict[str, Any]) -> Dict[str, Any]:
    """Aggregate this team's Sprint Room + Sprint Sync activity for the week.

    Surfaces three numbers that matter for the team lead:
      - Rooms held (sprint_rooms docs)
      - Total participant-joins (sum of joined_user_ids across rooms)
      - Sprint Syncs proposed
    """
    week_ago_iso = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    week_ago_date = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")

    try:
        rooms = await _db.sprint_rooms.find(
            {"team_id": team["team_id"], "date": {"$gte": week_ago_date, "$lte": today_str}},
            {"_id": 0, "joined_user_ids": 1, "sprint_slot": 1},
        ).to_list(length=200)
    except Exception:
        rooms = []

    try:
        sync_count = await _db.sprint_syncs.count_documents({
            "team_id": team["team_id"],
            "created_at": {"$gte": week_ago_iso},
        })
    except Exception:
        sync_count = 0

    total_joins = sum(len(r.get("joined_user_ids", []) or []) for r in rooms)
    slot_distribution: Dict[int, int] = {}
    for r in rooms:
        s = r.get("sprint_slot")
        if s:
            slot_distribution[s] = slot_distribution.get(s, 0) + 1

    return {
        "rooms_held": len(rooms),
        "total_joins": total_joins,
        "sync_count": sync_count,
        "slot_distribution": slot_distribution,
    }


def _render_html(team_name: str, lead_name: str, rows: List[Dict[str, Any]], room_digest: Optional[Dict[str, Any]] = None) -> str:
    """Hand-rolled minimal HTML, no Jinja dependency, no em-dashes."""
    total_sprints = sum(r["sprints"] for r in rows)
    total_commits = sum(r["commitments"] for r in rows)
    leader = rows[0] if rows else None
    weakest = rows[-1] if len(rows) > 1 else None

    body_rows = []
    for r in rows:
        body_rows.append(
            f"<tr>"
            f"<td style='padding:8px;border-bottom:1px solid #2a2a2a;'>{r['name']}</td>"
            f"<td style='padding:8px;text-align:right;border-bottom:1px solid #2a2a2a;'>{r['sprints']}</td>"
            f"<td style='padding:8px;text-align:right;border-bottom:1px solid #2a2a2a;'>{r['commitments']}</td>"
            f"<td style='padding:8px;text-align:right;border-bottom:1px solid #2a2a2a;'>{r['streak']}</td>"
            f"</tr>"
        )

    headline = "Solid week." if total_sprints >= len(rows) * 10 else "Light week."
    leader_line = (
        f"<p style='color:#C5A059;font-weight:600;'>{leader['name']} led the room with {leader['sprints']} sprints.</p>"
        if leader and leader["sprints"] > 0 else ""
    )
    weakest_line = (
        f"<p style='color:#888;'>Lightest engagement: {weakest['name']} ({weakest['sprints']} sprints). Nudge them on Monday.</p>"
        if weakest and weakest["sprints"] < (leader["sprints"] if leader else 0) else ""
    )

    # Daily Room Digest, Sprint Room + Sprint Sync rollup, if available.
    room_block = ""
    if room_digest:
        rooms_held = room_digest.get("rooms_held", 0)
        total_joins = room_digest.get("total_joins", 0)
        sync_count = room_digest.get("sync_count", 0)
        if rooms_held or sync_count:
            line = "The team showed up for each other." if total_joins >= len(rows) * 2 else "Some sprinted together, most still solo."
            room_block = f"""
  <div style="background:#1A1A1A;border-radius:12px;padding:20px;margin:24px 0;border-left:3px solid #C5A059;">
    <p style="color:#C5A059;letter-spacing:.2em;text-transform:uppercase;font-size:10px;margin:0 0 8px;">Coworking</p>
    <p style="margin:0 0 6px;font-size:18px;font-weight:600;">
      {rooms_held} Sprint Room{'s' if rooms_held != 1 else ''} held · {total_joins} member-join{'s' if total_joins != 1 else ''} · {sync_count} sync{'s' if sync_count != 1 else ''} proposed
    </p>
    <p style="margin:0;color:#888;font-size:13px;">{line}</p>
  </div>"""

    return f"""
<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#0F0F0F;color:#fff;font-family:Inter,Arial,sans-serif;">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;">
  <p style="color:#C5A059;letter-spacing:.2em;text-transform:uppercase;font-size:11px;margin:0 0 12px;">Friday Scoreboard</p>
  <h1 style="font-size:26px;margin:0 0 4px;">{team_name}</h1>
  <p style="color:#aaa;margin:0 0 24px;">Hey {lead_name}. Here is the read on your room this week.</p>

  <div style="background:#1A1A1A;border-radius:12px;padding:20px;margin-bottom:24px;">
    <p style="margin:0 0 6px;font-size:14px;color:#888;">{headline}</p>
    <p style="margin:0;font-size:22px;font-weight:700;">
      {total_sprints} sprints · {total_commits} commitments this week
    </p>
  </div>

  {leader_line}
  {weakest_line}
  {room_block}

  <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#1A1A1A;border-radius:12px;overflow:hidden;">
    <thead>
      <tr style="background:#141414;color:#C5A059;text-transform:uppercase;font-size:11px;letter-spacing:.15em;">
        <th style="padding:10px 8px;text-align:left;">Member</th>
        <th style="padding:10px 8px;text-align:right;">Sprints</th>
        <th style="padding:10px 8px;text-align:right;">Commits</th>
        <th style="padding:10px 8px;text-align:right;">Streak</th>
      </tr>
    </thead>
    <tbody>{''.join(body_rows)}</tbody>
  </table>

  <a href="https://upsprint.io/team" style="display:inline-block;margin-top:12px;background:#C5A059;color:#000;font-weight:700;padding:12px 20px;border-radius:999px;text-decoration:none;">Open the team room</a>

  <p style="color:#666;font-size:11px;margin-top:32px;">You are receiving this because you lead a team on <span style="color:#C15E5F;">UpSprint.io</span>. <a style="color:#888;" href="https://upsprint.io/settings/notifications">Manage notifications</a></p>
</div>
</body></html>
"""


async def send_team_scoreboard(lead: Dict[str, Any], team: Dict[str, Any]) -> bool:
    """Compatibility entry point: all automated leader mail is aggregate-only."""
    from services.leader_weekly_email import send_report
    return await send_report(_db, team, lead)


async def run_team_scoreboard_round() -> Dict[str, int]:
    """Existing hourly scheduler, Monday 8 AM account-local, deduplicated."""
    from services.leader_weekly_email import run_round
    return await run_round(_db)

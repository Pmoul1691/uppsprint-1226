"""
Coworking, the unified surface that ties together Sprint Rooms, Sprint Syncs,
the team's daily rhythm, and a feed of recent completed work with reactions.

Phase 2 backend. Keeps the existing /api/sprint-rooms and /api/sprint-syncs
endpoints, this module just AGGREGATES + adds reactions + the team feed.
"""

from __future__ import annotations

import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
router = APIRouter(tags=["coworking"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]

# Mirror of SPRINT_WINDOWS, kept in lockstep with sprint_rooms.py.
from sprint_windows import SPRINT_WINDOWS, SPRINT_LABELS

ALLOWED_REACTIONS = {"fire", "target", "muscle"}


def _last_ended_sprint(local_now: datetime) -> Optional[Dict[str, Any]]:
    """Find the most recent sprint slot whose END is within the last 60 minutes
    of local_now. Returns dict {slot, label, ended_at_iso, minutes_since_end,
    just_ended} or None if no sprint ended recently.
    `just_ended` = within 30 min, used to auto-show the recap modal.
    """
    candidates: List[Dict[str, Any]] = []
    for slot, (_, end_hhmm) in SPRINT_WINDOWS.items():
        hh, mm = end_hhmm.split(":")
        slot_end = local_now.replace(hour=int(hh), minute=int(mm), second=0, microsecond=0)
        delta_min = (local_now - slot_end).total_seconds() / 60.0
        if 0 < delta_min <= 60:
            candidates.append({
                "sprint_slot": slot,
                "label": SPRINT_LABELS.get(slot, f"Sprint {slot}"),
                "ended_at_local": slot_end.isoformat(),
                "minutes_since_end": int(delta_min),
                "just_ended": delta_min <= 30,
            })
    if not candidates:
        return None
    # Most recent
    candidates.sort(key=lambda c: c["minutes_since_end"])
    return candidates[0]


# ---- auth helpers ---------------------------------------------------------
async def _get_user(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def _get_team(user: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Returns the team doc if the user is on an active team, else None.
    Non-team users still see a stripped-down /overview (no team feed)."""
    team_id = user.get("team_id")
    if not team_id:
        return None
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team or team.get("status") not in ("active", "trialing"):
        return None
    return team


def _today_in(tz_str: str) -> str:
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str)).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ---- shapes ---------------------------------------------------------------
class ReactBody(BaseModel):
    reaction: Literal["fire", "target", "muscle"] = Field(...)


# ---- /overview ------------------------------------------------------------
@router.get("/api/coworking/overview")
async def coworking_overview(request: Request):
    """Single aggregated endpoint the new CoworkingPage hits on mount.
    Returns:
      - live_rooms: rooms with phase != closed today
      - todays_schedule: per-teammate sprint slots committed today
      - recent_completions: team's completed commitments in the last 24h
                             (with reaction roll-ups) for the Feed section
      - my_team: lightweight team meta for empty states
    """
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        return {"on_team": False, "live_rooms": [], "todays_schedule": [],
                "recent_completions": [], "last_recap": None, "my_team": None}
    team = await _get_team(user)
    tz_str = user.get("timezone") or "UTC"
    today_str = _today_in(tz_str)

    if not team:
        return {
            "on_team": False,
            "live_rooms": [],
            "todays_schedule": [],
            "recent_completions": [],
            "last_recap": None,
            "my_team": None,
        }

    member_ids = team.get("member_user_ids", []) or []

    # Live rooms (just today's docs flagged active)
    try:
        live = await db.sprint_rooms.find(
            {"team_id": team["team_id"], "date": today_str, "phase": {"$nin": ["closed", None]}},
            {"_id": 0, "livekit_room_name": 1, "sprint_slot": 1, "phase": 1, "joined_user_ids": 1},
        ).to_list(length=20)
    except Exception:
        live = []

    # Today's schedule, per-teammate commitments grouped by sprint_slot.
    schedule = []
    try:
        sched_pipeline = [
            {"$match": {
                "user_id": {"$in": member_ids},
                "$or": [{"due": "Today"}, {"scheduled_date": today_str}],
                "sprint_slot": {"$in": list(SPRINT_WINDOWS.keys())},
                "completed": {"$ne": True},
            }},
            {"$group": {
                "_id": {"slot": "$sprint_slot", "user_id": "$user_id"},
                "count": {"$sum": 1},
                "first_title": {"$first": "$title"},
            }},
            {"$sort": {"_id.slot": 1}},
        ]
        rows = await db.commitments.aggregate(sched_pipeline).to_list(length=None)
        # Pull display names
        users_map: Dict[str, Dict[str, Any]] = {}
        if member_ids:
            udocs = await db.users.find(
                {"user_id": {"$in": member_ids}},
                {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1},
            ).to_list(length=None)
            users_map = {u["user_id"]: u for u in udocs}
        for r in rows:
            slot = r["_id"]["slot"]
            uid = r["_id"]["user_id"]
            u = users_map.get(uid, {})
            schedule.append({
                "sprint_slot": slot,
                "user_id": uid,
                "name": u.get("name") or (u.get("email") or "").split("@")[0],
                "picture": u.get("picture"),
                "count": r["count"],
                "first_title": r.get("first_title"),
                "start": SPRINT_WINDOWS.get(slot, ("", ""))[0],
                "end": SPRINT_WINDOWS.get(slot, ("", ""))[1],
            })
    except Exception as e:
        logger.warning(f"todays_schedule build failed: {e}")
        schedule = []

    # Recent completions feed, completions in the last 24h, team-scoped
    recent: List[Dict[str, Any]] = []
    try:
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        recent_docs = await db.commitments.find(
            {
                "user_id": {"$in": member_ids},
                "completed": True,
                "completed_at": {"$gte": since},
            },
            {"_id": 0, "id": 1, "user_id": 1, "title": 1, "completed_at": 1, "reactions": 1, "sprint_slot": 1},
        ).sort("completed_at", -1).limit(40).to_list(length=40)
        users_map = users_map if "users_map" in locals() else {}
        for d in recent_docs:
            u = users_map.get(d["user_id"], {})
            rx = d.get("reactions", []) or []
            counts: Dict[str, int] = {}
            i_reacted: set = set()
            for r in rx:
                counts[r["reaction"]] = counts.get(r["reaction"], 0) + 1
                if r.get("user_id") == user["user_id"]:
                    i_reacted.add(r["reaction"])
            recent.append({
                "id": d["id"],
                "user_id": d["user_id"],
                "name": u.get("name") or (u.get("email") or "").split("@")[0],
                "picture": u.get("picture"),
                "title": d.get("title"),
                "completed_at": d.get("completed_at"),
                "sprint_slot": d.get("sprint_slot"),
                "reaction_counts": counts,
                "my_reactions": list(i_reacted),
            })
    except Exception as e:
        logger.warning(f"recent_completions build failed: {e}")
        recent = []

    return {
        "on_team": True,
        "live_rooms": live,
        "todays_schedule": schedule,
        "recent_completions": recent,
        "last_recap": await _build_last_recap(user, team, tz_str, today_str, users_map if "users_map" in locals() else {}),
        "my_team": {
            "team_id": team["team_id"],
            "team_name": team.get("team_name") or "Your team",
            "seat_count": team.get("seat_count"),
            "member_count": len(member_ids),
        },
    }


async def _build_last_recap(
    user: Dict[str, Any],
    team: Dict[str, Any],
    tz_str: str,
    today_str: str,
    users_map: Dict[str, Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    """If a sprint slot ended in the last 60 minutes (user's local tz), gather
    teammate completions in that slot for the recap card / modal.
    Returns None when no slot recently ended OR no teammate completed anything.
    """
    try:
        try:
            local_now = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str))
        except Exception:
            local_now = datetime.now(timezone.utc)
        recap_meta = _last_ended_sprint(local_now)
        if not recap_meta:
            return None
        # Find teammates' completions in that slot today (exclude self)
        member_ids = [m for m in (team.get("member_user_ids", []) or []) if m != user["user_id"]]
        if not member_ids:
            return None
        # Boundary: completed_at between sprint window start (today, local) and now
        slot_start_hhmm = SPRINT_WINDOWS[recap_meta["sprint_slot"]][0]
        sh, sm = slot_start_hhmm.split(":")
        try:
            window_start_local = local_now.replace(hour=int(sh), minute=int(sm), second=0, microsecond=0)
            window_start_utc = window_start_local.astimezone(timezone.utc).isoformat()
        except Exception:
            window_start_utc = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        docs = await db.commitments.find(
            {
                "user_id": {"$in": member_ids},
                "completed": True,
                "sprint_slot": recap_meta["sprint_slot"],
                "completed_at": {"$gte": window_start_utc},
            },
            {"_id": 0, "id": 1, "user_id": 1, "title": 1, "completed_at": 1, "reactions": 1, "sprint_slot": 1},
        ).sort("completed_at", -1).limit(20).to_list(length=20)
        if not docs:
            return None
        # Hydrate names if we don't have a users_map
        if not users_map:
            udocs = await db.users.find(
                {"user_id": {"$in": list({d["user_id"] for d in docs})}},
                {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1},
            ).to_list(length=None)
            users_map = {u["user_id"]: u for u in udocs}
        items = []
        for d in docs:
            u = users_map.get(d["user_id"], {})
            rx = d.get("reactions", []) or []
            counts: Dict[str, int] = {}
            mine: set = set()
            for r in rx:
                counts[r["reaction"]] = counts.get(r["reaction"], 0) + 1
                if r.get("user_id") == user["user_id"]:
                    mine.add(r["reaction"])
            items.append({
                "id": d["id"],
                "user_id": d["user_id"],
                "name": u.get("name") or (u.get("email") or "").split("@")[0],
                "picture": u.get("picture"),
                "title": d.get("title"),
                "completed_at": d.get("completed_at"),
                "reaction_counts": counts,
                "my_reactions": list(mine),
            })
        return {
            "sprint_slot": recap_meta["sprint_slot"],
            "label": recap_meta["label"],
            "minutes_since_end": recap_meta["minutes_since_end"],
            "just_ended": recap_meta["just_ended"],
            "date": today_str,
            "items": items,
            "recap_key": f"recap-{today_str}-slot{recap_meta['sprint_slot']}",
            "streak": _compute_react_streak_view(user, today_str),
        }
    except Exception as e:
        logger.warning(f"last_recap build failed: {e}")
        return None


def _compute_react_streak_view(user: Dict[str, Any], today_str: str) -> Dict[str, Any]:
    """Return the user's current react-streak meta for display in the recap.
    Note: this READS the persisted streak; it does NOT mutate. Streak mutation
    happens inside react_to_commitment when the user actually drops a reaction.
    """
    streak = user.get("react_streak") or {}
    current = int(streak.get("current") or 0)
    longest = int(streak.get("longest") or 0)
    last_date = streak.get("last_react_date")
    already_reacted_today = last_date == today_str
    return {
        "current": current,
        "longest": longest,
        "last_react_date": last_date,
        "already_reacted_today": already_reacted_today,
        # When the user taps a reaction today they will either keep the streak
        # (if they already reacted today), extend it (+1 if last was yesterday),
        # or restart at 1. The frontend uses this to render motivational copy.
        "will_extend_on_next_react": not already_reacted_today,
    }


def _bump_react_streak(user: Dict[str, Any], today_str: str) -> Dict[str, Any]:
    """Pure function: given a user's current streak doc and today's local date,
    return the NEW streak doc after the user drops a reaction. Idempotent on
    same-day taps (extra reactions in the same day don't bump current).
    """
    streak = user.get("react_streak") or {}
    current = int(streak.get("current") or 0)
    longest = int(streak.get("longest") or 0)
    last_date = streak.get("last_react_date")

    if last_date == today_str:
        # Already counted today, no change to current/longest.
        new_current = current
    else:
        # Was yesterday? Extend. Anything else (None, gap, future): reset to 1.
        try:
            from datetime import date as _date
            today = _date.fromisoformat(today_str)
            if last_date:
                last = _date.fromisoformat(last_date)
                gap_days = (today - last).days
            else:
                gap_days = None
            if gap_days == 1:
                new_current = current + 1
            else:
                new_current = 1
        except Exception:
            new_current = 1
    new_longest = max(longest, new_current)
    return {"current": new_current, "longest": new_longest, "last_react_date": today_str}


# ---- reactions ------------------------------------------------------------
@router.post("/api/commitments/{commitment_id}/react")
async def react_to_commitment(commitment_id: str, body: ReactBody, request: Request):
    """Drop a 🔥/🎯/💪 on a completed commitment from a teammate. Idempotent,
    re-posting the same reaction removes it (Slack-style toggle)."""
    user = await _get_user(request)
    team = await _get_team(user)
    if not team:
        raise HTTPException(status_code=403, detail="Reactions are a Team feature.")

    doc = await db.commitments.find_one({"id": commitment_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Commitment not found.")
    if doc["user_id"] not in team.get("member_user_ids", []):
        raise HTTPException(status_code=403, detail="That work belongs to another team.")
    if doc["user_id"] == user["user_id"]:
        raise HTTPException(status_code=400, detail="Cannot react to your own work.")
    if not doc.get("completed"):
        raise HTTPException(status_code=400, detail="Only completed work can be reacted to.")

    reactions = doc.get("reactions", []) or []
    # Toggle: if user already has this reaction, remove it; else add it.
    existing = next((r for r in reactions if r.get("user_id") == user["user_id"] and r.get("reaction") == body.reaction), None)

    if existing:
        await db.commitments.update_one(
            {"id": commitment_id},
            {"$pull": {"reactions": {"user_id": user["user_id"], "reaction": body.reaction}}},
        )
        toggled = "off"
        new_streak = user.get("react_streak") or {"current": 0, "longest": 0, "last_react_date": None}
    else:
        await db.commitments.update_one(
            {"id": commitment_id},
            {"$push": {"reactions": {
                "user_id": user["user_id"],
                "name": user.get("name") or (user.get("email") or "").split("@")[0],
                "reaction": body.reaction,
                "at": datetime.now(timezone.utc).isoformat(),
            }}},
        )
        toggled = "on"
        # Bump react streak, atomically updates user.react_streak doc.
        tz_str = user.get("timezone") or "UTC"
        try:
            local_today = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str)).strftime("%Y-%m-%d")
        except Exception:
            local_today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        new_streak = _bump_react_streak(user, local_today)
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"react_streak": new_streak}},
        )

    # Return fresh counts so the FE can update without a refetch.
    fresh = await db.commitments.find_one({"id": commitment_id}, {"_id": 0, "reactions": 1})
    rx = fresh.get("reactions", []) if fresh else []
    counts: Dict[str, int] = {}
    my: set = set()
    for r in rx:
        counts[r["reaction"]] = counts.get(r["reaction"], 0) + 1
        if r.get("user_id") == user["user_id"]:
            my.add(r["reaction"])
    return {
        "ok": True,
        "toggled": toggled,
        "counts": counts,
        "my_reactions": list(my),
        "streak": new_streak,
    }



# ---- /live-counter --------------------------------------------------------
# Public, unauthenticated social-proof counter for the Coworking hero. The
# 14k email blast lands many cold visitors on /coworking and /, and a real
# "X agents sprinting right now" number does meaningful conversion lifting.
#
# Cached in-process for 30 seconds so 14k cold hits don't hammer Mongo on the
# same minute.
_LIVE_COUNTER_CACHE: Dict[str, Any] = {"value": None, "expires_at": 0.0}
_LIVE_COUNTER_TTL_S = 30.0


async def _compute_live_counter() -> Dict[str, Any]:
    """Compute three platform-wide numbers used by the hero, in priority order:
       1. live_now, distinct users currently in an active sprint_room
       2. sprinted_today, distinct users who joined any sprint_room today
       3. completed_24h, commitments closed in the last 24 hours
    Frontend renders the highest-priority non-zero number. Returns zeros on
    Mongo error so the hero degrades gracefully (FE just won't render).
    """
    out = {"live_now": 0, "sprinted_today": 0, "completed_24h": 0, "avatars": []}
    try:
        # 1) live_now, unique user_ids inside any active sprint_room today
        today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        live_pipeline = [
            {"$match": {
                "phase": {"$nin": ["closed", None]},
                "date": today_iso,
            }},
            {"$project": {"_id": 0, "joined_user_ids": 1}},
            {"$unwind": {"path": "$joined_user_ids", "preserveNullAndEmptyArrays": False}},
            {"$group": {"_id": None, "ids": {"$addToSet": "$joined_user_ids"}}},
        ]
        cursor = db.sprint_rooms.aggregate(live_pipeline)
        rows = await cursor.to_list(length=1)
        live_ids = rows[0]["ids"] if rows else []
        out["live_now"] = len(live_ids)

        # 2) sprinted_today, unique user_ids in ANY sprint_room dated today
        today_pipeline = [
            {"$match": {"date": today_iso}},
            {"$project": {"_id": 0, "joined_user_ids": 1}},
            {"$unwind": {"path": "$joined_user_ids", "preserveNullAndEmptyArrays": False}},
            {"$group": {"_id": None, "ids": {"$addToSet": "$joined_user_ids"}}},
        ]
        cursor = db.sprint_rooms.aggregate(today_pipeline)
        rows = await cursor.to_list(length=1)
        today_ids = rows[0]["ids"] if rows else []
        out["sprinted_today"] = len(today_ids)

        # 3) completed_24h, total commitments closed across the platform
        since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        out["completed_24h"] = int(
            await db.commitments.count_documents({
                "completed": True,
                "completed_at": {"$gte": since},
            })
        )

        # This endpoint is public. Keep its legacy avatars key empty so names
        # and photos cannot reveal who is working, including private members.
    except Exception as e:
        logger.warning(f"live-counter compute failed: {e}")
    return out


@router.get("/api/coworking/live-counter")
async def coworking_live_counter():
    """Public social-proof counter. No auth required.
    Cached in-process for 30s.
    """
    import time
    now = time.time()
    cached = _LIVE_COUNTER_CACHE
    if cached.get("value") is not None and cached.get("expires_at", 0) > now:
        return cached["value"]
    value = await _compute_live_counter()
    cached["value"] = value
    cached["expires_at"] = now + _LIVE_COUNTER_TTL_S
    return value

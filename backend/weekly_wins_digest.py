"""
Weekly Pete-voiced wins digest.

Generates and sends a personalized weekly summary email to active users every
Sunday at 5 PM (user's local timezone). Pulls last-7-days metrics from MongoDB,
selects a Pete-voice opener + prompt based on the user's performance bucket,
and renders the warm-ivory weekly_wins_digest.html template.

Hooked into existing digest_scheduler.run_scheduler() hourly loop.
Respects user's notifications.weekly_summary preference (default True).
"""
import logging
import os
import random
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)

MONGO_URL = os.environ.get('MONGO_URL')
DB_NAME = os.environ.get('DB_NAME')

WEEKLY_DIGEST_DOW = 6   # Sunday (Mon=0)
WEEKLY_DIGEST_HOUR = 17  # 5 PM local


# Shared single client/pool for the whole process (see backend/db.py).
from db import db as _db


class _SharedClientHandle:
    """No-op stand-in so existing ``client.close()`` callers never close the
    shared module-level client."""

    @staticmethod
    def close():
        return None


def _get_db():
    return _db, _SharedClientHandle()


def _app_base_url() -> str:
    """Production-ready base URL for email CTAs."""
    return os.environ.get("PUBLIC_APP_URL", "https://upsprint.io")


def _pete_opener(commitments: int, sprints: int, streak: int) -> str:
    """Select a Pete-voice opener based on performance bucket."""
    if commitments == 0 and sprints == 0:
        return random.choice([
            "This week was light. That's data, not a verdict. The Circle doesn't care about excuses, only about whether you show up next.",
            "Quiet week. Happens. The members who stay quiet two weeks in a row are the ones who slip. Don't be that.",
        ])
    if commitments >= 15 or streak >= 5:
        return random.choice([
            f"You executed {commitments} commitments and ran {sprints} focus blocks. That's not luck. That's a rhythm. Protect it.",
            "You had a real week. Don't take a victory lap. Take Monday seriously and stack another one.",
        ])
    if commitments >= 5:
        return random.choice([
            f"{commitments} commitments closed out, {sprints} sprints in the book. Solid week. The people at the next level are the ones who can do this 50 weeks in a row.",
            "Steady week. Steady is how you stop riding the ups and downs and start being a producer.",
        ])
    return random.choice([
        f"You executed {commitments} this week. Not bad, but you and I both know you've got another gear.",
        f"{commitments} commitments and {sprints} sprints. The work's there. The volume isn't yet. Let's fix that next week.",
    ])


def _pete_prompt(commitments: int, sprints: int) -> str:
    """Select a Pete-voice forward-looking prompt."""
    if commitments == 0:
        return random.choice([
            "Open the app right now. Pick one commitment for Monday morning. Not 5. One. Hit it. Then we talk about volume.",
            "Monday at 7 AM, your first 90-minute block is non-negotiable. Block it on your calendar before you close this email.",
        ])
    if sprints < 3:
        return random.choice([
            "Your execution is fine. Your focus blocks are the gap. Aim for 5 sprints next week. That's the line between busy and producing.",
            "More sprints, fewer surprises. Schedule three 90-minute blocks for Monday, Tuesday, Wednesday. Tell your Circle the topic in advance.",
        ])
    return random.choice([
        "Pick the one revenue-critical thing you've been avoiding. Put it in Sprint 1 on Monday. Tell your Circle out loud. Execute it before Wednesday.",
        "Next week, name your single biggest commitment in the Feed Sunday night. Public. Specific. Dated. That's the play.",
    ])


async def _user_week_stats(db, user_id: str, week_start: datetime, week_end: datetime) -> Dict[str, Any]:
    """Aggregate last-7-day metrics for one user."""
    week_start_iso = week_start.isoformat()
    week_end_iso = week_end.isoformat()

    # Commitments completed this week
    completed = await db.commitments.count_documents({
        "user_id": user_id,
        "completed": True,
        "completed_at": {"$gte": week_start_iso, "$lt": week_end_iso},
    })

    # Sprint logs this week
    sprints = await db.sprint_logs.count_documents({
        "user_id": user_id,
        "completed_at": {"$gte": week_start_iso, "$lt": week_end_iso},
    })

    # Streak: count distinct dates with at least 1 commitment completed in last 7 days
    streak_pipeline = [
        {"$match": {
            "user_id": user_id,
            "completed": True,
            "completed_at": {"$gte": week_start_iso, "$lt": week_end_iso},
        }},
        {"$group": {"_id": {"$substr": ["$completed_at", 0, 10]}}},
    ]
    streak_dates = await db.commitments.aggregate(streak_pipeline).to_list(10)
    streak = len(streak_dates)

    # Top 3 commitments this week (by recency)
    cursor = db.commitments.find(
        {
            "user_id": user_id,
            "completed": True,
            "completed_at": {"$gte": week_start_iso, "$lt": week_end_iso},
        },
        {"_id": 0, "title": 1}
    ).sort("completed_at", -1).limit(3)
    top_wins = [c.get("title") for c in await cursor.to_list(3) if c.get("title")]

    return {
        "commitments_completed": completed,
        "sprints_run": sprints,
        "streak_days": streak,
        "top_wins": top_wins,
    }


async def _circle_callout(db, user_id: str, week_start: datetime, week_end: datetime) -> Optional[str]:
    """Find the top-performing peer in user's Circle this week (excluding self).
    Returns a Pete-voice one-liner, or None if no Circle / no peer activity."""
    # User's active Circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active", "layer_managed": {"$ne": True}},
        {"_id": 0, "circle_id": 1}
    ).to_list(10)
    if not memberships:
        return None

    circle_ids = [m["circle_id"] for m in memberships]
    # Get all peers in same Circles
    peer_memberships = await db.circle_memberships.find(
        {"circle_id": {"$in": circle_ids}, "status": "active", "user_id": {"$ne": user_id}},
        {"_id": 0, "user_id": 1}
    ).to_list(200)
    peer_ids = list({m["user_id"] for m in peer_memberships})
    if not peer_ids:
        return None

    week_start_iso = week_start.isoformat()
    week_end_iso = week_end.isoformat()

    # Find peer with most completed commitments this week
    best_pipeline = [
        {"$match": {
            "user_id": {"$in": peer_ids},
            "completed": True,
            "completed_at": {"$gte": week_start_iso, "$lt": week_end_iso},
        }},
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 1},
    ]
    top = await db.commitments.aggregate(best_pipeline).to_list(1)
    if not top:
        return None

    top_user_id = top[0]["_id"]
    top_count = top[0]["count"]
    if top_count < 3:
        # Don't invent peer pressure if peers were quiet
        return None

    peer = await db.users.find_one({"user_id": top_user_id}, {"_id": 0, "name": 1})
    peer_name = (peer.get("name") if peer else None) or "Someone in your Circle"
    first_name = peer_name.split(" ")[0]
    return f"{first_name} executed {top_count} commitments this week. They're not waiting for the perfect Monday. Neither should you."


async def get_users_for_weekly_digest() -> List[Dict[str, Any]]:
    """Get users where it's Sunday 5 PM in their local timezone AND
    they have weekly_summary opted in."""
    db, client = _get_db()
    try:
        utc_now = datetime.now(timezone.utc)
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},  # default true
                ],
                "is_seed_user": {"$ne": True},  # skip seed agents
            },
            {"_id": 0}
        )
        all_users = await cursor.to_list(2000)

        out = []
        for u in all_users:
            tz_str = u.get("timezone", "America/New_York")
            try:
                tz = ZoneInfo(tz_str)
                local = utc_now.astimezone(tz)
                if local.weekday() == WEEKLY_DIGEST_DOW and local.hour == WEEKLY_DIGEST_HOUR:
                    out.append(u)
            except Exception as e:
                logger.warning(f"Invalid timezone {tz_str} for {u.get('email')}: {e}")
        return out
    finally:
        client.close()


async def build_digest_context(db, user: Dict[str, Any]) -> Dict[str, Any]:
    """Build the full template context for one user's weekly digest."""
    now = datetime.now(timezone.utc)
    week_end = now
    week_start = now - timedelta(days=7)

    stats = await _user_week_stats(db, user["user_id"], week_start, week_end)
    callout = await _circle_callout(db, user["user_id"], week_start, week_end)

    name = user.get("name") or user.get("email", "").split("@")[0]
    first_name = name.split(" ")[0] if name else "there"

    return {
        "first_name": first_name,
        "week_label": week_start.strftime("%b %d") + " – " + week_end.strftime("%b %d"),
        "commitments_completed": stats["commitments_completed"],
        "sprints_run": stats["sprints_run"],
        "streak_days": stats["streak_days"],
        "top_wins": stats["top_wins"],
        "circle_callout": callout,
        "pete_opener": _pete_opener(stats["commitments_completed"], stats["sprints_run"], stats["streak_days"]),
        "pete_prompt": _pete_prompt(stats["commitments_completed"], stats["sprints_run"]),
        "app_url": _app_base_url(),
    }


async def send_weekly_digest_to_user(user: Dict[str, Any]) -> bool:
    """Render and send the weekly Pete-voice wins digest to one user."""
    db, client = _get_db()
    try:
        context = await build_digest_context(db, user)

        # Skip users with literally zero activity for two consecutive weeks?
        # For v1 we still send. Silence is the loudest accountability signal.

        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()
        html = email_service.render_template("weekly_wins_digest.html", context)

        # Pete-voice subject driven by performance bucket
        c = context["commitments_completed"]
        s = context["streak_days"]
        if c == 0:
            subject = f"{context['first_name']}, the week was quiet. Let's fix Monday."
        elif s >= 5 or c >= 15:
            subject = f"{context['first_name']}, you executed {c} this week. Don't slow down."
        else:
            subject = f"{context['first_name']}, here's what you executed this week."

        result = email_service.send_email(
            to=[EmailRecipient(email=user["email"], name=user.get("name"))],
            subject=subject,
            html_content=html,
            tags=["weekly-wins-digest"],
        )
        logger.info(f"Weekly digest sent to {user['email']} (status={result.get('status') if isinstance(result, dict) else 'unknown'})")
        return True
    except Exception as e:
        logger.error(f"Failed to send weekly digest to {user.get('email')}: {e}")
        return False
    finally:
        client.close()


async def send_weekly_digests_now() -> Dict[str, int]:
    """Send the weekly digest to ALL eligible users immediately (used for admin trigger)."""
    db, client = _get_db()
    try:
        cursor = db.users.find(
            {
                "$or": [
                    {"notifications.weekly_summary": True},
                    {"notifications.weekly_summary": {"$exists": False}},
                ],
                "is_seed_user": {"$ne": True},
                "email": {"$exists": True, "$ne": None},
            },
            {"_id": 0}
        )
        users = await cursor.to_list(2000)
        sent = 0
        for u in users:
            if await send_weekly_digest_to_user(u):
                sent += 1
        return {"eligible": len(users), "sent": sent}
    finally:
        client.close()

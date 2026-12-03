"""
Automated Daily Scheduler for Upsprint
- Daily Briefing emails at 6 AM in each user's timezone
- Daily Digest emails at each user's configured digest time (default 7 AM) in their timezone
- Weekly Burnout Check at 9 AM on Mondays
Includes circle messages, member stats, and commitment previews
"""
import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any
import os
import sys
from zoneinfo import ZoneInfo

# Add backend to path for imports
sys.path.insert(0, '/app/backend')

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# MongoDB connection: reuse the app's shared client so the dev/prod database
# guard in db.py applies here too (a private client here would read the
# production Atlas secret even when run from the dev workspace).
from db import client, db
from pymongo.errors import DuplicateKeyError

# Target times
BRIEFING_HOUR = 6   # 6 AM - Morning Briefing
# Daily digest hour is PER-USER: notifications.digest_time ("HH:MM", default
# 07:00) via _user_digest_hour(). The old 5 PM DIGEST_HOUR hardcode is retired.
BURNOUT_CHECK_HOUR = 9  # 9 AM on Mondays - Burnout Check


async def get_users_for_briefing_at_6am() -> List[Dict[str, Any]]:
    """
    Get users where it's currently 6 AM in their timezone.
    """
    utc_now = datetime.now(timezone.utc)
    
    # PERF-NOTE (1.6): timezone is filtered in Python (not the query) on purpose.
    # A denormalized briefing_utc_hour would be DST-fragile (the UTC hour for local
    # 6 AM shifts twice a year per zone), risking sends at the wrong local time and
    # violating the scheduling-cadence constraint. Kept DST-correct; capped at 1000.
    # Get all users with daily briefing enabled (default True for all users)
    all_users = await db.users.find({
        "$or": [
            {"notifications.daily_briefing": True},
            {"notifications.daily_briefing": {"$exists": False}}  # Default enabled
        ],
        "do_not_disturb": {"$ne": True},
    }, {"_id": 0}).to_list(1000)
    
    users_to_notify = []
    for user in all_users:
        user_tz_str = user.get("timezone", "America/New_York")
        try:
            user_tz = ZoneInfo(user_tz_str)
            user_local_time = utc_now.astimezone(user_tz)
            
            # Check if it's 6 AM in user's timezone (within the current hour)
            if user_local_time.hour == BRIEFING_HOUR:
                users_to_notify.append(user)
        except Exception as e:
            logger.warning(f"Invalid timezone {user_tz_str} for user {user.get('email')}: {e}")
            continue
    
    return users_to_notify


def _user_digest_hour(user: Dict[str, Any]) -> int:
    """Resolve the user's preferred daily-digest hour from notifications.digest_time
    ("HH:MM", default "07:00" — matches the NotificationPreferences schema default
    and the Preferences UI, which presents the digest as a morning email).
    Invalid/malformed values fall back to 7 AM."""
    raw = (user.get("notifications") or {}).get("digest_time") or "07:00"
    try:
        hour = int(str(raw).split(":")[0])
        if 0 <= hour <= 23:
            return hour
    except (ValueError, TypeError):
        pass
    return 7


async def get_users_for_digest_at_5pm() -> List[Dict[str, Any]]:
    """
    Get users whose local time matches their configured digest hour
    (notifications.digest_time, default 07:00). Name kept for the legacy
    call sites; the 5 PM hardcode is retired.
    """
    utc_now = datetime.now(timezone.utc)
    
    # PERF-NOTE (1.6): see get_users_for_briefing_at_6am — timezone filtered in
    # Python for DST-correctness; denormalizing the UTC hour is fragile across DST.
    # Get all users with daily digest enabled
    all_users = await db.users.find({
        "notifications.daily_digest": True,
        "do_not_disturb": {"$ne": True},
    }, {"_id": 0}).to_list(1000)
    
    users_to_notify = []
    for user in all_users:
        user_tz_str = user.get("timezone", "America/New_York")
        try:
            user_tz = ZoneInfo(user_tz_str)
            user_local_time = utc_now.astimezone(user_tz)
            
            # Check if the user's local hour matches their configured digest hour
            if user_local_time.hour == _user_digest_hour(user):
                users_to_notify.append(user)
        except Exception as e:
            logger.warning(f"Invalid timezone {user_tz_str} for user {user.get('email')}: {e}")
            continue
    
    return users_to_notify


async def get_user_stats(user_id: str, date: str) -> Dict[str, Any]:
    """Get user's sprint statistics for a given date."""
    sprint_logs = await db.sprint_logs.find(
        {"user_id": user_id, "date": date},
        {"_id": 0}
    ).to_list(10)
    
    completed = [l for l in sprint_logs if l.get("completed")]
    total_minutes = sum(l.get("actual_duration", 90) for l in completed)
    
    return {
        "sprints_completed": len(completed),
        "total_sprints": 6,
        "focus_hours": round(total_minutes / 60, 1),
        "completion_rate": round(len(completed) / 6 * 100) if sprint_logs else 0
    }


async def get_circle_activity(user_id: str, limit: int = 5) -> List[Dict[str, Any]]:
    """Get recent activity from user's circles."""
    # Get user's circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active", "layer_managed": {"$ne": True}},
        {"_id": 0}
    ).to_list(10)
    
    if not memberships:
        return []
    
    circle_ids = [m["circle_id"] for m in memberships]
    
    # Get recent feed items from these circles (excluding user's own)
    feed_items = await db.feed_items.find(
        {
            "circle_id": {"$in": circle_ids},
            "user_id": {"$ne": user_id}
        },
        {"_id": 0}
    ).sort("timestamp", -1).limit(limit).to_list(limit)
    
    activities = []
    # PERF (1.4): batch-fetch the posting users in one $in query, then map,
    # instead of a find_one per feed item.
    feed_user_ids = list({item["user_id"] for item in feed_items if item.get("user_id")})
    user_names = {}
    if feed_user_ids:
        user_docs = await db.users.find(
            {"user_id": {"$in": feed_user_ids}}, {"_id": 0, "user_id": 1, "name": 1}
        ).to_list(len(feed_user_ids))
        user_names = {u["user_id"]: u.get("name", "A member") for u in user_docs}

    for item in feed_items:
        activities.append({
            "user_name": user_names.get(item.get("user_id"), "A member"),
            "action": item.get("content", item.get("action_type", "posted an update")),
            "time": item.get("timestamp", "")[:10] if item.get("timestamp") else ""
        })
    
    return activities


async def get_circle_messages_for_digest(user_id: str) -> List[Dict[str, Any]]:
    """Get today's circle messages for the digest."""
    today = datetime.now(timezone.utc).date().isoformat()
    
    # Get user's circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active", "layer_managed": {"$ne": True}},
        {"_id": 0}
    ).to_list(10)
    
    if not memberships:
        return []
    
    circle_ids = [m["circle_id"] for m in memberships]
    
    # Get today's messages from these circles
    start = f"{today}T00:00:00"
    end = f"{today}T23:59:59"
    
    messages = await db.circle_messages.find({
        "circle_id": {"$in": circle_ids},
        "created_at": {"$gte": start, "$lte": end}
    }, {"_id": 0}).sort("created_at", 1).to_list(50)
    
    # Get circle names
    circle_messages = []
    circle_name_cache = {}
    
    for msg in messages:
        if msg["circle_id"] not in circle_name_cache:
            circle = await db.circles.find_one({"circle_id": msg["circle_id"]}, {"_id": 0, "name": 1})
            circle_name_cache[msg["circle_id"]] = circle.get("name", "Circle") if circle else "Circle"
        
        circle_messages.append({
            "circle_name": circle_name_cache[msg["circle_id"]],
            "user_name": msg.get("user_name", "Member"),
            "message_type": msg.get("message_type", "text"),
            "content": msg.get("content", "")[:200],  # Truncate long messages
            "time": msg.get("created_at", "")[-8:-3] if msg.get("created_at") else ""  # Extract HH:MM
        })
    
    return circle_messages


async def send_digest_to_user(user: Dict[str, Any]) -> bool:
    """
    Send daily digest email to a single user.
    Includes sprint stats, circle activity, and circle messages.
    """
    from emails import get_email_service, EmailRecipient
    
    try:
        email_service = get_email_service()
        
        # Get today's date for stats
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        display_date = datetime.now(timezone.utc).strftime("%B %d, %Y")
        
        # Get user stats for today
        user_stats = await get_user_stats(user["user_id"], today)
        
        # Get circle activity
        circle_activity = await get_circle_activity(user["user_id"])
        
        # Get today's circle messages
        circle_messages = await get_circle_messages_for_digest(user["user_id"])
        
        # Default upcoming sprints for tomorrow
        upcoming_sprints = [
            {"name": "Strategic Clarity", "time": "07:00 - 08:30", "focus": "Align daily work with 90-day targets"},
            {"name": "Primary Revenue Activity", "time": "08:45 - 10:15", "focus": "Highest-value work"},
            {"name": "Client & Team Execution", "time": "10:30 - 12:00", "focus": "Deliverables and commitments"}
        ]
        
        # Create recipient
        recipient = EmailRecipient(
            email=user["email"],
            name=user.get("name", user["email"].split("@")[0])
        )
        
        # Send email
        result = email_service.send_daily_digest(
            recipient=recipient,
            digest_date=display_date,
            user_stats=user_stats,
            circle_activity=circle_activity,
            upcoming_sprints=upcoming_sprints,
            circle_messages=circle_messages  # New: include circle messages
        )
        
        success = result.get("status") == "sent"
        if success:
            logger.info(f"Digest sent to {user['email']}")
        else:
            logger.error(f"Failed to send digest to {user['email']}: {result.get('error')}")
        
        return success
        
    except Exception as e:
        logger.error(f"Error sending digest to {user['email']}: {str(e)}")
        return False


async def get_user_commitments_for_today(user_id: str) -> List[Dict[str, Any]]:
    """Get user's commitments for today."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    # Get commitments that are due today or have no due date
    commitments = await db.commitments.find({
        "user_id": user_id,
        "completed": {"$ne": True},
        "$or": [
            {"due_date": today},
            {"due_date": {"$exists": False}},
            {"due_date": None}
        ]
    }, {"_id": 0}).sort("priority", -1).limit(6).to_list(6)
    
    return commitments


async def send_briefing_to_user(user: Dict[str, Any]) -> bool:
    """
    Send morning briefing email to a single user.
    Includes today's plan, commitments, and motivational content.
    """
    from emails import get_email_service, EmailRecipient
    
    try:
        email_service = get_email_service()
        
        user_id = user["user_id"]
        user_email = user["email"]
        user_name = user.get("name", user_email.split("@")[0])
        
        # Get today's date
        today = datetime.now(timezone.utc)
        today_display = today.strftime("%A, %B %d, %Y")
        
        # Get user's commitments for today
        commitments = await get_user_commitments_for_today(user_id)
        
        # Format commitments for email
        commitment_list = []
        for c in commitments:
            commitment_list.append({
                "title": c.get("title", "Untitled"),
                "priority": c.get("priority", "Med"),
                "cognitive_load": c.get("cognitive_load", "moderate"),
                "sprint_slot": c.get("sprint_slot", 1)
            })
        
        # Get cognitive state if available
        cognitive_state = await db.user_cognitive_states.find_one(
            {"user_id": user_id}, {"_id": 0}
        )
        energy_level = cognitive_state.get("current_energy", "high") if cognitive_state else "high"

        # Best-effort: pull top FUB tasks + hot leads if user has connected FUB
        fub_tasks: list = []
        fub_leads: list = []
        try:
            if user.get("fub_api_key_encrypted"):
                from services import fub_service
                api_key = fub_service.decrypt_api_key(user["fub_api_key_encrypted"])
                if api_key:
                    fub_tasks = await fub_service.fetch_tasks(api_key, limit=3)
                    fub_leads = await fub_service.fetch_hot_leads(api_key, limit=3)
        except Exception as e:
            logger.warning(f"FUB briefing pull failed for {user_email}: {e}")
        
        # Build FUB section (only renders if user has connected FUB AND there's data)
        fub_section_html = ""
        if user.get("fub_api_key_encrypted") and (fub_tasks or fub_leads):
            tasks_html = ""
            for t in fub_tasks:
                desc = t.get("description") or t.get("name") or "Follow-up task"
                due = t.get("dueDate") or "today"
                if isinstance(due, str) and len(due) >= 10:
                    due = due[:10]
                tasks_html += f'''
                <div class="commitment">
                    <div class="commitment-title">{desc}</div>
                    <div class="commitment-meta">FUB task · Due {due}</div>
                </div>
                '''
            leads_html = ""
            for p in fub_leads:
                name_full = (p.get("name") or f"{p.get('firstName','')} {p.get('lastName','')}").strip() or "Hot lead"
                stage = p.get("stage") or "Hot"
                leads_html += f'''
                <div class="commitment">
                    <div class="commitment-title">{name_full}</div>
                    <div class="commitment-meta">Stage: {stage}</div>
                </div>
                '''
            fub_section_html = f'''
            <div class="section" style="border-left: 4px solid #C5A059;">
                <h2>Follow Up Boss · Today's Priorities</h2>
                {f'<p style="margin:0 0 8px;color:#6b6b6b;font-size:13px;">Tasks due now</p>{tasks_html}' if tasks_html else ''}
                {f'<p style="margin:14px 0 8px;color:#6b6b6b;font-size:13px;">Hot leads</p>{leads_html}' if leads_html else ''}
            </div>
            '''

        # Build the recommended sprint schedule based on energy
        sprint_schedule = [
            {"sprint": 1, "time": "08:00-09:30", "name": "Revenue Generation", "recommended": "Highest-value, income-generating work"},
            {"sprint": 2, "time": "09:30-11:00", "name": "Creative & Strategic", "recommended": "Deep thinking, strategy"},
            {"sprint": 3, "time": "11:00-12:00", "name": "Revenue Rhythm", "recommended": "Follow-ups, networking"},
            {"sprint": 4, "time": "12:30-14:00", "name": "Administrative", "recommended": "Admin — runs fine on tired attention"},
            {"sprint": 5, "time": "14:00-15:00", "name": "Field & Development", "recommended": "Learning, research"},
            {"sprint": 6, "time": "15:00-16:00", "name": "Close Loops", "recommended": "Review, tomorrow's prep"},
        ]
        
        # Create recipient
        recipient = EmailRecipient(
            email=user_email,
            name=user_name
        )
        
        # Build HTML email content
        html_content = f"""
        <html>
        <head>
            <style>
                body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }}
                .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                .header {{ background: linear-gradient(135deg, #C5A059 0%, #8b7544 100%); color: white; padding: 30px; border-radius: 12px 12px 0 0; text-align: center; }}
                .header h1 {{ margin: 0; font-size: 24px; }}
                .header p {{ margin: 10px 0 0; opacity: 0.9; }}
                .content {{ background: #faf9f7; padding: 30px; border-radius: 0 0 12px 12px; }}
                .section {{ background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; border: 1px solid #e5e2dc; }}
                .section h2 {{ margin: 0 0 15px; color: #3d3d3d; font-size: 18px; }}
                .commitment {{ padding: 12px; background: #faf9f7; border-radius: 6px; margin-bottom: 10px; }}
                .commitment-title {{ font-weight: 600; color: #3d3d3d; }}
                .commitment-meta {{ font-size: 12px; color: #6b6b6b; margin-top: 4px; }}
                .sprint {{ display: flex; justify-content: space-between; padding: 10px; border-bottom: 1px solid #e5e2dc; }}
                .sprint:last-child {{ border-bottom: none; }}
                .sprint-time {{ color: #C5A059; font-weight: 600; }}
                .sprint-name {{ color: #3d3d3d; }}
                .sprint-rec {{ color: #6b6b6b; font-size: 12px; }}
                .energy-badge {{ display: inline-block; padding: 4px 12px; border-radius: 12px; font-size: 12px; font-weight: 600; }}
                .energy-high {{ background: #d4edda; color: #155724; }}
                .energy-moderate {{ background: #fff3cd; color: #856404; }}
                .energy-low {{ background: #f8d7da; color: #721c24; }}
                .cta {{ display: block; text-align: center; background: #C5A059; color: white; padding: 15px 30px; border-radius: 8px; text-decoration: none; font-weight: 600; margin-top: 20px; }}
                .footer {{ text-align: center; padding: 20px; color: #6b6b6b; font-size: 12px; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>Good Morning, {user_name.split()[0]}!</h1>
                    <p>{today_display}</p>
                </div>
                <div class="content">
                    <div class="section">
                        <h2>Your Energy Level</h2>
                        <p>Based on your patterns, your current energy is: 
                            <span class="energy-badge energy-{energy_level}">{energy_level.upper()}</span>
                        </p>
                        <p style="color: #6b6b6b; font-size: 14px;">
                            {"Start with your most challenging cognitive work!" if energy_level == "high" else 
                             "Ease into the day with moderate tasks first." if energy_level == "moderate" else
                             "Consider starting with lighter tasks today."}
                        </p>
                    </div>
                    
                    <div class="section">
                        <h2>Today's Commitments ({len(commitment_list)})</h2>
                        {"".join([f'''
                        <div class="commitment">
                            <div class="commitment-title">{c["title"]}</div>
                            <div class="commitment-meta">Priority: {c["priority"]} | Cognitive: {c["cognitive_load"]} | Sprint {c["sprint_slot"]}</div>
                        </div>
                        ''' for c in commitment_list]) if commitment_list else '<p style="color: #6b6b6b;">No commitments scheduled. Add some in UpSprint.io!</p>'}
                    </div>
                    {fub_section_html}
                    
                    <div class="section">
                        <h2>Today's Sprint Schedule</h2>
                        {"".join([f'''
                        <div class="sprint">
                            <div>
                                <div class="sprint-name">{s["name"]}</div>
                                <div class="sprint-rec">{s["recommended"]}</div>
                            </div>
                            <div class="sprint-time">{s["time"]}</div>
                        </div>
                        ''' for s in sprint_schedule[:3]])}
                    </div>
                    
                    <a href="https://upsprint.io/focus" class="cta">Start Your First Sprint</a>
                </div>
                <div class="footer">
                    <p style="color:#C15E5F;">UpSprint.io - Master Your Ultradian Rhythm</p>
                    <p>Reply to this email to update your briefing preferences</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        # Send email using Brevo
        result = email_service.send_email(
            recipient=recipient,
            subject=f"Your Daily Briefing - {today_display}",
            html_content=html_content,
            tags=["daily-briefing", "ultradia", "morning"]
        )
        
        success = result.get("status") == "sent"
        if success:
            logger.info(f"Morning briefing sent to {user_email}")
        else:
            logger.error(f"Failed to send briefing to {user_email}: {result.get('error')}")
        
        return success
        
    except Exception as e:
        logger.error(f"Error sending briefing to {user['email']}: {str(e)}")
        return False


async def _claim_scheduled_send(kind: str, user: Dict[str, Any]) -> bool:
    """Record that `kind` is being sent to this user for their local date.

    Returns False if it was already sent today, so a restart or an overlapping
    run within the same hour never emails the same person twice.
    """
    try:
        user_tz = ZoneInfo(user.get("timezone") or "America/New_York")
    except Exception:
        user_tz = ZoneInfo("America/New_York")
    local_date = datetime.now(timezone.utc).astimezone(user_tz).strftime("%Y-%m-%d")
    try:
        await db.scheduled_email_log.insert_one({
            "kind": kind,
            "user_id": user.get("user_id"),
            "local_date": local_date,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        return True
    except DuplicateKeyError:
        return False


async def run_scheduler():
    """
    Main scheduler loop that checks every hour and sends:
    - Midnight: Populate recurring tasks for the new day
    - 6 AM: Morning Briefing emails
    - Per-user digest hour (notifications.digest_time, default 07:00): Daily Digest emails
    - 9 AM Mondays: Weekly Burnout Check emails
    """
    logger.info("Starting Upsprint daily scheduler (midnight recurring tasks, 6 AM briefings, per-user digest-time daily digests, Monday burnout checks)...")
    try:
        await db.scheduled_email_log.create_index(
            [("kind", 1), ("user_id", 1), ("local_date", 1)], unique=True,
            name="kind_user_local_date_unique",
        )
    except Exception as e:
        # Without this index the duplicate-send guard doesn't hold; refuse to run.
        logger.error(f"Digest scheduler NOT started: could not create send-log index: {e}")
        return
    
    while True:
        try:
            utc_now = datetime.now(timezone.utc)
            logger.info(f"Scheduler check at {utc_now.isoformat()}")
            
            # Check for midnight - populate recurring tasks
            await run_midnight_recurring_population()
            
            # Check for 6 AM briefings
            briefing_users = await get_users_for_briefing_at_6am()
            if briefing_users:
                logger.info(f"Found {len(briefing_users)} users at 6 AM - sending morning briefings")
                briefing_success = 0
                for user in briefing_users:
                    if not await _claim_scheduled_send("briefing", user):
                        continue
                    if await send_briefing_to_user(user):
                        briefing_success += 1
                    await asyncio.sleep(0.5)
                logger.info(f"Sent {briefing_success}/{len(briefing_users)} morning briefings")

            # Auto-run Daily Calendar Analysis at 6 AM (user's local time)
            try:
                from services.auto_daily_analysis import run_auto_daily_analysis_round
                daily_res = await run_auto_daily_analysis_round()
                if daily_res.get("processed", 0) > 0:
                    logger.info(
                        f"Auto daily analysis: processed={daily_res['processed']}, "
                        f"stored={daily_res['stored']}"
                    )
            except Exception as e:
                logger.error(f"Auto daily analysis error: {e}")
            
            # Check for daily digests (per-user notifications.digest_time)
            digest_users = await get_users_for_digest_at_5pm()
            if digest_users:
                logger.info(f"Found {len(digest_users)} users at their digest time - sending daily digests")
                digest_success = 0
                for user in digest_users:
                    if not await _claim_scheduled_send("daily_digest", user):
                        continue
                    if await send_digest_to_user(user):
                        digest_success += 1
                    await asyncio.sleep(0.5)
                logger.info(f"Sent {digest_success}/{len(digest_users)} evening digests")
            
            # Check for Monday 9 AM burnout checks
            burnout_users = await get_users_for_burnout_check()
            if burnout_users:
                logger.info(f"Found {len(burnout_users)} users for Monday burnout check")
                burnout_success = 0
                for user in burnout_users:
                    if not await _claim_scheduled_send("burnout_check", user):
                        continue
                    if await check_and_send_burnout_alert(user):
                        burnout_success += 1
                    await asyncio.sleep(0.5)
                logger.info(f"Checked {len(burnout_users)} users, sent {burnout_success} burnout alerts")

            # Auto-decline expired seed-circle join requests (24h after creation)
            try:
                from seed_circle_processor import auto_decline_expired_seed_requests
                seed_result = await auto_decline_expired_seed_requests()
                if seed_result.get("processed", 0) > 0:
                    logger.info(
                        f"Seed-circle auto-decline: processed={seed_result['processed']}, "
                        f"user_emails={seed_result['user_emails_sent']}"
                    )
            except Exception as e:
                logger.error(f"Seed-circle auto-decline error: {e}")

            # Weekly Results dashboard email — Friday 3 PM (user's local timezone).
            # Replaces the old Sunday 5 PM wins recap. Only goes to users who
            # actually used Upsprint this week (quiet weeks are skipped).
            try:
                from weekly_results_email import (
                    get_users_for_results_email,
                    send_results_email_to_user,
                )
                results_users = await get_users_for_results_email()
                if results_users:
                    logger.info(f"Found {len(results_users)} users for Friday results email")
                    sent = 0
                    for u in results_users:
                        if await send_results_email_to_user(u):
                            sent += 1
                        await asyncio.sleep(0.5)
                    logger.info(f"Friday results emails: {sent}/{len(results_users)} sent")
            except Exception as e:
                logger.error(f"Friday results email error: {e}")

            # Friday Six-Touch health report — Friday 8 AM (user's local timezone)
            try:
                from six_touch_health_digest import (
                    get_users_for_health_digest,
                    send_health_digest_to_user,
                )
                health_users = await get_users_for_health_digest()
                if health_users:
                    logger.info(f"Found {len(health_users)} users for Six-Touch health report")
                    sent = 0
                    for u in health_users:
                        if await send_health_digest_to_user(u):
                            sent += 1
                        await asyncio.sleep(0.5)
                    logger.info(f"Six-Touch health reports: {sent}/{len(health_users)} sent")
            except Exception as e:
                logger.error(f"Six-Touch health report error: {e}")

            # Privacy-protected weekly group report, Monday 8 AM account-local.
            try:
                from services.team_scoreboard import run_team_scoreboard_round
                tsb = await run_team_scoreboard_round()
                if tsb.get("processed", 0) > 0:
                    logger.info(
                        f"Team scoreboard: processed={tsb['processed']}, sent={tsb['sent']}"
                    )
            except Exception as e:
                logger.error(f"Team scoreboard error: {e}")

            if not briefing_users and not digest_users and not burnout_users:
                logger.info("No users to notify this hour")
            
        except Exception as e:
            logger.error(f"Scheduler error: {str(e)}")
        
        # Wait until the next hour
        now = datetime.now(timezone.utc)
        next_hour = (now + timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        wait_seconds = (next_hour - now).total_seconds()
        
        logger.info(f"Sleeping for {wait_seconds:.0f} seconds until next check")
        await asyncio.sleep(wait_seconds)


async def get_users_for_burnout_check() -> List[Dict[str, Any]]:
    """
    Get users where it's Monday 9 AM in their timezone.
    """
    utc_now = datetime.now(timezone.utc)
    
    # Get all active users (skip users with Do Not Disturb on)
    all_users = await db.users.find(
        {"do_not_disturb": {"$ne": True}}, {"_id": 0}
    ).to_list(1000)
    
    users_to_check = []
    for user in all_users:
        user_tz_str = user.get("timezone", "America/New_York")
        try:
            user_tz = ZoneInfo(user_tz_str)
            user_local_time = utc_now.astimezone(user_tz)
            
            # Check if it's Monday 9 AM in user's timezone
            if user_local_time.weekday() == 0 and user_local_time.hour == BURNOUT_CHECK_HOUR:
                users_to_check.append(user)
        except Exception as e:
            logger.warning(f"Invalid timezone {user_tz_str} for user {user.get('email')}: {e}")
            continue
    
    return users_to_check


async def check_and_send_burnout_alert(user: Dict[str, Any]) -> bool:
    """
    Check user's burnout risk and send alert if needed.
    Returns True if an alert was sent.
    """
    try:
        from services.cognitive_strategy import BurnoutDetector
        
        detector = BurnoutDetector(db)
        burnout_data = await detector.analyze_burnout_risk(user["user_id"])
        
        if burnout_data.should_alert:
            success = await detector.send_burnout_alert_email(user, burnout_data)
            if success:
                logger.info(f"Burnout alert sent to {user['email']} (risk: {burnout_data.risk_level})")
            return success
        else:
            logger.debug(f"No burnout alert needed for {user['email']} (risk: {burnout_data.risk_level})")
            return False
            
    except Exception as e:
        logger.error(f"Error checking burnout for {user['email']}: {str(e)}")
        return False


async def send_all_digests_now():
    """
    Manually trigger sending digests to all users with daily_digest enabled.
    Useful for testing or manual triggers.
    """
    logger.info("Manually triggering all digests...")
    
    users = await db.users.find(
        {"notifications.daily_digest": True, "do_not_disturb": {"$ne": True}},
        {"_id": 0}
    ).to_list(1000)
    
    logger.info(f"Found {len(users)} users with daily digest enabled")
    
    success_count = 0
    for user in users:
        if await send_digest_to_user(user):
            success_count += 1
        await asyncio.sleep(0.5)
    
    logger.info(f"Sent {success_count}/{len(users)} digest emails")
    return {"sent": success_count, "total": len(users)}


# =============================================================================
# RECURRING TASK POPULATION (Midnight Job)
# =============================================================================

async def populate_recurring_tasks_for_user_scheduler(user_id: str, target_date: str):
    """
    Populate recurring tasks for a user for a specific date.
    Creates new instances of recurring commitments if they don't exist for the target date.
    """
    from models import Commitment  # noqa: F401
    import uuid
    from pymongo import UpdateOne
    
    created_count = 0
    
    try:
        # Find all recurring commitments for this user
        recurring_commitments = await db.commitments.find({
            "user_id": user_id,
            "recurrence": {"$in": ["daily", "weekly", "monthly"]}
        }).to_list(length=1000)

        # PERF (1.5): decide which instances are due, then apply them all in ONE
        # bulk_write of idempotent upserts. Was: a find_one existence check +
        # insert_one PER commitment (up to ~100k ops across all users). The upsert
        # key matches the prior existence check, so existing instances are never
        # duplicated (no unique index needed, avoiding collisions with non-instance
        # commitments that share user_id/date).
        ops = []
        now_iso = datetime.now(timezone.utc).isoformat()
        for commitment in recurring_commitments:
            recurrence = commitment.get("recurrence")
            scheduled_date = commitment.get("scheduled_date")
            completed = commitment.get("completed", False)

            should_create = False
            if recurrence == "daily":
                if scheduled_date and scheduled_date < target_date:
                    should_create = True
                elif completed and scheduled_date != target_date:
                    should_create = True
            elif recurrence == "weekly":
                original_date = datetime.strptime(scheduled_date, "%Y-%m-%d") if scheduled_date else None
                target_datetime = datetime.strptime(target_date, "%Y-%m-%d")
                if original_date and original_date.weekday() == target_datetime.weekday():
                    if completed or (scheduled_date and scheduled_date < target_date):
                        should_create = True
            elif recurrence == "monthly":
                original_date = datetime.strptime(scheduled_date, "%Y-%m-%d") if scheduled_date else None
                target_datetime = datetime.strptime(target_date, "%Y-%m-%d")
                if original_date and original_date.day == target_datetime.day:
                    if completed or (scheduled_date and scheduled_date < target_date):
                        should_create = True

            if should_create:
                # Key fields come from the filter (do NOT repeat them in $setOnInsert,
                # which would conflict). Matches the prior existence-check fields.
                key = {
                    "user_id": user_id,
                    "title": commitment.get("title"),
                    "scheduled_date": target_date,
                    "recurrence": recurrence,
                }
                on_insert = {
                    "id": str(uuid.uuid4()),
                    "description": commitment.get("description"),
                    "priority": commitment.get("priority", "Med"),
                    "due": "Today",
                    "cognitive_load": commitment.get("cognitive_load", "moderate"),
                    "sprint_slot": commitment.get("sprint_slot", 4),
                    "estimated_minutes": commitment.get("estimated_minutes", 45),
                    "deadline": commitment.get("deadline"),
                    "parent_commitment_id": commitment.get("parent_commitment_id") or commitment.get("id"),
                    "completed": False,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
                ops.append(UpdateOne(key, {"$setOnInsert": on_insert}, upsert=True))

        if ops:
            result = await db.commitments.bulk_write(ops, ordered=False)
            created_count = len(result.upserted_ids or {})
            if created_count:
                logger.info(f"Created {created_count} recurring task(s) for {target_date} (user {user_id})")

        return created_count
        
    except Exception as e:
        logger.error(f"Error populating recurring tasks for user {user_id}: {e}")
        return 0


async def populate_all_recurring_tasks():
    """
    Populate recurring tasks for ALL users for today.
    Called at midnight in each user's timezone.
    """
    utc_now = datetime.now(timezone.utc)
    today = utc_now.strftime("%Y-%m-%d")
    
    logger.info(f"Starting recurring task population for {today}...")
    
    # Get all users
    all_users = await db.users.find({}, {"_id": 0, "user_id": 1, "timezone": 1}).to_list(10000)
    
    total_created = 0
    users_processed = 0
    
    for user in all_users:
        user_id = user.get("user_id")
        if user_id:
            # Use user's timezone to determine their "today"
            user_tz_str = user.get("timezone", "America/New_York")
            try:
                user_tz = ZoneInfo(user_tz_str)
                user_today = utc_now.astimezone(user_tz).strftime("%Y-%m-%d")
                
                created = await populate_recurring_tasks_for_user_scheduler(user_id, user_today)
                total_created += created
                users_processed += 1
            except Exception as e:
                logger.error(f"Error processing user {user_id}: {e}")
        
        # Rate limit
        await asyncio.sleep(0.1)
    
    logger.info(f"Recurring task population complete: {total_created} tasks created for {users_processed} users")
    return {"created": total_created, "users_processed": users_processed}


async def get_users_for_midnight_population() -> List[Dict[str, Any]]:
    """
    Get users where it's currently midnight in their timezone.
    Used to trigger recurring task population at the start of each user's day.
    """
    utc_now = datetime.now(timezone.utc)
    
    all_users = await db.users.find({}, {"_id": 0}).to_list(10000)
    
    users_at_midnight = []
    for user in all_users:
        user_tz_str = user.get("timezone", "America/New_York")
        try:
            user_tz = ZoneInfo(user_tz_str)
            user_local_time = utc_now.astimezone(user_tz)
            
            # Check if it's midnight (hour 0) in user's timezone
            if user_local_time.hour == 0:
                users_at_midnight.append(user)
        except Exception as e:
            logger.debug(f"Timezone error for user {user.get('email', 'unknown')}: {e}")
    
    return users_at_midnight


async def run_midnight_recurring_population():
    """
    Check for users at midnight and populate their recurring tasks.
    Should be called every hour by the main scheduler loop.
    """
    users = await get_users_for_midnight_population()
    
    if users:
        logger.info(f"Found {len(users)} users at midnight - populating recurring tasks")
        
        total_created = 0
        for user in users:
            user_id = user.get("user_id")
            if user_id:
                user_tz_str = user.get("timezone", "America/New_York")
                user_tz = ZoneInfo(user_tz_str)
                user_today = datetime.now(timezone.utc).astimezone(user_tz).strftime("%Y-%m-%d")
                
                created = await populate_recurring_tasks_for_user_scheduler(user_id, user_today)
                total_created += created
                await asyncio.sleep(0.1)
        
        logger.info(f"Created {total_created} recurring tasks for {len(users)} users at midnight")
    
    return len(users)


if __name__ == "__main__":
    # Run the combined scheduler (briefings + digests)
    asyncio.run(run_scheduler())

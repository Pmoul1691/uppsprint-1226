"""
Timezone-Aware Digest Scheduler for Upsprint

Sends:
- Daily user recaps at 5 PM in each user's local timezone
- Weekly coach recaps on Sunday at 6 PM in coach's timezone

Run this as a background process or cron job every 15 minutes.
"""

import asyncio
from datetime import datetime, timedelta
from motor.motor_asyncio import AsyncIOMotorClient
import os
import pytz

# MongoDB connection
MONGO_URL = os.environ.get('MONGO_URL', 'mongodb://localhost:27017')
DB_NAME = os.environ.get('DB_NAME', 'ultradia')

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]


async def get_users_for_digest():
    """Get users who should receive digest at current time (5 PM their local time)"""
    utc_now = datetime.now(pytz.UTC)
    users_to_notify = []
    
    # Get all users with digest enabled (or not explicitly disabled)
    users = await db.users.find(
        {"notification_preferences.daily_digest": {"$ne": False}},
        {"_id": 0, "user_id": 1, "email": 1, "name": 1, "timezone": 1}
    ).to_list(10000)
    
    for user in users:
        user_tz = user.get("timezone", "UTC")
        try:
            tz = pytz.timezone(user_tz)
        except:
            tz = pytz.UTC
        
        # Get current time in user's timezone
        user_local_time = utc_now.astimezone(tz)
        
        # Check if it's 5 PM (17:00) in user's timezone (within 15-minute window)
        if user_local_time.hour == 17 and user_local_time.minute < 15:
            # Check if we already sent today
            today_str = user_local_time.strftime("%Y-%m-%d")
            already_sent = await db.digest_logs.find_one({
                "user_id": user["user_id"],
                "type": "daily",
                "date": today_str
            })
            
            if not already_sent:
                users_to_notify.append(user)
    
    return users_to_notify


async def get_coaches_for_weekly_digest():
    """Get coaches who should receive weekly digest (Sunday 6 PM their time)"""
    utc_now = datetime.now(pytz.UTC)
    coaches_to_notify = []
    
    coaches = await db.coaches.find(
        {"is_active": True},
        {"_id": 0}
    ).to_list(100)
    
    for coach in coaches:
        coach_tz = coach.get("timezone", "America/New_York")  # Default to ET for coaches
        try:
            tz = pytz.timezone(coach_tz)
        except:
            tz = pytz.timezone("America/New_York")
        
        # Get current time in coach's timezone
        coach_local_time = utc_now.astimezone(tz)
        
        # Check if it's Sunday 6 PM (within 15-minute window)
        if coach_local_time.weekday() == 6 and coach_local_time.hour == 18 and coach_local_time.minute < 15:
            # Check if we already sent this week
            week_start = (coach_local_time - timedelta(days=coach_local_time.weekday())).strftime("%Y-%m-%d")
            already_sent = await db.digest_logs.find_one({
                "coach_id": coach["coach_id"],
                "type": "weekly",
                "week_start": week_start
            })
            
            if not already_sent:
                coaches_to_notify.append(coach)
    
    return coaches_to_notify


async def send_user_daily_digests():
    """Send daily digests to users whose local time is 5 PM"""
    from emails import get_email_service, EmailRecipient
    from server import generate_user_daily_recap_data
    
    users = await get_users_for_digest()
    print(f"[{datetime.now()}] Found {len(users)} users for daily digest")
    
    email_service = get_email_service()
    sent_count = 0
    
    for user in users:
        try:
            # Generate recap data
            recap_data = await generate_user_daily_recap_data(user["user_id"])
            
            # Send email
            recipient = EmailRecipient(
                email=user["email"],
                name=user.get("name", "")
            )
            result = email_service.send_user_daily_recap(recipient, recap_data)
            
            if result.get("status") == "sent":
                sent_count += 1
                # Log the send
                await db.digest_logs.insert_one({
                    "user_id": user["user_id"],
                    "type": "daily",
                    "date": datetime.now(pytz.UTC).strftime("%Y-%m-%d"),
                    "sent_at": datetime.now(pytz.UTC).isoformat(),
                    "message_id": result.get("messageId")
                })
                print(f"  Sent to {user['email']}")
            else:
                print(f"  Failed for {user['email']}: {result}")
                
        except Exception as e:
            print(f"  Error sending to {user['email']}: {e}")
    
    return {"sent": sent_count, "total": len(users)}


async def send_coach_weekly_digests():
    """Send weekly digests to coaches on Sunday"""
    from emails import get_email_service, EmailRecipient
    from server import generate_coach_weekly_recap_data
    
    coaches = await get_coaches_for_weekly_digest()
    print(f"[{datetime.now()}] Found {len(coaches)} coaches for weekly digest")
    
    email_service = get_email_service()
    sent_count = 0
    
    for coach in coaches:
        try:
            # Generate recap data
            recap_data = await generate_coach_weekly_recap_data(coach["coach_id"])
            
            # Send email
            recipient = EmailRecipient(
                email=coach["email"],
                name=coach.get("name", "")
            )
            result = email_service.send_coach_weekly_recap(recipient, recap_data)
            
            if result.get("status") == "sent":
                sent_count += 1
                # Log the send
                week_start = (datetime.now(pytz.UTC) - timedelta(days=datetime.now(pytz.UTC).weekday())).strftime("%Y-%m-%d")
                await db.digest_logs.insert_one({
                    "coach_id": coach["coach_id"],
                    "type": "weekly",
                    "week_start": week_start,
                    "sent_at": datetime.now(pytz.UTC).isoformat(),
                    "message_id": result.get("messageId")
                })
                print(f"  Sent to {coach['email']}")
            else:
                print(f"  Failed for {coach['email']}: {result}")
                
        except Exception as e:
            print(f"  Error sending to {coach['email']}: {e}")
    
    return {"sent": sent_count, "total": len(coaches)}


async def run_scheduler():
    """Main scheduler loop - run every 15 minutes"""
    print(f"[{datetime.now()}] Starting digest scheduler...")
    
    while True:
        try:
            # Check and send user daily digests
            user_result = await send_user_daily_digests()
            print(f"[{datetime.now()}] User digests: {user_result['sent']}/{user_result['total']} sent")
            
            # Check and send coach weekly digests
            coach_result = await send_coach_weekly_digests()
            print(f"[{datetime.now()}] Coach digests: {coach_result['sent']}/{coach_result['total']} sent")
            
        except Exception as e:
            print(f"[{datetime.now()}] Scheduler error: {e}")
        
        # Wait 15 minutes before next check
        await asyncio.sleep(900)


async def run_once():
    """Run the scheduler once (for testing or cron jobs)"""
    print(f"[{datetime.now()}] Running digest check...")
    
    user_result = await send_user_daily_digests()
    print(f"User digests: {user_result['sent']}/{user_result['total']} sent")
    
    coach_result = await send_coach_weekly_digests()
    print(f"Coach digests: {coach_result['sent']}/{coach_result['total']} sent")
    
    return {"users": user_result, "coaches": coach_result}


if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1 and sys.argv[1] == "--once":
        asyncio.run(run_once())
    else:
        asyncio.run(run_scheduler())

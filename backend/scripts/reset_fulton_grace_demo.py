"""Reset only fictional local demo activity before/after browser checks."""
import os
import hashlib
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from pymongo import MongoClient

if os.environ.get("REPLIT_DEPLOYMENT"):
    raise SystemExit("Demo reset is unavailable on deployments")

# Intentionally hardcoded local. Never inherit MONGO_URL or a production DB.
client = MongoClient("mongodb://127.0.0.1:27017", serverSelectionTimeoutMS=3000)
database = client["ultradia"]
user_id = "user_fg_demo_alex"
sample = database.users.find_one({"user_id": user_id, "is_fulton_grace_demo": True})
if sample:
    today = datetime.now(ZoneInfo("America/Chicago")).date().isoformat()
    slots = [
        hashlib.sha256(f"{user_id}|{today}|{ordinal}".encode()).hexdigest()[:32]
        for ordinal in range(1, 7)
    ]
    database.sprint_day_slots.delete_many({"_id": {"$in": slots}})
    for collection in ("sprint_day_sessions", "sprint_day_slots", "daily_sprint_choices"):
        database[collection].delete_many({"user_id": user_id})
    database.commitments.delete_many({
        "user_id": user_id, "title": "Call 10 past clients for the demo",
        "id": {"$not": {"$regex": "^fg-demo-"}},
    })
    database.users.update_many(
        {"is_fulton_grace_demo": True},
        {"$set": {"sms_onboarding_prompt": {
            "attempt": 2, "dismissed_at": datetime.now(timezone.utc).isoformat(),
        }}},
    )
client.close()
print("Fictional local demo activity reset. No production connection used.")

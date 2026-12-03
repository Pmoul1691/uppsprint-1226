"""Fictional local accounts exercising the real workspace, never live tenants."""
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fastapi import HTTPException

SPACE_ID = "group_space_fulton-grace-demo"
MEMBERS = (
    ("alex", "Alex Rivera", "Call 10 past clients"),
    ("jamie", "Jamie Chen", "Follow up with three open-house buyers"),
    ("taylor", "Taylor Brooks", "Prepare the Oak Street listing plan"),
    ("morgan", "Morgan Lee", "Reconnect with four past clients"),
    ("leader", "Jordan Blake", None),
)


async def ensure_fulton_grace_demo(database, view, mongo_url):
    """Insert-only sample fixtures; preserve any work done during the demo."""
    if os.environ.get("REPLIT_DEPLOYMENT") or urlparse(mongo_url).hostname not in {
        "localhost", "127.0.0.1", "::1",
    }:
        raise HTTPException(404, "Not Found")
    if view not in {"agent", "leadership"}:
        raise HTTPException(400, "Choose agent or leadership")

    now = datetime.now(timezone.utc)
    stamp = now.isoformat()
    local_day = now.astimezone(ZoneInfo("America/Chicago")).date()
    week_start = (local_day - timedelta(days=local_day.weekday())).isoformat()
    org = {
        "_id": "fulton-grace-demo:organization",
        "organization_id": SPACE_ID,
        "slug": "fulton-grace-demo",
        "name": "Fulton Grace",
        "status": "active",
        "timezone": "America/Chicago",
        "group_space_enabled": True,
        "branding_mode": "white_label",
        "logo_url": "/brands/fulton-grace-focus-logo.png",
        "is_fulton_grace_demo": True,
        "created_at": stamp,
    }
    await database.partner_organizations.update_one(
        {"_id": org["_id"], "is_fulton_grace_demo": True},
        {"$setOnInsert": org}, upsert=True,
    )
    await database.partner_organizations.update_one(
        {"_id": org["_id"], "is_fulton_grace_demo": True, "logo_url": "/brands/fulton-grace-demo.png"},
        {"$set": {"logo_url": org["logo_url"]}},
    )
    for key, name, title in MEMBERS:
        user_id = f"user_fg_demo_{key}"
        user = {
            "_id": f"fulton-grace-demo:user:{key}",
            "user_id": user_id, "email": f"fg-demo-{key}@example.test",
            "name": name, "first_name": name.split()[0], "last_name": name.split()[1],
            "occupation": "Real estate agent" if title else "Team leader",
            "role": "Real estate agent" if title else "Team leader",
            "timezone": "America/Chicago", "auth_type": "demo",
            "subscription_tier": "pro", "subscription_status": "active",
            "is_demo": True, "demo_mode": True, "exclude_from_metrics": True,
            "is_fulton_grace_demo": True, "onboarding_completed": True,
            "walkthrough": {"version": 1, "status": "skipped"},
            # Sample identities have no real phone and should not solicit consent.
            "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": stamp},
            "created_at": stamp,
        }
        await database.users.update_one(
            {"_id": user["_id"], "is_fulton_grace_demo": True},
            {"$setOnInsert": user}, upsert=True,
        )
        membership = {
            "_id": f"fulton-grace-demo:membership:{key}",
            "organization_id": SPACE_ID, "user_id": user_id,
            "status": "active", "role": "admin" if key == "leader" else "member",
            "is_fulton_grace_demo": True, "created_at": stamp,
        }
        await database.partner_memberships.update_one(
            {"_id": membership["_id"], "is_fulton_grace_demo": True},
            {"$setOnInsert": membership}, upsert=True,
        )
        if not title:
            continue
        for completed in (False, True):
            commitment_id = f"fg-demo-{key}-{'done' if completed else 'open'}"
            row = {
                "_id": f"fulton-grace-demo:commitment:{commitment_id}",
                "id": commitment_id, "user_id": user_id,
                "title": "Send the agreed buyer follow-ups" if completed else title,
                "completed": completed, "completed_at": stamp if completed else None,
                "priority": "High", "created_at": stamp, "is_demo": True,
            }
            await database.commitments.update_one(
                {"_id": row["_id"], "is_demo": True},
                {"$setOnInsert": row}, upsert=True,
            )
            share = {
                "_id": f"fulton-grace-demo:share:{commitment_id}:{week_start}",
                "space_id": SPACE_ID, "user_id": user_id,
                "commitment_id": commitment_id, "week_start": week_start,
                "created_at": stamp,
            }
            await database.group_space_commitments.update_one(
                {"_id": share["_id"]}, {"$setOnInsert": share}, upsert=True,
            )
    selected = "leader" if view == "leadership" else "alex"
    return await database.users.find_one(
        {"user_id": f"user_fg_demo_{selected}", "is_fulton_grace_demo": True},
        {"_id": 0},
    )

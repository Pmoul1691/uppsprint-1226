#!/usr/bin/env python3
"""Seed a realistic MCP reviewer account in LOCAL MongoDB only.

This script intentionally does not print or persist authentication material.
"""
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import pymongo


def main():
    mongo_url = os.environ.get("MONGO_URL", "mongodb://127.0.0.1:27017")
    parsed = urlparse(mongo_url)
    if parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing to seed non-loopback MongoDB")
    client = pymongo.MongoClient(mongo_url, serverSelectionTimeoutMS=3000)
    client.admin.command("ping")
    db = client[os.environ.get("DB_NAME", "ultradia")]
    uid = "mcp-reviewer-local"
    today = datetime.now(timezone.utc).date()
    db.users.replace_one({"user_id": uid}, {
        "user_id": uid, "email": "mcp-reviewer@localhost", "name": "MCP Reviewer",
        "auth_type": "email", "subscription_tier": "trial",
        "subscription_status": "active",
    }, upsert=True)
    db.mcp_tokens.delete_many({"user_id": uid})
    db.mcp_grants.delete_many({"user_id": uid})
    db.mcp_audit_logs.delete_many({"user_id": uid})
    db.commitments.delete_many({"user_id": uid})
    priorities = ["High", "Med", "Low"]
    commitments = []
    titles = [
        "Send the partnership brief", "Review onboarding feedback",
        "Schedule customer interviews", "Draft the sprint recap",
        "Triage billing questions", "Polish the launch checklist",
        "Confirm analytics events", "Write the support handoff",
        "Plan next week's focus", "Archive old notes", "Check team dependencies",
        "Celebrate a shipped improvement",
    ]
    for index in range(12):
        commitments.append({
            "id": f"reviewer-commitment-{index + 1}", "user_id": uid,
            "title": titles[index], "description": "Reviewer fixture for MCP planning flows",
            "priority": priorities[index % 3], "due": "Today" if index < 4 else "This Week",
            "scheduled_date": (today + timedelta(days=index % 5)).isoformat(),
            "sprint_slot": index % 4 + 1, "completed": index == 11,
        })
    db.commitments.insert_many(commitments)
    db.commitments.replace_one({"id": "reviewer-inspector-write", "user_id": uid}, {
        "id": "reviewer-inspector-write", "user_id": uid,
        "title": "Prepare the Inspector verification note",
        "description": "Disposable local record used by MCP Inspector write checks",
        "priority": "Med", "due": "This Week",
        "scheduled_date": today.isoformat(), "sprint_slot": 4, "completed": False,
    }, upsert=True)
    db.operating_plans.replace_one({"user_id": uid, "status": "active"}, {
        "plan_id": "reviewer-operating-plan", "user_id": uid, "status": "active",
        "targets": {"daily_action": {"label": "Review the next smallest commitment"}},
    }, upsert=True)
    db.sprint_plan_objectives.delete_many({"user_id": uid})
    db.sprint_plan_objectives.insert_many([{
        "objective_id": f"reviewer-objective-{n}", "user_id": uid,
        "date": (today + timedelta(days=n)).isoformat(),
        "status": "pending", "urgency": ("High" if n == 0 else "Medium"),
        "title": [
            "Make the first customer handoff repeatable",
            "Turn feedback into two focused experiments",
            "Reduce friction in the weekly planning ritual",
            "Document the next release decision",
        ][n],
    } for n in range(4)])
    print(f"Seeded local reviewer account: {uid}")
    print("Mint a short-lived local login URL with:")
    print(f"python backend/scripts/mint_local_login_url.py --user-id {uid}")


if __name__ == "__main__":
    main()
"""Opt-in built-app check against a disposable backend, never production data."""
import json
import hashlib
import os
from pathlib import Path
import re
import subprocess
from datetime import datetime, timedelta, timezone

import jwt
import pytest


@pytest.mark.skipif(os.environ.get("RUN_WHATS_NEXT_BROWSER") != "1", reason="Opt-in production-build browser check")
def test_fulton_grace_whats_next_built_app(db, local_test_server):
    now = datetime.now(timezone.utc)
    members = []
    for width in (1280, 390):
        uid = f"TEST_whats_next_{width}"
        db.users.insert_one({
            "user_id": uid, "email": f"test_whats_next_{width}@fultongrace.com",
            "name": "Demo Test Agent", "timezone": "America/Chicago",
            "subscription_tier": "pro", "subscription_status": "active",
            "onboarding_completed": True, "do_not_disturb": True,
            "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": now.isoformat()},
            "walkthrough": {"version": 1, "status": "skipped"},
        })
        db.partner_memberships.insert_one({
            "organization_id": "partner_org_fulton_grace", "user_id": uid,
            "role": "member", "status": "active",
        })
        db.verified_login_emails.insert_one({
            "_id": uid, "user_id": uid,
            "email_hash": hashlib.sha256(f"test_whats_next_{width}@fultongrace.com".encode()).hexdigest(),
        })
        db.sprint_logs.insert_one({
            "id": f"history_{uid}", "user_id": uid, "completed": True,
            "sprint_number": 1, "duration_minutes": 75,
            "date": now.strftime("%Y-%m-%d"), "created_at": now.isoformat(),
            "completed_at": now.isoformat(),
        })
        token = jwt.encode({"user_id": uid, "exp": now + timedelta(hours=1)},
                           os.environ["JWT_SECRET"], algorithm="HS256")
        members.append({"width": width, "uid": uid, "token": token})
    frontend = Path(__file__).resolve().parents[2] / "frontend"
    config = {"api": local_test_server, "members": members}
    result = subprocess.run(
        ["node", "tests/authenticated/whats-next-built.cjs"], cwd=frontend,
        env={**os.environ, "WHATS_NEXT_FIXTURE": json.dumps(config)},
        capture_output=True, text=True, timeout=240,
    )
    error = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b",
                   "[redacted-test-session]", result.stderr)
    print(result.stdout)
    assert result.returncode == 0, error
    for member in members:
        logs = list(db.sprint_logs.find({"user_id": member["uid"], "id": {"$ne": f"history_{member['uid']}"}}))
        assert len(logs) == 1, "Cycling must not save additional Sprints"
        finished = db.sprint_day_sessions.find_one({
            "user_id": member["uid"], "intention": "Call expired listings",
        })
        assert finished and finished.get("focus_completed_at"), "Finished Sprint must retain its original intention"


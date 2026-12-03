"""Optional real-browser verification with a disposable backend and test keys."""
import json
import hashlib
import os
from pathlib import Path
import secrets
import re
import subprocess
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests
from services.installable_apps import app_for_host, install_script_tag

pytestmark = [
    pytest.mark.usefixtures("local_test_server"),
    pytest.mark.skipif(os.environ.get("RUN_FG_BROWSER") != "1", reason="Set RUN_FG_BROWSER=1 with frontend running"),
]


@pytest.mark.parametrize("host_mode", [False, True], ids=["path-entry", "dedicated-host"])
def test_real_brokerage_flow_desktop_and_mobile(db, host_mode):
    now = datetime.now(timezone.utc)
    org = "partner_org_fulton_grace"
    mode = "host" if host_mode else "path"
    uid = f"TEST_fg_browser_leader_{mode}"
    normal_uid = f"TEST_fg_browser_normal_{mode}"
    platform_uid = f"TEST_fg_browser_platform_{mode}"
    removed_uid = f"TEST_fg_browser_removed_{mode}"
    removed_email = f"test_fg_removed_{mode}@fultongrace.com"
    gmail_email = f"test.fg.refused.{mode}@gmail.com"
    db.users.insert_many([
        {"user_id": uid, "email": f"test_fg_leader_{mode}@fultongrace.com", "name": "Test Leadership",
         "subscription_tier": "free", "onboarding_completed": True,
         "timezone": "America/Chicago",
         "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": now.isoformat()},
         "walkthrough": {"version": 1, "status": "skipped"}},
        {"user_id": normal_uid, "email": f"test_fg_normal_{mode}@example.test", "name": "Test Standard",
         "subscription_tier": "pro", "subscription_status": "active", "onboarding_completed": True,
         # This comparison account has already declined the optional SMS step.
         # New-agent onboarding remains exercised above; do not race a later
         # SMS prompt while checking the standard returning-member header.
         "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": now.isoformat()},
         "walkthrough": {"version": 1, "status": "skipped"}},
        {"user_id": platform_uid, "email": f"test_fg_platform_{mode}@example.test", "name": "Test Platform", "is_admin": True},
        {"user_id": removed_uid, "email": removed_email, "name": "Removed Agent", "subscription_tier": "free"},
    ])
    db.partner_memberships.insert_one({"organization_id": org, "user_id": uid, "role": "admin", "status": "active"})
    db.verified_login_emails.insert_one({"_id": uid, "user_id": uid,
        "email_hash": hashlib.sha256(f"test_fg_leader_{mode}@fultongrace.com".encode()).hexdigest()})
    db.partner_memberships.insert_one({"organization_id": org, "user_id": removed_uid, "role": "member", "status": "removed"})
    # A returning standard member needs real completed history. Onboarding
    # flags alone intentionally do not unlock the returning-member shell.
    for returning_id in (normal_uid, uid):
        db.sprint_logs.insert_one({
            "id": f"TEST_fg_returning_history_{returning_id}", "user_id": returning_id,
            "completed": True, "sprint_number": 1, "duration_minutes": 75,
            "date": now.strftime("%Y-%m-%d"),
            "created_at": now.isoformat(), "completed_at": now.isoformat(),
        })
    def session(user_id):
        token = jwt.encode({"user_id": user_id, "exp": now + timedelta(hours=1)},
                           os.environ["JWT_SECRET"], algorithm="HS256")
        user = db.users.find_one({"user_id": user_id}, {"_id": 0})
        return {"token": token, "user": user}
    leader = session(uid)
    api = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
    response = requests.get(f"{api}/api/partner-organizations/partner_org_oneday/monthly-codes",
                             headers={"Authorization": f"Bearer {session(platform_uid)['token']}"}, timeout=20)
    response.raise_for_status()
    oneday_code = next(row["code"] for row in response.json()["codes"] if row["role"] == "member")
    oneday_slug = db.partner_organizations.find_one({"organization_id": "partner_org_oneday"})["slug"]
    magic = {}
    for width in (1280, 390):
        agent_id = f"TEST_fg_browser_agent_{mode}_{width}"
        db.users.insert_one({
            "user_id": agent_id, "email": f"test_fg_browser_{mode}_{width}@fultongrace.com",
            "name": f"Synthetic FG Agent {mode} {width}", "subscription_tier": "free",
            "onboarding_completed": True, "timezone": "America/Chicago",
            "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": now.isoformat()},
            "walkthrough": {"version": 1, "status": "skipped"},
        })
        db.sprint_logs.insert_one({
            "id": f"TEST_fg_agent_history_{mode}_{width}", "user_id": agent_id,
            "completed": True, "sprint_number": 1, "duration_minutes": 75,
            "date": now.strftime("%Y-%m-%d"),
            "created_at": now.isoformat(), "completed_at": now.isoformat(),
        })
    for key, email in [
        *[(width, f"test_fg_browser_{mode}_{width}@fultongrace.com") for width in (1280, 390)],
        ("gmail", gmail_email), ("removed", removed_email),
    ]:
        nonce = secrets.token_urlsafe(24)
        db.magic_email_tokens.insert_one({
            "email": email, "nonce": nonce, "status": "unused",
            "created_at": now, "expires_at": now + timedelta(minutes=15),
            "final_destination": ("https://fultongrace.upsprint.io/" if host_mode else "/join?program=fulton-grace"),
        })
        magic[key] = jwt.encode({"email": email, "nonce": nonce, "magic_email": True,
                                   "exp": now + timedelta(minutes=15)},
                                  os.environ["JWT_SECRET"], algorithm="HS256")
    config = {
        "api": api, "onedayCode": oneday_code, "onedaySlug": oneday_slug,
        "magic": magic, "hostMode": host_mode,
        # CRA dev HTML does not go through the production HTML decorator.
        # Use the actual server-generated tag and actual public script, not a
        # fake app-install bridge, when verifying its native prompt handoff.
        "installHead": install_script_tag(app_for_host(
            "fultongrace.upsprint.io" if host_mode else "upsprint.io")),
        "leader": leader, "normal": session(normal_uid),
    }
    frontend = Path(__file__).resolve().parents[2] / "frontend"
    result = subprocess.run(
        ["node", "tests/authenticated/fulton-grace-real-flow.cjs"], cwd=frontend,
        env={**os.environ, "FG_BROWSER_FIXTURE": json.dumps(config)},
        text=True, capture_output=True, timeout=240)
    # Provider traces can include even these disposable bearer credentials.
    # Never expose them in pytest's failure rendering.
    result.stderr = re.sub(r"(?i)(authorization: Bearer )\S+", r"\1[redacted]", result.stderr)
    result.stderr = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[redacted-session]", result.stderr)
    print(result.stdout)
    assert result.returncode == 0, result.stderr
    print(result.stdout)
    refused = db.users.find_one({"email": gmail_email})
    assert not db.partner_memberships.find_one({"organization_id": org, "user_id": refused["user_id"]})
    if host_mode:
        assert not refused.get("workspace_trial_started_at")
        assert not refused.get("trial_expires_at")
    assert db.partner_memberships.find_one({"organization_id": org, "user_id": removed_uid})["status"] == "removed"

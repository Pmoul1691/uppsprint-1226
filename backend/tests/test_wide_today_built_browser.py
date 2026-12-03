"""Built-app responsive checks with real disposable auth, API and Room media."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from datetime import datetime, timezone

import pytest

from test_private_room_media import media_harness


@pytest.mark.skipif(os.environ.get("RUN_WIDE_TODAY_BROWSER") != "1", reason="Opt-in real built-app layout check")
def test_wide_today_on_both_hosts_and_all_requested_widths(media_harness):
    h = media_harness
    now = datetime.now(timezone.utc)
    members = []
    for site in ("fultongrace", "upsprint"):
        for width in (1280, 1440, 1920, 390):
            member = h["members"].create(
                name="Layout Test Agent", email=f"wide_{site}_{width}@{'fultongrace.com' if site == 'fultongrace' else 'example.test'}",
                timezone="America/Chicago", onboarding_completed=True, do_not_disturb=True,
                sms_onboarding_prompt={"attempt": 2, "dismissed_at": now.isoformat()},
                walkthrough={"version": 1, "status": "skipped"},
            )
            uid = member["user_id"]
            h["db"].sprint_logs.insert_one({
                "id": f"history_{uid}", "user_id": uid, "completed": True,
                "sprint_number": 1, "duration_minutes": 75,
                "date": now.strftime("%Y-%m-%d"), "created_at": now.isoformat(),
                "completed_at": now.isoformat(),
            })
            if site == "fultongrace":
                h["db"].verified_login_emails.insert_one({
                    "_id": uid, "user_id": uid,
                    "email_hash": hashlib.sha256(member["email"].encode()).hexdigest(),
                })
                h["db"].partner_memberships.insert_one({
                    "organization_id": "partner_org_fulton_grace", "user_id": uid,
                    "role": "member", "status": "active",
                })
            members.append({
                "width": width, "uid": uid, "token": member["token"], "site": site,
                "origin": "https://upsprint.io" if site == "upsprint" else "https://fultongrace.upsprint.io",
            })
    root = Path(__file__).resolve().parents[2]
    config = {"api": h["base"], "mediaUrl": h["media_url"], "members": members, "layoutAudit": True}
    result = subprocess.run(
        ["node", "tests/authenticated/whats-next-built.cjs"], cwd=root / "frontend",
        env={**os.environ, "WHATS_NEXT_FIXTURE": json.dumps(config)},
        capture_output=True, text=True, timeout=420,
    )
    error = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[test-session]", result.stderr)
    print(result.stdout)
    assert result.returncode == 0, error
    for member in members:
        assert h["db"].sprint_logs.count_documents({
            "user_id": member["uid"], "id": {"$ne": f"history_{member['uid']}"},
        }) == 1

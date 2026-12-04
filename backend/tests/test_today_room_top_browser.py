"""Opt-in compiled Today checks with disposable auth, API and real local SFU."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

import pytest

from test_private_room_media import media_harness


@pytest.mark.skipif(os.environ.get("RUN_TODAY_ROOM_TOP") != "1", reason="Opt-in compiled Room layout browser check")
def test_today_room_button_and_top_dock(monkeypatch, request):
    emails = [f"room_top_{site}@fultongrace.com" for site in ("upsprint", "fultongrace")]
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "allowlist")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", ",".join(emails))
    h = request.getfixturevalue("media_harness")
    members = []
    for site, email in zip(("upsprint", "fultongrace"), emails):
        member = h["members"].create(
            name="Room layout member", email=email, onboarding_completed=True,
            walkthrough={"version": 1, "status": "skipped"},
        )
        uid = member["user_id"]
        h["db"].sprint_logs.insert_one({
            "id": f"history_{uid}", "user_id": uid, "completed": True,
            "duration_minutes": 30, "date": "2026-11-29",
            "completed_at": "2026-11-29T18:00:00+00:00",
        })
        if site == "fultongrace":
            h["db"].verified_login_emails.insert_one({
                "_id": uid, "user_id": uid,
                "email_hash": hashlib.sha256(email.encode()).hexdigest(),
            })
            h["db"].partner_memberships.insert_one({
                "organization_id": "partner_org_fulton_grace", "user_id": uid,
                "role": "member", "status": "active",
            })
        members.append({"site": site, "id": uid, "token": member["token"]})
    root = Path(__file__).resolve().parents[2]
    config = {
        "api": h["base"], "mediaUrl": h["media_url"],
        "frontend": "http://127.0.0.1:5013", "members": members,
        "chromium": shutil.which("chromium"),
    }
    process = subprocess.run(
        ["node", "tests/media/today-room-top.cjs"], cwd=root / "frontend",
        input=json.dumps(config), capture_output=True, text=True, timeout=240,
    )
    print(process.stdout)
    errors = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b", "[test-session]", process.stderr)
    assert process.returncode == 0, errors

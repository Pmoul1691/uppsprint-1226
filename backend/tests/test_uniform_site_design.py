"""Opt-in four-host evidence using real auth, local APIs and a local SFU."""
import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import secrets

import pytest
import requests
import jwt
from conftest import _TEST_JWT_SECRET

from test_private_room_media import media_harness, media_state


ROOT = Path(__file__).resolve().parents[2]
SITES = [
    ("upsprint", "upsprint.io", "UpSprint", "#AE4F56", None),
    ("oneday", "oneday.upsprint.io", "OneDay", "#B45D5A", "partner_org_oneday"),
    ("soberfounders", "soberfounders.upsprint.io", "Sober Founders", "#0F875D", "group_space_sober-productivity-group"),
    ("fultongrace", "fultongrace.upsprint.io", "Fulton Grace Focus", "#043B87", "partner_org_fulton_grace"),
]
pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_UNIFORM_SITE_DESIGN") != "1",
    reason="Opt-in: workspace frontend, local MongoDB, Chromium and local SFU required",
)


@pytest.mark.parametrize("site,host,name,accent,organization", SITES, ids=[row[0] for row in SITES])
def test_four_host_authorized_design_evidence(media_harness, site, host, name, accent, organization):
    h = media_harness
    now = datetime.now(timezone.utc)
    yesterday = now - timedelta(days=1)
    agents = []
    for width in (1280, 390):
        agent = h["members"].create(
            name=f"Synthetic member {width}",
            email=f"test_uniform_{site}_{width}@" + ("fultongrace.com" if site == "fultongrace" else "example.test"),
            onboarding_completed=True, timezone="America/Chicago",
            sms_onboarding_prompt={"attempt": 2, "dismissed_at": now.isoformat()},
            walkthrough={"version": 1, "status": "skipped"},
            **({"oneday_cohort_member": True, "oneday_setup_completed_at": yesterday.isoformat(),
                "oneday_setup_required": False} if site == "oneday" else {}),
        )
        agents.append(agent)
        h["db"].sprint_logs.insert_one({
            "id": f"TEST_uniform_history_{site}_{width}", "user_id": agent["user_id"],
            "completed": True, "sprint_number": 1, "duration_minutes": 75,
            "date": yesterday.strftime("%Y-%m-%d"), "created_at": yesterday.isoformat(),
            "completed_at": yesterday.isoformat(),
        })
        if organization:
            assert h["db"].partner_organizations.find_one({"organization_id": organization}), "Canonical test organization must exist"
            h["db"].partner_memberships.insert_one({
                "organization_id": organization, "user_id": agent["user_id"],
                "role": "member", "status": "active",
            })
        if site == "fultongrace":
            h["db"].verified_login_emails.insert_one({
                "_id": agent["user_id"], "user_id": agent["user_id"],
                "email_hash": hashlib.sha256(agent["email"].encode()).hexdigest(),
            })
        # Verify the ordinary auth guard, rather than mocking /auth/me in Chromium.
        me = requests.get(h["base"] + "/api/auth/me", headers=agent["headers"], timeout=15)
        assert me.status_code == 200 and me.json()["user_id"] == agent["user_id"]
    assert requests.get(h["base"] + "/api/auth/me", timeout=15).status_code == 401
    config = {
        "backend": h["base"], "origin": f"https://{host}", "site": site,
        "name": name, "accent": accent, "mediaUrl": h["media_url"],
        "workspacePath": (
            "/group-spaces/group_space_sober-productivity-group" if site == "soberfounders"
            else "/oneday" if site == "oneday" else "/"
        ),
        "chromium": shutil.which("chromium"),
        "members": [{"id": a["user_id"], "name": a["name"], "token": a["token"]} for a in agents],
        "productionBuild": os.environ.get("UNIFORM_PRODUCTION_BUILD"),
    }
    if site == "fultongrace":
        config["magic"] = []
        for agent in agents:
            nonce = secrets.token_urlsafe(24)
            h["db"].magic_email_tokens.insert_one({
                "email": agent["email"], "nonce": nonce, "status": "unused",
                "created_at": now, "expires_at": now + timedelta(minutes=15),
                "final_destination": f"https://{host}/",
            })
            config["magic"].append(jwt.encode({
                "email": agent["email"], "nonce": nonce, "magic_email": True,
                "exp": now + timedelta(minutes=15),
            }, _TEST_JWT_SECRET, algorithm="HS256"))
    def run_phase(phase):
        result = subprocess.run(
            ["node", "frontend/tests/design/uniform-sites-real.cjs"], cwd=ROOT,
            input=json.dumps({**config, "phase": phase}), text=True, capture_output=True, timeout=300,
        )
        errors = re.sub(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+\b", "[redacted-session]", result.stderr)
        print(result.stdout)
        assert result.returncode == 0, errors
        return result.stdout
    run_phase("surfaces")
    if os.environ.get("UNIFORM_SURFACES_ONLY") == "1":
        # Explicit diagnostic scope: eight captures per host, not Room/media
        # verification and not a passing complete40-capture matrix.
        return
    # Start the Room only after Today has been exercised. Creating an instant
    # Room legitimately starts a Sprint and must not pre-empt the Today check.
    owner, peer = agents
    if site == "fultongrace":
        evidence = json.loads((ROOT / "generated-artifacts/stage5-marketing/sites/fultongrace/evidence.json").read_text())
        assert evidence["invitation"]["invited"] is True
        room_id = evidence["invitation"]["roomId"]
        config["inviteUrl"] = evidence["invitation"]["joinUrl"]
    else:
        response = requests.post(
            h["base"] + "/api/scheduled-rooms/instant", headers=owner["headers"],
            json={"name": "A shared focus Room", "timed": False, "duration_minutes": 90}, timeout=20,
        )
        assert response.status_code == 200
        room_id = response.json()["room_id"]
        # Restrict only this disposable fixture without dispatching invitations.
        h["db"].scheduled_rooms.update_one({"id": room_id}, {"$set": {
            "privacy": "private", "share_token": None, "invitees": [{"email": peer["email"]}],
        }})
    assert requests.get(h["base"] + f"/api/scheduled-rooms/public/{room_id}", timeout=10).status_code == 404
    config["roomId"] = room_id
    assert "PASS 10 authorized host captures and real two-account video" in run_phase("room")
    assert all(count == 0 for count in asyncio.run(media_state(h["media_url"])).values())
    assert h["db"].meeting_recordings.count_documents({}) == 0
    assert h["db"].recordings.count_documents({}) == 0

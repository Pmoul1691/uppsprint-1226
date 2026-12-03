"""Opt-in Meet preview: compiled UI, isolated API, four accounts, real local SFU."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from datetime import datetime, timedelta, timezone

import pytest
import requests

from test_private_room_media import media_harness, media_state

ROOT = Path(__file__).resolve().parents[2]
EMAILS = [f"meet_preview_{i}@fultongrace.com" for i in range(5)]
pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_MEET_ROOM_MEDIA") != "1",
    reason="Opt-in: compiled frontend, isolated API/SFU and synthetic devices required",
)


@pytest.fixture
def meet_harness(monkeypatch, request):
    # Test-only enrollment in a throwaway DB/process. Never modifies workspace
    # or production enrollment, and never uses workspace provider credentials.
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "allowlist")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", ",".join(EMAILS))
    return request.getfixturevalue("media_harness")


@pytest.mark.parametrize("site", ["upsprint", "fultongrace"])
def test_four_accounts_in_meet_preview(meet_harness, site):
    h = meet_harness
    assert (ROOT / "generated-artifacts/fg-signin/build/index.html").is_file()
    agents = [h["members"].create(name=f"Preview agent {i + 1}", email=email)
              for i, email in enumerate(EMAILS[:4])]
    idle = h["members"].create(name="Preview inbox member", email=EMAILS[4])
    for agent in [*agents, idle]:
        h["db"].sprint_logs.insert_one({
            "user_id": agent["user_id"], "completed": True, "duration_minutes": 30,
            "date": "2026-11-29", "created_at": "2026-11-29T18:00:00+00:00",
        })
        h["db"].commitments.insert_many([{
            "id": f'{agent["user_id"]}_work_{i}', "user_id": agent["user_id"],
            "title": f'{agent["name"]}: work {i + 1}', "completed": False,
            "priority": "medium", "category": "admin", "sprint_slot": 4,
            "google_sync_excluded": True, "created_at": f"2026-11-0{i+1}T12:00:00+00:00",
        } for i in range(3)])
    # A known historical overlap, not an inferred same-bucket join.
    now = datetime.now(timezone.utc)
    h["db"].sprint_day_sessions.insert_many([{
        "user_id": a["user_id"], "room_id": "TEST_prior_overlap_" + agents[0]["user_id"], "mode": "room",
        "status": "completed", "result": "completed",
        "started_at": (now-timedelta(hours=3)).isoformat(),
        "focus_ends_at": (now-timedelta(hours=2)).isoformat(),
    } for a in agents])
    h["db"].member_favorites.insert_one({
        "user_id": agents[0]["user_id"], "favorite_user_id": agents[1]["user_id"],
        "created_at": now.isoformat(),
    })
    fulton = site == "fultongrace"
    headers = dict(agents[0]["headers"])
    if fulton:
        headers.update({"X-Forwarded-Host": "fultongrace.upsprint.io",
                        "X-Forwarded-Proto": "https"})
        for agent in [*agents, idle]:
            h["db"].verified_login_emails.insert_one({
                "_id": agent["user_id"], "user_id": agent["user_id"],
                "email_hash": hashlib.sha256(agent["email"].encode()).hexdigest(),
            })
            h["db"].partner_memberships.insert_one({
                "organization_id": "partner_org_fulton_grace",
                "user_id": agent["user_id"], "role": "member", "status": "active",
            })
        created = requests.post(h["base"] + "/api/fulton-grace/rooms", headers=headers,
                                json={"name": "Preview layout check", "kind": "private",
                                      "duration_minutes": 90, "weekly": False,
                                      "invited_user_ids": [a["user_id"] for a in agents[1:]]},
                                timeout=20)
        assert created.status_code == 200
        room_id = created.json()["room"]["id"]
        # Exercise share in an open room, not a focus phase that intentionally
        # prohibits screen sharing. Native timed Focus is checked separately.
        h["db"].scheduled_rooms.update_one({"id": room_id}, {"$set": {"timed": False}})
    else:
        created = requests.post(h["base"] + "/api/scheduled-rooms/instant", headers=headers,
                                json={"name": "Preview layout check", "timed": False,
                                      "duration_minutes": 90}, timeout=20)
        assert created.status_code == 200
        room_id = created.json()["room_id"]
        h["db"].scheduled_rooms.update_one({"id": room_id}, {"$set": {
            "privacy": "private", "share_token": None,
            "invitees": [{"email": a["email"]} for a in agents[1:]],
        }})
    for agent in agents:
        result = requests.get(h["base"] + "/api/me/features", headers=agent["headers"], timeout=10)
        assert result.json()["features"]["meet_room_layout"] is True
    outsider = h["members"].create()
    assert requests.get(h["base"] + "/api/me/features", headers=outsider["headers"],
                        timeout=10).json()["features"]["meet_room_layout"] is False
    config = {
        "backend": h["base"], "mediaUrl": h["media_url"],
        "origin": f"https://{'fultongrace.' if fulton else ''}upsprint.io",
        "frontend": "http://127.0.0.1:5013", "roomId": room_id,
        "fultonGrace": fulton, "chromium": shutil.which("chromium"),
        "outputDir": f"generated-artifacts/meet-room-audits/{site}",
        "members": [{"id": a["user_id"], "name": a["name"], "token": a["token"]}
                    for a in agents],
        "idleMember": {"id": idle["user_id"], "name": idle["name"], "token": idle["token"]},
    }
    process = subprocess.Popen(
        ["node", "frontend/tests/media/meet-room-media.cjs"], cwd=ROOT,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, start_new_session=True,
    )
    try:
        output, errors = process.communicate(json.dumps(config), timeout=600)
    except subprocess.TimeoutExpired:
        pytest.fail("Meet room media checks exceeded 600 seconds.")
    finally:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    assert process.returncode == 0, output + errors
    assert "four real participants" in output
    assert "remote video and audio counters increased" in output
    assert "screen share" in output
    assert all(count == 0 for count in asyncio.run(media_state(h["media_url"])).values())
    print(output)

"""Opt-in dark-room audit using disposable accounts and a real loopback SFU."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess

import pytest
import requests

from test_private_room_media import media_harness, media_state

ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_DARK_ROOM_MEDIA") != "1",
    reason="Opt-in: isolated local API, SFU and synthetic browser devices required",
)


@pytest.mark.parametrize("site", ["upsprint", "oneday", "soberfounders", "fultongrace"])
def test_branded_dark_rooms_with_two_real_media_connections(media_harness, site):
    h = media_harness
    agents = [h["members"].create(name=f"Synthetic {role}", email=f"dark_{role}@fultongrace.com")
              for role in ("owner", "peer")]
    owner, peer = agents
    fulton = site == "fultongrace"
    headers = dict(owner["headers"])
    if fulton:
        headers.update({"X-Forwarded-Host": "fultongrace.upsprint.io",
                        "X-Forwarded-Proto": "https"})
        for agent in agents:
            h["db"].verified_login_emails.insert_one({
                "_id": agent["user_id"], "user_id": agent["user_id"],
                "email_hash": hashlib.sha256(agent["email"].lower().encode()).hexdigest(),
            })
            h["db"].partner_memberships.insert_one({
                "organization_id": "partner_org_fulton_grace",
                "user_id": agent["user_id"], "role": "member", "status": "active",
            })
        response = requests.post(h["base"] + "/api/fulton-grace/rooms", headers=headers,
                                 json={"name": "Synthetic dark Room", "kind": "private",
                                       "duration_minutes": 90, "weekly": False,
                                       "invited_user_ids": [peer["user_id"]]}, timeout=20)
        assert response.status_code == 200
        room_id = response.json()["room"]["id"]
        # Org private invitation access is granted only to the invited account.
        assert requests.get(h["base"] + f"/api/scheduled-rooms/public/{room_id}",
                            timeout=10).status_code == 404
    else:
        response = requests.post(h["base"] + "/api/scheduled-rooms/instant",
                                 headers=headers, json={"name": "Synthetic dark Room",
                                                        "timed": False, "duration_minutes": 90},
                                 timeout=20)
        assert response.status_code == 200
        room_id = response.json()["room_id"]
        h["db"].scheduled_rooms.update_one({"id": room_id}, {"$set": {
            "privacy": "private", "share_token": None,
            "invitees": [{"email": peer["email"]}],
        }})
    assert requests.get(h["base"] + f"/api/scheduled-rooms/public/{room_id}",
                        headers=peer["headers"], timeout=10).status_code == 200
    config = {
        "backend": h["base"],
        "origin": f"https://{'' if site == 'upsprint' else site + '.'}upsprint.io",
        "fultonGrace": fulton, "themeAudit": True, "roomId": room_id,
        "mediaUrl": h["media_url"], "chromium": shutil.which("chromium"),
        "outputDir": f"generated-artifacts/dark-live-rooms/{site}",
        "members": [{"id": a["user_id"], "name": a["name"], "token": a["token"]}
                    for a in agents],
    }
    process = subprocess.Popen(["node", "frontend/tests/media/private-room-media.cjs"],
                               cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, text=True, start_new_session=True)
    try:
        output, errors = process.communicate(json.dumps(config), timeout=240)
    except subprocess.TimeoutExpired:
        pytest.fail("Dark-room media audit exceeded 240 seconds.")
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
    assert "both browsers rendered one another and decoded increasing remote video frames" in output
    assert "both microphones unmuted, sent audio packets" in output
    assert "owner ended Room and both browsers disconnected" in output
    assert asyncio.run(media_state(h["media_url"])) == {}
    print(f"{site}: {output}")

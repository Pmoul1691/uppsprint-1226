"""Opt-in Fulton Grace private Room check with real isolated WebRTC transport."""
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
ORG = "partner_org_fulton_grace"
pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_FG_MEDIA") != "1",
    reason="Opt-in: local LiveKit, Chromium, MongoDB and workspace frontend required",
)


def test_two_fulton_grace_agents_join_private_room_and_exchange_media(media_harness):
    h = media_harness
    agents = [
        h["members"].create(
            name=name, email=f"test_fg_media_{kind}@fultongrace.com",
        )
        for kind, name in (
            ("owner", "Synthetic FG Owner"),
            ("peer", "Synthetic FG Peer"),
            ("leader", "Synthetic FG Leadership"),
        )
    ]
    for index, agent in enumerate(agents):
        h["db"].verified_login_emails.insert_one({
            "_id": agent["user_id"], "user_id": agent["user_id"],
            "email_hash": hashlib.sha256(agent["email"].lower().encode()).hexdigest(),
        })
        h["db"].partner_memberships.insert_one({
            "organization_id": ORG, "user_id": agent["user_id"],
            "role": "admin" if index == 2 else "member", "status": "active",
        })
    owner, peer, leader = agents
    headers = {
        **owner["headers"], "X-Forwarded-Host": "fultongrace.upsprint.io",
        "X-Forwarded-Proto": "https",
    }
    response = requests.post(
        h["base"] + "/api/fulton-grace/rooms", headers=headers,
        json={
            "name": "Synthetic private Fulton Grace Room", "kind": "private",
            "duration_minutes": 90, "weekly": False,
            "invited_user_ids": [peer["user_id"]],
        }, timeout=20,
    )
    assert response.status_code == 200, f"Private Room create returned {response.status_code}"
    room_id = response.json()["room"]["id"]
    public_url = h["base"] + f"/api/scheduled-rooms/public/{room_id}"
    assert requests.get(public_url, timeout=10).status_code == 404
    assert requests.get(public_url, headers=leader["headers"], timeout=10).status_code == 404
    assert requests.get(public_url, headers=peer["headers"], timeout=10).status_code == 200
    assert requests.post(
        h["base"] + "/api/scheduled-rooms/join", headers=leader["headers"],
        json={"scheduled_room_id": room_id}, timeout=10,
    ).status_code == 404

    config = {
        "backend": h["base"], "origin": "https://fultongrace.upsprint.io",
        "fultonGrace": True, "roomId": room_id, "mediaUrl": h["media_url"],
        "chromium": shutil.which("chromium"),
        "outputDir": "generated-artifacts/stage4-fulton-grace/media",
        "members": [
            {"id": agent["user_id"], "name": agent["name"], "token": agent["token"]}
            for agent in (owner, peer)
        ],
    }
    process = subprocess.Popen(
        ["node", "frontend/tests/media/private-room-media.cjs"], cwd=ROOT,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, start_new_session=True,
    )
    try:
        output, errors = process.communicate(json.dumps(config), timeout=240)
    except subprocess.TimeoutExpired:
        pytest.fail("Fulton Grace two-browser media check exceeded 240 seconds.")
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
    assert "Fulton Grace host switched from one actual participant to two" in output
    assert "owner ended Room and both browsers disconnected" in output
    print(output)
    room = h["db"].scheduled_rooms.find_one({"id": room_id})
    assert room["status"] == "ended" and not room.get("participants")
    assert asyncio.run(media_state(h["media_url"])) == {}
    assert h["db"].meeting_recordings.count_documents({}) == 0
    assert h["db"].recordings.count_documents({}) == 0

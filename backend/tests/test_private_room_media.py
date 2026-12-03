"""Opt-in, real two-browser media check. See docs/private-room-media-smoke.md."""
import asyncio
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time

import pytest
import requests
from pymongo import MongoClient

import conftest
from http_members import LocalMembers


ROOT = Path(__file__).resolve().parents[2]
pytestmark = pytest.mark.skipif(
    os.environ.get("PRIVATE_ROOM_MEDIA_SMOKE") != "1",
    reason="Opt-in: requires local LiveKit, Chromium, frontend and MongoDB",
)


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def stop(process):
    if process is not None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


@pytest.fixture
def media_harness(tmp_path):
    """Use local dev media keys only, never workspace provider credentials."""
    binary = Path(os.environ.get(
        "LOCAL_LIVEKIT_BINARY",
        ROOT / "generated-artifacts/room-media-tools/livekit-server",
    )).resolve()
    assert binary.is_file(), "Install the pinned local LiveKit binary described in the runbook."
    assert shutil.which("chromium"), "The Nix Chromium wrapper is required."
    assert conftest._local_mongod_is_up(), "Start the MongoDB workflow."
    origin = "http://127.0.0.1:5000"
    assert requests.get(origin, timeout=15).status_code == 200, "Start the frontend workflow."
    port, tcp_port, udp_port = free_port(), free_port(), free_port()
    config_file = tmp_path / "livekit.yaml"
    config_file.write_text(
        f"port: {port}\nrtc:\n  tcp_port: {tcp_port}\n"
        f"  udp_port: {udp_port}\n  use_external_ip: false\nlogging:\n  level: error\n"
    )
    env = conftest._build_subprocess_env(os.environ)
    # The shared HTTP harness deliberately strips all provider keys. This
    # separate opt-in server restores ONLY documented local --dev credentials.
    env.update({
        "LIVEKIT_URL": f"ws://127.0.0.1:{port}",
        "LIVEKIT_API_KEY": "devkey",
        "LIVEKIT_API_SECRET": "secret",
        "SMS_AUTOMATED_ENABLED": "false",
        "ADMIN_EMAILS": "",
    })
    assert env["DEV_MONGO_URL"] == "mongodb://127.0.0.1:27017"
    assert "MONGO_URL" not in env and "REPLIT_DEPLOYMENT" not in env
    assert not any(env.get(key) for key in conftest._OUTBOUND_PROVIDER_ENV
                   if key not in ("LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"))
    media = api = None
    client = MongoClient(env["DEV_MONGO_URL"])
    database = client[env["DB_NAME"]]
    assert database.name.startswith("ultradia_test_")
    members = LocalMembers(database)
    with (tmp_path / "media.log").open("wb") as media_log, (
        tmp_path / "api.log"
    ).open("wb") as api_log:
        try:
            media = subprocess.Popen(
                [str(binary), "--dev", "--bind", "127.0.0.1", "--node-ip",
                 "127.0.0.1", "--config", str(config_file)],
                env=env, stdout=media_log, stderr=subprocess.STDOUT,
            )
            media_http = f"http://127.0.0.1:{port}"
            assert conftest._wait_for_server(media_http, timeout=20), "Local media server failed to start."
            api = subprocess.Popen(
                [sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1",
                 "--port", str(conftest._HARNESS_PORT), "--log-level", "warning",
                 "--no-access-log"],
                cwd=ROOT / "backend", env=env, stdout=api_log, stderr=subprocess.STDOUT,
            )
            base = conftest._HARNESS_URL
            assert conftest._wait_for_server(base + "/api/health", timeout=45), "Local API failed to start."
            deadline = time.monotonic() + 45
            while time.monotonic() < deadline:
                if conftest._index_setup_state(database.name)[0]:
                    break
                time.sleep(.5)
            else:
                pytest.fail("Local API safety indexes did not initialize.")
            yield {
                "base": base, "origin": origin, "db": database,
                "members": members, "media_url": media_http,
            }
        finally:
            # Stop all writers before dropping every test collection. Stopping
            # the dedicated SFU also removes rooms after interrupted failures.
            stop(api)
            stop(media)
            members.cleanup()
            client.drop_database(database.name)
            assert database.name not in client.list_database_names()
            client.close()


async def media_state(url):
    from livekit.api import LiveKitAPI, ListRoomsRequest, ListParticipantsRequest
    async with LiveKitAPI(url=url, api_key="devkey", api_secret="secret") as api:
        rooms = (await api.room.list_rooms(ListRoomsRequest())).rooms
        return {
            room.name: len((await api.room.list_participants(
                ListParticipantsRequest(room=room.name)
            )).participants)
            for room in rooms
        }


def test_two_members_exchange_media_leave_and_end(media_harness):
    h = media_harness
    owner = h["members"].create(name="Media Smoke Owner")
    peer = h["members"].create(name="Media Smoke Peer")
    # Same creation endpoint as AppShell's current Room launcher, no invite
    # endpoint or email fan-out. The local fixture then restricts the Room and
    # seeds its allowlist directly, without dispatching invitations.
    response = requests.post(
        h["base"] + "/api/scheduled-rooms/instant", headers=owner["headers"],
        json={"name": "Disposable private media smoke", "timed": False,
              "duration_minutes": 90}, timeout=20,
    )
    assert response.status_code == 200, f"Local Room creation failed: {response.status_code}"
    created = response.json()
    room_id = created["room_id"]
    h["db"].scheduled_rooms.update_one({"id": room_id}, {"$set": {
        "privacy": "private", "share_token": None,
        "invitees": [{"email": peer["email"]}],
    }})
    assert requests.get(
        h["base"] + f"/api/scheduled-rooms/public/{room_id}", timeout=10,
    ).status_code == 404
    config = {
        "backend": h["base"], "origin": h["origin"], "roomId": room_id,
        "mediaUrl": h["media_url"],
        "chromium": shutil.which("chromium"),
        "members": [{"id": member["user_id"], "name": member["name"],
                     "token": member["token"]} for member in (owner, peer)],
    }
    process = subprocess.Popen(
        ["node", "frontend/tests/media/private-room-media.cjs"],
        cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, text=True, start_new_session=True,
    )
    try:
        output, errors = process.communicate(json.dumps(config), timeout=210)
    except subprocess.TimeoutExpired:
        pytest.fail("Private Room browser check exceeded its 210-second budget.")
    finally:
        # Kill the whole browser process group even if Node times out before
        # reaching its own finally block. Do not leave fake capture running.
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    # The browser runner emits only named assertions, never Playwright call
    # logs, request bodies, session JWTs, or SFU tokens.
    assert process.returncode == 0, output + errors
    assert "PASS: owner ended Room and both browsers disconnected" in output
    print(output)
    room = h["db"].scheduled_rooms.find_one({"id": room_id})
    assert room["status"] == "ended" and room.get("sprint_id") is None
    assert not room.get("participants")
    sprint = h["db"].sprints.find_one({"sprint_id": created["sprint_id"]})
    assert sprint and sprint.get("room_id") is None
    assert asyncio.run(media_state(h["media_url"])) == {}, "SFU Room survived owner end."
    assert h["db"].meeting_recordings.count_documents({}) == 0
    assert h["db"].recordings.count_documents({}) == 0

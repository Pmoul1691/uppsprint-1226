"""Persisted sessions survive separate app processes, not just module reloads."""
import os
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests

from conftest import _build_subprocess_env
from test_browser_session_recovery import HEADERS, token_for
from test_fulton_grace_partner import people  # noqa: F401


@contextmanager
def revision_server(tmp_path, revision):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = _build_subprocess_env(os.environ)
    env["APP_REVISION"] = revision
    env["DB_NAME"] = os.environ["DB_NAME"]
    logfile = tmp_path / (revision + ".log")
    with logfile.open("w+") as log:
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "server:app", "--host", "127.0.0.1", "--port", str(port)],
            cwd=Path(__file__).resolve().parents[1], env=env, stdout=log, stderr=subprocess.STDOUT,
        )
        base = f"http://127.0.0.1:{port}"
        try:
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    pytest.fail("Test revision exited: " + logfile.read_text()[-4000:])
                try:
                    if requests.get(base + "/api/health", timeout=1).status_code == 200:
                        break
                except requests.RequestException:
                    pass
                time.sleep(.2)
            else:
                pytest.fail("Test revision did not become healthy")
            yield base
        finally:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)


def test_existing_jwt_and_database_sessions_survive_restart_and_concurrent_revision(people, db, tmp_path):
    token = token_for(people["agent"])
    opaque = "TEST_revision_" + people["agent"]
    db.user_sessions.insert_one({
        "session_token": opaque, "user_id": people["agent"],
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=1),
    })

    def verify(base):
        for credentials in (
            {"headers": {**HEADERS, "Authorization": "Bearer " + token}},
            {"headers": HEADERS, "cookies": {"session_token": opaque}},
            {"headers": HEADERS, "cookies": {"auth_token": token}},
        ):
            response = requests.get(base + "/api/auth/me", timeout=20, **credentials)
            assert response.status_code == 200, response.text
            assert response.json()["user_id"] == people["agent"]
        recovered = requests.post(base + "/api/auth/recover", headers=HEADERS,
                                  cookies={"auth_token": token}, timeout=20)
        assert recovered.status_code == 200, recovered.text
        assert recovered.json()["token"] == token  # same expiry, no reissue
        expired = requests.get(base + "/api/auth/me", headers={
            **HEADERS, "Authorization": "Bearer " + token_for(people["agent"], -60),
        }, timeout=20)
        assert expired.status_code == 401

    with revision_server(tmp_path, "old-revision") as old:
        verify(old)
    # No new token, cookie, account or DB session is created after process exit.
    with revision_server(tmp_path, "new-revision") as new:
        verify(new)
        with revision_server(tmp_path, "concurrent-instance") as other:
            verify(other)
            verify(new)


def test_blank_signing_key_fails_closed_instead_of_generating_one():
    env = _build_subprocess_env(os.environ)
    env["JWT_SECRET"] = ""
    result = subprocess.run(
        [sys.executable, "-c", "import server"],
        cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True, timeout=60,
    )
    assert result.returncode != 0
    assert "JWT_SECRET must be configured" in result.stderr

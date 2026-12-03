"""Opt-in journeys against disposable local persistence, not a release gate."""
import os
import json
import re
import signal
from pathlib import Path
import subprocess
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest


@pytest.mark.skipif(os.environ.get("RUN_LOCAL_BROWSER_JOURNEY") != "1",
                    reason="Opt in when checking the frontend and backend together.")
def test_real_local_member_journey(db, local_browser_proxy):
    # conftest starts an isolated API and strips external provider credentials.
    # Never point this test at production or print its temporary session token.
    now = datetime.now(timezone.utc)
    members = []
    for repeat in range(3):
        for width in (1280, 390):
            uid = "TEST_browser_" + uuid.uuid4().hex
            db.users.insert_one({
                "user_id": uid, "name": "Browser Check", "first_name": "Browser",
                "last_name": "Check", "email": f"{uid}@example.invalid",
                "profession": "Real estate", "occupation": "Real estate",
                "timezone": "America/Chicago", "onboarding_completed": True,
                "subscription_tier": "pro", "subscription_status": "active",
                "trial_expires_at": None, "created_at": now.isoformat(),
                "do_not_disturb": True,
            })
            old = (now - timedelta(days=35)).isoformat()
            db.sprint_logs.insert_one({
                "log_id": f"{uid}_historic", "user_id": uid, "completed": True,
                "duration_minutes": 75, "created_at": old, "completed_at": old,
                "date": old[:10],
            })
            token = jwt.encode({"user_id": uid, "exp": now + timedelta(hours=1)},
                               os.environ["JWT_SECRET"], algorithm="HS256")
            members.append({"width": width, "repeat": repeat, "user_id": uid, "token": token})
    env = dict(local_browser_proxy, LOCAL_JOURNEY_MEMBERS=json.dumps(members))
    proc = subprocess.Popen(
        ["npm", "run", "test:authenticated", "--", "--output=test-results/local-api",
         "--repeat-each=3", "--max-failures=1", "real-local-journey.spec.js"],
        cwd=Path(__file__).resolve().parents[2] / "frontend", env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        start_new_session=True,
    )
    timed_out = False
    try:
        output, _ = proc.communicate(timeout=600)
    except subprocess.TimeoutExpired:
        timed_out = True
        # npm, Playwright and its isolated frontend must all stop before the
        # proxy/API/database fixtures are torn down. Never orphan callbacks.
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            output, _ = proc.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            output, _ = proc.communicate()
    finally:
        # Also reap descendants left behind by a failed Playwright startup.
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
    for member in members:
        output = output.replace(member["token"], "[temporary token redacted]")
    output = re.sub(r"(?im)^.*(?:authorization:|cookie:|set-cookie:).*$",
                    "[authentication headers redacted]", output)
    assert not timed_out, "Local browser journey exceeded 600 seconds.\n" + output
    assert proc.returncode == 0, output
    # Independent database evidence, after browser closure and reload checks.
    for member in members:
        uid = member["user_id"]
        assert db.commitments.count_documents({"user_id": uid}) == 0
        assert db.sprint_logs.count_documents({"user_id": uid, "completed": True}) == 2
        assert db.daily_sprint_choices.find_one({"user_id": uid})["count"] == 2
    print(output)

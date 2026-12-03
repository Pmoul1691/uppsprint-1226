"""Daily-plan browser checks against the disposable API, never production."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
from datetime import datetime, timedelta, timezone

import jwt
import pytest

pytestmark = [
    pytest.mark.usefixtures("local_test_server"),
    pytest.mark.skipif(os.environ.get("RUN_DAILY_ENTRY_BROWSER") != "1",
                       reason="Set RUN_DAILY_ENTRY_BROWSER=1 with the frontend running"),
]


@pytest.mark.parametrize("fulton", [False, True], ids=["upsprint", "fulton-grace"])
def test_daily_entry_real_api_desktop_and_mobile(db, fulton):
    now = datetime.now(timezone.utc)
    users = {}
    for width in (1280, 375):
        users[str(width)] = {}
        for purpose in ("room", "solo"):
            uid = f"TEST_daily_entry_{int(fulton)}_{width}_{purpose}_{secrets.token_hex(3)}"
            email = f"{uid.lower()}@{'fultongrace.com' if fulton else 'example.test'}"
            user = {
                "user_id": uid, "email": email, "name": "Daily plan tester",
                "timezone": "America/Chicago", "onboarding_completed": True,
                "subscription_tier": "pro", "subscription_status": "active",
                "walkthrough": {"version": 1, "status": "skipped"},
                "sms_onboarding_prompt": {"attempt": 2, "dismissed_at": now.isoformat()},
            }
            db.users.insert_one(user.copy())
            db.sprint_logs.insert_one({
                "id": uid + "_history", "user_id": uid, "completed": True,
                "date": (now - timedelta(days=3)).strftime("%Y-%m-%d"),
                "sprint_number": 1, "duration_minutes": 75,
                "created_at": (now - timedelta(days=3)).isoformat(),
                "completed_at": (now - timedelta(days=3)).isoformat(),
            })
            if fulton:
                db.verified_login_emails.insert_one({
                    "_id": uid, "user_id": uid,
                    "email_hash": hashlib.sha256(email.encode()).hexdigest(),
                })
                db.partner_memberships.insert_one({
                    "organization_id": "partner_org_fulton_grace",
                    "user_id": uid, "role": "member", "status": "active",
                })
            token = jwt.encode({"user_id": uid, "exp": now + timedelta(hours=1)},
                               os.environ["JWT_SECRET"], algorithm="HS256")
            users[str(width)][purpose] = {"token": token, "user": user}
    config = {
        "api": os.environ["REACT_APP_BACKEND_URL"].rstrip("/"),
        "fulton": fulton, "users": users,
    }
    root = Path(__file__).resolve().parents[2]
    env = {**os.environ, "DAILY_ENTRY_FIXTURE": json.dumps(config)}
    result = subprocess.run(
        ["node", str(root / "frontend/tests/authenticated/daily-entry-real-flow.cjs")],
        cwd=root, env=env, capture_output=True, text=True, timeout=210,
    )
    print(result.stdout)
    # Browser errors must never emit even disposable session tokens.
    import re
    error = re.sub(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b",
                   "[redacted-session]", result.stderr)
    assert result.returncode == 0, error
    for width in users.values():
        solo_id = width["solo"]["user"]["user_id"]
        room_id = width["room"]["user"]["user_id"]
        assert db.daily_sprint_choices.find_one({"user_id": solo_id})["count"] == 2
        assert db.daily_sprint_choices.find_one({"user_id": room_id})["count"] == 4
        sessions = list(db.sprint_day_sessions.find({"user_id": solo_id}))
        assert len(sessions) == 1
        assert sessions[0]["commitment_id"]
        assert db.commitments.count_documents({"user_id": solo_id}) == 1
        # Choosing a Room is not attendance or a Sprint before actually joining.
        assert db.sprint_day_sessions.count_documents({"user_id": room_id}) == 0


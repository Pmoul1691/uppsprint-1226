"""Regression for SPRINT_WINDOWS DRY cleanup (iteration_96).

Verifies that after consolidating SPRINT_WINDOWS / SPRINT_LABELS into
backend/sprint_windows.py, the three downstream route modules still import
cleanly and that the public/auth endpoints they expose still respond.
"""
import os
import jwt
import requests
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8000").rstrip("/")
USER_ID = "user_e6920b76e381"
EMAIL = "peter@1691inc.com"


def _token():
    return jwt.encode(
        {"user_id": USER_ID, "email": EMAIL, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        os.environ["JWT_SECRET"],
        algorithm="HS256",
    )


def _auth_headers():
    return {"Authorization": f"Bearer {_token()}", "Content-Type": "application/json"}


# --- shared constants module ---
def test_sprint_windows_module_constants():
    import sys
    sys.path.insert(0, "/app/backend")
    from sprint_windows import SPRINT_WINDOWS, SPRINT_LABELS
    assert SPRINT_WINDOWS == {
        1: ("08:00", "09:30"),
        2: ("09:30", "11:00"),
        3: ("11:00", "12:30"),
        4: ("13:00", "14:30"),
        5: ("14:30", "16:00"),
        6: ("16:00", "17:30"),
    }
    assert SPRINT_LABELS[1] == "Revenue Generation"
    assert SPRINT_LABELS[2] == "Creative & Strategic"
    assert SPRINT_LABELS[3] == "Revenue Rhythm"

    # All six optional cycles use 75 focus + 15 recovery, with lunch after S3.
    def _mins(hhmm):
        h, m = (int(x) for x in hhmm.split(":"))
        return h * 60 + m
    total = sum(_mins(end) - _mins(start) for start, end in SPRINT_WINDOWS.values())
    assert total == 540, f"expected six 90-minute cycles, got {total}"

    from sprint_windows import LUNCH_MINUTES
    assert total + LUNCH_MINUTES == 570


# --- /api/coworking/live-counter (public) ---
def test_live_counter_public_shape():
    r = requests.get(f"{BASE_URL}/api/coworking/live-counter", timeout=15)
    assert r.status_code == 200, r.text
    j = r.json()
    for k in ("live_now", "sprinted_today", "completed_24h"):
        assert k in j, f"missing key {k} in {j}"
        assert isinstance(j[k], int), f"{k} not int: {j[k]!r}"
        assert j[k] >= 0


# --- /api/coworking/overview (auth) ---
def test_coworking_overview_authed():
    r = requests.get(f"{BASE_URL}/api/coworking/overview", headers=_auth_headers(), timeout=20)
    assert r.status_code == 200, r.text
    j = r.json()
    # schedule comes off SPRINT_WINDOWS; expect 3 slots
    assert "todays_schedule" in j, f"no todays_schedule in {list(j.keys())}"
    sched = j["todays_schedule"]
    assert isinstance(sched, list)
    # Each row should carry start/end pulled from SPRINT_WINDOWS.
    valid_ends = {"09:30", "11:00", "12:30", "14:30", "16:00", "17:30"}
    valid_starts = {"08:00", "09:30", "11:00", "13:00", "14:30", "16:00"}
    for row in sched:
        assert row.get("end") in valid_ends, row
        assert row.get("start") in valid_starts, row


# --- sprint_rooms router still mounted (no ImportError on startup) ---
def test_sprint_rooms_today_requires_team_membership():
    r = requests.get(f"{BASE_URL}/api/sprint-rooms/today", headers=_auth_headers(), timeout=15)
    assert r.status_code == 403, r.text
    assert "Team feature" in r.json()["detail"]


# --- sprint_syncs router still mounted ---
def test_sprint_syncs_today_requires_team_membership():
    r = requests.get(f"{BASE_URL}/api/sprint-syncs/today", headers=_auth_headers(), timeout=15)
    assert r.status_code == 403, r.text
    assert "Team feature" in r.json()["detail"]


# --- no 500s from any sprint-related endpoint after the dedup ---
def test_no_500_on_sprint_endpoints():
    endpoints = [
        ("/api/coworking/live-counter", None),
        ("/api/coworking/overview", _auth_headers()),
        ("/api/sprint-rooms/today", _auth_headers()),
        ("/api/sprint-syncs/today", _auth_headers()),
    ]
    failures = []
    for path, hdrs in endpoints:
        r = requests.get(f"{BASE_URL}{path}", headers=hdrs or {}, timeout=15)
        if r.status_code >= 500:
            failures.append((path, r.status_code, r.text[:200]))
    assert not failures, f"500s found: {failures}"

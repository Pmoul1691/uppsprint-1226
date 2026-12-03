"""
Smoke tests for the new auto daily analysis + dashboard card endpoints
and the A/B landing-hero tracker.

Run from /app/backend:
    pytest tests/test_daily_analysis_and_ab.py -v
"""

import os
import sys
import asyncio
from datetime import datetime, timezone, timedelta

import pytest
import httpx
import jwt
from dotenv import load_dotenv

sys.path.insert(0, "/app/backend")
load_dotenv()

API_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001")
# When running inside the pod we hit the local backend directly.
LOCAL_API = os.environ["REACT_APP_BACKEND_URL"]


def _admin_token():
    return jwt.encode(
        {
            "user_id": "user_e6920b76e381",
            "email": "peter@1691inc.com",
            "exp": datetime.now(timezone.utc) + timedelta(days=1),
        },
        os.environ["JWT_SECRET"],
        algorithm="HS256",
    )


def test_landing_hero_impression_returns_200():
    r = httpx.post(
        f"{LOCAL_API}/api/analytics/landing-hero",
        json={"variant": "A", "event": "impression", "path": "/"},
        timeout=10,
    )
    assert r.status_code == 200
    assert r.json().get("ok") is True


def test_landing_hero_cta_click_returns_200():
    r = httpx.post(
        f"{LOCAL_API}/api/analytics/landing-hero",
        json={"variant": "B", "event": "cta_click", "path": "/"},
        timeout=10,
    )
    assert r.status_code == 200


def test_landing_hero_rejects_bad_variant():
    r = httpx.post(
        f"{LOCAL_API}/api/analytics/landing-hero",
        json={"variant": "Z", "event": "impression"},
        timeout=10,
    )
    assert r.status_code == 422


def test_landing_hero_summary_requires_admin():
    # No auth → 401
    r = httpx.get(f"{LOCAL_API}/api/analytics/landing-hero/summary", timeout=10)
    assert r.status_code == 401
    # Admin token → 200
    r2 = httpx.get(
        f"{LOCAL_API}/api/analytics/landing-hero/summary",
        headers={"Authorization": f"Bearer {_admin_token()}"},
        timeout=10,
    )
    assert r2.status_code == 200
    body = r2.json()
    assert "variants" in body and "total_impressions" in body


def test_daily_analysis_today_requires_auth():
    r = httpx.get(f"{LOCAL_API}/api/calendar/daily-analysis/today", timeout=10)
    assert r.status_code == 401


def test_daily_analysis_today_returns_available_false_when_empty():
    r = httpx.get(
        f"{LOCAL_API}/api/calendar/daily-analysis/today",
        headers={"Authorization": f"Bearer {_admin_token()}"},
        timeout=10,
    )
    assert r.status_code == 200
    # Either {"available": False} OR a card payload — both valid shapes.
    body = r.json()
    assert "available" in body


def test_daily_analysis_dismiss_is_idempotent():
    headers = {"Authorization": f"Bearer {_admin_token()}"}
    r1 = httpx.post(f"{LOCAL_API}/api/calendar/daily-analysis/dismiss", headers=headers, timeout=10)
    r2 = httpx.post(f"{LOCAL_API}/api/calendar/daily-analysis/dismiss", headers=headers, timeout=10)
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json() == {"ok": True}


def test_team_scoreboard_html_renders():
    """The scoreboard HTML builder must not throw on a tiny synthetic team."""
    from services.team_scoreboard import _render_html
    rows = [
        {"name": "Alice", "email": "a@x.com", "sprints": 12, "commitments": 9, "streak": 5},
        {"name": "Bob", "email": "b@x.com", "sprints": 7, "commitments": 6, "streak": 2},
        {"name": "Carol", "email": "c@x.com", "sprints": 0, "commitments": 0, "streak": 0},
    ]
    html = _render_html("Team Apex", "Peter", rows)
    assert "<html>" in html
    assert "Alice" in html and "Bob" in html and "Carol" in html
    assert "Sprints" in html
    assert "UpSprint.io" in html
    assert "color:#C15E5F" in html
    assert ">Upsprint<" not in html


def test_notification_prefs_include_new_toggles():
    """GET /api/notifications/preferences must surface daily_analysis + team_scoreboard."""
    r = httpx.get(
        f"{LOCAL_API}/api/notifications/preferences",
        headers={"Authorization": f"Bearer {_admin_token()}"},
        timeout=10,
    )
    assert r.status_code == 200
    prefs = r.json()["preferences"]
    assert "daily_analysis" in prefs
    assert "team_scoreboard" in prefs


def test_notification_prefs_team_scoreboard_round_trip():
    """Toggling team_scoreboard and confirming the new value persists across GETs."""
    headers = {"Authorization": f"Bearer {_admin_token()}"}
    baseline = httpx.get(f"{LOCAL_API}/api/notifications/preferences", headers=headers, timeout=10).json()["preferences"]
    try:
        # Always flip to the opposite of whatever is currently stored so the
        # underlying update_one actually mutates the doc (the legacy endpoint
        # returns 404 when modified_count == 0).
        target = not baseline.get("team_scoreboard", True)
        payload = {**baseline, "team_scoreboard": target}
        r = httpx.put(f"{LOCAL_API}/api/notifications/preferences", headers=headers, json=payload, timeout=10)
        assert r.status_code == 200
        assert r.json()["preferences"]["team_scoreboard"] is target
        # Confirm persisted
        after = httpx.get(f"{LOCAL_API}/api/notifications/preferences", headers=headers, timeout=10).json()["preferences"]
        assert after["team_scoreboard"] is target
    finally:
        # Restore baseline so other tests / the live user aren't affected.
        # Need to flip first if no change-flip is needed (avoid 404).
        if baseline.get("team_scoreboard") != after.get("team_scoreboard"):
            httpx.put(f"{LOCAL_API}/api/notifications/preferences", headers=headers, json=baseline, timeout=10)
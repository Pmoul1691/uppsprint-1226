"""Coworking aggregate endpoint + reactions + scoreboard digest tests."""
import os, sys
from datetime import datetime, timedelta, timezone

import httpx
import jwt
import pytest
from dotenv import load_dotenv

sys.path.insert(0, "/app/backend")
load_dotenv()

LOCAL_API = os.environ["REACT_APP_BACKEND_URL"]
JWT_SECRET = os.environ["JWT_SECRET"]


def _token(user_id="user_e6920b76e381", email="peter@1691inc.com"):
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET, algorithm="HS256",
    )


def test_overview_requires_auth():
    r = httpx.get(f"{LOCAL_API}/api/coworking/overview", timeout=10)
    assert r.status_code == 401


def test_overview_returns_aggregated_shape_for_team_user():
    r = httpx.get(
        f"{LOCAL_API}/api/coworking/overview",
        headers={"Authorization": f"Bearer {_token()}"},
        timeout=10,
    )
    assert r.status_code == 200
    body = r.json()
    for key in ("on_team", "live_rooms", "todays_schedule", "recent_completions", "last_recap", "my_team"):
        assert key in body, f"missing {key}"


def test_last_ended_sprint_picks_most_recent_window():
    from routes.coworking import _last_ended_sprint
    from datetime import datetime as _dt
    # Mid-morning, sprint 1 (08:00-09:30) ended 30 min ago
    now = _dt(2026, 2, 20, 10, 0, 0)
    recap = _last_ended_sprint(now)
    assert recap is not None
    assert recap["sprint_slot"] == 1
    assert recap["just_ended"] is True
    assert recap["minutes_since_end"] == 30
    # Right at the threshold (60 min later) — still found, just_ended=False
    now = _dt(2026, 2, 20, 10, 29, 0)
    recap = _last_ended_sprint(now)
    assert recap is not None
    assert recap["just_ended"] is False
    # Sprint 2 ended at 11; the recap must advance to that newer window.
    now = _dt(2026, 2, 20, 11, 31, 0)
    recap = _last_ended_sprint(now)
    assert recap["sprint_slot"] == 2
    assert recap["minutes_since_end"] == 31
    # No sprint ended yet today (early morning)
    now = _dt(2026, 2, 20, 7, 0, 0)
    assert _last_ended_sprint(now) is None


def test_bump_react_streak_extends_on_consecutive_day():
    from routes.coworking import _bump_react_streak
    user = {"react_streak": {"current": 4, "longest": 5, "last_react_date": "2026-02-19"}}
    out = _bump_react_streak(user, "2026-02-20")
    assert out["current"] == 5  # extended
    assert out["longest"] == 5  # tied
    assert out["last_react_date"] == "2026-02-20"


def test_bump_react_streak_resets_on_gap():
    from routes.coworking import _bump_react_streak
    user = {"react_streak": {"current": 4, "longest": 7, "last_react_date": "2026-02-17"}}
    out = _bump_react_streak(user, "2026-02-20")
    assert out["current"] == 1  # gap of 3 days resets
    assert out["longest"] == 7  # longest preserved


def test_bump_react_streak_idempotent_same_day():
    from routes.coworking import _bump_react_streak
    user = {"react_streak": {"current": 3, "longest": 5, "last_react_date": "2026-02-20"}}
    out = _bump_react_streak(user, "2026-02-20")
    assert out["current"] == 3  # no extra bump same day
    assert out["longest"] == 5


def test_bump_react_streak_first_ever():
    from routes.coworking import _bump_react_streak
    user = {}
    out = _bump_react_streak(user, "2026-02-20")
    assert out == {"current": 1, "longest": 1, "last_react_date": "2026-02-20"}


def test_overview_for_non_team_user_returns_stripped_shape():
    r = httpx.get(
        f"{LOCAL_API}/api/coworking/overview",
        headers={"Authorization": f"Bearer {_token('bogus-no-team-user','ghost@example.com')}"},
        timeout=10,
    )
    # 401 (user not in DB) is the most likely; 200 with on_team=False also acceptable
    assert r.status_code in (200, 401)
    if r.status_code == 200:
        assert r.json().get("on_team") is False


def test_react_requires_auth():
    r = httpx.post(f"{LOCAL_API}/api/commitments/abc/react", json={"reaction": "fire"}, timeout=10)
    assert r.status_code == 401


def test_react_invalid_reaction_value():
    r = httpx.post(
        f"{LOCAL_API}/api/commitments/anything/react",
        headers={"Authorization": f"Bearer {_token()}"},
        json={"reaction": "thumbs_up"},
        timeout=10,
    )
    assert r.status_code == 422


def test_react_404_on_unknown_commitment():
    r = httpx.post(
        f"{LOCAL_API}/api/commitments/does-not-exist-xyz/react",
        headers={"Authorization": f"Bearer {_token()}"},
        json={"reaction": "fire"},
        timeout=10,
    )
    # 404 (not found) or 403 (no team). Both are correct gates here.
    assert r.status_code in (403, 404)


def test_team_scoreboard_html_includes_coworking_section():
    """Scoreboard HTML must render the new Coworking digest block when room_digest is provided."""
    from services.team_scoreboard import _render_html
    rows = [
        {"name": "Alice", "email": "a@x.com", "sprints": 12, "commitments": 9, "streak": 5},
        {"name": "Bob", "email": "b@x.com", "sprints": 6, "commitments": 4, "streak": 2},
    ]
    digest = {"rooms_held": 3, "total_joins": 7, "sync_count": 5, "slot_distribution": {1: 1, 2: 2}}
    html = _render_html("Apex Team", "Peter", rows, room_digest=digest)
    assert "Coworking" in html
    assert "3 Sprint Rooms held" in html
    assert "7 member-joins" in html
    assert "5 syncs proposed" in html


def test_team_scoreboard_html_skips_block_when_no_activity():
    from services.team_scoreboard import _render_html
    rows = [{"name": "Solo", "email": "s@x.com", "sprints": 4, "commitments": 3, "streak": 1}]
    digest = {"rooms_held": 0, "total_joins": 0, "sync_count": 0, "slot_distribution": {}}
    html = _render_html("Solo Team", "Peter", rows, room_digest=digest)
    # Coworking block is suppressed when nothing happened
    assert "Sprint Rooms held" not in html

"""
Regression tests for the P2 network-noise fixes:
  1. POST /api/analytics/track must accept the frontend payload shape
     ({event, properties, session_id}) and return 200 (was 422 due to a
     shadowed modular route requiring `event_type`).
  2. POST /api/analytics/track must work for anonymous callers (no token).
  3. GET /api/circles must exist (the Dashboard "Results" tab previously
     called the non-existent /api/circles/my-circles → 404 noise).
  4. POST /api/analytics/landing-hero must still work (modular route).
"""
import os
import jwt
import httpx
import pytest
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

API = os.environ["REACT_APP_BACKEND_URL"]
pytestmark = pytest.mark.usefixtures("local_test_server")
JWT_SECRET = os.environ["JWT_SECRET"]
USER_ID = "user_e6920b76e381"


def _token():
    return jwt.encode(
        {"user_id": USER_ID, "email": "peter@1691inc.com",
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET, algorithm="HS256",
    )


@pytest.mark.asyncio
async def test_analytics_track_frontend_shape():
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(
            f"{API}/api/analytics/track",
            headers={"Authorization": f"Bearer {_token()}"},
            json={"event": "sprint_started",
                  "properties": {"duration_minutes": 75, "task_title": "x"},
                  "session_id": "s1"},
        )
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_analytics_track_anonymous():
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{API}/api/analytics/track",
                         json={"event": "page_view", "properties": {}})
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_circles_endpoint_exists(local_member_factory):
    member = local_member_factory()
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.get(f"{API}/api/circles",
                        headers=member["headers"])
    assert r.status_code == 200, r.text
    assert isinstance(r.json(), list)


@pytest.mark.asyncio
async def test_landing_hero_still_works():
    async with httpx.AsyncClient(timeout=30) as c:
        r = await c.post(f"{API}/api/analytics/landing-hero",
                         json={"variant": "A", "event": "impression"})
    assert r.status_code == 200, r.text

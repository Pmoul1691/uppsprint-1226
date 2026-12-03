"""Iteration 104 — public GET /api/live-rooms/live-count (no auth)."""
import os
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")


class TestLiveCountPublic:
    def test_live_count_no_auth_200(self):
        r = requests.get(f"{BASE_URL}/api/live-rooms/live-count", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "count" in data
        assert "by_room" in data
        assert isinstance(data["count"], int)
        assert isinstance(data["by_room"], dict)
        required = {"open-focus", "body-doubling", "deep-work", "creative", "admin", "study-hall"}
        assert required.issubset(set(data["by_room"].keys())), f"missing rooms: {required - set(data['by_room'].keys())}"
        # by_room values are ints; count == sum of by_room values
        for k, v in data["by_room"].items():
            assert isinstance(v, int), f"{k} not int"
        assert data["count"] == sum(data["by_room"].values())

    def test_live_count_ignores_bogus_bearer(self):
        # Endpoint is public — sending garbage Authorization must not break it.
        r = requests.get(
            f"{BASE_URL}/api/live-rooms/live-count",
            headers={"Authorization": "Bearer not-a-real-token"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert "count" in r.json()

    def test_authed_list_still_requires_token(self):
        # Sanity: the AUTHED /api/live-rooms endpoint must still 401 — proves
        # only /live-count is public.
        r = requests.get(f"{BASE_URL}/api/live-rooms", timeout=10)
        assert r.status_code == 401

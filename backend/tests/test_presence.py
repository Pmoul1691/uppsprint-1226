"""Backend test for presence + partner matchmaking (focus-group feature #6)."""
import os
from datetime import datetime, timezone, timedelta

import jwt
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env", override=True)
load_dotenv("/app/frontend/.env", override=True)
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
SECRET = os.environ["JWT_SECRET"]
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

A = "user_presence_test_a"
B = "user_presence_test_b"


def _token(uid):
    return jwt.encode(
        {"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        SECRET, algorithm="HS256",
    )


def _setup():
    for uid, name in ((A, "Alpha Tester"), (B, "Bravo Tester")):
        db.users.update_one(
            {"user_id": uid},
            {"$set": {"user_id": uid, "email": f"{uid}@example.com", "name": name,
                      "picture": "https://example.com/x.png"}},
            upsert=True,
        )


def _teardown():
    db.users.delete_many({"user_id": {"$in": [A, B]}})
    db.presence.delete_many({"user_id": {"$in": [A, B]}})


def test_presence_matchmaking_flow():
    _setup()
    try:
        ta, tb = _token(A), _token(B)
        # A heartbeats online
        r = requests.post(f"{BASE}/api/presence/heartbeat", json={},
                          headers={"Authorization": f"Bearer {ta}"}, timeout=10)
        assert r.status_code == 200 and r.json()["ok"]

        # B heartbeats + broadcasts looking
        r = requests.post(f"{BASE}/api/presence/looking", json={"looking": True},
                          headers={"Authorization": f"Bearer {tb}"}, timeout=10)
        assert r.status_code == 200 and r.json()["looking"] is True

        # A's available list should include B as a looker, exclude A
        r = requests.get(f"{BASE}/api/presence/available",
                         headers={"Authorization": f"Bearer {ta}"}, timeout=10)
        assert r.status_code == 200
        j = r.json()
        ids = [o["user_id"] for o in j["online"]]
        assert B in ids and A not in ids
        assert j["lookers_count"] >= 1
        assert any(l["user_id"] == B for l in j["lookers"])
        assert j["me_looking"] is False

        # B clears looking → no longer a looker
        requests.post(f"{BASE}/api/presence/looking", json={"looking": False},
                      headers={"Authorization": f"Bearer {tb}"}, timeout=10)
        r = requests.get(f"{BASE}/api/presence/available",
                         headers={"Authorization": f"Bearer {ta}"}, timeout=10)
        assert all(l["user_id"] != B for l in r.json()["lookers"])
    finally:
        _teardown()


def test_presence_requires_auth():
    r = requests.get(f"{BASE}/api/presence/available", timeout=10)
    assert r.status_code == 401

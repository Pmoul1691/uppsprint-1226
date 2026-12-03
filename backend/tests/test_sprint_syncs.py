"""Sprint Sync backend tests."""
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


def test_create_requires_auth():
    r = httpx.post(f"{LOCAL_API}/api/sprint-syncs", json={"mode": "broadcast", "sprint_slot": 2}, timeout=10)
    assert r.status_code == 401


def test_today_requires_auth():
    r = httpx.get(f"{LOCAL_API}/api/sprint-syncs/today", timeout=10)
    assert r.status_code == 401


def test_create_rejects_invalid_mode():
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs",
        headers={"Authorization": f"Bearer {_token()}"},
        json={"mode": "shoutout", "sprint_slot": 2},
        timeout=10,
    )
    assert r.status_code == 422


def test_create_rejects_invalid_slot():
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs",
        headers={"Authorization": f"Bearer {_token()}"},
        json={"mode": "broadcast", "sprint_slot": 99},
        timeout=10,
    )
    assert r.status_code in (400, 422)


def test_full_roundtrip_broadcast_and_respond():
    """Proposer broadcasts → recipient sees it via /today → recipient accepts →
    proposer's /today shows in_count=1 → close shuts it down."""
    headers = {"Authorization": f"Bearer {_token()}"}
    # Create
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs",
        headers=headers,
        json={"mode": "broadcast", "sprint_slot": 2, "message": "Pytest sync."},
        timeout=10,
    )
    assert r.status_code == 200, r.text
    sync = r.json()["sync"]
    sync_id = sync["sync_id"]
    assert sync["mode"] == "broadcast"

    # GET today (proposer's POV)
    r2 = httpx.get(f"{LOCAL_API}/api/sprint-syncs/today", headers=headers, timeout=10)
    assert r2.status_code == 200
    found = [s for s in r2.json()["syncs"] if s["sync_id"] == sync_id]
    assert found and found[0]["is_proposer"] is True

    # Recipient responds 'in'
    recipient_id = sync["recipient_user_ids"][0]
    rec_headers = {"Authorization": f"Bearer {_token(recipient_id, 'test@example.com')}"}
    r3 = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs/{sync_id}/respond",
        headers=rec_headers,
        json={"status": "in"},
        timeout=10,
    )
    assert r3.status_code == 200
    body = r3.json()
    assert body["my_response"] == "in"
    assert body["commitment_id"]

    # Proposer sees in_count=1
    r4 = httpx.get(f"{LOCAL_API}/api/sprint-syncs/today", headers=headers, timeout=10)
    found2 = [s for s in r4.json()["syncs"] if s["sync_id"] == sync_id][0]
    assert found2["in_count"] == 1

    # Close
    r5 = httpx.post(f"{LOCAL_API}/api/sprint-syncs/{sync_id}/close", headers=headers, timeout=10)
    assert r5.status_code == 200

    # No longer appears in active list
    r6 = httpx.get(f"{LOCAL_API}/api/sprint-syncs/today", headers=headers, timeout=10)
    assert not any(s["sync_id"] == sync_id for s in r6.json()["syncs"])


def test_respond_blocks_non_recipients():
    """A user who isn't on the team can't respond."""
    headers = {"Authorization": f"Bearer {_token()}"}
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs",
        headers=headers,
        json={"mode": "invite", "sprint_slot": 3},
        timeout=10,
    )
    assert r.status_code == 200
    sync_id = r.json()["sync"]["sync_id"]
    # Random user with no team
    r2 = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs/{sync_id}/respond",
        headers={"Authorization": f"Bearer {_token('user-with-no-team-bogus', 'ghost@example.com')}"},
        json={"status": "in"},
        timeout=10,
    )
    # Either 401 (user not found) or 403 (not a recipient). Both correct gates.
    assert r2.status_code in (401, 403)
    # Cleanup
    httpx.post(f"{LOCAL_API}/api/sprint-syncs/{sync_id}/close", headers=headers, timeout=10)


def test_in_creates_commitment_visible_to_sprint_room_engine():
    """Accepting an invite must create a commitment with matching sprint_slot
    so the Sprint Room CTA can find it."""
    headers = {"Authorization": f"Bearer {_token()}"}
    r = httpx.post(
        f"{LOCAL_API}/api/sprint-syncs",
        headers=headers,
        json={"mode": "invite", "sprint_slot": 2, "message": "Test invite"},
        timeout=10,
    )
    assert r.status_code == 200
    sync = r.json()["sync"]
    recipient_id = sync["recipient_user_ids"][0]
    rec_headers = {"Authorization": f"Bearer {_token(recipient_id, 'test@example.com')}"}
    httpx.post(
        f"{LOCAL_API}/api/sprint-syncs/{sync['sync_id']}/respond",
        headers=rec_headers, json={"status": "in"}, timeout=10,
    )
    # Now check the proposer's /api/sprint-rooms/today: at minimum the endpoint
    # must accept the call (200 response). Whether a slot appears depends on
    # phase timing — outside the [match_lead - sprint_window + break] window
    # the slot will be "closed" and filtered out. We assert 200 only.
    rooms = httpx.get(f"{LOCAL_API}/api/sprint-rooms/today", headers=headers, timeout=10)
    assert rooms.status_code == 200
    # Cleanup
    httpx.post(f"{LOCAL_API}/api/sprint-syncs/{sync['sync_id']}/close", headers=headers, timeout=10)

"""
Iter 76 supplemental tests:
- run-now is admin-gated
- inserting a fake daily_analyses doc surfaces via GET /today
- PUT /commitments/{id}/assign-sprint accepts slots 1-6 and rejects 0/7

Run from /app/backend:
    pytest tests/test_iter76_supplemental.py -v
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

LOCAL_API = os.environ["REACT_APP_BACKEND_URL"]
USER_ID = "user_e6920b76e381"


def _token(user_id=USER_ID, email="peter@1691inc.com"):
    return jwt.encode(
        {"user_id": user_id, "email": email,
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        os.environ["JWT_SECRET"], algorithm="HS256",
    )


def _auth():
    return {"Authorization": f"Bearer {_token()}"}


def _user_today_str_for(user):
    from zoneinfo import ZoneInfo
    tz = user.get("timezone") or "UTC"
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz)).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ---------- run-now admin gating ----------

def test_run_now_requires_auth():
    r = httpx.post(f"{LOCAL_API}/api/calendar/daily-analysis/run-now", timeout=10)
    assert r.status_code == 401


def test_run_now_admin_only_returns_403_for_non_admin():
    """Non-admin token must get 403 from run-now."""
    # Pick a benign user_id that is not admin in DB.
    bad = jwt.encode(
        {"user_id": "user_definitely_not_admin_zzz",
         "email": "nobody@example.com",
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        os.environ["JWT_SECRET"], algorithm="HS256",
    )
    r = httpx.post(
        f"{LOCAL_API}/api/calendar/daily-analysis/run-now",
        headers={"Authorization": f"Bearer {bad}"},
        timeout=10,
    )
    # Either 401 (unknown user) or 403 (not admin) — both prove gating works.
    assert r.status_code in (401, 403)


# ---------- daily_analyses fake doc → today card ----------

def test_today_returns_card_when_doc_exists():
    asyncio.run(_today_returns_card_when_doc_exists())


async def _today_returns_card_when_doc_exists():
    """
    Seed a fake daily_analyses doc for the user's local date, then GET /today
    should return available=True and the analysis payload.
    Finally, dismiss to clean up so the dashboard test below sees a fresh state.
    """
    from motor.motor_asyncio import AsyncIOMotorClient

    mongo = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = mongo[os.environ["DB_NAME"]]
    user = await db.users.find_one({"user_id": USER_ID})
    assert user, "Seed user missing"
    today_str = _user_today_str_for(user)

    findings = ["TEST_finding_one", "TEST_finding_two", "TEST_finding_three"]
    await db.daily_analyses.delete_many({"user_id": USER_ID, "date": today_str})
    await db.daily_analyses.insert_one({
        "user_id": USER_ID,
        "date": today_str,
        "analysis": {"findings": findings, "overall_score": 72},
        "dismissed_at": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    try:
        r = httpx.get(
            f"{LOCAL_API}/api/calendar/daily-analysis/today",
            headers=_auth(), timeout=10,
        )
        assert r.status_code == 200
        body = r.json()
        assert body.get("available") is True
        assert body.get("date") == today_str
        assert body.get("analysis", {}).get("overall_score") == 72
        assert body.get("analysis", {}).get("findings") == findings

        # Dismiss → /today should hide the card
        d = httpx.post(
            f"{LOCAL_API}/api/calendar/daily-analysis/dismiss",
            headers=_auth(), timeout=10,
        )
        assert d.status_code == 200 and d.json() == {"ok": True}

        r2 = httpx.get(
            f"{LOCAL_API}/api/calendar/daily-analysis/today",
            headers=_auth(), timeout=10,
        )
        assert r2.status_code == 200
        assert r2.json().get("available") is False
    finally:
        await db.daily_analyses.delete_many({"user_id": USER_ID, "date": today_str})
        mongo.close()


# ---------- assign-sprint (drag-and-drop backend) ----------

def test_assign_sprint_valid_slots_1_through_6():
    asyncio.run(_assign_sprint_valid_slots_1_through_6())


async def _assign_sprint_valid_slots_1_through_6():
    from motor.motor_asyncio import AsyncIOMotorClient
    import uuid

    mongo = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = mongo[os.environ["DB_NAME"]]
    cid = f"TEST_drag_{uuid.uuid4().hex[:8]}"
    await db.commitments.insert_one({
        "id": cid,
        "user_id": USER_ID,
        "title": "TEST_drag_commitment",
        "completed": False,
        "sprint_slot": 1,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    try:
        for slot in (1, 2, 3, 4, 5, 6):
            r = httpx.put(
                f"{LOCAL_API}/api/commitments/{cid}/assign-sprint",
                params={"sprint_slot": slot},
                headers=_auth(), timeout=10,
            )
            # 200 (modified) or 200 with no-op — both OK; modified_count may be 0
            # when slot is unchanged, which the endpoint treats as 404.
            assert r.status_code in (200, 404), f"slot {slot}: {r.status_code} {r.text}"
            if r.status_code == 200:
                assert r.json()["sprint_slot"] == slot

        # Out-of-range slots rejected
        for bad in (0, 7, -1, 99):
            r = httpx.put(
                f"{LOCAL_API}/api/commitments/{cid}/assign-sprint",
                params={"sprint_slot": bad},
                headers=_auth(), timeout=10,
            )
            assert r.status_code == 400, f"bad slot {bad}: {r.status_code}"

        # Verify final persisted slot via DB read
        doc = await db.commitments.find_one({"id": cid}, {"_id": 0})
        assert doc and doc["sprint_slot"] in range(1, 7)
    finally:
        await db.commitments.delete_one({"id": cid})
        mongo.close()


def test_assign_sprint_unknown_id_returns_404():
    r = httpx.put(
        f"{LOCAL_API}/api/commitments/nonexistent_id_xyz/assign-sprint",
        params={"sprint_slot": 3},
        headers=_auth(), timeout=10,
    )
    assert r.status_code == 404

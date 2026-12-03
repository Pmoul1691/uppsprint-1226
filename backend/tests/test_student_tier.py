"""
Backend tests for the $10/mo Student tier + third-party verification gating.

Runs through the shared local test harness and local MongoDB. Run from the
backend dir:

    cd backend && python -m pytest tests/test_student_tier.py -v

Covers:
- is_verified_student() helper (unit) — still used by the now-dormant
  verification flow, kept so the gate can be re-enabled later
- /api/live-rooms exposes Study Hall, now OPEN to everyone (the students-only
  SheerID gate is temporarily disabled)
- /api/live-rooms/study-hall/join no longer blocks non-verified users
- /api/auth/me surfaces the EFFECTIVE (non-expired) student_verified flag
- /api/subscription/checkout: retired student pricing is unavailable (410)
"""
import os
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
import requests
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

# Load backend/.env only for JWT_SECRET when the shell has not provided it.
try:
    from dotenv import load_dotenv
    for _p in (BACKEND_ROOT / ".env", Path("/app/backend/.env")):
        if _p.exists():
            load_dotenv(_p, override=False)
            break
except ImportError:
    pass

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = os.environ.get("JWT_SECRET")
API = f"{BASE_URL}/api"
pytestmark = pytest.mark.usefixtures("local_test_server")


# ---------------------------------------------------------------------------
# Unit tests: is_verified_student() helper
# ---------------------------------------------------------------------------
from models.schemas import is_verified_student  # noqa: E402


def _verification(days_from_now: int):
    base = datetime.now(timezone.utc)
    return {
        "provider": "test",
        "verification_id": f"v_{uuid.uuid4().hex[:8]}",
        "verified_at": base.isoformat(),
        "expires_at": (base + timedelta(days=days_from_now)).isoformat(),
    }


def test_helper_none_user():
    assert is_verified_student(None) is False


def test_helper_flag_false():
    assert is_verified_student({"student_verified": False}) is False


def test_helper_future_expiry():
    assert is_verified_student({"student_verified": True, "student_verification": _verification(365)}) is True


def test_helper_past_expiry():
    assert is_verified_student({"student_verified": True, "student_verification": _verification(-1)}) is False


def test_helper_no_expiry_treated_valid():
    assert is_verified_student({"student_verified": True, "student_verification": {"provider": "x"}}) is True


def test_helper_malformed_expiry_fails_open():
    assert is_verified_student({"student_verified": True, "student_verification": {"expires_at": "not-a-date"}}) is True


# ---------------------------------------------------------------------------
# Integration tests (require running server + Mongo + JWT_SECRET)
# ---------------------------------------------------------------------------
integration = pytest.mark.skipif(not JWT_SECRET, reason="JWT_SECRET not set")


def _jwt(user_id: str, email: str) -> str:
    return jwt.encode(
        {"user_id": user_id, "email": email, "exp": int(time.time()) + 3600},
        JWT_SECRET,
        algorithm="HS256",
    )


def _seed(db, **overrides):
    user_id = f"TEST_student_{uuid.uuid4().hex[:8]}"
    email = f"TEST_{user_id}@example.com"
    doc = {
        "user_id": user_id,
        "email": email,
        "name": "TEST Student",
        "subscription_status": "active",
        "subscription_tier": "free",
        "is_admin": False,
        "student_verified": False,
        "student_verification": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }
    doc.update(overrides)
    db.users.insert_one(doc)
    return {"user_id": user_id, "email": email, "token": _jwt(user_id, email)}


@pytest.fixture
def unverified(db):
    u = _seed(db)
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def verified(db):
    u = _seed(db, student_verified=True, student_verification=_verification(365))
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


@pytest.fixture
def expired(db):
    u = _seed(db, student_verified=True, student_verification=_verification(-1))
    yield u
    db.users.delete_one({"user_id": u["user_id"]})


def _study_hall(rooms):
    return next((r for r in rooms if r["key"] == "study-hall"), None)


@integration
def test_study_hall_open_for_everyone(unverified):
    # Students-only verification is temporarily disabled — Study Hall is now an
    # ordinary open Live Room (not flagged students_only, never locked).
    r = requests.get(f"{API}/live-rooms", headers={"Authorization": f"Bearer {unverified['token']}"}, timeout=10)
    assert r.status_code == 200, r.text
    sh = _study_hall(r.json()["rooms"])
    assert sh is not None, "study-hall room missing"
    assert sh.get("students_only") is not True
    assert sh["locked"] is False


@integration
def test_study_hall_open_for_verified(verified):
    r = requests.get(f"{API}/live-rooms", headers={"Authorization": f"Bearer {verified['token']}"}, timeout=10)
    assert r.status_code == 200, r.text
    assert _study_hall(r.json()["rooms"])["locked"] is False


@integration
def test_study_hall_open_for_expired(expired):
    # Even a user with an expired verification can now enter Study Hall.
    r = requests.get(f"{API}/live-rooms", headers={"Authorization": f"Bearer {expired['token']}"}, timeout=10)
    assert r.status_code == 200, r.text
    assert _study_hall(r.json()["rooms"])["locked"] is False


@integration
def test_non_student_rooms_never_locked(unverified):
    r = requests.get(f"{API}/live-rooms", headers={"Authorization": f"Bearer {unverified['token']}"}, timeout=10)
    rooms = r.json()["rooms"]
    others = [x for x in rooms if not x.get("students_only")]
    assert others, "expected at least one non-students-only room"
    assert all(x["locked"] is False for x in others)


@integration
def test_join_study_hall_open_for_everyone(unverified):
    # Study Hall no longer 403s unverified users — it joins like any open room.
    r = requests.post(
        f"{API}/live-rooms/study-hall/join",
        json={"media": "video"},
        headers={"Authorization": f"Bearer {unverified['token']}"},
        timeout=10,
    )
    if r.status_code in (500, 503):
        pytest.skip("LiveKit not configured in this environment")
    assert r.status_code == 200, r.text
    assert r.json().get("room_key") == "study-hall"


@integration
def test_auth_me_reflects_effective_verification(verified, expired, unverified):
    for user, expected in ((verified, True), (expired, False), (unverified, False)):
        r = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {user['token']}"}, timeout=10)
        assert r.status_code == 200, r.text
        assert r.json().get("student_verified") is expected


@integration
def test_checkout_student_retired_for_guest():
    r = requests.post(
        f"{API}/subscription/checkout",
        json={"tier": "student", "billing_period": "monthly", "origin_url": "https://ultradians.com"},
        timeout=10,
    )
    assert r.status_code == 410, r.text


@integration
def test_checkout_student_retired_for_authed_unverified(unverified):
    r = requests.post(
        f"{API}/subscription/checkout",
        json={"tier": "student", "billing_period": "monthly", "origin_url": "https://ultradians.com"},
        headers={"Authorization": f"Bearer {unverified['token']}"},
        timeout=10,
    )
    assert r.status_code == 410, r.text


@integration
def test_verification_status_requires_auth():
    r = requests.get(f"{API}/student-verification/status", timeout=10)
    assert r.status_code == 401, r.text


@integration
def test_verification_status_unconfigured_for_unverified(unverified):
    r = requests.get(
        f"{API}/student-verification/status",
        headers={"Authorization": f"Bearer {unverified['token']}"},
        timeout=10,
    )
    assert r.status_code == 200, r.text
    j = r.json()
    # No SheerID creds in dev → configured False, but endpoint stays 200 (503-safe).
    assert j["configured"] is False
    assert j["program_id"] is None
    assert j["verified"] is False
    assert j["verification"] is None


@integration
def test_verification_status_reflects_verified(verified):
    r = requests.get(
        f"{API}/student-verification/status",
        headers={"Authorization": f"Bearer {verified['token']}"},
        timeout=10,
    )
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["verified"] is True
    assert j["verification"] is not None
    assert j["verification"]["expires_at"]


@integration
def test_verification_confirm_unconfigured_returns_503(unverified):
    r = requests.post(
        f"{API}/student-verification/confirm",
        json={"verification_id": "deadbeefdeadbeefdeadbeef"},
        headers={"Authorization": f"Bearer {unverified['token']}"},
        timeout=10,
    )
    # No SheerID creds in dev → 503 before any provider call.
    assert r.status_code == 503, r.text


@integration
def test_student_tier_not_offered_in_pricing():
    r = requests.get(f"{API}/subscription/tiers", timeout=10)
    assert r.status_code == 200, r.text
    # The active endpoint returns tiers keyed directly by tier_id (no "tiers" wrapper).
    assert "student" not in r.json()
    assert "pro" in r.json()

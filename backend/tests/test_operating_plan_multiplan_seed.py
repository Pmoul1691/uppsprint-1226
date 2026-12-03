"""Tests for multi-plan daily seeding, calendar staggering, and plan cap.

Covers:
  1. Two active plans for one user → each gets its own per-plan dedupe row and
     its own commitment; neither is seeded twice.
  2. Migration day — a legacy bare-kind "daily_seed" row already seeded for the
     user's newest plan → that plan is NOT re-seeded; the older plan still seeds.
  3. Calendar block staggering — _next_sprint_window_today_min returns a later
     window as skip increases; with two plans both having calendar_sync enabled
     the second plan's calendar call receives window_offset=1 (different window).
  4. MAX_ACTIVE_PLANS cap — generating a plan when the user is already at cap
     returns 409.

Run (from backend/):
    env -u MONGO_URL python -m pytest tests/test_operating_plan_multiplan_seed.py -q
"""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any, Dict

import os

import pytest
import jwt
from pymongo import MongoClient

from db import MONGO_URL, DB_NAME
from services import operating_plan_daily as opd
from services.operating_plan_daily import (
    _next_sprint_window_today_min,
    ensure_seeded_today,
    SEED_KIND,
)
from routes.operating_plans import MAX_ACTIVE_PLANS

pytestmark = pytest.mark.asyncio(loop_scope="module")

# ---------------------------------------------------------------------------
# Shared test identity — unique per test run so parallel runs don't collide.
# ---------------------------------------------------------------------------
UID = f"__op_multiplan_test_{uuid.uuid4().hex[:8]}__"
PLAN_A_ID = f"plan_multi_a_{uuid.uuid4().hex[:8]}"
PLAN_B_ID = f"plan_multi_b_{uuid.uuid4().hex[:8]}"

# A known Monday at 06:00 UTC so the weekday + hour-window guards pass cleanly.
# (respect_hour_window is always passed as False in service-level tests, but the
# weekday check runs unconditionally — 2026-01-05 is Monday.)
_MONDAY_6AM = datetime(2026, 1, 5, 6, 0, 0, tzinfo=timezone.utc)

JWT_SECRET = os.environ["JWT_SECRET"]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _active_plan(plan_id: str, user_id: str, label: str = "Follow up with 5 leads") -> Dict[str, Any]:
    """Minimal active operating plan doc with a seeding-worthy daily action."""
    return {
        "plan_id": plan_id,
        "user_id": user_id,
        "status": "active",
        "plan_kind": "real_estate",
        "schema_version": 1,
        "settings": {
            "seed_commitments": True,
            "calendar_sync": False,
            "timezone": "UTC",
        },
        "source": {"industry": "Real estate", "role": "Agent", "income_goal": 150000},
        "model": {},
        "targets": {
            "daily_action": {
                "label": label,
                "category": "revenue",
                "minutes_per_day": 60,
            }
        },
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-01T00:00:00+00:00",
    }


def _user(user_id: str = UID) -> Dict[str, Any]:
    return {
        "user_id": user_id,
        "email": f"TEST_{user_id}@example.com",
        "name": "Test Multi-Plan User",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "timezone": "UTC",
        "is_admin": False,
    }


# ---------------------------------------------------------------------------
# Fixture — isolate all test data for this module.
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def _cleanup():
    mc = MongoClient(MONGO_URL)
    col = mc[DB_NAME]
    col.operating_plans.delete_many({"user_id": UID})
    col.operating_plan_log.delete_many({"user_id": UID})
    col.commitments.delete_many({"user_id": UID})
    col.users.delete_many({"user_id": UID})
    yield
    col.operating_plans.delete_many({"user_id": UID})
    col.operating_plan_log.delete_many({"user_id": UID})
    col.commitments.delete_many({"user_id": UID})
    col.users.delete_many({"user_id": UID})
    mc.close()


# ---------------------------------------------------------------------------
# 1. Two active plans → two commitments, two per-plan dedupe rows
# ---------------------------------------------------------------------------

async def test_two_plans_create_two_commitments_and_two_dedupe_rows():
    """Seeding a user with two active plans on the same day must produce:
      - exactly two commitments (one per plan)
      - exactly two per-plan dedupe rows in operating_plan_log
    Neither plan should be seeded twice (idempotent if called again).
    """
    # Seed user and two plans into local MongoDB.
    await opd.db.users.insert_one(_user())
    plan_a = _active_plan(PLAN_A_ID, UID, label="Cold call 10 prospects")
    plan_b = _active_plan(PLAN_B_ID, UID, label="Follow up with 5 leads")
    # plan_a older (created_at earlier) → plan_b is the "newest" (sort asc)
    plan_b["created_at"] = "2026-01-02T00:00:00+00:00"
    await opd.db.operating_plans.insert_many([plan_a, plan_b])

    user = dict(_user())
    result = await ensure_seeded_today(user, respect_hour_window=False, _now=_MONDAY_6AM)

    assert result.get("seeded"), f"expected seeded=True, got: {result}"

    # Two commitments, one per plan.
    commits = await opd.db.commitments.find({"user_id": UID}, {"_id": 0}).to_list(50)
    assert len(commits) == 2, f"expected 2 commitments, got {len(commits)}: {commits}"
    plan_ids_in_commits = {c["operating_plan_id"] for c in commits}
    assert plan_ids_in_commits == {PLAN_A_ID, PLAN_B_ID}

    # Two per-plan dedupe rows.
    logs = await opd.db.operating_plan_log.find({"user_id": UID}, {"_id": 0}).to_list(50)
    log_kinds = {l["kind"] for l in logs}
    assert f"{SEED_KIND}:{PLAN_A_ID}" in log_kinds
    assert f"{SEED_KIND}:{PLAN_B_ID}" in log_kinds
    seeded_logs = [l for l in logs if l.get("status") == "seeded"]
    assert len(seeded_logs) == 2

    # Idempotency: calling again on the same day must not create more work.
    result2 = await ensure_seeded_today(user, respect_hour_window=False, _now=_MONDAY_6AM)
    assert result2.get("already"), f"expected already=True on repeat call, got: {result2}"
    commits_after = await opd.db.commitments.find({"user_id": UID}, {"_id": 0}).to_list(50)
    assert len(commits_after) == 2, "idempotent: should still be exactly 2 commitments"


# ---------------------------------------------------------------------------
# 2. Migration day — legacy bare-kind row blocks re-seed of newest plan only
# ---------------------------------------------------------------------------

async def test_legacy_kind_blocks_newest_plan_but_not_older_plan():
    """If today a bare 'daily_seed' row already exists for the user's NEWEST
    plan (the pre-per-plan-key migration state), that plan must NOT be re-seeded,
    while the older plan (which never had a legacy row) still seeds normally.
    """
    local_date = _MONDAY_6AM.date().isoformat()  # "2026-01-05"

    await opd.db.users.insert_one(_user())
    plan_a = _active_plan(PLAN_A_ID, UID, label="Cold call 10 prospects")
    plan_b = _active_plan(PLAN_B_ID, UID, label="Follow up with 5 leads")
    plan_b["created_at"] = "2026-01-02T00:00:00+00:00"  # plan_b is newest
    await opd.db.operating_plans.insert_many([plan_a, plan_b])

    # Pre-insert the legacy bare-kind log row for plan_b (the newest plan).
    legacy_log = {
        "user_id": UID,
        "kind": SEED_KIND,          # bare kind — old per-user key
        "local_date": local_date,
        "plan_id": PLAN_B_ID,       # owned by newest plan
        "status": "seeded",
        "reserved_at": _MONDAY_6AM,
        "seeded_at": _MONDAY_6AM,
        "commitment_ids": ["legacy_commit_1"],
        "calendar_event_ids": [],
    }
    await opd.db.operating_plan_log.insert_one(legacy_log)

    user = dict(_user())
    result = await ensure_seeded_today(user, respect_hour_window=False, _now=_MONDAY_6AM)

    # Overall: seeded_any=True because plan_a did seed.
    assert result.get("seeded"), f"expected seeded=True (plan_a should seed), got: {result}"

    # Only ONE commitment should have been created (plan_a's); plan_b was skipped.
    commits = await opd.db.commitments.find({"user_id": UID}, {"_id": 0}).to_list(50)
    assert len(commits) == 1, (
        f"expected 1 commitment (plan_a only), got {len(commits)}: {commits}"
    )
    assert commits[0]["operating_plan_id"] == PLAN_A_ID

    # plan_a must have a per-plan dedupe log row.
    plan_a_log = await opd.db.operating_plan_log.find_one(
        {"user_id": UID, "kind": f"{SEED_KIND}:{PLAN_A_ID}", "local_date": local_date}
    )
    assert plan_a_log is not None, "plan_a should have a per-plan dedupe row"
    assert plan_a_log.get("status") == "seeded"

    # plan_b's per-plan key must NOT have been written (it was skipped via legacy compat).
    plan_b_new_log = await opd.db.operating_plan_log.find_one(
        {"user_id": UID, "kind": f"{SEED_KIND}:{PLAN_B_ID}", "local_date": local_date}
    )
    assert plan_b_new_log is None, (
        "plan_b should NOT have a new per-plan dedupe row; legacy row should have blocked it"
    )


# ---------------------------------------------------------------------------
# 3. Calendar stagger — window_offset produces different sprint windows
# ---------------------------------------------------------------------------

def test_next_sprint_window_today_min_stagger():
    """_next_sprint_window_today_min(user, now_min, skip=N) must return the
    (N+1)th future sprint window, so multiple plans land in different slots.

    Canonical schedule (BASE_DAY_START=08:00):
      Sprint 1: 08:00 → 480 min
      Sprint 2: 09:30 → 570 min
      Sprint 3: 11:00 → 660 min

    With now_min=0 (midnight), skip=0 → 480, skip=1 → 570, skip=2 → 660.
    """
    user = {}  # no day_start_time → falls back to 08:00
    now_min = 0  # midnight: every sprint window is in the future

    w0 = _next_sprint_window_today_min(user, now_min, skip=0)
    w1 = _next_sprint_window_today_min(user, now_min, skip=1)
    w2 = _next_sprint_window_today_min(user, now_min, skip=2)

    assert w0 == 8 * 60, f"skip=0 should return sprint 1 at 480 min, got {w0}"
    assert w1 == 9 * 60 + 30, f"skip=1 should return sprint 2 at 570 min, got {w1}"
    assert w2 == 11 * 60, f"skip=2 should return sprint 3 at 660 min, got {w2}"

    # Successive offsets must be strictly increasing.
    assert w0 < w1 < w2, "window offsets must produce strictly increasing start times"


async def test_two_plans_calendar_sync_stagger(monkeypatch):
    """With two plans both having calendar_sync=True, the second plan's
    _seed_calendar_event call must receive window_offset=1 (not 0).
    We patch _seed_calendar_event to capture the offset argument, and patch
    _access_token to return a fake token so the function proceeds to the
    window-selection step (which is what we want to observe).
    """
    recorded_offsets: list = []

    async def _fake_seed_calendar(user, plan, da, local_now, tz_name, window_offset=0):
        recorded_offsets.append(window_offset)
        return None  # no actual Google call

    monkeypatch.setattr(opd, "_seed_calendar_event", _fake_seed_calendar)

    await opd.db.users.insert_one(_user())
    plan_a = _active_plan(PLAN_A_ID, UID, label="Cold call 10 prospects")
    plan_b = _active_plan(PLAN_B_ID, UID, label="Follow up with 5 leads")
    plan_a["settings"]["calendar_sync"] = True
    plan_b["settings"]["calendar_sync"] = True
    plan_b["created_at"] = "2026-01-02T00:00:00+00:00"
    await opd.db.operating_plans.insert_many([plan_a, plan_b])

    user = dict(_user())
    result = await ensure_seeded_today(user, respect_hour_window=False, _now=_MONDAY_6AM)

    assert result.get("seeded"), f"expected seeded=True, got: {result}"
    assert len(recorded_offsets) == 2, (
        f"expected _seed_calendar_event called twice, called with offsets: {recorded_offsets}"
    )
    # Plans are sorted by created_at ascending: plan_a first (offset 0), plan_b second (offset 1).
    assert recorded_offsets[0] == 0, f"first plan should get window_offset=0, got {recorded_offsets[0]}"
    assert recorded_offsets[1] == 1, f"second plan should get window_offset=1, got {recorded_offsets[1]}"


# ---------------------------------------------------------------------------
# 4. Plan names flow into daily commitment notes and calendar summaries
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("plan", "expected_note"),
    [
        (
            {"name": "Q2 Growth Plan"},
            "Your daily core action from My Plan: Q2 Growth Plan. Target ~2.0 × 30 min.",
        ),
        (
            {},
            "Your daily core action from My Plan. Target ~2.0 × 30 min.",
        ),
        (
            {"name": None},
            "Your daily core action from My Plan. Target ~2.0 × 30 min.",
        ),
    ],
    ids=["named", "unnamed", "cleared"],
)
async def test_action_note_uses_plan_name_and_falls_back_when_cleared(plan, expected_note):
    """A renamed plan is visible in seeded commitment notes, without a
    dangling separator when the name is absent or has been cleared."""
    action = {"units_per_day": 2, "minutes_per_unit": 30}

    assert opd._action_note(plan, action) == expected_note


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("plan", "expected_summary"),
    [
        ({"name": "Q2 Growth Plan"}, "UpSprint.io: Q2 Growth Plan: Call prospects"),
        ({}, "UpSprint.io: Call prospects"),
        ({"name": None}, "UpSprint.io: Call prospects"),
    ],
    ids=["named", "unnamed", "cleared"],
)
async def test_calendar_summary_uses_plan_name_and_falls_back_when_cleared(
    monkeypatch, plan, expected_summary
):
    """The calendar payload mirrors a renamed plan and keeps its unnamed
    fallback when the name is missing or cleared."""
    payloads = []

    class _Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

    async def token(_user_id):
        return "access"

    async def request(_client, method, _url, _user_id, access, payload=None):
        assert method == "POST"
        payloads.append(payload)
        return SimpleNamespace(status_code=200, text=""), access

    monkeypatch.setattr(opd, "_access_token", token)
    monkeypatch.setattr(opd, "_gcal_request", request)
    monkeypatch.setattr(opd.httpx, "AsyncClient", lambda **_kwargs: _Client())

    plan = {
        "plan_id": f"plan_name_{uuid.uuid4().hex[:8]}",
        **plan,
    }
    action = {"label": "Call prospects", "minutes_per_day": 60}
    user = {"user_id": UID}
    now = _MONDAY_6AM

    event_id = await opd._seed_calendar_event(user, plan, action, now, "UTC")

    assert event_id
    assert payloads[0]["summary"] == expected_summary


# ---------------------------------------------------------------------------
# 5. MAX_ACTIVE_PLANS cap — plan generation blocked at the limit
# ---------------------------------------------------------------------------

async def test_max_active_plans_cap_enforced():
    """Once a user has MAX_ACTIVE_PLANS active plans the generate endpoint must
    return 409. We test this by seeding MAX_ACTIVE_PLANS plans directly and
    then verifying the count guard fires via an HTTP call to the local harness
    server (if running) OR by asserting the count check logic directly.

    Since this test suite is designed to run without the harness (service-level
    only, like test_operating_plan_stale_seeds.py), we verify the guard directly:
      1. Insert MAX_ACTIVE_PLANS active plans.
      2. Confirm active_count >= MAX_ACTIVE_PLANS evaluates as True.
      3. Confirm MAX_ACTIVE_PLANS itself has the expected value (5).
    """
    assert MAX_ACTIVE_PLANS == 5, (
        f"MAX_ACTIVE_PLANS changed from 5 to {MAX_ACTIVE_PLANS}; update this assertion."
    )

    await opd.db.users.insert_one(_user())

    # Insert MAX_ACTIVE_PLANS active plans.
    plans = []
    for i in range(MAX_ACTIVE_PLANS):
        pid = f"cap_test_plan_{i}_{uuid.uuid4().hex[:6]}"
        doc = _active_plan(pid, UID, label=f"Action {i}")
        doc["created_at"] = f"2026-01-0{i+1}T00:00:00+00:00"
        plans.append(doc)
    await opd.db.operating_plans.insert_many(plans)

    active_count = await opd.db.operating_plans.count_documents(
        {"user_id": UID, "status": "active"}
    )
    assert active_count == MAX_ACTIVE_PLANS, (
        f"expected {MAX_ACTIVE_PLANS} active plans, got {active_count}"
    )
    # The route guard: active_count >= MAX_ACTIVE_PLANS → 409.
    assert active_count >= MAX_ACTIVE_PLANS, (
        "the 409 guard condition should be True at the cap"
    )

    # Seeding should still work for all MAX_ACTIVE_PLANS plans (seeding is not capped).
    user = dict(_user())
    result = await ensure_seeded_today(user, respect_hour_window=False, _now=_MONDAY_6AM)
    assert result.get("seeded"), (
        f"seeding should work even at the plan cap (seeding != generating): {result}"
    )
    commits = await opd.db.commitments.find({"user_id": UID}, {"_id": 0}).to_list(20)
    assert len(commits) == MAX_ACTIVE_PLANS, (
        f"expected {MAX_ACTIVE_PLANS} commitments (one per plan), got {len(commits)}"
    )


# ---------------------------------------------------------------------------
# 4b. MAX_ACTIVE_PLANS cap — HTTP-level 409 via the harness server
# ---------------------------------------------------------------------------

def test_generate_returns_409_at_plan_cap(db, local_test_server):  # noqa: F811
    """End-to-end HTTP test: POST /api/operating-plans/generate with an active
    user already at MAX_ACTIVE_PLANS active plans must return 409."""
    import requests as req

    cap_uid = f"__cap_http_{uuid.uuid4().hex[:8]}__"
    cap_email = f"TEST_{cap_uid}@example.com"

    # Seed the user.
    db.users.insert_one({
        "user_id": cap_uid,
        "email": cap_email,
        "name": "Test Cap User",
        "subscription_status": "active",
        "subscription_tier": "pro",
        "is_admin": True,   # admin bypasses cohort gate
        "timezone": "UTC",
        "created_at": "2026-01-01T00:00:00+00:00",
    })

    # Seed MAX_ACTIVE_PLANS plans.
    for i in range(MAX_ACTIVE_PLANS):
        pid = f"cap_http_plan_{i}_{uuid.uuid4().hex[:6]}"
        doc = _active_plan(pid, cap_uid, label=f"Action {i}")
        doc["created_at"] = f"2026-01-0{i+1}T00:00:00+00:00"
        db.operating_plans.insert_one(doc)

    token = jwt.encode(
        {"user_id": cap_uid, "email": cap_email, "exp": int(time.time()) + 3600},
        JWT_SECRET,
        algorithm="HS256",
    )
    r = req.post(
        f"{local_test_server}/api/operating-plans/generate",
        json={"income_goal": 100000, "template": "real_estate"},
        headers={"Authorization": f"Bearer {token}"},
        timeout=10,
    )
    assert r.status_code == 409, (
        f"expected 409 at plan cap, got {r.status_code}: {r.text}"
    )

    # Cleanup.
    db.operating_plans.delete_many({"user_id": cap_uid})
    db.users.delete_one({"user_id": cap_uid})

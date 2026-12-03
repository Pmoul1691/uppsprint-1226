"""Regression tests for the Google Tasks duplicate-occurrence import guard.

A Google task set to "repeat" spawns a brand-new task (new id) each period, so
every uncompleted occurrence used to import as its own open commitment and pile
up forever (real incident: 21 open copies of one daily task). The guard in
``_do_reconcile`` step 2 is PREVENTION ONLY: it skips creating a second OPEN
imported copy of an identical title but never mutates, completes, or deletes
anything — existing rows and same-title Google tasks stay untouched.

Self-contained against the local dev Mongo; Google HTTP is monkeypatched out.
Run this file in its own pytest invocation (module-scoped event loop + shared
Motor client, like the rest of the suite):

    env -u MONGO_URL python -m pytest tests/test_google_tasks_dedupe.py -q
"""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from pymongo import MongoClient

from db import MONGO_URL, DB_NAME  # noqa: E402
import services.google_tasks_sync as gts  # noqa: E402

pytestmark = pytest.mark.asyncio(loop_scope="module")

UID = "__gt_dedupe_test_user__"
LIST_ID = "list_test_1"


def _commitment(title, created_at, *, completed=False, imported=True, gid=None):
    return {
        "id": f"commit_{uuid.uuid4().hex[:12]}",
        "user_id": UID,
        "title": title,
        "completed": completed,
        "status": "completed" if completed else "pending",
        "imported_from_google": imported,
        **({"google_task_id": gid, "google_list_id": LIST_ID} if gid else {}),
        "created_at": created_at.isoformat(),
        "updated_at": created_at.isoformat(),
    }


def _g_task(gid, title, *, completed=False):
    return {
        "id": gid,
        "title": title,
        "status": "completed" if completed else "needsAction",
        "updated": "2026-08-04T00:00:00.000Z",
    }


@pytest.fixture(autouse=True)
def _cleanup():
    mc = MongoClient(MONGO_URL)
    coll = mc[DB_NAME].commitments
    coll.delete_many({"user_id": UID})
    yield
    coll.delete_many({"user_id": UID})
    mc.close()


@pytest.fixture()
def _stub_google(monkeypatch):
    """No real Google calls: configurable task list, record pushes."""
    state = {"tasks": [], "pushes": []}

    async def fake_list(client, user, access, list_id):
        return list(state["tasks"]), access

    async def fake_push(user, commitment, op):
        state["pushes"].append((commitment["id"], op))

    async def fake_req(client, method, url, user, access, **kwargs):
        # Reconcile confirms missing linked tasks individually before acting.
        # These cases model tasks absent from both the list and that lookup.
        assert method == "GET"
        class MissingTask:
            status_code = 404
        return MissingTask(), access

    monkeypatch.setattr(gts, "_list_google_tasks", fake_list)
    monkeypatch.setattr(gts, "push_commitment", fake_push)
    monkeypatch.setattr(gts, "_req", fake_req)
    return state


def _user():
    return {
        "user_id": UID,
        "subscription_tier": "pro",
        "subscription_status": "active",
        "google_tasks_sync_enabled": True,
        "google_access_token": "tok",
        "google_tasks_sync_list_id": LIST_ID,
    }


async def test_skips_second_open_copy_of_same_title(_stub_google):
    now = datetime.now(timezone.utc)
    existing = _commitment("Make 10 calls", now - timedelta(days=1), gid="g_old")
    await gts.db.commitments.insert_one(dict(existing))
    # three fresh unlinked occurrences of the same repeating task
    _stub_google["tasks"] = [
        _g_task("g_new1", "Make 10 calls"),
        _g_task("g_new2", "Make 10 calls"),
        _g_task("g_old", "Make 10 calls"),  # already linked
    ]

    counts = await gts._do_reconcile(_user())
    assert counts["created"] == 0
    assert counts["skipped_duplicate"] == 2

    rows = await gts.db.commitments.find({"user_id": UID}).to_list(50)
    assert len(rows) == 1  # nothing new, nothing mutated
    assert rows[0]["completed"] is False


async def test_never_creates_more_than_one_open_copy_from_scratch(_stub_google):
    _stub_google["tasks"] = [_g_task(f"g{i}", "Daily habit") for i in range(5)]
    counts = await gts._do_reconcile(_user())
    assert counts["created"] == 1
    assert counts["skipped_duplicate"] == 4
    rows = await gts.db.commitments.find({"user_id": UID, "completed": {"$ne": True}}).to_list(50)
    assert len(rows) == 1


async def test_distinct_titles_all_import(_stub_google):
    _stub_google["tasks"] = [
        _g_task("ga", "Call TJ"),
        _g_task("gb", "CMA"),
        _g_task("gc", "Update list"),
    ]
    counts = await gts._do_reconcile(_user())
    assert counts["created"] == 3
    assert counts["skipped_duplicate"] == 0


async def test_completed_local_copy_does_not_block_import(_stub_google):
    now = datetime.now(timezone.utc)
    done = _commitment("Daily habit", now - timedelta(days=1), gid="g_done", completed=True)
    await gts.db.commitments.insert_one(dict(done))
    _stub_google["tasks"] = [_g_task("g_new", "Daily habit")]

    counts = await gts._do_reconcile(_user())
    assert counts["created"] == 1  # yesterday's is done; today's occurrence imports


async def test_completed_google_task_still_imports(_stub_google):
    # completed Google tasks are history, not open clutter — guard must not skip them
    now = datetime.now(timezone.utc)
    open_row = _commitment("Daily habit", now, gid="g_open")
    await gts.db.commitments.insert_one(dict(open_row))
    _stub_google["tasks"] = [_g_task("g_hist", "Daily habit", completed=True)]

    counts = await gts._do_reconcile(_user())
    assert counts["created"] == 1
    hist = await gts.db.commitments.find_one({"user_id": UID, "google_task_id": "g_hist"})
    assert hist["completed"] is True

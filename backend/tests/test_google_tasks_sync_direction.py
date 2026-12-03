"""Sync-direction semantics tests (bidirectional / push / pull).

The direction setting defines WHICH WAY changes flow — including deletions:

- bidirectional: remote updates pull in, local updates push out, a
  confirmed Google deletion deletes the local commitment (after grace).
- push (Upsprint → Google): Google never mutates local rows. Remote updates
  are ignored, remote deletions never delete local commitments, unlinked
  Google tasks never import.
- pull (Google → Upsprint): Google is the source of truth. Remote updates
  and remote deletions apply locally (deletion is a *pulled* change — this
  is intentional and the UI copy says so); local edits are never pushed.

Self-contained against the local dev Mongo; Google HTTP is monkeypatched.

    env -u MONGO_URL python -m pytest tests/test_google_tasks_sync_direction.py -q
"""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from pymongo import MongoClient

from db import MONGO_URL, DB_NAME  # noqa: E402
import services.google_tasks_sync as gts  # noqa: E402

pytestmark = pytest.mark.asyncio(loop_scope="module")

UID = "__gt_direction_test_user__"
LIST_ID = "list_dir_test"


def _commitment(title, *, gid=None, local_changed=False):
    """A linked commitment. local_changed=True simulates a local edit since
    the last sync (updated_at != google_local_synced_updated)."""
    synced = "2026-08-01T00:00:00+00:00"
    return {
        "id": f"commit_{uuid.uuid4().hex[:12]}",
        "user_id": UID,
        "title": title,
        "completed": False,
        "status": "pending",
        "imported_from_google": True,
        **({"google_task_id": gid, "google_list_id": LIST_ID} if gid else {}),
        "google_task_updated": "2026-08-01T00:00:00.000Z",
        "google_local_synced_updated": synced,
        "created_at": synced,
        "updated_at": ("2026-08-02T00:00:00+00:00" if local_changed else synced),
    }


def _g_task(gid, title, *, updated="2026-08-01T00:00:00.000Z", completed=False):
    return {
        "id": gid,
        "title": title,
        "status": "completed" if completed else "needsAction",
        "updated": updated,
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
    """No real Google calls: configurable list; record pushes; the individual
    confirm-GET used by the deletion path returns 404 (deletion confirmed)."""
    state = {"tasks": [], "pushes": []}

    async def fake_list(client, user, access, list_id):
        return list(state["tasks"]), access

    async def fake_push(user, commitment, op):
        state["pushes"].append((commitment["id"], op))

    class _Resp:
        status_code = 404

    async def fake_req(client, method, url, user, access, **kw):
        if method == "DELETE":
            state["pushes"].append(("google_delete", url))
        return _Resp(), access

    monkeypatch.setattr(gts, "_list_google_tasks", fake_list)
    monkeypatch.setattr(gts, "push_commitment", fake_push)
    monkeypatch.setattr(gts, "_req", fake_req)
    return state


def _user(direction):
    return {
        "user_id": UID,
        "subscription_tier": "pro",
        "subscription_status": "active",
        "google_tasks_sync_enabled": True,
        "google_access_token": "tok",
        "google_tasks_sync_list_id": LIST_ID,
        "google_tasks_sync_direction": direction,
    }


async def _insert(c):
    await gts.db.commitments.insert_one(dict(c))
    return c


# ---------- remote update ----------

@pytest.mark.parametrize("direction,expect_pull", [
    ("bidirectional", True), ("pull", True), ("push", False),
])
async def test_remote_update(direction, expect_pull, _stub_google):
    c = await _insert(_commitment("Task A", gid="gA"))
    _stub_google["tasks"] = [_g_task("gA", "Task A (edited in Google)",
                                     updated="2026-08-03T00:00:00.000Z")]
    await gts._do_reconcile(_user(direction))
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    if expect_pull:
        assert row["title"] == "Task A (edited in Google)"
    else:
        assert row["title"] == "Task A"  # push-only: Google never mutates local
    assert _stub_google["pushes"] == []


# ---------- local update ----------

@pytest.mark.parametrize("direction,expect_push", [
    ("bidirectional", True), ("push", True), ("pull", False),
])
async def test_local_update(direction, expect_push, _stub_google):
    c = await _insert(_commitment("Task B (edited locally)", gid="gB", local_changed=True))
    _stub_google["tasks"] = [_g_task("gB", "Task B")]
    await gts._do_reconcile(_user(direction))
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    assert row is not None
    if expect_push:
        assert (c["id"], "update") in _stub_google["pushes"]
        assert row["title"] == "Task B (edited locally)"  # local edit kept, pushed out
    else:
        # Pull-only: zero Google writes AND the local edit is RESTORED from
        # Google — Google is the source of truth for local data.
        assert _stub_google["pushes"] == []
        assert row["title"] == "Task B"


async def test_pull_only_restores_completion_and_deadline(_stub_google):
    """Pull-only restore covers status/completion and due-date fields too:
    a locally-uncompleted, locally-rescheduled row snaps back to Google."""
    c = _commitment("Task E (edited locally)", gid="gE", local_changed=True)
    c["scheduled_date"] = "2026-09-30"  # local reschedule
    await _insert(c)
    _stub_google["tasks"] = [{
        **_g_task("gE", "Task E", completed=True),
        "due": "2026-08-10T00:00:00.000Z",
        "completed": "2026-08-05T12:00:00.000Z",
    }]
    await gts._do_reconcile(_user("pull"))
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    assert row["title"] == "Task E"
    assert row["completed"] is True and row["status"] == "completed"
    assert row["completed_at"] == "2026-08-05T12:00:00.000Z"
    assert row["scheduled_date"] == "2026-08-10"
    assert _stub_google["pushes"] == []  # still zero Google writes


# ---------- remote deletion ----------

@pytest.mark.parametrize("direction,expect_delete", [
    ("bidirectional", True),
    ("pull", True),   # deletion is a pulled change — Google is source of truth
    ("push", False),  # Google must never delete local work
])
async def test_remote_deletion(direction, expect_delete, _stub_google):
    c = await _insert(_commitment("Task C", gid="gC"))
    _stub_google["tasks"] = []  # gone from Google; confirm-GET stubs to 404

    # First reconcile: grace mark only, never an immediate delete.
    await gts._do_reconcile(_user(direction))
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    assert row is not None
    if expect_delete:
        assert row.get("google_missing_since")
    else:
        assert not row.get("google_missing_since")

    # Second reconcile: still-missing → delete (bidirectional/pull) or keep (push).
    await gts._do_reconcile(_user(direction))
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    if expect_delete:
        assert row is None
    else:
        assert row is not None
    assert _stub_google["pushes"] == []


# ---------- unlinked Google task import ----------

@pytest.mark.parametrize("direction,expect_import", [
    ("bidirectional", True), ("pull", True), ("push", False),
])
async def test_unlinked_import(direction, expect_import, _stub_google):
    _stub_google["tasks"] = [_g_task("gNew", "Fresh Google task")]
    counts = await gts._do_reconcile(_user(direction))
    n = await gts.db.commitments.count_documents({"user_id": UID})
    assert (counts.get("created", 0), n) == ((1, 1) if expect_import else (0, 0))


# ---------- marker-based Google deletions must never fire in pull-only ----------

def _marker_task(gid, cid, title="Marked task"):
    return {**_g_task(gid, title), "notes": gts._marker_line(cid)}


@pytest.mark.parametrize("direction,expect_google_delete,expect_local_restore", [
    ("bidirectional", True, False),  # finish propagating the local deletion to Google
    ("push", False, False),          # push-only skips the unlinked branch entirely
    ("pull", False, True),           # Google is truth: restore the task locally, 0 writes
])
async def test_marker_missing_local(direction, expect_google_delete, expect_local_restore, _stub_google):
    """A linked commitment was deleted locally but its marked Google task still
    exists. Outbound delete-propagation is a Google write → allow_push only;
    pull-only instead treats the local deletion as divergence and restores the
    Google task as a fresh linked local commitment without any Google write."""
    _stub_google["tasks"] = [_marker_task("gGone", "commit_deleted_locally")]
    await gts._do_reconcile(_user(direction))
    deletes = [p for p in _stub_google["pushes"] if p[0] == "google_delete"]
    assert bool(deletes) == expect_google_delete
    rows = await gts.db.commitments.find({"user_id": UID}).to_list(10)
    if expect_local_restore:
        assert len(rows) == 1
        assert rows[0]["google_task_id"] == "gGone"  # re-linked
        assert rows[0]["title"] == "Marked task"
        assert deletes == [] and _stub_google["pushes"] == []  # zero Google writes
    else:
        assert rows == []


@pytest.mark.parametrize("direction,expect_google_delete", [
    ("bidirectional", True), ("push", False), ("pull", False),
])
async def test_marker_conflicting_link_deletion(direction, expect_google_delete, _stub_google):
    """Marker points at a commitment already linked to a DIFFERENT Google task
    (stale duplicate). Deleting the dupe is a Google write → allow_push only."""
    c = await _insert(_commitment("Task D", gid="gReal"))
    _stub_google["tasks"] = [
        _g_task("gReal", "Task D"),
        _marker_task("gDupe", c["id"], title="Task D"),
    ]
    await gts._do_reconcile(_user(direction))
    deletes = [p for p in _stub_google["pushes"] if p[0] == "google_delete"]
    assert bool(deletes) == expect_google_delete
    if deletes:
        assert deletes[0][1].endswith("/tasks/gDupe")
    # the real link is never touched
    row = await gts.db.commitments.find_one({"id": c["id"], "user_id": UID})
    assert row and row["google_task_id"] == "gReal"

#!/usr/bin/env python3
"""
Local test harness for dedupe_open_commitments.py.

Run from the workspace root:
    MONGO_URL="mongodb://127.0.0.1:27017" DB_NAME="ultradia_dedupe_test" \
        python backend/scripts/test_dedupe_local.py

SECTION A — End-to-end subprocess tests
  Seed a scratch local DB, run dry-run then apply via subprocess, assert
  keepers/deletions/backup collection are correct.

SECTION B — Unit tests with mocking (direct import)
  B1. Google-import delete SUCCESS: mock requests.delete=204, verify
      row deleted locally and backed up.
  B2. Google-import delete FAILURE: mock requests.delete=500, verify
      row NOT deleted locally and NOT completed; backup was written
      BEFORE the failed Google call.
  B3. Crash between backup and local delete: mock delete_many to raise
      after backup; assert backup entry exists and local row is intact.
  B4. Dry-run never refreshes tokens: patch _get_access_token and assert
      it is never called when dry_run=True, even with linked Google rows.
"""
import os
import sys
import subprocess
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any
from unittest.mock import patch, MagicMock, call

import pymongo

# -- path setup so we can import the script as a module -------------------
_SCRIPT_DIR = os.path.join(os.path.dirname(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

import dedupe_open_commitments as dedupe  # noqa: E402

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://127.0.0.1:27017")
DB_NAME   = os.environ.get("DB_NAME",   "ultradia_dedupe_test")

client = pymongo.MongoClient(MONGO_URL)
db     = client[DB_NAME]

RUN_ID = str(uuid.uuid4())
RUN_AT = datetime.now(timezone.utc)

# --------------------------------------------------------------------------
# Shared helpers
# --------------------------------------------------------------------------

def now():
    return datetime.now(timezone.utc)

def cmt(**overrides) -> dict:
    base = {
        "id": str(uuid.uuid4()),
        "user_id": "user-generic",
        "title": "Test task",
        "completed": False,
        "status": "pending",
        "recurrence": None,
        "created_at": now().isoformat(),
        "updated_at": now().isoformat(),
        "priority": "Med",
        "category": "admin",
        "due": "This Week",
        "cognitive_load": "moderate",
        "sprint_slot": 4,
        "estimated_minutes": 45,
    }
    base.update(overrides)
    return base

def fresh_db():
    """Drop and recreate the test collections."""
    db.commitments.drop()
    db.commitments_dedupe_backup.drop()
    db.commitment_contacts.drop()
    db.google_tokens.drop()
    db.users.drop()

def assert_exists(cid: str, label: str):
    doc = db.commitments.find_one({"id": cid})
    assert doc is not None, f"FAIL [{label}]: id={cid[:12]}… should exist but is gone"
    print(f"  ✓ {label}: still exists")

def assert_gone(cid: str, label: str):
    doc = db.commitments.find_one({"id": cid})
    assert doc is None, f"FAIL [{label}]: id={cid[:12]}… should be deleted but still exists"
    print(f"  ✓ {label}: correctly deleted")

def assert_backed_up(cid: str, label: str):
    doc = db.commitments_dedupe_backup.find_one({"id": cid})
    assert doc is not None, f"FAIL [{label}]: id={cid[:12]}… missing from backup"
    assert doc.get("dedupe_run_id"), f"FAIL [{label}]: backup missing run_id"
    assert doc.get("dedupe_run_at"), f"FAIL [{label}]: backup missing run_at"
    assert doc.get("dedupe_pass"),   f"FAIL [{label}]: backup missing pass label"
    print(f"  ✓ {label}: in backup with run metadata")

def assert_not_backed_up(cid: str, label: str):
    doc = db.commitments_dedupe_backup.find_one({"id": cid})
    assert doc is None, f"FAIL [{label}]: id={cid[:12]}… should NOT be in backup"
    print(f"  ✓ {label}: correctly absent from backup")

def _run_script(*extra_args):
    env = os.environ.copy()
    env["MONGO_URL"] = MONGO_URL
    env["DB_NAME"]   = DB_NAME
    return subprocess.run(
        [sys.executable, "backend/scripts/dedupe_open_commitments.py"] + list(extra_args),
        env=env,
        capture_output=True,
        text=True,
    )


# ==========================================================================
# SECTION A — End-to-end subprocess tests
# ==========================================================================

def section_a_seed():
    fresh_db()
    docs = []

    # -- Pass 1: recurring daily dupes for user-A (oldest has contacts → keeper) --
    p1_a_old = cmt(id=str(uuid.uuid4()), user_id="user-A",
                   title="Have outreach conversations", recurrence="daily",
                   created_at=(now() - timedelta(days=5)).isoformat())
    p1_a_mid = cmt(id=str(uuid.uuid4()), user_id="user-A",
                   title="Have outreach conversations", recurrence="daily",
                   created_at=(now() - timedelta(days=2)).isoformat())
    p1_a_new = cmt(id=str(uuid.uuid4()), user_id="user-A",
                   title="Have outreach conversations", recurrence="daily",
                   created_at=now().isoformat())
    docs.extend([p1_a_old, p1_a_mid, p1_a_new])
    db.commitment_contacts.insert_one(
        {"commitment_id": p1_a_old["id"], "user_id": "user-A", "contact_id": "c-1"}
    )

    # -- Pass 1: weekly dup for user-B (oldest wins tiebreak) --
    p1_b_old = cmt(id=str(uuid.uuid4()), user_id="user-B",
                   title="Weekly review", recurrence="weekly",
                   created_at=(now() - timedelta(days=10)).isoformat())
    p1_b_new = cmt(id=str(uuid.uuid4()), user_id="user-B",
                   title="Weekly review", recurrence="weekly",
                   created_at=(now() - timedelta(days=3)).isoformat())
    docs.extend([p1_b_old, p1_b_new])

    # -- Completed recurring row — must not be touched --
    p1_completed = cmt(id=str(uuid.uuid4()), user_id="user-A",
                       title="Have outreach conversations", recurrence="daily",
                       completed=True, status="completed",
                       created_at=(now() - timedelta(days=7)).isoformat())
    docs.append(p1_completed)

    # -- Pass 2: seed dupes for user-C (row with google_task_id scores +3 → keeper) --
    plan_id_c = "plan-" + str(uuid.uuid4())[:8]
    sdate_c = "2025-03-10"
    p2_c_plain = cmt(id=str(uuid.uuid4()), user_id="user-C",
                     title="Send 5 personalised connection requests",
                     source="operating_plan", operating_plan_id=plan_id_c,
                     scheduled_date=sdate_c, recurrence="none",
                     description="Your daily core action from My Plan.",
                     created_at=(now() - timedelta(days=1)).isoformat())
    p2_c_with_gtask = cmt(id=str(uuid.uuid4()), user_id="user-C",
                          title="Send 5 personalised connection requests",
                          source="operating_plan", operating_plan_id=plan_id_c,
                          scheduled_date=sdate_c, recurrence="none",
                          description="Your daily core action from My Plan.",
                          google_task_id="g-task-xyz",
                          created_at=now().isoformat())
    docs.extend([p2_c_plain, p2_c_with_gtask])

    # -- Pass 3: google-import dupes for user-D (no google_task_ids → oldest keeper) --
    p3_d_old = cmt(id=str(uuid.uuid4()), user_id="user-D",
                   title="Follow up on proposals", imported_from_google=True,
                   created_at=(now() - timedelta(days=4)).isoformat())
    p3_d_new = cmt(id=str(uuid.uuid4()), user_id="user-D",
                   title="Follow up on proposals", imported_from_google=True,
                   created_at=(now() - timedelta(days=1)).isoformat())
    docs.extend([p3_d_old, p3_d_new])

    # -- Pass 3: user-E dup where surplus has google_task_id but NO list_id → skip --
    p3_e_plain = cmt(id=str(uuid.uuid4()), user_id="user-E",
                     title="Review pipeline", imported_from_google=True,
                     created_at=(now() - timedelta(days=5)).isoformat())
    p3_e_with_id_nolid = cmt(id=str(uuid.uuid4()), user_id="user-E",
                              title="Review pipeline", imported_from_google=True,
                              google_task_id="gtask-no-list",   # task id but no list_id
                              created_at=(now() - timedelta(days=2)).isoformat())
    docs.extend([p3_e_plain, p3_e_with_id_nolid])

    # -- Non-duplicate rows that must survive --
    non_dupe_1 = cmt(id=str(uuid.uuid4()), user_id="user-A", title="Unique task no recurrence")
    non_dupe_2 = cmt(id=str(uuid.uuid4()), user_id="user-C",
                     title="Prospecting call", recurrence="daily")
    non_dupe_3 = cmt(id=str(uuid.uuid4()), user_id="user-D",
                     title="Single google import", imported_from_google=True)
    docs.extend([non_dupe_1, non_dupe_2, non_dupe_3])

    db.commitments.insert_many(docs)
    print(f"  Seeded {len(docs)} docs")

    return {
        "p1_a_old": p1_a_old["id"],
        "p1_a_mid": p1_a_mid["id"],
        "p1_a_new": p1_a_new["id"],
        "p1_b_old": p1_b_old["id"],
        "p1_b_new": p1_b_new["id"],
        "p1_completed": p1_completed["id"],
        "p2_c_plain": p2_c_plain["id"],
        "p2_c_with_gtask": p2_c_with_gtask["id"],
        "p3_d_old": p3_d_old["id"],
        "p3_d_new": p3_d_new["id"],
        "p3_e_plain": p3_e_plain["id"],
        "p3_e_with_id_nolid": p3_e_with_id_nolid["id"],
        "non_dupe_1": non_dupe_1["id"],
        "non_dupe_2": non_dupe_2["id"],
        "non_dupe_3": non_dupe_3["id"],
    }


def run_section_a():
    print("\n" + "="*60)
    print("  SECTION A — End-to-end subprocess tests")
    print("="*60)

    ids = section_a_seed()

    # -- Dry-run: nothing changes --
    print("\n[A1] Dry-run …")
    r = _run_script()
    print(r.stdout)
    assert r.returncode == 0, f"Script exited {r.returncode}:\n{r.stderr}"
    assert db.commitments.count_documents({}) == 15, "FAIL: docs changed during dry-run"
    assert db.commitments_dedupe_backup.count_documents({}) == 0, "FAIL: backup written in dry-run"
    print("  ✓ Dry-run: 15 docs unchanged, backup empty")

    # -- Apply --
    print("\n[A2] Apply …")
    r = _run_script("--prod", "--yes")
    print(r.stdout)
    assert r.returncode == 0, f"Script exited {r.returncode}:\n{r.stderr}"

    # Pass 1
    assert_exists(ids["p1_a_old"], "P1 keeper (contacts+oldest, user-A)")
    assert_gone(ids["p1_a_mid"],   "P1 surplus mid (user-A)")
    assert_gone(ids["p1_a_new"],   "P1 surplus new (user-A)")
    assert_exists(ids["p1_b_old"], "P1 keeper (oldest, user-B)")
    assert_gone(ids["p1_b_new"],   "P1 surplus new (user-B)")

    # Completed row must survive untouched
    comp = db.commitments.find_one({"id": ids["p1_completed"]})
    assert comp is not None, "FAIL: completed row was deleted"
    assert comp.get("completed") is True, "FAIL: completed flag changed"
    assert comp.get("status") == "completed", "FAIL: status changed"
    print("  ✓ P1 completed row: survived, completed/status untouched")

    # Pass 2
    assert_exists(ids["p2_c_with_gtask"], "P2 keeper (google_task_id, user-C)")
    assert_gone(ids["p2_c_plain"],         "P2 surplus plain (user-C)")

    # Pass 3 — user-D: both have no google_task_id; oldest keeps
    assert_exists(ids["p3_d_old"], "P3 keeper (oldest, user-D)")
    assert_gone(ids["p3_d_new"],   "P3 surplus new (user-D)")

    # Pass 3 — user-E: surplus (p3_e_with_id_nolid) has task_id but no list_id → SKIPPED
    # The scoring: p3_e_with_id_nolid scores +3 → it becomes keeper
    # p3_e_plain is surplus, has no task_id → safe local delete
    assert_exists(ids["p3_e_with_id_nolid"], "P3 keeper (google_task_id score +3, user-E)")
    assert_gone(ids["p3_e_plain"],            "P3 surplus (no task_id, safe delete, user-E)")

    # Non-dupes
    assert_exists(ids["non_dupe_1"], "Non-dupe 1")
    assert_exists(ids["non_dupe_2"], "Non-dupe 2")
    assert_exists(ids["non_dupe_3"], "Non-dupe 3")

    # Backup
    backup = list(db.commitments_dedupe_backup.find({}, {"_id": 0}))
    backup_ids = {d["id"] for d in backup}
    expected = {
        ids["p1_a_mid"], ids["p1_a_new"],  # P1
        ids["p1_b_new"],                    # P1
        ids["p2_c_plain"],                  # P2
        ids["p3_d_new"],                    # P3 user-D
        ids["p3_e_plain"],                  # P3 user-E (no task_id → local delete)
    }
    assert backup_ids == expected, f"FAIL: backup ids mismatch\n  got:      {backup_ids}\n  expected: {expected}"
    for b in backup:
        assert b.get("dedupe_run_id") and b.get("dedupe_run_at") and b.get("dedupe_pass"), \
            f"FAIL: backup doc missing metadata: {b.get('id')}"
    print(f"  ✓ Backup: {len(backup)} docs, correct ids, all have run metadata")

    remaining = db.commitments.count_documents({})
    assert remaining == 9, f"FAIL: expected 9 remaining docs, got {remaining}"
    print(f"  ✓ Counts: {remaining} remain, 6 deleted, 6 backed up")
    print("\n  [SECTION A PASSED] ✓")


# ==========================================================================
# SECTION B — Unit tests with direct import + mocking
# ==========================================================================

def _make_mock_db(docs: list, backup_col: list = None, contacts: list = None):
    """
    Return a minimal mock db object backed by actual in-memory lists.
    Only the methods used by pass3_google_imports are mocked here.
    We use the real pymongo collections for backup assertions.
    """
    if backup_col is None:
        backup_col = []
    if contacts is None:
        contacts = []

    db_mock = MagicMock()

    # commitments.find — returns docs matching user+imported_from_google+open+title
    def _find(query, projection=None):
        result = [d for d in docs
                  if not d.get("completed") and d.get("status") != "completed"
                  and d.get("imported_from_google")]
        # Simple title regex filter (just lowercase compare for tests)
        title_re = query.get("title", {}).get("$regex")
        if title_re:
            import re
            result = [d for d in result if re.match(title_re, d.get("title",""), re.IGNORECASE)]
        mock_cursor = MagicMock()
        mock_cursor.__iter__ = MagicMock(return_value=iter(result))
        return mock_cursor

    db_mock.commitments.find.side_effect = _find

    # commitments.delete_many — remove from docs list, return count
    def _delete(query):
        id_val = query.get("id")
        if isinstance(id_val, dict):
            ids = id_val.get("$in", [])
        elif isinstance(id_val, str):
            ids = [id_val]
        else:
            ids = []
        removed = [d for d in docs if d.get("id") in ids]
        for d in removed:
            docs.remove(d)
        mock_result = MagicMock()
        mock_result.deleted_count = len(removed)
        return mock_result

    db_mock.commitments.delete_many.side_effect = _delete

    # commitment_contacts.aggregate — empty (no contacts in these tests)
    db_mock.commitment_contacts.aggregate.return_value = iter([])

    # commitments_dedupe_backup.insert_many — append to real DB test collection
    def _insert_many(records, ordered=True):
        db.commitments_dedupe_backup.insert_many(records, ordered=ordered)

    db_mock.commitments_dedupe_backup.insert_many.side_effect = _insert_many

    # google_tokens.find_one — return None (no token in google_tokens)
    db_mock.google_tokens.find_one.return_value = None
    # users.find_one — controlled per test
    db_mock.users.find_one.return_value = None

    # commitments.aggregate — for the pipeline grouping step
    def _aggregate(pipeline):
        # Build groups from the docs
        open_imported = [d for d in docs
                         if not d.get("completed") and d.get("status") != "completed"
                         and d.get("imported_from_google")]
        from collections import defaultdict
        groups = defaultdict(list)
        for d in open_imported:
            key = (d["user_id"], (d.get("title") or "").strip().lower())
            groups[key].append(d["id"])
        result = []
        for (uid, tl), ids in groups.items():
            if len(ids) > 1:
                result.append({
                    "_id": {"user_id": uid, "title_lower": tl},
                    "count": len(ids),
                    "ids": ids,
                })
        return result

    db_mock.commitments.aggregate.side_effect = _aggregate

    return db_mock


def run_section_b1_google_success():
    """B1: Google delete returns 204 → row deleted locally and backed up."""
    print("\n[B1] Google delete SUCCESS …")
    fresh_db()

    # keeper scores +4 (contacts); surplus scores +3 (google_task_id) → keeper wins
    surplus_doc = cmt(id=str(uuid.uuid4()), user_id="user-X",
                      title="Call client", imported_from_google=True,
                      google_task_id="gtask-001", google_list_id="glist-001",
                      created_at=(now() - timedelta(days=2)).isoformat())
    keeper_doc  = cmt(id=str(uuid.uuid4()), user_id="user-X",
                      title="Call client", imported_from_google=True,
                      created_at=(now() - timedelta(days=5)).isoformat())

    docs = [keeper_doc.copy(), surplus_doc.copy()]
    mock_db = _make_mock_db(docs)

    # Make pick_keeper see contacts for keeper_doc (+4 → outscores surplus +3)
    mock_db.commitment_contacts.aggregate.return_value = iter([{"_id": keeper_doc["id"]}])

    future = (now() + timedelta(hours=1)).isoformat()
    mock_db.google_tokens.find_one.return_value = {
        "user_id": "user-X", "access_token": "tok-valid", "expires_at": future,
    }

    mock_resp = MagicMock()
    mock_resp.status_code = 204

    with patch("dedupe_open_commitments.requests.delete", return_value=mock_resp) as mock_del:
        dedupe.pass3_google_imports(mock_db, dry_run=False, run_id=RUN_ID, run_at=RUN_AT)

    assert mock_del.called, "FAIL: requests.delete was never called"
    call_url = mock_del.call_args[0][0]
    assert "glist-001" in call_url and "gtask-001" in call_url, \
        f"FAIL: wrong Google delete URL: {call_url}"
    print("  ✓ Google delete called with correct list/task URL")

    remaining_ids = {d["id"] for d in docs}
    assert surplus_doc["id"] not in remaining_ids, "FAIL: surplus doc still in commitments"
    assert keeper_doc["id"] in remaining_ids, "FAIL: keeper doc was removed"
    print("  ✓ Surplus deleted locally, keeper intact")

    assert_backed_up(surplus_doc["id"], "B1 surplus backup")
    assert_not_backed_up(keeper_doc["id"], "B1 keeper (must not be in backup)")
    print("  [B1 PASSED] ✓")


def run_section_b2_google_failure():
    """B2: Google delete returns 500 → row NOT deleted locally, NOT completed;
    backup is written BEFORE the failing Google call (recovery safety net)."""
    print("\n[B2] Google delete FAILURE …")
    fresh_db()

    surplus_doc = cmt(id=str(uuid.uuid4()), user_id="user-Y",
                      title="Send proposal", imported_from_google=True,
                      google_task_id="gtask-002", google_list_id="glist-002",
                      created_at=(now() - timedelta(days=1)).isoformat())
    keeper_doc  = cmt(id=str(uuid.uuid4()), user_id="user-Y",
                      title="Send proposal", imported_from_google=True,
                      created_at=(now() - timedelta(days=6)).isoformat())

    docs = [keeper_doc.copy(), surplus_doc.copy()]
    mock_db = _make_mock_db(docs)
    mock_db.commitment_contacts.aggregate.return_value = iter([{"_id": keeper_doc["id"]}])

    future = (now() + timedelta(hours=1)).isoformat()
    mock_db.google_tokens.find_one.return_value = {
        "user_id": "user-Y", "access_token": "tok-valid", "expires_at": future,
    }

    mock_resp = MagicMock()
    mock_resp.status_code = 500
    mock_resp.text = "Internal Server Error"

    with patch("dedupe_open_commitments.requests.delete", return_value=mock_resp):
        dedupe.pass3_google_imports(mock_db, dry_run=False, run_id=RUN_ID, run_at=RUN_AT)

    remaining_ids = {d["id"] for d in docs}
    assert surplus_doc["id"] in remaining_ids, \
        "FAIL: surplus was locally deleted even though Google delete failed"
    assert keeper_doc["id"] in remaining_ids, "FAIL: keeper was removed"
    print("  ✓ Surplus NOT deleted locally (Google delete failed)")

    surplus_in_docs = next(d for d in docs if d["id"] == surplus_doc["id"])
    assert not surplus_in_docs.get("completed"), "FAIL: surplus was marked completed"
    assert surplus_in_docs.get("status") != "completed", "FAIL: surplus status set to completed"
    print("  ✓ Surplus not marked completed (invariant holds)")

    # Backup was written BEFORE the Google call (our revised per-doc ordering)
    assert_backed_up(surplus_doc["id"], "B2 surplus backup (written before Google call)")
    print("  [B2 PASSED] ✓")


def run_section_b3_crash_between_backup_and_delete():
    """B3: delete_many raises after backup → backup row exists, local row survives."""
    print("\n[B3] Crash between backup and local delete …")
    fresh_db()

    # No google_task_id → plain path: backup_docs then delete_many
    surplus_doc = cmt(id=str(uuid.uuid4()), user_id="user-Z",
                      title="Prepare deck", imported_from_google=True,
                      created_at=(now() - timedelta(days=1)).isoformat())
    keeper_doc  = cmt(id=str(uuid.uuid4()), user_id="user-Z",
                      title="Prepare deck", imported_from_google=True,
                      created_at=(now() - timedelta(days=5)).isoformat())

    docs = [keeper_doc.copy(), surplus_doc.copy()]
    mock_db = _make_mock_db(docs)
    mock_db.commitment_contacts.aggregate.return_value = iter([{"_id": keeper_doc["id"]}])

    # Simulate crash: delete_many raises after backup_docs has already written
    mock_db.commitments.delete_many.side_effect = RuntimeError("simulated crash mid-delete")

    try:
        dedupe.pass3_google_imports(mock_db, dry_run=False, run_id=RUN_ID, run_at=RUN_AT)
    except RuntimeError:
        pass  # crash propagated — expected

    # Backup must exist (written before delete_many was called)
    assert_backed_up(surplus_doc["id"], "B3 surplus backup (exists before crash)")

    # Local row still present (delete_many raised before the removal side-effect ran)
    remaining_ids = {d["id"] for d in docs}
    assert surplus_doc["id"] in remaining_ids, \
        "FAIL: surplus was removed even though delete_many crashed"
    print("  ✓ Local row survives crash (delete_many raised before removing it)")
    print("  [B3 PASSED] ✓")


def run_section_b4_dryrun_no_token_refresh():
    """B4: dry-run must never call _get_access_token (which may write to DB)."""
    print("\n[B4] Dry-run with expired/missing token → zero writes, zero refreshes …")
    fresh_db()

    doc_a = cmt(id=str(uuid.uuid4()), user_id="user-W",
                title="Expired token task", imported_from_google=True,
                google_task_id="gtask-exp", google_list_id="glist-exp",
                created_at=(now() - timedelta(days=1)).isoformat())
    doc_b = cmt(id=str(uuid.uuid4()), user_id="user-W",
                title="Expired token task", imported_from_google=True,
                created_at=(now() - timedelta(days=3)).isoformat())

    docs = [doc_a.copy(), doc_b.copy()]
    mock_db = _make_mock_db(docs)
    mock_db.commitment_contacts.aggregate.return_value = iter([])

    # Expired token with a refresh_token present — would trigger a write in apply mode
    expired_past = (now() - timedelta(hours=2)).isoformat()
    mock_db.google_tokens.find_one.return_value = {
        "user_id": "user-W", "access_token": "tok-expired",
        "expires_at": expired_past, "refresh_token": "refresh-tok",
    }

    backup_before = db.commitments_dedupe_backup.count_documents({})

    with patch("dedupe_open_commitments._get_access_token") as mock_get_tok:
        dedupe.pass3_google_imports(mock_db, dry_run=True, run_id=RUN_ID, run_at=RUN_AT)

    assert not mock_get_tok.called, \
        f"FAIL: _get_access_token was called {mock_get_tok.call_count} time(s) during dry-run"
    print("  ✓ _get_access_token never called in dry-run mode")

    backup_after = db.commitments_dedupe_backup.count_documents({})
    assert backup_after == backup_before, "FAIL: backup docs were written during dry-run"
    print("  ✓ No backup docs written during dry-run")

    assert len(docs) == 2, "FAIL: docs list mutated during dry-run"
    print("  ✓ No commitment docs deleted in dry-run")
    print("  [B4 PASSED] ✓")


# ==========================================================================
# Main
# ==========================================================================

def main():
    print("\n" + "="*60)
    print("  DEDUPE SCRIPT — LOCAL TEST HARNESS")
    print("="*60)

    run_section_a()

    run_section_b1_google_success()
    run_section_b2_google_failure()
    run_section_b3_crash_between_backup_and_delete()
    run_section_b4_dryrun_no_token_refresh()

    # Clean up scratch DB
    client.drop_database(DB_NAME)
    print(f"\n  Scratch database '{DB_NAME}' dropped")

    print("\n" + "="*60)
    print("  ALL TESTS PASSED ✓")
    print("="*60 + "\n")


if __name__ == "__main__":
    main()

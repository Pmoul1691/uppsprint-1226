#!/usr/bin/env python3
"""
One-time deduplication of piled-up OPEN commitment rows.

USAGE
-----
Dry-run (safe, default):
    python backend/scripts/dedupe_open_commitments.py

Apply to production (requires both flags):
    MONGO_URL="<atlas-url>" python backend/scripts/dedupe_open_commitments.py --prod --yes

Scope to one user for spot-checking:
    ... --user <user_id>

SAFETY INVARIANTS
-----------------
- NEVER sets completed:true or status:"completed" on any row.
- NEVER touches rows that are already completed.
- Surplus rows are DELETED (not soft-closed).
- Backup ordering: every doc is written to commitments_dedupe_backup BEFORE
  any Google API call and BEFORE any local delete fires. If the process
  crashes between backup and delete the doc survives in the backup collection
  and the local row is still intact.
- For Google-import duplicates: local delete happens ONLY after Google-side
  delete verifiably succeeds (200/204) or the task is already gone (404).
  If the Google call fails or the user has no valid token the row is SKIPPED
  and reported — no local delete, no soft-archive.
- Dry-run is strictly non-mutating: no token refreshes, no Google API calls,
  no DB writes of any kind.

THREE PASSES
------------
1. Recurring duplicates   — key: (user_id, title, recurrence ∈ daily/weekly/monthly)
2. Operating-plan seeds   — key: (user_id, operating_plan_id, scheduled_date)
                            where source="operating_plan"
3. Google-import dupes    — key: (user_id, title.strip().lower())
                            where imported_from_google=True
                            Per-doc: backup → Google delete → local delete.

KEEPER SELECTION (per group, highest score wins; oldest created_at breaks ties)
---------
  +4  has commitment_contacts entries
  +3  has a google_task_id
  +2  has user-edited description (non-stock / non-empty)
  +1  has worked signals (started_at set OR duration_minutes > 0)
  tie → oldest created_at
"""
from __future__ import annotations

import argparse
import os
import sys
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import pymongo
import requests

# ---------------------------------------------------------------------------
# Connection
# ---------------------------------------------------------------------------
STOCK_DESCRIPTIONS = {
    "your daily core action from my plan.",  # seeder stock, lowercased
}


def _open_filter() -> dict:
    """Mongo filter selecting OPEN (not completed) rows."""
    return {
        "completed": {"$ne": True},
        "status": {"$ne": "completed"},
    }


def get_db(mongo_url: str, db_name: str):
    client = pymongo.MongoClient(mongo_url, serverSelectionTimeoutMS=8_000)
    # Ping to fail fast on bad URL
    client.admin.command("ping")
    return client[db_name]


# ---------------------------------------------------------------------------
# Google token helpers (sync) — NEVER called in dry-run mode
# ---------------------------------------------------------------------------

def _get_access_token(db, user_id: str) -> Optional[str]:
    """
    Retrieve a valid Google access token for user_id.
    Checks db.google_tokens first, then db.users (main OAuth store).
    Refreshes if needed using GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.
    Returns None if no token available or refresh fails.

    MUST NOT be called in dry-run mode — a refresh writes to the database.
    """
    client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
    client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "")

    def _refresh(refresh_token: str, store_update_fn) -> Optional[str]:
        if not (client_id and client_secret and refresh_token):
            return None
        try:
            resp = requests.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
                timeout=10,
            )
            if resp.status_code == 200:
                access = resp.json().get("access_token")
                if access:
                    store_update_fn(access)
                return access
        except Exception:
            pass
        return None

    # --- google_tokens collection ---
    tok = db.google_tokens.find_one({"user_id": user_id}, {"_id": 0})
    if tok:
        access = tok.get("access_token")
        expires_raw = tok.get("expires_at") or tok.get("token_expiry")
        expired = True
        if expires_raw:
            try:
                if isinstance(expires_raw, str):
                    exp_dt = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
                elif isinstance(expires_raw, datetime):
                    exp_dt = expires_raw if expires_raw.tzinfo else expires_raw.replace(tzinfo=timezone.utc)
                else:
                    exp_dt = None
                expired = exp_dt is None or exp_dt <= datetime.now(timezone.utc)
            except Exception:
                expired = True
        if access and not expired:
            return access
        # Try refresh
        refresh = tok.get("refresh_token")
        if refresh:
            def _store1(new_access):
                db.google_tokens.update_one(
                    {"user_id": user_id},
                    {"$set": {"access_token": new_access}},
                )
            return _refresh(refresh, _store1)

    # --- db.users (main OAuth login) ---
    user = db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "google_access_token": 1, "google_refresh_token": 1, "google_token_expires_at": 1},
    )
    if not user:
        return None
    access = user.get("google_access_token")
    refresh = user.get("google_refresh_token")
    expires_raw = user.get("google_token_expires_at")
    expired = True
    if expires_raw:
        try:
            if isinstance(expires_raw, str):
                exp_dt = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
            elif isinstance(expires_raw, datetime):
                exp_dt = expires_raw if expires_raw.tzinfo else expires_raw.replace(tzinfo=timezone.utc)
            else:
                exp_dt = None
            expired = exp_dt is None or exp_dt <= datetime.now(timezone.utc)
        except Exception:
            expired = True
    if access and not expired:
        return access
    if refresh:
        def _store2(new_access):
            db.users.update_one(
                {"user_id": user_id},
                {"$set": {"google_access_token": new_access}},
            )
        return _refresh(refresh, _store2)
    return None


def _google_delete_task(access_token: str, list_id: str, task_id: str) -> Tuple[bool, str]:
    """
    DELETE the Google Task. Returns (success, reason).
    success=True if the task is gone (200/204/404).
    """
    url = f"https://tasks.googleapis.com/tasks/v1/lists/{list_id}/tasks/{task_id}"
    try:
        resp = requests.delete(
            url,
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=15,
        )
        if resp.status_code in (200, 204):
            return True, f"HTTP {resp.status_code}"
        if resp.status_code == 404:
            return True, "already gone (404)"
        return False, f"HTTP {resp.status_code}: {resp.text[:120]}"
    except Exception as e:
        return False, f"request error: {e}"


# ---------------------------------------------------------------------------
# Keeper scoring
# ---------------------------------------------------------------------------

def _keeper_score(doc: dict, has_contacts: bool) -> Tuple[int, datetime]:
    """
    Higher score = better keeper.  created_at returned as secondary sort key
    (ascending = older = preferred on tie).
    """
    score = 0
    if has_contacts:
        score += 4
    if doc.get("google_task_id"):
        score += 3
    desc = (doc.get("description") or "").strip()
    if desc and desc.lower() not in STOCK_DESCRIPTIONS:
        score += 2
    if doc.get("started_at") or (doc.get("duration_minutes") or 0) > 0:
        score += 1

    raw = doc.get("created_at")
    if isinstance(raw, str):
        try:
            created = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except Exception:
            created = datetime.min.replace(tzinfo=timezone.utc)
    elif isinstance(raw, datetime):
        created = raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    else:
        created = datetime.min.replace(tzinfo=timezone.utc)

    return (score, created)


def pick_keeper(group: List[dict], db) -> Tuple[dict, List[dict]]:
    """
    Return (keeper_doc, [surplus_docs]) from a group of open duplicates.
    """
    commitment_ids = [d["id"] for d in group if d.get("id")]
    # Which ids have commitment_contacts entries?
    ids_with_contacts: set = set()
    if commitment_ids:
        pipeline = [
            {"$match": {"commitment_id": {"$in": commitment_ids}}},
            {"$group": {"_id": "$commitment_id"}},
        ]
        for r in db.commitment_contacts.aggregate(pipeline):
            ids_with_contacts.add(r["_id"])

    def sort_key(doc):
        score, created = _keeper_score(doc, doc.get("id") in ids_with_contacts)
        # Higher score first, then older created_at first (so negate score for sort)
        return (-score, created)

    sorted_group = sorted(group, key=sort_key)
    keeper = sorted_group[0]
    surplus = sorted_group[1:]
    return keeper, surplus


# ---------------------------------------------------------------------------
# Backup
# ---------------------------------------------------------------------------

def backup_docs(db, run_id: str, run_at: datetime, docs: List[dict], pass_name: str):
    """Write docs to the backup collection. Always called BEFORE any delete."""
    if not docs:
        return
    records = [
        {**doc, "dedupe_run_id": run_id, "dedupe_run_at": run_at.isoformat(), "dedupe_pass": pass_name}
        for doc in docs
    ]
    db.commitments_dedupe_backup.insert_many(records, ordered=False)


# ---------------------------------------------------------------------------
# Pass 1 — Recurring duplicates
# ---------------------------------------------------------------------------

def pass1_recurring(db, dry_run: bool, run_id: str, run_at: datetime, user_filter: Optional[str] = None):
    print("\n=== PASS 1: Recurring duplicates (user_id + title + recurrence) ===")
    base = {
        **_open_filter(),
        "recurrence": {"$in": ["daily", "weekly", "monthly"]},
    }
    if user_filter:
        base["user_id"] = user_filter

    pipeline = [
        {"$match": base},
        {"$group": {
            "_id": {"user_id": "$user_id", "title": "$title", "recurrence": "$recurrence"},
            "count": {"$sum": 1},
            "ids": {"$push": "$id"},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]
    groups = list(db.commitments.aggregate(pipeline))
    total_surplus = sum(g["count"] - 1 for g in groups)
    users_affected = len({g["_id"]["user_id"] for g in groups})
    print(f"  Found {len(groups)} groups across {users_affected} user(s), {total_surplus} surplus rows")

    deleted_count = 0
    for g in groups:
        uid = g["_id"]["user_id"]
        title = g["_id"]["title"]
        recurrence = g["_id"]["recurrence"]
        docs = list(db.commitments.find(
            {"user_id": uid, "title": title, "recurrence": recurrence, **_open_filter()},
            {"_id": 0},
        ))
        if len(docs) < 2:
            continue
        keeper, surplus = pick_keeper(docs, db)
        surplus_ids = [d["id"] for d in surplus if d.get("id")]
        print(f"    user:{uid[:8]}… title:{title!r:40s} recurrence:{recurrence:8s} "
              f"keep:{keeper.get('id','?')[:8]}… delete:{len(surplus_ids)}")
        if not dry_run and surplus_ids:
            # Backup BEFORE delete — if the process crashes after backup the
            # local rows are still intact and the backup is the only footprint.
            backup_docs(db, run_id, run_at, surplus, "recurring")
            res = db.commitments.delete_many(
                {"id": {"$in": surplus_ids}, "completed": {"$ne": True}, "status": {"$ne": "completed"}}
            )
            deleted_count += res.deleted_count

    if dry_run:
        print(f"  [DRY-RUN] Would delete {total_surplus} rows")
    else:
        print(f"  Deleted {deleted_count} rows, backed up to commitments_dedupe_backup")
    return total_surplus if dry_run else deleted_count


# ---------------------------------------------------------------------------
# Pass 2 — Operating-plan seed duplicates
# ---------------------------------------------------------------------------

def pass2_seeds(db, dry_run: bool, run_id: str, run_at: datetime, user_filter: Optional[str] = None):
    print("\n=== PASS 2: Operating-plan seed duplicates (user_id + operating_plan_id + scheduled_date) ===")
    base = {
        **_open_filter(),
        "source": "operating_plan",
        "operating_plan_id": {"$exists": True},
    }
    if user_filter:
        base["user_id"] = user_filter

    pipeline = [
        {"$match": base},
        {"$group": {
            "_id": {
                "user_id": "$user_id",
                "operating_plan_id": "$operating_plan_id",
                "scheduled_date": "$scheduled_date",
            },
            "count": {"$sum": 1},
            "ids": {"$push": "$id"},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]
    groups = list(db.commitments.aggregate(pipeline))
    total_surplus = sum(g["count"] - 1 for g in groups)
    users_affected = len({g["_id"]["user_id"] for g in groups})
    print(f"  Found {len(groups)} groups across {users_affected} user(s), {total_surplus} surplus rows")

    deleted_count = 0
    for g in groups:
        uid = g["_id"]["user_id"]
        plan_id = g["_id"]["operating_plan_id"]
        sdate = g["_id"]["scheduled_date"]
        docs = list(db.commitments.find(
            {"user_id": uid, "operating_plan_id": plan_id, "scheduled_date": sdate,
             "source": "operating_plan", **_open_filter()},
            {"_id": 0},
        ))
        if len(docs) < 2:
            continue
        keeper, surplus = pick_keeper(docs, db)
        surplus_ids = [d["id"] for d in surplus if d.get("id")]
        print(f"    user:{uid[:8]}… plan:{(plan_id or '')[:8]}… date:{sdate} "
              f"keep:{keeper.get('id','?')[:8]}… delete:{len(surplus_ids)}")
        if not dry_run and surplus_ids:
            # Backup BEFORE delete.
            backup_docs(db, run_id, run_at, surplus, "seeds")
            res = db.commitments.delete_many(
                {"id": {"$in": surplus_ids}, "completed": {"$ne": True}, "status": {"$ne": "completed"}}
            )
            deleted_count += res.deleted_count

    if dry_run:
        print(f"  [DRY-RUN] Would delete {total_surplus} rows")
    else:
        print(f"  Deleted {deleted_count} rows, backed up to commitments_dedupe_backup")
    return total_surplus if dry_run else deleted_count


# ---------------------------------------------------------------------------
# Pass 3 — Google-import duplicates
# ---------------------------------------------------------------------------

def pass3_google_imports(db, dry_run: bool, run_id: str, run_at: datetime, user_filter: Optional[str] = None):
    print("\n=== PASS 3: Google-import duplicates (user_id + title.lower()) ===")
    base = {
        **_open_filter(),
        "imported_from_google": True,
    }
    if user_filter:
        base["user_id"] = user_filter

    # Aggregate by (user_id, lowercased title)
    pipeline = [
        {"$match": base},
        {"$addFields": {"title_lower": {"$toLower": {"$trim": {"input": "$title"}}}}},
        {"$group": {
            "_id": {"user_id": "$user_id", "title_lower": "$title_lower"},
            "count": {"$sum": 1},
            "ids": {"$push": "$id"},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]
    groups = list(db.commitments.aggregate(pipeline))
    total_groups = len(groups)
    total_surplus = sum(g["count"] - 1 for g in groups)
    users_affected = len({g["_id"]["user_id"] for g in groups})
    print(f"  Found {total_groups} groups across {users_affected} user(s), {total_surplus} surplus rows")

    skipped_rows: List[dict] = []
    deleted_count = 0

    # Access token cache — populated only in apply mode; never in dry-run.
    token_cache: Dict[str, Optional[str]] = {}

    for g in groups:
        uid = g["_id"]["user_id"]
        title_lower = g["_id"]["title_lower"]
        docs = list(db.commitments.find(
            {"user_id": uid, "imported_from_google": True, **_open_filter(),
             "title": {"$regex": f"^{_re_escape(title_lower)}$", "$options": "i"}},
            {"_id": 0},
        ))
        if len(docs) < 2:
            continue

        keeper, surplus = pick_keeper(docs, db)

        confirmed_delete: List[dict] = []
        for doc in surplus:
            task_id = doc.get("google_task_id")
            list_id = doc.get("google_list_id")
            doc_id = doc.get("id")

            # ── DRY-RUN: zero DB writes, zero token access, zero Google calls ──
            if dry_run:
                if task_id and not list_id:
                    # Known static blocker — can report without any write.
                    skipped_rows.append({**doc, "skip_reason": "no google_list_id, cannot call Google API"})
                else:
                    # Optimistically count as would-delete (token/Google not checked).
                    confirmed_delete.append(doc)
                continue

            # ── APPLY MODE ───────────────────────────────────────────────────
            if not task_id:
                # No Google link — safe to delete locally.
                # Backup BEFORE local delete.
                backup_docs(db, run_id, run_at, [doc], "google_imports")
                res = db.commitments.delete_many(
                    {"id": doc_id, "completed": {"$ne": True}, "status": {"$ne": "completed"}}
                )
                deleted_count += res.deleted_count
                confirmed_delete.append(doc)
                continue

            if not list_id:
                skipped_rows.append({**doc, "skip_reason": "no google_list_id, cannot call Google API"})
                continue

            # Has google_task_id + google_list_id.
            # Order: backup → Google delete → local delete.
            # Token fetch only happens here (apply mode, not dry-run).
            backup_docs(db, run_id, run_at, [doc], "google_imports")

            if uid not in token_cache:
                token_cache[uid] = _get_access_token(db, uid)
            token = token_cache[uid]

            if not token:
                # Backed up (recovery safety), but skip local delete.
                skipped_rows.append({**doc, "skip_reason": "no valid Google token for user"})
                continue

            ok, reason = _google_delete_task(token, list_id, task_id)
            if ok:
                # Google task confirmed gone — now delete locally.
                res = db.commitments.delete_many(
                    {"id": doc_id, "completed": {"$ne": True}, "status": {"$ne": "completed"}}
                )
                deleted_count += res.deleted_count
                confirmed_delete.append(doc)
                print(f"      Google delete OK ({reason}): task:{task_id[:12]}…")
            else:
                # Backed up (recovery safety), but skip local delete.
                skipped_rows.append({**doc, "skip_reason": f"Google delete failed: {reason}"})

        surplus_ids = [d["id"] for d in confirmed_delete if d.get("id")]
        print(f"    user:{uid[:8]}… title:{title_lower!r:40s} "
              f"keep:{keeper.get('id','?')[:8]}… delete:{len(surplus_ids)} skip:{len(surplus) - len(confirmed_delete)}")

    if skipped_rows:
        print(f"\n  SKIPPED {len(skipped_rows)} rows (Google delete not confirmed):")
        for s in skipped_rows:
            print(f"    id:{s.get('id','?')[:8]}… user:{s.get('user_id','?')[:8]}… "
                  f"title:{s.get('title','?')!r:30s} reason:{s['skip_reason']}")

    if dry_run:
        deleteable = total_surplus - len(skipped_rows)
        print(f"  [DRY-RUN] Would delete ~{deleteable} rows, skip {len(skipped_rows)}")
    else:
        print(f"  Deleted {deleted_count} rows, backed up to commitments_dedupe_backup")
    return total_surplus if dry_run else deleted_count


def _re_escape(s: str) -> str:
    """Minimal regex escape for use in Mongo $regex."""
    special = r"\.^$*+?{}[]|()"
    return "".join(f"\\{c}" if c in special else c for c in s)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="Deduplicate open commitment rows in Upsprint production DB."
    )
    parser.add_argument(
        "--prod", action="store_true",
        help="Acknowledge this targets the production database (MONGO_URL).",
    )
    parser.add_argument(
        "--yes", action="store_true",
        help="Apply deletes. Without this flag the script runs in dry-run mode.",
    )
    parser.add_argument("--user", default=None, help="Scope to a single user_id.")
    parser.add_argument(
        "--db-name", default=None,
        help="Database name override (default: DB_NAME env var or 'ultradia').",
    )
    args = parser.parse_args()

    mongo_url = os.environ.get("MONGO_URL", "")
    db_name = args.db_name or os.environ.get("DB_NAME", "ultradia")
    dry_run = not args.yes

    # Safety gate ----------------------------------------------------------
    is_prod_url = mongo_url and "localhost" not in mongo_url and "127.0.0.1" not in mongo_url
    if not dry_run:
        if not args.prod:
            print("ERROR: Pass --prod to confirm you intend to write to the production database.")
            sys.exit(1)
        if is_prod_url and not args.prod:
            print("ERROR: MONGO_URL points to a remote host. Add --prod to proceed.")
            sys.exit(1)

    if not mongo_url:
        print("ERROR: MONGO_URL is not set.")
        sys.exit(1)

    # Connect --------------------------------------------------------------
    try:
        db = get_db(mongo_url, db_name)
    except Exception as e:
        print(f"ERROR: Could not connect to MongoDB: {e}")
        sys.exit(1)

    run_id = str(uuid.uuid4())
    run_at = datetime.now(timezone.utc)
    mode = "DRY-RUN" if dry_run else "APPLY"
    target = "local" if ("localhost" in mongo_url or "127.0.0.1" in mongo_url) else "PRODUCTION"

    print(f"\n{'='*60}")
    print(f"  Commitment deduplication script")
    print(f"  Mode    : {mode}")
    print(f"  Target  : {target} ({db_name})")
    print(f"  Run ID  : {run_id}")
    print(f"  Run at  : {run_at.isoformat()}")
    if args.user:
        print(f"  User    : {args.user}")
    print(f"{'='*60}")

    total_open = db.commitments.count_documents(_open_filter())
    total_all = db.commitments.count_documents({})
    print(f"\nCommitments total: {total_all}, open: {total_open}")

    p1 = pass1_recurring(db, dry_run, run_id, run_at, args.user)
    p2 = pass2_seeds(db, dry_run, run_id, run_at, args.user)
    p3 = pass3_google_imports(db, dry_run, run_id, run_at, args.user)

    print(f"\n{'='*60}")
    print(f"  SUMMARY ({mode})")
    print(f"  Pass 1 recurring   : {p1}")
    print(f"  Pass 2 seeds       : {p2}")
    print(f"  Pass 3 google      : {p3}")
    print(f"  Total              : {p1 + p2 + p3}")
    if dry_run:
        print(f"\n  Re-run with --prod --yes to apply.")
    else:
        print(f"\n  Backup collection  : commitments_dedupe_backup (run_id={run_id})")
    print(f"{'='*60}\n")


if __name__ == "__main__":
    main()

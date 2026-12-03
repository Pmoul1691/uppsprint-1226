"""Two-way sync between Upsprint commitments and Google Tasks (opt-in, best-effort).

Uses each user's EXISTING Google write token (the user-doc fields
``google_access_token`` / ``google_refresh_token``, the same store the read-only
import path already uses) via async ``httpx``, NOT the blocking
``googleapiclient``, which would stall the event loop on the commitment write
hot-path. Linking is strictly by Google task id (never by title; title-matching
caused the historical duplicate-task bug). Every Google call is wrapped and
best-effort: sync must never break the core commitment flow.

Echo / conflict model
---------------------
Each synced commitment carries:
  - ``google_task_id`` / ``google_list_id``, the link (id only)
  - ``google_task_updated``, Google's RFC3339 ``updated`` last seen/written
  - ``google_local_synced_updated``, the commitment ``updated_at`` value at the
    moment we last pushed/pulled it (detects local edits since last sync)
  - ``google_synced_at``, ISO time of last successful sync touch
  - ``google_missing_since``, set when a linked Google task first goes missing;
    a second confirmed-missing reconcile is required before a local hard-delete
    (deletion grace, so a transient Google error never mass-deletes)

On reconcile, for a linked pair we compute ``local_changed`` and
``google_changed``. One side changed → apply it. Both changed → last-writer-wins
(commitment ``updated_at`` vs Google ``updated``). After any push/pull all sync
metadata is rewritten so the next reconcile sees no spurious change (no echo).
"""
from __future__ import annotations

import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

import httpx
from fastapi import HTTPException

from db import db

logger = logging.getLogger(__name__)

TASKS_BASE = "https://tasks.googleapis.com/tasks/v1"
DEFAULT_LIST_ID = "@default"
SYNC_MARKER = "UpSprint.io commitment:"  # emitted in Google task notes for relink
LEGACY_SYNC_MARKERS = ("Upsprint commitment:", "Ultradia commitment:")
SYNC_MARKERS = (SYNC_MARKER, *LEGACY_SYNC_MARKERS)
LOCK_TTL_SEC = 90
CREATE_RESERVE_TTL_SEC = 60  # per-commitment create-push reservation expiry
PUSH_TIMEOUT_SEC = 8
RECONCILE_TIMEOUT_SEC = 20
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")


# --------------------------------------------------------------------------- #
# small helpers
# --------------------------------------------------------------------------- #
def _headers(access: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {access}", "Content-Type": "application/json"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_iso(value: Any) -> Optional[str]:
    """Normalize a stored ``updated_at`` (str or datetime) to an ISO string."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def _parse_dt(value: Any) -> Optional[datetime]:
    """Parse an ISO/RFC3339 timestamp (handles Google's trailing 'Z')."""
    s = _to_iso(value)
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _newer(a: Any, b: Any) -> bool:
    """True if timestamp ``a`` is strictly newer than ``b`` (missing → oldest)."""
    da, dbt = _parse_dt(a), _parse_dt(b)
    if da is None:
        return False
    if dbt is None:
        return True
    return da > dbt


def sync_enabled(user: Optional[dict]) -> bool:
    """True when the user opted in AND we have a usable Google access token."""
    return bool(user and user.get("google_tasks_sync_enabled") and user.get("google_access_token"))


def _list_id(user: dict) -> str:
    return user.get("google_tasks_sync_list_id") or DEFAULT_LIST_ID


VALID_DIRECTIONS = ("bidirectional", "push", "pull")


def _direction(user: dict) -> str:
    """Power-user sync direction: 'bidirectional' (default), 'push' (Upsprint →
    Google only) or 'pull' (Google → Upsprint only)."""
    d = user.get("google_tasks_sync_direction")
    return d if d in VALID_DIRECTIONS else "bidirectional"


def _should_skip(commitment: dict) -> bool:
    """Never sync virtual sprint commitments or rows without a real id/title."""
    if commitment.get("google_sync_excluded") is True:
        return True
    cid = commitment.get("id") or ""
    if cid.startswith("sync_"):
        return True
    if not commitment.get("title"):
        return True
    return False


# --------------------------------------------------------------------------- #
# auth/scope failure detection (user must reconnect)
# --------------------------------------------------------------------------- #
class TasksAuthError(Exception):
    """Google rejected the user's token for a reason a refresh can't fix, the
    token was revoked or it predates the Tasks scope (so it never had permission
    to touch Tasks). Callers surface this so the client can offer a one-tap
    reconnect instead of failing silently. Distinct from transient errors."""


# 403s caused by quota are transient (retry later), not an auth problem.
_QUOTA_MARKERS = ("ratelimitexceeded", "userratelimitexceeded", "quotaexceeded", "dailylimitexceeded")
# 403s caused by project/API configuration (e.g. the Tasks API not enabled for the
# project) are NOT something the user can fix by reconnecting, so don't prompt for
# those either, reconnecting would loop them through consent to no effect.
_CONFIG_MARKERS = ("accessnotconfigured", "has not been used in project", "api has not been used")


def _is_auth_error(resp: "httpx.Response") -> bool:
    """True when a 401/403 means the user must reconnect (revoked token or missing
    Tasks scope). ``_req`` has already attempted a token refresh before this, so a
    401/403 reaching here is persistent. Quota 403s (transient) and project/API
    config 403s (not user-fixable) are excluded so we never prompt a needless
    reconnect; any other persistent 403 is treated as a scope/permission failure."""
    if resp.status_code == 401:
        return True
    if resp.status_code == 403:
        body = (resp.text or "").lower()
        if any(m in body for m in _QUOTA_MARKERS) or any(m in body for m in _CONFIG_MARKERS):
            return False
        return True
    return False


# --------------------------------------------------------------------------- #
# token handling (user-doc store, refresh on 401/403)
# --------------------------------------------------------------------------- #
async def _refresh_user_token(user_id: str, refresh_token: Optional[str]) -> Optional[str]:
    """Refresh the user-doc Google access token; returns a new token or None."""
    if not refresh_token:
        return None
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": GOOGLE_CLIENT_ID,
                    "client_secret": GOOGLE_CLIENT_SECRET,
                    "refresh_token": refresh_token,
                    "grant_type": "refresh_token",
                },
            )
        if resp.status_code != 200:
            logger.info(f"google tasks token refresh failed {resp.status_code}: {resp.text[:160]}")
            return None
        data = resp.json()
        access = data.get("access_token")
        if not access:
            return None
        expires_at = (datetime.now(timezone.utc) + timedelta(seconds=int(data.get("expires_in", 3600)))).isoformat()
        await db.users.update_one(
            {"user_id": user_id},
            {"$set": {"google_access_token": access, "google_token_expires_at": expires_at}},
        )
        return access
    except Exception as e:
        logger.info(f"google tasks token refresh error: {e}")
        return None


def _retry_after_seconds(resp: "httpx.Response", default: float = 2.0, cap: float = 30.0) -> float:
    ra = resp.headers.get("Retry-After")
    if ra:
        try:
            return max(0.0, min(float(ra), cap))
        except Exception:
            pass
    return default


async def _req(client, method: str, url: str, user: dict, access: str,
               json: Optional[dict] = None, params: Optional[dict] = None):
    """One Google Tasks HTTP call with bounded resilience: a single
    refresh-and-retry on 401/403 and a single backoff-and-retry on 429. Returns
    ``(response, access)`` so the caller reuses a refreshed token for the batch."""
    resp = await client.request(method, url, headers=_headers(access), json=json, params=params)
    if resp.status_code in (401, 403):
        new_access = await _refresh_user_token(user["user_id"], user.get("google_refresh_token"))
        if new_access and new_access != access:
            access = new_access
            resp = await client.request(method, url, headers=_headers(access), json=json, params=params)
    if resp.status_code == 429:
        await asyncio.sleep(_retry_after_seconds(resp))
        resp = await client.request(method, url, headers=_headers(access), json=json, params=params)
    return resp, access


# --------------------------------------------------------------------------- #
# per-user sync lock (numeric epoch field on the user doc, TTL via expiry)
# --------------------------------------------------------------------------- #
async def _claim_lock(user_id: str) -> Optional[str]:
    """Claim the per-user reconcile lock. Returns a unique owner token on success
    (used for a conditional release so we never clear a *different* worker's lock
    after our own TTL lapsed), or None if another reconcile holds it."""
    now = time.time()
    token = uuid.uuid4().hex
    res = await db.users.update_one(
        {"user_id": user_id, "$or": [
            {"google_tasks_sync_lock_until": {"$exists": False}},
            {"google_tasks_sync_lock_until": None},
            {"google_tasks_sync_lock_until": {"$lt": now}},
        ]},
        {"$set": {
            "google_tasks_sync_lock_until": now + LOCK_TTL_SEC,
            "google_tasks_sync_lock_owner": token,
        }},
    )
    return token if res.modified_count == 1 else None


async def _release_lock(user_id: str, token: str) -> None:
    """Release the lock ONLY if we still own it (owner token matches). If our TTL
    expired and another worker re-claimed, this no-ops instead of freeing theirs."""
    await db.users.update_one(
        {"user_id": user_id, "google_tasks_sync_lock_owner": token},
        {"$unset": {"google_tasks_sync_lock_until": "", "google_tasks_sync_lock_owner": ""}},
    )


async def _reserve_create(commitment_id: str, user_id: str) -> bool:
    """Atomically claim the right to CREATE a Google task for this commitment.

    Both the inline create-push and the reconcile backfill funnel through here, so
    this single atomic update is the mutual-exclusion point that prevents two
    duplicate POSTs for the same commitment. Succeeds only when the commitment is
    still unlinked AND no live reservation exists (TTL'd so a crashed push frees
    it). Returns True for the single winner."""
    now = time.time()
    res = await db.commitments.update_one(
        {
            "id": commitment_id,
            "user_id": user_id,
            "$and": [
                {"$or": [
                    {"google_task_id": {"$exists": False}},
                    {"google_task_id": None},
                    {"google_task_id": ""},
                ]},
                {"$or": [
                    {"google_push_inflight": {"$exists": False}},
                    {"google_push_inflight": None},
                    {"google_push_inflight": {"$lt": now}},
                ]},
            ],
        },
        {"$set": {"google_push_inflight": now + CREATE_RESERVE_TTL_SEC}},
    )
    return res.modified_count == 1


async def _clear_create_reservation(commitment_id: str, user_id: str) -> None:
    await db.commitments.update_one(
        {"id": commitment_id, "user_id": user_id},
        {"$unset": {"google_push_inflight": ""}},
    )


# --------------------------------------------------------------------------- #
# field mapping (commitment <-> Google task)
# --------------------------------------------------------------------------- #
def _due_rfc3339(commitment: dict) -> Optional[str]:
    """Google Tasks ``due`` is a DATE (time ignored). Derive it from the real
    date fields (deadline / scheduled_date), NEVER from the categorical ``due``
    field ("Today", "This Week", ...), which is not a date."""
    raw = commitment.get("deadline") or commitment.get("scheduled_date")
    if not raw:
        return None
    date_part = str(raw)[:10]
    if len(date_part) != 10 or date_part.count("-") != 2:
        return None
    return f"{date_part}T00:00:00.000Z"


def _marker_line(commitment_id: str) -> str:
    return f"{SYNC_MARKER} {commitment_id}"


def _strip_marker(notes: Optional[str]) -> str:
    """Remove our bookkeeping marker line from Google notes for display."""
    if not notes:
        return ""
    kept = [
        ln for ln in notes.splitlines()
        if not ln.strip().startswith(SYNC_MARKERS)
    ]
    return "\n".join(kept).strip()


def _marker_commitment_id(notes: Optional[str]) -> Optional[str]:
    if not notes:
        return None
    for ln in notes.splitlines():
        s = ln.strip()
        for marker in SYNC_MARKERS:
            if s.startswith(marker):
                return s[len(marker):].strip() or None
    return None


def _task_body(commitment: dict) -> Dict[str, Any]:
    """Build a Google Tasks resource body from a commitment."""
    body: Dict[str, Any] = {"title": (commitment.get("title") or "(untitled)")[:1024]}
    notes_parts: List[str] = []
    if commitment.get("description"):
        notes_parts.append(str(commitment["description"]))
    notes_parts.append(_marker_line(commitment.get("id", "")))
    body["notes"] = "\n\n".join(notes_parts)
    due = _due_rfc3339(commitment)
    if due:
        body["due"] = due
    body["status"] = "completed" if commitment.get("completed") else "needsAction"
    return body


def _commitment_updates_from_task(task: dict) -> Dict[str, Any]:
    """Fields to apply to a local commitment from a Google task (pull side)."""
    updates: Dict[str, Any] = {}
    from services.commitment_priority import google_task_priority
    priority = google_task_priority(task)
    if priority is not None:
        updates["priority"] = priority
    title = task.get("title")
    if title is not None and title.strip():
        updates["title"] = title.strip()[:1024]
    updates["description"] = _strip_marker(task.get("notes"))
    g_due = task.get("due")
    if g_due:
        updates["scheduled_date"] = str(g_due)[:10]
    completed = task.get("status") == "completed"
    updates["completed"] = completed
    updates["status"] = "completed" if completed else "pending"
    if completed:
        updates["completed_at"] = task.get("completed") or _now_iso()
    return updates


def _new_commitment_from_task(user_id: str, list_id: str, task: dict) -> Dict[str, Any]:
    """A brand-new local commitment created from an unlinked Google task."""
    from services.commitment_priority import google_task_priority
    now = _now_iso()
    completed = task.get("status") == "completed"
    g_due = task.get("due")
    doc: Dict[str, Any] = {
        "id": "commit_" + uuid.uuid5(
            uuid.NAMESPACE_URL,
            f"upsprint:google-task:{user_id}:{list_id}:{task.get('id') or ''}",
        ).hex[:24],
        "user_id": user_id,
        # No-untitled-sprints guardrail: an unnamed Google task imports with an
        # honest, dated placeholder (never a bare "(untitled)"), so the UI can
        # nudge the user to name it before it can run in a sprint.
        "title": (task.get("title") or "").strip()[:1024]
        or f"Untitled Google task · added {datetime.now(timezone.utc).strftime('%b %-d')}",
        "description": _strip_marker(task.get("notes")),
        "priority": google_task_priority(task, "Med"),
        "category": "admin",
        "due": "This Week",
        "completed": completed,
        "status": "completed" if completed else "pending",
        "cognitive_load": "moderate",
        "sprint_slot": 4,
        "estimated_minutes": 45,
        "scheduled_date": (str(g_due)[:10] if g_due else None),
        "recurrence": "none",
        "imported_from_google": True,
        "google_task_id": task.get("id"),
        "google_list_id": list_id,
        "google_task_updated": task.get("updated"),
        "google_local_synced_updated": now,
        "google_synced_at": now,
        "created_at": now,
        "updated_at": now,
    }
    if completed:
        doc["completed_at"] = task.get("completed") or now
    return doc


# --------------------------------------------------------------------------- #
# metadata writers
# --------------------------------------------------------------------------- #
async def _save_link(commitment: dict, list_id: str, g_task: dict) -> None:
    """Record a fresh link + sync metadata after creating/relinking a Google task."""
    await db.commitments.update_one(
        {"id": commitment["id"], "user_id": commitment["user_id"]},
        {
            "$set": {
                "google_task_id": g_task.get("id"),
                "google_list_id": list_id,
                "google_task_updated": g_task.get("updated"),
                "google_local_synced_updated": _to_iso(commitment.get("updated_at")) or _now_iso(),
                "google_synced_at": _now_iso(),
            },
            "$unset": {"google_missing_since": "", "google_push_inflight": ""},
        },
    )


async def _save_sync_meta(commitment: dict, g_task: dict) -> None:
    """Record sync metadata after patching an already-linked Google task."""
    await db.commitments.update_one(
        {"id": commitment["id"], "user_id": commitment["user_id"]},
        {
            "$set": {
                "google_task_updated": g_task.get("updated"),
                "google_local_synced_updated": _to_iso(commitment.get("updated_at")) or _now_iso(),
                "google_synced_at": _now_iso(),
            },
            "$unset": {"google_missing_since": ""},
        },
    )


# --------------------------------------------------------------------------- #
# PUSH (Upsprint -> Google), best-effort, never raises
# --------------------------------------------------------------------------- #
async def push_commitment(user: dict, commitment: dict, op: str) -> None:
    """Mirror a single commitment change to Google. ``op`` in {create, update,
    delete}. Never raises, failures are logged and swallowed."""
    from services.freemium import has_pro_access
    if not await has_pro_access(user, db):
        return
    if not sync_enabled(user) or _should_skip(commitment):
        return
    if _direction(user) == "pull":
        return  # pull-only users never mirror local changes to Google
    list_id = commitment.get("google_list_id") or _list_id(user)
    access = user.get("google_access_token")
    gid = commitment.get("google_task_id")
    reserved = False
    try:
        async with httpx.AsyncClient(timeout=PUSH_TIMEOUT_SEC) as client:
            if op == "delete":
                if gid:
                    await _req(client, "DELETE", f"{TASKS_BASE}/lists/{list_id}/tasks/{gid}", user, access)
                return

            body = _task_body(commitment)
            if gid:
                resp, access = await _req(
                    client, "PATCH", f"{TASKS_BASE}/lists/{list_id}/tasks/{gid}", user, access, json=body
                )
                if resp.status_code in (404, 410):
                    # Re-create: the linked task was deleted out-of-band in Google.
                    resp, access = await _req(
                        client, "POST", f"{TASKS_BASE}/lists/{list_id}/tasks", user, access, json=body
                    )
                    if resp.status_code < 400:
                        await _save_link(commitment, list_id, resp.json())
                    else:
                        logger.info(f"tasks push recreate failed {resp.status_code}: {resp.text[:160]}")
                elif resp.status_code < 400:
                    await _save_sync_meta(commitment, resp.json())
                else:
                    logger.info(f"tasks push patch failed {resp.status_code}: {resp.text[:160]}")
            else:
                # Create: atomically reserve so the inline create-push and the
                # reconcile backfill can't both POST a duplicate task. Loser no-ops.
                if not await _reserve_create(commitment["id"], commitment["user_id"]):
                    return
                reserved = True
                resp, access = await _req(
                    client, "POST", f"{TASKS_BASE}/lists/{list_id}/tasks", user, access, json=body
                )
                if resp.status_code < 400:
                    await _save_link(commitment, list_id, resp.json())
                else:
                    logger.info(f"tasks push insert failed {resp.status_code}: {resp.text[:160]}")
    except Exception as e:
        logger.info(f"google tasks push error ({op}) for commitment {commitment.get('id')}: {e}")
    finally:
        if reserved:
            await _clear_create_reservation(commitment["id"], commitment["user_id"])


async def push_commitment_change(
    user_id: str,
    commitment_id: str,
    op: str,
    commitment_doc: Optional[dict] = None,
    user: Optional[dict] = None,
) -> None:
    """Handler-facing entry point. Loads fresh user + commitment, then pushes.
    ``commitment_doc`` MUST be supplied for deletes (the row is already gone).
    Never raises."""
    try:
        # Fast path: a fully-loaded user with the flag off is definitively not a
        # sync user (get_user_from_request returns the full user doc), so skip
        # the extra read entirely for the ~all users who never opted in.
        if user is not None and "google_tasks_sync_enabled" in user and not user.get("google_tasks_sync_enabled"):
            return
        full = await db.users.find_one({"user_id": user_id})
        if not sync_enabled(full):
            return
        if op == "delete":
            commitment = commitment_doc
        else:
            commitment = await db.commitments.find_one({"id": commitment_id, "user_id": user_id}, {"_id": 0})
        if not commitment or _should_skip(commitment):
            return
        await push_commitment(full, commitment, op)
    except Exception as e:
        logger.info(f"push_commitment_change error ({op}): {e}")


# Strong refs to in-flight fire-and-forget pushes so the event loop doesn't GC
# them mid-flight (asyncio only holds weak refs to bare tasks).
_bg_pushes: set = set()


def schedule_push_change(
    user_id: str,
    commitment_id: str,
    op: str,
    commitment_doc: Optional[dict] = None,
    user: Optional[dict] = None,
) -> None:
    """Fire-and-forget the push so a slow/failing Google call (timeouts, token
    refresh, 429 backoff) can NEVER add latency to the commitment write request.
    Safe no-op if there's no running loop. Never raises."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(
        push_commitment_change(user_id, commitment_id, op, commitment_doc=commitment_doc, user=user)
    )
    _bg_pushes.add(task)
    task.add_done_callback(_bg_pushes.discard)


# --------------------------------------------------------------------------- #
# PULL + reconcile (Google -> Upsprint, plus backfill of unsynced locals)
# --------------------------------------------------------------------------- #
async def _list_google_tasks(client, user: dict, access: str, list_id: str):
    """Return (tasks, access). Raises on a hard error so callers can ABORT
    reconcile (never delete locals on a failed/empty list response)."""
    items: List[dict] = []
    page_token: Optional[str] = None
    while True:
        params = {"showCompleted": "true", "showHidden": "true", "maxResults": "100"}
        if page_token:
            params["pageToken"] = page_token
        resp, access = await _req(
            client, "GET", f"{TASKS_BASE}/lists/{list_id}/tasks", user, access, params=params
        )
        if resp.status_code >= 400:
            if _is_auth_error(resp):
                raise TasksAuthError(f"list tasks {resp.status_code}: {resp.text[:160]}")
            raise RuntimeError(f"list tasks {resp.status_code}: {resp.text[:160]}")
        data = resp.json()
        items.extend(data.get("items", []) or [])
        page_token = data.get("nextPageToken")
        if not page_token:
            break
    return items, access


async def _reconcile_pair(user: dict, commitment: dict, g_task: dict, list_id: str,
                          allow_pull: bool = True, allow_push: bool = True) -> str:
    """Apply echo/conflict resolution to one linked (commitment, task) pair."""
    uid = user["user_id"]
    if commitment.get("google_missing_since"):
        await db.commitments.update_one(
            {"id": commitment["id"], "user_id": uid}, {"$unset": {"google_missing_since": ""}}
        )
    g_updated = g_task.get("updated")
    local_changed = _to_iso(commitment.get("updated_at")) != commitment.get("google_local_synced_updated")
    google_changed = g_updated != commitment.get("google_task_updated")
    if not local_changed and not google_changed:
        return "noop"

    apply_google = google_changed and not local_changed
    push_local = local_changed and not google_changed
    merged_conflict = False
    if local_changed and google_changed:  # both → last-writer-wins
        if _newer(commitment.get("updated_at"), g_updated):
            push_local = True
        else:
            apply_google = True
            merged_conflict = True

    # Direction gating (push-only users never pull, pull-only never push).
    if not allow_pull:
        apply_google = False
    if not allow_push:
        push_local = False
        if local_changed:
            # Pull-only: Google is the source of truth for local data. A local
            # edit that can't be pushed must be RESTORED from Google's version
            # (even when Google's revision is unchanged), never kept diverged.
            apply_google = True

    if apply_google:
        updates = _commitment_updates_from_task(g_task)
        now = _now_iso()
        if merged_conflict:
            # Edited in both places between syncs and Google's edit was newer,
            # surface a small "Merged from Google" note on the card.
            updates["merged_from_google_at"] = now
        updates.update({
            "google_task_updated": g_updated,
            "google_synced_at": now,
            "updated_at": now,
            "google_local_synced_updated": now,
        })
        ops: Dict[str, Any] = {"$set": updates}
        if not updates.get("completed"):
            ops["$unset"] = {"completed_at": ""}
        await db.commitments.update_one({"id": commitment["id"], "user_id": uid}, ops)
        return "pulled"

    if push_local:
        await push_commitment(user, commitment, "update")
        return "pushed"
    return "noop"


async def _handle_missing(user: dict, commitment: dict) -> str:
    """A linked Google task is gone. Mark grace on first sighting; hard-delete
    the local commitment only on the SECOND confirmed-missing reconcile."""
    uid = user["user_id"]
    if commitment.get("google_missing_since"):
        await db.commitments.delete_one({"id": commitment["id"], "user_id": uid})
        return "deleted_local"
    await db.commitments.update_one(
        {"id": commitment["id"], "user_id": uid}, {"$set": {"google_missing_since": _now_iso()}}
    )
    return "missing_marked"


async def _do_reconcile(user: dict) -> Dict[str, Any]:
    uid = user["user_id"]
    list_id = _list_id(user)
    access = user.get("google_access_token")
    direction = _direction(user)
    allow_pull = direction != "push"
    allow_push = direction != "pull"
    counts = {"created": 0, "pulled": 0, "pushed": 0, "deleted_local": 0, "missing_marked": 0, "linked": 0, "skipped_duplicate": 0, "skipped_limit": 0}

    async with httpx.AsyncClient(timeout=RECONCILE_TIMEOUT_SEC) as client:
        try:
            g_items, access = await _list_google_tasks(client, user, access, list_id)
        except TasksAuthError as e:
            logger.info(f"tasks reconcile needs reauth for {uid}: {e}")
            return {"status": "needs_reauth"}
        except Exception as e:
            logger.info(f"tasks reconcile list failed for {uid}: {e}")
            return {"status": "error", "detail": "list_failed"}

        g_by_id = {t["id"]: t for t in g_items if t.get("id")}

        # 1) linked commitments, reconcile or detect deletion (with grace).
        # Scope to the CURRENTLY synced list: commitments linked to a previously
        # synced list must NOT be judged "missing" here (they live in another
        # list, not deleted) or a list switch would mass-delete them.
        linked = await db.commitments.find(
            {
                "user_id": uid,
                "google_task_id": {"$exists": True, "$nin": [None, ""]},
                "google_list_id": list_id,
            },
            {"_id": 0},
        ).to_list(length=2000)
        linked_ids = set()
        for c in linked:
            gid = c.get("google_task_id")
            linked_ids.add(gid)
            g = g_by_id.get(gid)
            if g is None and not allow_pull:
                continue  # push-only: never delete local rows because Google changed
            if g is None:
                # Absent from the list, confirm via an individual GET before
                # trusting it as a deletion (guards against list-side filtering).
                gr, access = await _req(client, "GET", f"{TASKS_BASE}/lists/{list_id}/tasks/{gid}", user, access)
                if gr.status_code in (404, 410):
                    counts[await _handle_missing(user, c)] += 1
                    continue
                if gr.status_code >= 400:
                    continue  # transient, leave untouched
                g = gr.json()
            if g.get("deleted"):
                if allow_pull:
                    counts[await _handle_missing(user, c)] += 1
                continue
            outcome = await _reconcile_pair(user, c, g, list_id, allow_pull=allow_pull, allow_push=allow_push)
            if outcome in counts:
                counts[outcome] += 1

        # 2) unlinked Google tasks, relink by marker or create a local commitment.
        # Duplicate-occurrence guard: a Google task set to "repeat" spawns a
        # brand-NEW task (new id) each period, so without this every uncompleted
        # occurrence would import as its own open commitment and pile up forever
        # (real incident: 21 open copies of one daily task). Prevention only,
        # we skip creating a second OPEN imported copy of an identical title but
        # NEVER mutate/complete/delete anything (two legit same-title tasks stay
        # untouched in Google; the newest-imported one represents them locally).
        open_imported = await db.commitments.find(
            {
                "user_id": uid,
                "completed": {"$ne": True},
                "imported_from_google": True,
                "google_list_id": list_id,
            },
            {"_id": 0, "title": 1},
        ).to_list(length=2000)
        open_titles = {(c.get("title") or "").strip().lower() for c in open_imported}
        for gid, g in g_by_id.items():
            if gid in linked_ids or g.get("deleted"):
                continue
            if not allow_pull:
                continue  # push-only: never create local commitments from Google
            cid = _marker_commitment_id(g.get("notes"))
            if cid:
                existing = await db.commitments.find_one({"id": cid, "user_id": uid}, {"_id": 0})
                if existing and not existing.get("google_task_id"):
                    await _save_link(existing, list_id, g)
                    counts["linked"] += 1
                    continue
                if existing:
                    # The commitment is already linked. If it points at a DIFFERENT
                    # Google task, this one is a stale duplicate (e.g. a create race
                    # that slipped through), delete it rather than leave an orphan.
                    # Gated on allow_push: pull-only must NEVER mutate Google.
                    if existing.get("google_task_id") != gid and allow_push:
                        gr, access = await _req(
                            client, "DELETE", f"{TASKS_BASE}/lists/{list_id}/tasks/{gid}", user, access
                        )
                        if gr.status_code < 400 or gr.status_code in (404, 410):
                            counts["deleted_local"] += 1
                    continue
                # Marker present but the commitment is gone → it was deleted on our
                # side and the delete-push to Google failed (or hadn't run).
                if allow_push:
                    # Finish propagating the deletion instead of resurrecting it.
                    gr, access = await _req(client, "DELETE", f"{TASKS_BASE}/lists/{list_id}/tasks/{gid}", user, access)
                    if gr.status_code < 400 or gr.status_code in (404, 410):
                        counts["deleted_local"] += 1
                    continue
                # Pull-only: Google is the source of truth, so a local deletion is
                # just a diverged local change, RESTORE the still-present Google
                # task as a fresh linked local commitment (zero Google writes).
                from services.commitment_allowance import create_commitment
                try:
                    made = await create_commitment(user, _new_commitment_from_task(uid, list_id, g), db)
                except HTTPException as exc:
                    if exc.status_code != 402:
                        raise
                    counts["skipped_limit"] += 1
                    continue
                counts["created"] += int(made)
                continue
            title_key = (g.get("title") or "").strip().lower()
            if g.get("status") != "completed" and title_key and title_key in open_titles:
                counts["skipped_duplicate"] += 1
                continue
            doc = _new_commitment_from_task(uid, list_id, g)
            from services.commitment_allowance import create_commitment
            try:
                made = await create_commitment(user, doc, db)
            except HTTPException as exc:
                if exc.status_code != 402:
                    raise
                counts["skipped_limit"] += 1
                continue
            if not doc.get("completed") and title_key:
                open_titles.add(title_key)
            counts["created"] += int(made)

        # 3) backfill: push OPEN local commitments that aren't linked yet
        unsynced = await db.commitments.find(
            {
                "user_id": uid,
                "$or": [{"google_task_id": {"$exists": False}}, {"google_task_id": None}, {"google_task_id": ""}],
                "completed": {"$ne": True},
                "google_sync_excluded": {"$ne": True},
            },
            {"_id": 0},
        ).to_list(length=1000)
        now = time.time()
        for c in unsynced:
            if not allow_push:
                break  # pull-only: never backfill-push local commitments
            if _should_skip(c):
                continue
            before = await db.commitments.find_one({"id": c["id"], "user_id": uid}, {"_id": 0})
            if not before or before.get("google_task_id"):
                continue  # linked since the query (e.g. by an inline push), skip
            infl = before.get("google_push_inflight")
            if isinstance(infl, (int, float)) and infl > now:
                continue  # an inline create-push already owns this one, don't double-POST
            await push_commitment(user, before, "create")
            counts["pushed"] += 1

    counts["status"] = "ok"
    # Stamp a successful reconcile so the UI can show "Last synced N min ago".
    last = _now_iso()
    try:
        await db.users.update_one(
            {"user_id": uid}, {"$set": {"google_tasks_last_synced_at": last}}
        )
    except Exception as e:
        logger.info(f"failed to stamp last-synced for {uid}: {e}")
    counts["last_synced_at"] = last
    return counts


async def reconcile(user: dict) -> Dict[str, Any]:
    """Full two-way reconcile for one user, guarded by a per-user lock so two
    page loads (or a push mid-reconcile) can't both create duplicate tasks."""
    from services.freemium import has_pro_access
    if not await has_pro_access(user, db):
        return {"status": "pro_required"}
    if not sync_enabled(user):
        return {"status": "disabled"}
    uid = user["user_id"]
    token = await _claim_lock(uid)
    if not token:
        return {"status": "busy"}
    try:
        return await _do_reconcile(user)
    finally:
        await _release_lock(uid, token)

"""People → Google sync API routes.

All routes require authentication and scope every query to the current user.
Enable-people flag is checked in each route; disabled users get 403.

Uses the same self-contained JWT auth pattern as routes/sprint_plans.py and
routes/focus_ai.py, no dependency on server.py globals.

GET  /api/people/google/status
     Returns connection state, sync timestamps, and reconnect URL if needed.

POST /api/people/sync/gmail
     Manually triggers a Gmail metadata sync for the current user.

POST /api/people/sync/calendar
     Manually triggers a Calendar meeting sync for the current user.

POST /api/people/contacts/import/google
     Triggers a Google Contacts import; returns new/matched counts.

POST /api/people/contacts/{contact_id}/push-task
     Pushes (or deletes) the Google Task for a contact's next_touch_date.
     Call this after any write that changes next_touch_date.

POST /api/people/google/enable-sync
     Toggle google_people_sync_enabled for the current user.
"""
from __future__ import annotations

import os
import logging

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db
from services.people_google_sync import (
    sync_gmail_for_user,
    sync_calendar_for_user,
    import_google_contacts,
    push_next_touch_task,
    _get_tokens,
    _refresh_if_needed,
    _has_gmail_scope,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/people")

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"

RECONNECT_URL = "/api/oauth/start/google?purpose=people&include_granted_scopes=true"


# ─── auth helper (self-contained, matches sprint_plans.py pattern) ────────────

async def _auth(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = auth[len("Bearer "):]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def _require_people(user: dict) -> None:
    if not user.get("enable_people"):
        raise HTTPException(status_code=403, detail="People feature not enabled")


# ─── status ───────────────────────────────────────────────────────────────────

@router.get("/google/status")
async def people_google_status(request: Request):
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    tokens = await _get_tokens(user_id)
    connected = bool(tokens)

    needs_reauth = False
    if connected:
        refreshed = await _refresh_if_needed(user_id, tokens)
        if not refreshed:
            needs_reauth = True
        elif await _has_gmail_scope(refreshed) is False:
            needs_reauth = True

    user_doc = await db.users.find_one(
        {"user_id": user_id},
        {
            "google_people_sync_enabled": 1,
            "people_gmail_last_synced_at": 1,
            "people_calendar_last_synced_at": 1,
        },
    )

    return {
        "connected": connected and not needs_reauth,
        "needs_reauth": needs_reauth,
        "reconnect_url": RECONNECT_URL if (needs_reauth or not connected) else None,
        "sync_enabled": bool((user_doc or {}).get("google_people_sync_enabled")),
        "gmail_last_synced_at": (user_doc or {}).get("people_gmail_last_synced_at"),
        "calendar_last_synced_at": (user_doc or {}).get("people_calendar_last_synced_at"),
    }


# ─── manual sync triggers ─────────────────────────────────────────────────────

@router.post("/sync/gmail")
async def trigger_gmail_sync(request: Request):
    user = await _auth(request)
    _require_people(user)
    result = await sync_gmail_for_user(user["user_id"])
    if result.get("status") == "needs_reauth":
        return {**result, "reconnect_url": RECONNECT_URL}
    return result


@router.post("/sync/calendar")
async def trigger_calendar_sync(request: Request):
    user = await _auth(request)
    _require_people(user)
    result = await sync_calendar_for_user(user["user_id"])
    if result.get("status") == "needs_reauth":
        return {**result, "reconnect_url": RECONNECT_URL}
    return result


# ─── Google Contacts import ───────────────────────────────────────────────────

@router.post("/contacts/import/google")
async def trigger_google_contacts_import(request: Request):
    user = await _auth(request)
    _require_people(user)
    result = await import_google_contacts(user["user_id"])
    if result.get("status") == "needs_reauth":
        return {**result, "reconnect_url": RECONNECT_URL}
    return result


# ─── next-touch task push ─────────────────────────────────────────────────────

@router.post("/contacts/{contact_id}/push-task")
async def push_contact_task(contact_id: str, request: Request):
    user = await _auth(request)
    _require_people(user)
    # Verify ownership before pushing
    contact = await db.contacts.find_one(
        {"id": contact_id, "user_id": user["user_id"]},
        {"id": 1},
    )
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")
    result = await push_next_touch_task(user["user_id"], contact_id)
    if result.get("status") == "needs_reauth":
        return {**result, "reconnect_url": RECONNECT_URL}
    return result


# ─── sync toggle ─────────────────────────────────────────────────────────────

class SyncTogglePayload(BaseModel):
    enabled: bool


# ─── feature config (200 even when disabled, drives nav visibility) ─────────

@router.get("/config")
async def people_config(request: Request):
    user = await _auth(request)
    return {"enabled": bool(user.get("enable_people"))}


# ─── contacts CRUD ────────────────────────────────────────────────────────────

class ContactPayload(BaseModel):
    name: str
    email: str | None = None
    phone: str | None = None
    company: str | None = None
    notes: str | None = None
    next_touch_date: str | None = None  # ISO date (YYYY-MM-DD) or None


def _clean_contact(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


def _fill_display_name(doc: dict) -> dict:
    """Ensure `name` is a non-blank display name (legacy Google imports stored
    only first_name/last_name). Falls back first→last, then email."""
    if not (doc.get("name") or "").strip():
        fallback = f"{doc.get('first_name') or ''} {doc.get('last_name') or ''}".strip()
        doc["name"] = fallback or (doc.get("email") or "").strip()
    return doc


async def _set_contact_email(user_id: str, contact_id: str, email: str | None):
    """Keep db.contact_emails (the sync layer's match table) in lockstep."""
    await db.contact_emails.delete_many({"user_id": user_id, "contact_id": contact_id})
    if email:
        await db.contact_emails.insert_one({
            "user_id": user_id,
            "contact_id": contact_id,
            "email": email.strip().lower(),
        })


@router.get("/contacts")
async def list_contacts(request: Request):
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    contacts = [
        _clean_contact(c)
        async for c in db.contacts.find({"user_id": user_id}).sort("name", 1).limit(500)
    ]
    # Attach primary email from the match table
    emails = {}
    async for row in db.contact_emails.find({"user_id": user_id}, {"_id": 0}):
        emails.setdefault(row["contact_id"], row["email"])
    for c in contacts:
        c.setdefault("email", emails.get(c.get("id")))
        _fill_display_name(c)
    contacts.sort(key=lambda c: ((c.get("name") or "").strip().lower() or "\uffff"))
    return {"contacts": contacts}


@router.post("/contacts")
async def create_contact(payload: ContactPayload, request: Request):
    import uuid
    from datetime import datetime, timezone

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    if not payload.name.strip():
        raise HTTPException(status_code=422, detail="Name is required")
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "name": payload.name.strip(),
        "phone": (payload.phone or "").strip() or None,
        "company": (payload.company or "").strip() or None,
        "notes": payload.notes or "",
        "next_touch_date": payload.next_touch_date or None,
        "source": "manual",
        "created_at": now,
        "updated_at": now,
    }
    await db.contacts.insert_one(dict(doc))
    await _set_contact_email(user_id, doc["id"], payload.email)
    doc["email"] = (payload.email or "").strip().lower() or None
    return _clean_contact(doc)


# ─── due-today widget (must be BEFORE /{contact_id} to avoid param capture) ──

@router.get("/contacts/due-today")
async def contacts_due_today(request: Request):
    """Contacts whose next_touch_date is today or earlier.  Used by the
    FocusPage 'people due' widget, returns at most 20, sorted soonest first."""
    from datetime import date as _date

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    today = _date.today().isoformat()          # YYYY-MM-DD

    contacts = [
        _clean_contact(c)
        async for c in db.contacts.find(
            {
                "user_id": user_id,
                "next_touch_date": {"$lte": today, "$ne": None},
                "archived_at": None,
            }
        ).sort("next_touch_date", 1).limit(20)
    ]
    if contacts:
        emails = {}
        ids = [c.get("id") for c in contacts if c.get("id")]
        async for row in db.contact_emails.find(
            {"user_id": user_id, "contact_id": {"$in": ids}}, {"_id": 0}
        ):
            emails.setdefault(row["contact_id"], row["email"])
        for c in contacts:
            c.setdefault("email", emails.get(c.get("id")))
            _fill_display_name(c)
    return {"contacts": contacts, "count": len(contacts)}


@router.get("/contacts/{contact_id}/commitments")
async def get_contact_commitments(contact_id: str, request: Request):
    """List OPEN (not completed) commitments attached to this contact.

    Returns a shape tolerant of both commitment styles:
      - legacy: priority in (High|Med|Low), due date in 'due' or 'due_date'
      - focus-shaped: priority lowercase, due date in 'deadline'
    """
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    contact = await db.contacts.find_one({"id": contact_id, "user_id": user_id}, {"id": 1})
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    rows = [
        r async for r in db.commitment_contacts.find(
            {"contact_id": contact_id, "user_id": user_id}, {"_id": 0}
        )
    ]
    commitment_ids = [r["commitment_id"] for r in rows]

    commitments = []
    for cmt_id in commitment_ids:
        c = await db.commitments.find_one(
            {
                "id": cmt_id,
                "user_id": user_id,
                # Exclude completed commitments: either flag is sufficient.
                "completed": {"$ne": True},
                "status": {"$ne": "completed"},
            }
        )
        if c:
            c.pop("_id", None)
            # Normalise to a tolerant shape that handles both commitment forms.
            due = c.get("due") or c.get("due_date") or c.get("deadline")
            commitments.append({
                "id": c.get("id"),
                "title": c.get("title") or c.get("name") or "",
                "priority": c.get("priority"),
                "due": due,
                "status": c.get("status"),
            })

    return {"commitments": commitments}


@router.delete("/contacts/{contact_id}/commitments/{commitment_id}")
async def detach_commitment_from_contact(
    contact_id: str, commitment_id: str, request: Request
):
    """Remove the commitment ↔ contact link (deletes the commitment_contacts row).

    The commitment itself is untouched.  Returns 404 if the link does not exist
    or does not belong to the current user.
    """
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    contact = await db.contacts.find_one({"id": contact_id, "user_id": user_id}, {"id": 1})
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    res = await db.commitment_contacts.delete_one({
        "contact_id": contact_id,
        "commitment_id": commitment_id,
        "user_id": user_id,
    })
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Attachment not found")

    return {"ok": True}


@router.get("/contacts/{contact_id}")
async def get_contact(contact_id: str, request: Request):
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    contact = await db.contacts.find_one({"id": contact_id, "user_id": user_id})
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")
    contact = _clean_contact(contact)
    email_row = await db.contact_emails.find_one(
        {"user_id": user_id, "contact_id": contact_id}, {"_id": 0}
    )
    contact["email"] = (email_row or {}).get("email")
    activities = [
        {k: v for k, v in a.items() if k != "_id"}
        async for a in db.contact_activities.find(
            {"user_id": user_id, "contact_id": contact_id}
        ).sort("occurred_at", -1).limit(50)
    ]
    return {"contact": contact, "activities": activities}


@router.patch("/contacts/{contact_id}")
async def update_contact(contact_id: str, payload: ContactPayload, request: Request):
    from datetime import datetime, timezone

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    existing = await db.contacts.find_one({"id": contact_id, "user_id": user_id}, {"id": 1})
    if not existing:
        raise HTTPException(status_code=404, detail="Contact not found")
    if not payload.name.strip():
        raise HTTPException(status_code=422, detail="Name is required")
    updates = {
        "name": payload.name.strip(),
        "phone": (payload.phone or "").strip() or None,
        "company": (payload.company or "").strip() or None,
        "notes": payload.notes or "",
        "next_touch_date": payload.next_touch_date or None,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.contacts.update_one(
        {"id": contact_id, "user_id": user_id}, {"$set": updates}
    )
    await _set_contact_email(user_id, contact_id, payload.email)
    doc = _clean_contact(await db.contacts.find_one({"id": contact_id, "user_id": user_id}))
    doc["email"] = (payload.email or "").strip().lower() or None
    return doc


@router.delete("/contacts/{contact_id}")
async def delete_contact(contact_id: str, request: Request):
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]
    res = await db.contacts.delete_one({"id": contact_id, "user_id": user_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Contact not found")
    await db.contact_emails.delete_many({"user_id": user_id, "contact_id": contact_id})
    await db.contact_activities.delete_many({"user_id": user_id, "contact_id": contact_id})
    await db.commitment_contacts.delete_many({"user_id": user_id, "contact_id": contact_id})
    return {"ok": True}


@router.post("/google/enable-sync")
async def toggle_google_sync(payload: SyncTogglePayload, request: Request):
    user = await _auth(request)
    _require_people(user)
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"google_people_sync_enabled": payload.enabled}},
    )
    return {"ok": True, "sync_enabled": payload.enabled}


# ─── commitment ↔ contact join ────────────────────────────────────────────────

class CommitmentContactsPayload(BaseModel):
    contact_ids: list[str]


@router.get("/commitments/{commitment_id}/contacts")
async def get_commitment_contacts(commitment_id: str, request: Request):
    """List contacts attached to a commitment (for picker pre-fill on edit)."""
    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    # Ownership check: the commitment must belong to this user.
    commitment = await db.commitments.find_one(
        {"id": commitment_id, "user_id": user_id}, {"id": 1}
    )
    if not commitment:
        raise HTTPException(status_code=404, detail="Commitment not found")

    rows = [
        r async for r in db.commitment_contacts.find(
            {"commitment_id": commitment_id, "user_id": user_id}, {"_id": 0}
        )
    ]
    contact_ids = [r["contact_id"] for r in rows]
    contacts = []
    for cid in contact_ids:
        c = await db.contacts.find_one({"id": cid, "user_id": user_id})
        if c:
            contacts.append(_clean_contact(c))
    return {"contacts": contacts}


@router.put("/commitments/{commitment_id}/contacts")
async def set_commitment_contacts(
    commitment_id: str, payload: CommitmentContactsPayload, request: Request
):
    """Full-replace the contact attachment list for a commitment.
    All contact_ids must belong to the authenticated user.
    An empty list detaches all contacts."""
    from datetime import datetime, timezone

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    # Ownership: commitment must belong to caller.
    commitment = await db.commitments.find_one(
        {"id": commitment_id, "user_id": user_id}, {"id": 1}
    )
    if not commitment:
        raise HTTPException(status_code=404, detail="Commitment not found")

    # Validate all contact_ids belong to the caller.
    deduped = list(dict.fromkeys(payload.contact_ids))   # preserve order, no dups
    for cid in deduped:
        c = await db.contacts.find_one({"id": cid, "user_id": user_id}, {"id": 1})
        if not c:
            raise HTTPException(
                status_code=404, detail=f"Contact {cid} not found"
            )

    # Atomic full-replace: delete existing, bulk-insert new rows.
    await db.commitment_contacts.delete_many(
        {"commitment_id": commitment_id, "user_id": user_id}
    )
    if deduped:
        now = datetime.now(timezone.utc).isoformat()
        await db.commitment_contacts.insert_many([
            {
                "commitment_id": commitment_id,
                "contact_id": cid,
                "user_id": user_id,
                "created_at": now,
            }
            for cid in deduped
        ])

    return {"ok": True, "contact_ids": deduped}


# ─── manual activity log ──────────────────────────────────────────────────────

class ActivityPayload(BaseModel):
    kind: str = "note"          # note | call | text | meeting | email
    body: str = ""
    occurred_at: str | None = None    # ISO timestamp; defaults to now
    next_touch_date: str | None = None  # YYYY-MM-DD or null sentinel
    clear_next_touch: bool = False      # explicit clear even when next_touch_date absent


# Strong references for fire-and-forget calendar tasks (asyncio may otherwise
# garbage-collect an unreferenced task before it completes).
_activity_cal_tasks: set = set()


async def _post_activity_calendar_event(
    user_id: str,
    contact_id: str,
    activity_id: str,
    contact_name: str,
    kind: str,
    body_text: str,
    occurred_at: str,
) -> None:
    """Best-effort: drop a 10-minute Google Calendar block for a logged action
    so members can see their daily outreach on the calendar. Any failure (no
    Google connection, bad timestamp, API error) is swallowed, a calendar
    block must never break or slow down logging an action."""
    try:
        from datetime import datetime, timedelta, timezone as _tz

        import httpx

        from services.sprint_plan_calendar import (
            GCAL_BASE,
            _access_token,
            _gcal_request,
        )

        access = await _access_token(user_id)
        if not access:
            return
        try:
            start = datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))
        except (ValueError, AttributeError):
            return
        if start.tzinfo is None:
            # Google rejects a dateTime with neither offset nor timeZone; the
            # server default is aware UTC, so treat any naive client value as UTC.
            start = start.replace(tzinfo=_tz.utc)
        # Idempotency: one calendar event per (user, contact, kind, occurred_at).
        # A client/network retry that re-POSTs the activity reuses this mark and
        # skips the duplicate Google event. Deterministic _id = unique reserve.
        mark_id = f"{user_id}:{contact_id}:{kind}:{occurred_at}"
        try:
            await db.people_activity_cal_marks.insert_one(
                {"_id": mark_id, "user_id": user_id, "activity_id": activity_id,
                 "created_at": datetime.now(_tz.utc).isoformat()}
            )
        except Exception:  # DuplicateKeyError → event already posted (or in flight)
            return
        end = start + timedelta(minutes=10)
        kind_label = (kind or "note").strip().capitalize()
        summary = f"UpSprint.io: {kind_label}, {contact_name}".strip(" \u2014")
        note = (body_text or "").strip()
        event = {
            "summary": summary[:250],
            "description": (f"{note}\n\n" if note else "") + "via UpSprint.io People",
            "start": {"dateTime": start.isoformat()},
            "end": {"dateTime": end.isoformat()},
            "reminders": {"useDefault": False, "overrides": []},
        }
        async with httpx.AsyncClient(timeout=15) as client:
            resp, _ = await _gcal_request(client, "POST", GCAL_BASE, user_id, access, event)
            if resp.status_code < 400:
                event_id = resp.json().get("id")
                if event_id:
                    await db.contact_activities.update_one(
                        {"id": activity_id, "user_id": user_id},
                        {"$set": {"google_event_id": event_id}},
                    )
            else:
                # Roll back the reserve so a genuine later retry can post.
                await db.people_activity_cal_marks.delete_one({"_id": mark_id})
                logger.info(
                    f"people activity gcal insert failed {resp.status_code}: {resp.text[:200]}"
                )
    except Exception as e:  # noqa: BLE001, calendar is a convenience, never a failure
        logger.info(f"people activity calendar error: {e}")


@router.post("/contacts/{contact_id}/activities")
async def log_contact_activity(
    contact_id: str, payload: ActivityPayload, request: Request
):
    """Log a manual activity and optionally update next_touch_date.

    If payload.next_touch_date is a non-empty string, it becomes the new date.
    If payload.clear_next_touch is True (or next_touch_date is explicitly None
    and the field was sent), the date is cleared.  Omitting the field entirely
    leaves next_touch_date untouched.
    """
    import uuid
    from datetime import datetime, timezone

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    contact = await db.contacts.find_one(
        {"id": contact_id, "user_id": user_id}, {"id": 1, "name": 1}
    )
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    now = datetime.now(timezone.utc).isoformat()
    occurred_at = payload.occurred_at or now
    activity = {
        "id": str(uuid.uuid4()),
        "contact_id": contact_id,
        "user_id": user_id,
        "kind": payload.kind,
        "body": payload.body,
        "source": "manual",
        "occurred_at": occurred_at,
        "created_at": now,
    }
    await db.contact_activities.insert_one(dict(activity))
    activity.pop("_id", None)

    # Fire-and-forget: 10-minute calendar block so daily actions are visible
    # on the member's Google Calendar. Never blocks the response.
    import asyncio as _asyncio

    _t = _asyncio.create_task(
        _post_activity_calendar_event(
            user_id,
            contact_id,
            activity["id"],
            (contact.get("name") or "").strip() or "Contact",
            payload.kind,
            payload.body,
            occurred_at,
        )
    )
    _activity_cal_tasks.add(_t)
    _t.add_done_callback(_activity_cal_tasks.discard)

    # Update next_touch_date if caller supplied one.
    if payload.next_touch_date:
        await db.contacts.update_one(
            {"id": contact_id, "user_id": user_id},
            {"$set": {"next_touch_date": payload.next_touch_date, "updated_at": now}},
        )
    elif payload.clear_next_touch:
        await db.contacts.update_one(
            {"id": contact_id, "user_id": user_id},
            {"$set": {"next_touch_date": None, "updated_at": now}},
        )

    return {"activity": activity}


# ─── CSV import ───────────────────────────────────────────────────────────────

# Maximum accepted upload: ~1 MB / ~2 000 rows (enforced before parsing).
_CSV_MAX_BYTES = 1_048_576   # 1 MB


@router.post("/contacts/import/csv")
async def csv_import_preview(request: Request):
    """Step 1 of CSV import: accept a multipart file upload, parse it, and
    return a preview so the frontend can show a column-mapping UI.

    Returns: { columns, sample, detected_map }
    detected_map auto-maps header names to known fields (heuristic).
    """
    import csv as _csv
    import io

    user = await _auth(request)
    _require_people(user)

    form = await request.form()
    upload = form.get("file")
    if upload is None:
        raise HTTPException(status_code=422, detail="No file field in form data")

    raw = await upload.read(_CSV_MAX_BYTES + 1)
    if len(raw) > _CSV_MAX_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File too large (max 1 MB / ~2 000 rows).",
        )

    try:
        text = raw.decode("utf-8-sig")   # utf-8-sig strips BOM from Excel exports
    except UnicodeDecodeError:
        raise HTTPException(status_code=422, detail="File must be UTF-8 encoded.")

    try:
        reader = _csv.reader(io.StringIO(text))
        rows = list(reader)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not parse CSV: {exc}")

    if not rows:
        raise HTTPException(status_code=422, detail="CSV file is empty.")

    # First row is headers; guard against blank file.
    columns = [c.strip() for c in rows[0]]
    if not any(columns):
        raise HTTPException(status_code=422, detail="CSV header row is empty.")

    sample = [row for row in rows[1:6]]   # up to 5 preview rows

    # Heuristic: map header → known field by lowercase partial match.
    _HINTS = {
        "name": ["name", "full name", "fullname", "contact name"],
        "email": ["email", "e-mail", "mail"],
        "phone": ["phone", "mobile", "cell", "telephone", "tel"],
        "company": ["company", "organization", "org", "firm", "employer"],
    }
    detected_map: dict[str, str] = {}
    for col in columns:
        col_lower = col.lower()
        for field, hints in _HINTS.items():
            if field not in detected_map and any(h in col_lower for h in hints):
                detected_map[field] = col
                break

    return {"columns": columns, "sample": sample, "detected_map": detected_map}


class CsvConfirmPayload(BaseModel):
    """mapping: {field_name → column_header}, rows: list of raw CSV rows."""
    mapping: dict[str, str]         # e.g. {"name": "Full Name", "email": "Email"}
    rows: list[list[str]]           # all data rows (not the header)
    columns: list[str]              # column headers matching the preview response


@router.post("/contacts/import/csv/confirm")
async def csv_import_confirm(payload: CsvConfirmPayload, request: Request):
    """Step 2 of CSV import: apply the column mapping, dedupe, and insert.

    Dedupe rules (in priority order):
      1. Exact email match against db.contact_emails (case-insensitive).
      2. Exact phone match against db.contacts (stripped whitespace).
    Matched rows update name/company if changed; new rows are inserted.
    Returns: { created, matched, skipped }
    """
    import uuid
    from datetime import datetime, timezone

    user = await _auth(request)
    _require_people(user)
    user_id = user["user_id"]

    mapping = payload.mapping          # field → column header
    columns = payload.columns
    rows = payload.rows

    if len(rows) > 2000:
        raise HTTPException(
            status_code=413, detail="Too many rows (max 2 000 per import)."
        )

    # Build a col-header → index lookup (case-insensitive header match).
    col_index: dict[str, int] = {c.strip().lower(): i for i, c in enumerate(columns)}

    def _cell(row: list[str], field: str) -> str | None:
        header = mapping.get(field, "")
        idx = col_index.get(header.strip().lower())
        if idx is None or idx >= len(row):
            return None
        val = row[idx].strip()
        return val or None

    created = matched = skipped = 0
    now = datetime.now(timezone.utc).isoformat()

    for row in rows:
        name = _cell(row, "name")
        if not name:
            skipped += 1
            continue

        email_raw = _cell(row, "email")
        email = email_raw.strip().lower() if email_raw else None
        phone = _cell(row, "phone")
        company = _cell(row, "company")

        # ── Dedupe step 1: email ──────────────────────────────────────────
        existing_id: str | None = None
        if email:
            email_row = await db.contact_emails.find_one(
                {"user_id": user_id, "email": email}, {"contact_id": 1}
            )
            if email_row:
                existing_id = email_row["contact_id"]

        # ── Dedupe step 2: phone (only when no email match) ───────────────
        if not existing_id and phone:
            phone_stripped = phone.replace(" ", "").replace("-", "")
            # Match against stored phone values with same normalisation.
            async for c in db.contacts.find({"user_id": user_id, "phone": {"$ne": None}}):
                stored_phone = (c.get("phone") or "").replace(" ", "").replace("-", "")
                if stored_phone and stored_phone == phone_stripped:
                    existing_id = c["id"]
                    break

        if existing_id:
            # Matched: light update of name/company.
            await db.contacts.update_one(
                {"id": existing_id, "user_id": user_id},
                {"$set": {"name": name, "company": company, "updated_at": now}},
            )
            matched += 1
        else:
            # New contact.
            contact_id = str(uuid.uuid4())
            doc = {
                "id": contact_id,
                "user_id": user_id,
                "name": name,
                "phone": phone,
                "company": company,
                "notes": "",
                "next_touch_date": None,
                "source": "csv",
                "created_at": now,
                "updated_at": now,
            }
            await db.contacts.insert_one(doc)
            await _set_contact_email(user_id, contact_id, email)
            created += 1

    return {"created": created, "matched": matched, "skipped": skipped}

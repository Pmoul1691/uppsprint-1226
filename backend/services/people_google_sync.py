"""People → Google sync layer (spec steps 6-9).

Gmail metadata logging (step 6)
  - Scheduled loop, every 30 min.
  - Fetches From / To / Cc / Subject / Date headers ONLY, never body/snippet.
  - Matches sender / recipient email addresses to db.contact_emails.
  - Inserts contact_activities rows; idempotent via unique (contact_id,
    external_id) index (external_id = Gmail message id).
  - Backs off on 429; batches 100 messages per round.

Google Tasks push (step 7)
  - Called inline when next_touch_date is set or cleared on a contact.
  - Finds or creates the "Upsprint Follow-ups" task list once per user.
  - Creates / updates / deletes the task and stores google_task_id +
    google_task_list_id on the contact doc.
  - NEVER writes to any other list or any other object.

Calendar meeting logging (step 8)
  - Scheduled loop alongside Gmail, every 30 min.
  - Reads events in a -30d / +14d window.
  - Matches attendees against db.contact_emails.
  - One activity row per (contact_id, event_id); idempotent.

Google Contacts import (step 9)
  - On-demand; user-triggered.
  - People API contacts.readonly: names + emailAddresses + phoneNumbers only.
  - Dedupe order: google_contact_id → email match → phone match.
  - Returns {"new": N, "matched": M} for a preview step.
  - NEVER writes back to Google Contacts.

Token rules
  - Tokens stored in db.google_tokens (same store as Tasks / Calendar sync).
  - Refresh proactively when within 60 s of expiry.
  - On 401 / 403 from any Google API: return {"needs_reauth": True}, never
    raise from background jobs so one bad user can't crash the loop.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple
from email.utils import parseaddr

import httpx
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

from db import db


async def _has_pro_access(user_id: str) -> bool:
    """Re-check entitlement at the service boundary, including background jobs."""
    from services.freemium import has_pro_access

    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    return bool(user and await has_pro_access(user, db))

logger = logging.getLogger(__name__)

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")

GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"
TASKS_BASE = "https://tasks.googleapis.com/tasks/v1"
CALENDAR_BASE = "https://www.googleapis.com/calendar/v3/calendars/primary"
PEOPLE_BASE = "https://people.googleapis.com/v1"

FOLLOWUPS_LIST_NAME = "UpSprint.io Follow-ups"
LEGACY_FOLLOWUPS_LIST_NAMES = ("Upsprint Follow-ups", "Ultradia Follow-ups")
GMAIL_LOOKBACK_DAYS = 30
GMAIL_BATCH_SIZE = 100
GMAIL_MAX_MESSAGES = 500
GMAIL_METADATA_SCOPE = "https://www.googleapis.com/auth/gmail.metadata"
CALENDAR_LOOKBACK_DAYS = 30
CALENDAR_LOOKAHEAD_DAYS = 14

# ─── token helpers ───────────────────────────────────────────────────────────

async def _has_gmail_scope(tokens: Dict) -> Optional[bool]:
    """Check the refreshed grant; None preserves status on a lookup failure."""
    access_token = tokens.get("access_token")
    if not access_token:
        return False

    def lookup() -> Optional[bool]:
        # Do not use httpx here: its INFO request logging includes query strings.
        # Google's tokeninfo endpoint takes the token in the URL. Never log it.
        url = "https://oauth2.googleapis.com/tokeninfo?" + urlencode(
            {"access_token": access_token}
        )
        try:
            with urlopen(url, timeout=5) as response:
                info = json.load(response)
            scopes = info.get("scope")
            if not isinstance(scopes, str):
                return None
            return GMAIL_METADATA_SCOPE in scopes.split()
        except HTTPError as exc:
            return False if exc.code in (400, 401, 403) else None
        except Exception:
            return None

    return await asyncio.to_thread(lookup)


async def _get_tokens(user_id: str) -> Optional[Dict]:
    """Return token doc or None if user has not connected Google.

    Token-split gotcha: the main Google OAuth login callback stores tokens on
    db.users (google_access_token / google_refresh_token /
    google_token_expires_at), NOT in db.google_tokens. A reconnect for the
    People feature goes through that same callback, so we MUST fall through to
    db.users or the fresh grant is invisible and the reconnect banner never
    clears. Prefer whichever source has a refresh_token.
    """
    doc = await db.google_tokens.find_one({"user_id": user_id}, {"_id": 0})
    if doc and doc.get("refresh_token"):
        return doc

    user = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "google_access_token": 1, "google_refresh_token": 1,
         "google_token_expires_at": 1},
    )
    if user and user.get("google_refresh_token"):
        return {
            "user_id": user_id,
            "access_token": user.get("google_access_token"),
            "refresh_token": user["google_refresh_token"],
            # google_token_expires_at is the *issue* time, not expiry, leaving
            # expires_at unset makes _refresh_if_needed refresh immediately,
            # which is the safe behavior here.
        }
    return doc


async def _refresh_if_needed(user_id: str, tokens: Dict) -> Optional[Dict]:
    """Refresh the access token if it expires within 60 s.

    Returns refreshed (or still-valid) tokens, or None if we cannot refresh
    (missing refresh_token or Google returned an error, caller should treat
    this as needs_reauth).
    """
    refresh_token = tokens.get("refresh_token")
    if not refresh_token:
        return None

    expires_at_str = tokens.get("expires_at")
    if expires_at_str:
        try:
            expires_at = datetime.fromisoformat(str(expires_at_str).replace("Z", "+00:00"))
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) < expires_at - timedelta(seconds=60):
                return tokens  # still valid
        except Exception:
            pass  # unparseable → attempt refresh anyway

    try:
        async with httpx.AsyncClient(timeout=10) as client:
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
            logger.warning(
                "people_google_sync: token refresh failed %d user=%s",
                resp.status_code, user_id,
            )
            return None
        data = resp.json()
        new_access = data["access_token"]
        new_expiry = (
            datetime.now(timezone.utc)
            + timedelta(seconds=data.get("expires_in", 3600))
        ).isoformat()
        # Upsert (and persist the refresh_token) so tokens that fell through
        # from db.users get cached here for subsequent reads.
        await db.google_tokens.update_one(
            {"user_id": user_id},
            {"$set": {
                "access_token": new_access,
                "expires_at": new_expiry,
                "refresh_token": refresh_token,
            }},
            upsert=True,
        )
        tokens = dict(tokens)
        tokens["access_token"] = new_access
        tokens["expires_at"] = new_expiry
        return tokens
    except Exception as exc:
        logger.warning("people_google_sync: token refresh exception user=%s %s", user_id, exc)
        return None


def _auth_header(tokens: Dict) -> Dict[str, str]:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


async def _google_get(
    url: str, tokens: Dict, user_id: str, **kwargs
) -> Tuple[bool, Optional[Dict]]:
    """GET a Google API URL.

    Returns (needs_reauth, data_or_None).
    needs_reauth=True means the caller should surface a reconnect banner.
    """
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, headers=_auth_header(tokens), **kwargs)
        if resp.status_code in (401, 403):
            logger.info(
                "people_google_sync: auth error %d user=%s url=%s",
                resp.status_code, user_id, url,
            )
            return True, None
        if resp.status_code == 429:
            logger.info("people_google_sync: rate limited user=%s", user_id)
            return False, None  # caller should back off
        if resp.status_code != 200:
            logger.warning(
                "people_google_sync: unexpected %d user=%s url=%s body=%s",
                resp.status_code, user_id, url, resp.text[:200],
            )
            return False, None
        return False, resp.json()
    except Exception as exc:
        logger.warning("people_google_sync: request error user=%s url=%s %s", user_id, url, exc)
        return False, None


async def _google_post(
    url: str, tokens: Dict, user_id: str, json_body: Dict, **kwargs
) -> Tuple[bool, Optional[Dict]]:
    """POST to a Google API URL. Returns (needs_reauth, data_or_None)."""
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                url, headers=_auth_header(tokens), json=json_body, **kwargs
            )
        if resp.status_code in (401, 403):
            return True, None
        if resp.status_code not in (200, 201):
            logger.warning(
                "people_google_sync: POST %d user=%s url=%s body=%s",
                resp.status_code, user_id, url, resp.text[:200],
            )
            return False, None
        return False, resp.json()
    except Exception as exc:
        logger.warning("people_google_sync: POST error user=%s url=%s %s", user_id, url, exc)
        return False, None


async def _google_patch(
    url: str, tokens: Dict, user_id: str, json_body: Dict
) -> Tuple[bool, Optional[Dict]]:
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.patch(
                url, headers=_auth_header(tokens), json=json_body
            )
        if resp.status_code in (401, 403):
            return True, None
        if resp.status_code not in (200, 204):
            logger.warning(
                "people_google_sync: PATCH %d user=%s url=%s body=%s",
                resp.status_code, user_id, url, resp.text[:200],
            )
            return False, None
        return False, resp.json() if resp.status_code == 200 else {}
    except Exception as exc:
        logger.warning("people_google_sync: PATCH error user=%s url=%s %s", user_id, url, exc)
        return False, None


async def _google_delete(url: str, tokens: Dict, user_id: str) -> Tuple[bool, bool]:
    """DELETE. Returns (needs_reauth, success)."""
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.delete(url, headers=_auth_header(tokens))
        if resp.status_code in (401, 403):
            return True, False
        return False, resp.status_code in (200, 204, 404)
    except Exception as exc:
        logger.warning("people_google_sync: DELETE error user=%s url=%s %s", user_id, url, exc)
        return False, False


# ─── shared helpers ───────────────────────────────────────────────────────────

def _parse_email(raw: str) -> str:
    """Extract bare email address from a header like 'Name <email>'."""
    _, addr = parseaddr(raw)
    return addr.lower().strip()


def _parse_email_list(raw: str) -> List[str]:
    """Parse a comma-separated From/To/Cc header into a list of bare emails."""
    if not raw:
        return []
    result = []
    for part in raw.split(","):
        addr = _parse_email(part.strip())
        if addr:
            result.append(addr)
    return result


async def _contact_id_for_email(user_id: str, email: str) -> Optional[str]:
    """Look up contact_id by email address (via contact_emails collection)."""
    doc = await db.contact_emails.find_one(
        {"user_id": user_id, "email": email.lower()},
        {"contact_id": 1},
    )
    return doc["contact_id"] if doc else None


async def _contact_emails_set(user_id: str) -> Dict[str, str]:
    """Return {email: contact_id} mapping for all contacts of this user."""
    rows = await db.contact_emails.find(
        {"user_id": user_id},
        {"email": 1, "contact_id": 1},
    ).to_list(length=10000)
    return {r["email"].lower(): r["contact_id"] for r in rows if r.get("email")}


async def _insert_activity(activity: Dict) -> bool:
    """Insert a contact activity, silently skipping if (contact_id, external_id)
    already exists. Returns True if inserted."""
    try:
        await db.contact_activities.insert_one(activity)
        return True
    except Exception as exc:
        # Duplicate key on the unique (contact_id, external_id) index is expected.
        if "duplicate key" in str(exc).lower() or "E11000" in str(exc):
            return False
        logger.warning("people_google_sync: insert_activity error %s", exc)
        return False


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ─── step 6: Gmail metadata logging ─────────────────────────────────────────

async def sync_gmail_for_user(user_id: str) -> Dict:
    """Sync Gmail metadata activities for one user.

    Returns:
        {"status": "ok"|"needs_reauth"|"disabled"|"no_contacts"|"error",
         "activities_added": N, "messages_scanned": N}
    """
    if not await _has_pro_access(user_id):
        return {"status": "pro_required"}
    # Check feature flag
    user = await db.users.find_one({"user_id": user_id}, {"enable_people": 1, "email": 1})
    if not user or not user.get("enable_people"):
        return {"status": "disabled"}

    tokens = await _get_tokens(user_id)
    if not tokens:
        return {"status": "needs_reauth"}

    tokens = await _refresh_if_needed(user_id, tokens)
    if not tokens:
        return {"status": "needs_reauth"}

    # Load all contact emails so we can match in memory (faster than per-message lookups)
    email_to_contact = await _contact_emails_set(user_id)
    if not email_to_contact:
        return {"status": "no_contacts", "activities_added": 0, "messages_scanned": 0}

    # My own email address, used to determine direction (inbound vs outbound)
    my_email = (user.get("email") or "").lower().strip()

    # Build date filter: after GMAIL_LOOKBACK_DAYS ago
    after_date = (datetime.now(timezone.utc) - timedelta(days=GMAIL_LOOKBACK_DAYS)).strftime(
        "%Y/%m/%d"
    )
    q = f"after:{after_date}"

    # Fetch message IDs
    messages_scanned = 0
    activities_added = 0
    page_token = None
    message_ids: List[str] = []
    pages_fetched = 0

    while len(message_ids) < GMAIL_MAX_MESSAGES:
        params: Dict[str, Any] = {"q": q, "maxResults": GMAIL_BATCH_SIZE, "fields": "messages/id,nextPageToken"}
        if page_token:
            params["pageToken"] = page_token

        needs_reauth, data = await _google_get(
            f"{GMAIL_BASE}/messages", tokens, user_id, params=params
        )
        if needs_reauth:
            return {"status": "needs_reauth"}
        if not data:
            break

        for m in data.get("messages", []):
            if m.get("id"):
                message_ids.append(m["id"])

        page_token = data.get("nextPageToken")
        pages_fetched += 1
        if not page_token or pages_fetched >= 5:
            break

        await asyncio.sleep(0.1)  # gentle pacing

    # Batch-fetch metadata for each message (100 at a time)
    for i in range(0, len(message_ids), GMAIL_BATCH_SIZE):
        chunk = message_ids[i : i + GMAIL_BATCH_SIZE]
        for msg_id in chunk:
            needs_reauth, msg_data = await _google_get(
                f"{GMAIL_BASE}/messages/{msg_id}",
                tokens,
                user_id,
                params={
                    "format": "metadata",
                    "metadataHeaders": ["From", "To", "Cc", "Subject", "Date"],
                    "fields": "id,internalDate,payload/headers",
                },
            )
            if needs_reauth:
                return {"status": "needs_reauth"}
            if not msg_data:
                continue

            messages_scanned += 1

            # Parse headers
            headers: Dict[str, str] = {}
            for h in (msg_data.get("payload") or {}).get("headers") or []:
                name = h.get("name", "").lower()
                if name in ("from", "to", "cc", "subject", "date"):
                    headers[name] = h.get("value", "")

            from_emails = _parse_email_list(headers.get("from", ""))
            to_emails = _parse_email_list(headers.get("to", ""))
            cc_emails = _parse_email_list(headers.get("cc", ""))
            all_addresses = set(from_emails + to_emails + cc_emails)

            # Determine direction: is my_email the sender?
            is_outbound = any(e == my_email for e in from_emails)

            # Parse date
            internal_date_ms = msg_data.get("internalDate")
            if internal_date_ms:
                try:
                    msg_at = datetime.fromtimestamp(
                        int(internal_date_ms) / 1000, tz=timezone.utc
                    ).isoformat()
                except Exception:
                    msg_at = _now_iso()
            else:
                msg_at = _now_iso()

            subject = headers.get("subject", "")[:500]

            # Match to contacts
            for email in all_addresses:
                if email == my_email:
                    continue  # skip self
                contact_id = email_to_contact.get(email)
                if not contact_id:
                    continue

                # Determine direction relative to this contact
                if is_outbound:
                    direction = "outbound"
                else:
                    direction = "inbound"

                activity = {
                    "contact_id": contact_id,
                    "user_id": user_id,
                    "kind": "email",
                    "external_id": msg_id,  # Gmail message ID, dedup key
                    "source": "gmail",
                    "subject": subject,
                    "direction": direction,
                    "at": msg_at,
                    "created_at": _now_iso(),
                    # No body, no snippet, spec requirement
                }
                added = await _insert_activity(activity)
                if added:
                    activities_added += 1

        await asyncio.sleep(0.2)  # pace between batches to respect rate limits

    # Update last-synced timestamp
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"people_gmail_last_synced_at": _now_iso()}},
    )

    return {
        "status": "ok",
        "activities_added": activities_added,
        "messages_scanned": messages_scanned,
    }


# ─── step 7: Google Tasks push ────────────────────────────────────────────────

async def _ensure_followups_list(user_id: str, tokens: Dict) -> Tuple[bool, Optional[str]]:
    """Find or create the UpSprint.io follow-ups task list, retaining either
    legacy-named list when it already exists.

    Returns (needs_reauth, list_id).
    Caches list_id in db.users to avoid repeated list lookups.
    """
    # Check cache first
    user = await db.users.find_one({"user_id": user_id}, {"people_followups_list_id": 1})
    cached_list_id = (user or {}).get("people_followups_list_id")
    if cached_list_id:
        return False, cached_list_id

    # Fetch all task lists
    needs_reauth, data = await _google_get(f"{TASKS_BASE}/users/@me/lists", tokens, user_id)
    if needs_reauth:
        return True, None
    if not data:
        return False, None

    for lst in data.get("items", []):
        if lst.get("title") in (FOLLOWUPS_LIST_NAME, *LEGACY_FOLLOWUPS_LIST_NAMES):
            list_id = lst["id"]
            await db.users.update_one(
                {"user_id": user_id},
                {"$set": {"people_followups_list_id": list_id}},
            )
            return False, list_id

    # Create the list
    needs_reauth, created = await _google_post(
        f"{TASKS_BASE}/users/@me/lists", tokens, user_id,
        {"title": FOLLOWUPS_LIST_NAME},
    )
    if needs_reauth:
        return True, None
    if not created:
        return False, None

    list_id = created["id"]
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"people_followups_list_id": list_id}},
    )
    return False, list_id


async def push_next_touch_task(user_id: str, contact_id: str) -> Dict:
    """Create, update, or delete the Google Task for a contact's next_touch_date.

    Called after any write that changes next_touch_date on a contact.
    Safe to call when Google is not connected (returns {"status": "skipped"}).

    Returns {"status": "created"|"updated"|"deleted"|"skipped"|"needs_reauth"|"error"}
    """
    if not await _has_pro_access(user_id):
        return {"status": "pro_required"}
    # Feature flag
    user = await db.users.find_one(
        {"user_id": user_id},
        {"enable_people": 1, "google_people_sync_enabled": 1},
    )
    if not user or not user.get("enable_people") or not user.get("google_people_sync_enabled"):
        return {"status": "skipped"}

    tokens = await _get_tokens(user_id)
    if not tokens:
        return {"status": "skipped"}  # not connected, no error, just skip

    tokens = await _refresh_if_needed(user_id, tokens)
    if not tokens:
        return {"status": "needs_reauth"}

    contact = await db.contacts.find_one(
        {"id": contact_id, "user_id": user_id},
        {"first_name": 1, "last_name": 1, "name": 1, "email": 1, "next_touch_date": 1,
         "google_task_id": 1, "google_task_list_id": 1},
    )
    if not contact:
        return {"status": "error", "reason": "contact not found"}

    next_touch = contact.get("next_touch_date")
    existing_task_id = contact.get("google_task_id")
    existing_list_id = contact.get("google_task_list_id")

    first = (contact.get("first_name") or "").strip()
    last = (contact.get("last_name") or "").strip()
    full_name = (
        f"{first} {last}".strip()
        or (contact.get("name") or "").strip()
        or (contact.get("email") or "").strip()
    )
    task_title = f"Follow up with {full_name}" if full_name else "Follow up"

    # If no next_touch_date, delete any existing task
    if not next_touch:
        if existing_task_id and existing_list_id:
            needs_reauth, ok = await _google_delete(
                f"{TASKS_BASE}/lists/{existing_list_id}/tasks/{existing_task_id}",
                tokens, user_id,
            )
            if needs_reauth:
                return {"status": "needs_reauth"}
            await db.contacts.update_one(
                {"id": contact_id, "user_id": user_id},
                {"$unset": {"google_task_id": "", "google_task_list_id": ""}},
            )
            return {"status": "deleted"}
        return {"status": "skipped"}

    # Format due date as RFC3339
    if isinstance(next_touch, datetime):
        due_str = next_touch.strftime("%Y-%m-%dT00:00:00.000Z")
    else:
        # Assume string in YYYY-MM-DD format
        due_str = f"{next_touch}T00:00:00.000Z"

    task_body = {"title": task_title, "due": due_str}

    # Update existing task if we have the ID
    if existing_task_id and existing_list_id:
        needs_reauth, result = await _google_patch(
            f"{TASKS_BASE}/lists/{existing_list_id}/tasks/{existing_task_id}",
            tokens, user_id, task_body,
        )
        if needs_reauth:
            return {"status": "needs_reauth"}
        if result is not None:
            return {"status": "updated"}
        # Task may have been deleted from Google, fall through to create

    # Find or create the Upsprint Follow-ups list (or reuse the legacy list).
    needs_reauth, list_id = await _ensure_followups_list(user_id, tokens)
    if needs_reauth:
        return {"status": "needs_reauth"}
    if not list_id:
        return {"status": "error", "reason": "could not find/create task list"}

    # Create new task
    needs_reauth, created = await _google_post(
        f"{TASKS_BASE}/lists/{list_id}/tasks", tokens, user_id, task_body
    )
    if needs_reauth:
        return {"status": "needs_reauth"}
    if not created:
        return {"status": "error", "reason": "task creation failed"}

    await db.contacts.update_one(
        {"id": contact_id, "user_id": user_id},
        {"$set": {
            "google_task_id": created["id"],
            "google_task_list_id": list_id,
        }},
    )
    return {"status": "created"}


# ─── step 8: Calendar meeting logging ────────────────────────────────────────

async def sync_calendar_for_user(user_id: str) -> Dict:
    """Sync calendar meeting activities for one user.

    Returns {"status": ..., "activities_added": N, "events_scanned": N}
    """
    if not await _has_pro_access(user_id):
        return {"status": "pro_required"}
    user = await db.users.find_one({"user_id": user_id}, {"enable_people": 1})
    if not user or not user.get("enable_people"):
        return {"status": "disabled"}

    tokens = await _get_tokens(user_id)
    if not tokens:
        return {"status": "needs_reauth"}

    tokens = await _refresh_if_needed(user_id, tokens)
    if not tokens:
        return {"status": "needs_reauth"}

    email_to_contact = await _contact_emails_set(user_id)
    if not email_to_contact:
        return {"status": "no_contacts", "activities_added": 0, "events_scanned": 0}

    now = datetime.now(timezone.utc)
    time_min = (now - timedelta(days=CALENDAR_LOOKBACK_DAYS)).isoformat()
    time_max = (now + timedelta(days=CALENDAR_LOOKAHEAD_DAYS)).isoformat()

    events_scanned = 0
    activities_added = 0
    page_token = None

    while True:
        params: Dict[str, Any] = {
            "timeMin": time_min,
            "timeMax": time_max,
            "singleEvents": "true",
            "maxResults": 250,
            "fields": "items(id,summary,start,attendees/email),nextPageToken",
        }
        if page_token:
            params["pageToken"] = page_token

        needs_reauth, data = await _google_get(
            f"{CALENDAR_BASE}/events", tokens, user_id, params=params
        )
        if needs_reauth:
            return {"status": "needs_reauth"}
        if not data:
            break

        for event in data.get("items", []):
            events_scanned += 1
            event_id = event.get("id")
            if not event_id:
                continue

            summary = (event.get("summary") or "")[:500]
            start_raw = (event.get("start") or {}).get("dateTime") or (
                event.get("start") or {}
            ).get("date")
            event_at = start_raw if start_raw else _now_iso()

            attendees = event.get("attendees") or []
            for attendee in attendees:
                att_email = (attendee.get("email") or "").lower().strip()
                if not att_email:
                    continue
                contact_id = email_to_contact.get(att_email)
                if not contact_id:
                    continue

                activity = {
                    "contact_id": contact_id,
                    "user_id": user_id,
                    "kind": "meeting",
                    "external_id": event_id,  # Calendar event ID, dedup key
                    "source": "google_calendar",
                    "subject": summary,
                    "direction": "both",
                    "at": event_at,
                    "created_at": _now_iso(),
                }
                added = await _insert_activity(activity)
                if added:
                    activities_added += 1

        page_token = data.get("nextPageToken")
        if not page_token:
            break
        await asyncio.sleep(0.1)

    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"people_calendar_last_synced_at": _now_iso()}},
    )

    return {
        "status": "ok",
        "activities_added": activities_added,
        "events_scanned": events_scanned,
    }


# ─── step 9: Google Contacts import ──────────────────────────────────────────

async def import_google_contacts(user_id: str) -> Dict:
    """One-way import from Google People API (contacts.readonly).

    Deduplicates via google_contact_id → email match → phone match.
    Returns {"status": ..., "new": N, "matched": N, "total_fetched": N}
    NEVER writes back to Google Contacts.
    """
    if not await _has_pro_access(user_id):
        return {"status": "pro_required", "new": 0, "matched": 0}
    user = await db.users.find_one({"user_id": user_id}, {"enable_people": 1})
    if not user or not user.get("enable_people"):
        return {"status": "disabled", "new": 0, "matched": 0}

    tokens = await _get_tokens(user_id)
    if not tokens:
        return {"status": "needs_reauth", "new": 0, "matched": 0}

    tokens = await _refresh_if_needed(user_id, tokens)
    if not tokens:
        return {"status": "needs_reauth", "new": 0, "matched": 0}

    # Prefetch existing contacts for dedup
    existing = await db.contacts.find(
        {"user_id": user_id, "archived_at": None},
        {"id": 1, "google_contact_id": 1, "phone": 1},
    ).to_list(length=50000)
    by_google_id: Dict[str, str] = {}
    by_phone: Dict[str, str] = {}
    for c in existing:
        if c.get("google_contact_id"):
            by_google_id[c["google_contact_id"]] = c["id"]
        if c.get("phone"):
            norm = _normalize_phone(c["phone"])
            if norm:
                by_phone[norm] = c["id"]

    # Also index existing contact_emails
    existing_emails = await db.contact_emails.find(
        {"user_id": user_id},
        {"contact_id": 1, "email": 1},
    ).to_list(length=100000)
    by_email: Dict[str, str] = {
        r["email"].lower(): r["contact_id"] for r in existing_emails if r.get("email")
    }

    new_count = 0
    matched_count = 0
    total_fetched = 0
    page_token = None

    while True:
        params: Dict[str, Any] = {
            "personFields": "names,emailAddresses,phoneNumbers",
            "pageSize": 1000,
        }
        if page_token:
            params["pageToken"] = page_token

        needs_reauth, data = await _google_get(
            f"{PEOPLE_BASE}/people/me/connections", tokens, user_id, params=params
        )
        if needs_reauth:
            return {"status": "needs_reauth", "new": new_count, "matched": matched_count}
        if not data:
            break

        connections = data.get("connections") or []
        total_fetched += len(connections)

        for person in connections:
            resource_name = person.get("resourceName", "")  # e.g. "people/c12345"
            google_contact_id = resource_name  # use full resource name as stable ID

            # Extract name
            names = person.get("names") or []
            first_name = ""
            last_name = ""
            if names:
                first_name = (names[0].get("givenName") or "").strip()
                last_name = (names[0].get("familyName") or "").strip()
            if not first_name and not last_name:
                display_name = (names[0].get("displayName") or "") if names else ""
                if display_name:
                    parts = display_name.split(" ", 1)
                    first_name = parts[0]
                    last_name = parts[1] if len(parts) > 1 else ""
            if not first_name:
                continue  # skip contacts without any name
            full_name = f"{first_name} {last_name}".strip()

            # Extract emails
            email_list = [
                (e.get("value") or "").lower().strip()
                for e in (person.get("emailAddresses") or [])
                if e.get("value")
            ]

            # Extract phones
            phone_list = [
                (p.get("value") or "").strip()
                for p in (person.get("phoneNumbers") or [])
                if p.get("value")
            ]
            primary_email = email_list[0] if email_list else None
            primary_phone = phone_list[0] if phone_list else None

            # Dedup: google_contact_id → email → phone
            existing_contact_id = by_google_id.get(google_contact_id)
            if not existing_contact_id and primary_email:
                existing_contact_id = by_email.get(primary_email)
            if not existing_contact_id and primary_phone:
                norm = _normalize_phone(primary_phone)
                existing_contact_id = by_phone.get(norm) if norm else None

            if existing_contact_id:
                # Update google_contact_id linkage if missing
                await db.contacts.update_one(
                    {"id": existing_contact_id, "google_contact_id": None},
                    {"$set": {"google_contact_id": google_contact_id}},
                )
                # Backfill display name if the contact has none
                if full_name:
                    await db.contacts.update_one(
                        {
                            "id": existing_contact_id,
                            "$or": [{"name": None}, {"name": ""}, {"name": {"$exists": False}}],
                        },
                        {"$set": {
                            "name": full_name,
                            "first_name": first_name,
                            "last_name": last_name,
                        }},
                    )
                # Add any new emails
                for em in email_list:
                    if em and em not in by_email:
                        try:
                            await db.contact_emails.insert_one({
                                "contact_id": existing_contact_id,
                                "user_id": user_id,
                                "email": em,
                                "label": "google",
                                "created_at": _now_iso(),
                            })
                            by_email[em] = existing_contact_id
                        except Exception:
                            pass
                matched_count += 1
            else:
                # Create new contact
                import uuid
                contact_id = str(uuid.uuid4())
                now_iso = _now_iso()
                contact_doc = {
                    "id": contact_id,
                    "user_id": user_id,
                    "name": full_name,
                    "first_name": first_name,
                    "last_name": last_name,
                    "email": primary_email,
                    "phone": primary_phone,
                    "tag": None,
                    "notes": None,
                    "next_touch_date": None,
                    "google_contact_id": google_contact_id,
                    "google_task_id": None,
                    "google_task_list_id": None,
                    "archived_at": None,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
                try:
                    await db.contacts.insert_one(contact_doc)
                    # Register emails
                    for em in email_list:
                        if em:
                            try:
                                await db.contact_emails.insert_one({
                                    "contact_id": contact_id,
                                    "user_id": user_id,
                                    "email": em,
                                    "label": "google",
                                    "created_at": now_iso,
                                })
                                by_email[em] = contact_id
                            except Exception:
                                pass
                    if primary_phone:
                        norm = _normalize_phone(primary_phone)
                        if norm:
                            by_phone[norm] = contact_id
                    by_google_id[google_contact_id] = contact_id
                    new_count += 1
                except Exception as exc:
                    logger.warning("people_google_sync: insert contact error %s", exc)

        page_token = data.get("nextPageToken")
        if not page_token:
            break
        await asyncio.sleep(0.1)

    return {
        "status": "ok",
        "new": new_count,
        "matched": matched_count,
        "total_fetched": total_fetched,
    }


def _normalize_phone(phone: str) -> Optional[str]:
    """Strip non-digits for comparison; return None if fewer than 7 digits."""
    digits = "".join(c for c in phone if c.isdigit())
    return digits if len(digits) >= 7 else None


# ─── background loop ─────────────────────────────────────────────────────────

SYNC_INTERVAL_SEC = 30 * 60  # 30 minutes


async def run_people_sync_loop() -> None:
    """Background loop: sync Gmail + Calendar for all opted-in users.

    Runs on the leader worker only (gated by caller in server.py).
    Errors in individual users are caught and logged, never propagate.
    """
    while True:
        try:
            opted_in = await db.users.find(
                {
                    "enable_people": True,
                    "google_people_sync_enabled": True,
                },
                {"user_id": 1},
            ).to_list(length=5000)

            for row in opted_in:
                uid = row.get("user_id")
                if not uid:
                    continue
                try:
                    gmail_result = await sync_gmail_for_user(uid)
                    cal_result = await sync_calendar_for_user(uid)
                    if gmail_result.get("status") not in ("ok", "disabled", "no_contacts"):
                        logger.info(
                            "people_sync: gmail status=%s user=%s",
                            gmail_result.get("status"), uid,
                        )
                    if cal_result.get("status") not in ("ok", "disabled", "no_contacts"):
                        logger.info(
                            "people_sync: calendar status=%s user=%s",
                            cal_result.get("status"), uid,
                        )
                except Exception as exc:
                    logger.warning("people_sync: error for user=%s %s", uid, exc)

                await asyncio.sleep(1)  # pace between users

        except Exception as exc:
            logger.warning("people_sync_loop: outer error %s", exc)

        await asyncio.sleep(SYNC_INTERVAL_SEC)


async def start_people_sync_loop() -> None:
    """Entry point wired into _start_background_loops in server.py."""
    try:
        asyncio.create_task(run_people_sync_loop())
        logger.info("Started people Google sync loop")
    except Exception as exc:
        logger.warning("Could not start people Google sync loop: %s", exc)

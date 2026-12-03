"""Google Calendar sync for Sprint Plans (opt-in, best-effort).

Reuses each user's EXISTING Google write tokens (``db.google_tokens``), no new
scope and no re-consent. Maintains a rolling window of upcoming daily objectives
as solo calendar events, one per objective, kept idempotent through the
objective's stored ``google_event_id``. Disabling sync deletes the FUTURE events
(past events are kept as history).

Every Google call is wrapped: calendar is a convenience layer and must never
break the core plan flow, so failures are logged and swallowed.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import datetime, date, timedelta, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

import httpx

from db import db
from services.sprint_plan_readiness import sprint_plan_indexes_ready

logger = logging.getLogger(__name__)

WINDOW_DAYS = 14
TOPUP_INTERVAL_SEC = 6 * 3600
GCAL_BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
DEFAULT_SPRINT_TIME = "09:00"
DEFAULT_DURATION_MIN = 75


def _headers(access_token: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}


def _tz(tz_name: Optional[str]) -> timezone | ZoneInfo:
    if not tz_name:
        return timezone.utc
    try:
        return ZoneInfo(tz_name)
    except Exception:
        return timezone.utc


def _today(tz_name: Optional[str]) -> date:
    return datetime.now(_tz(tz_name)).date()


def _event_window(date_str: str, time_str: Optional[str], tz_name: Optional[str], duration_min: Optional[int]):
    """Return (start_dt, end_dt, tz_label) for an objective's calendar block."""
    y, m, d = (int(x) for x in date_str.split("-"))
    hh, mm = (int(x) for x in (time_str or DEFAULT_SPRINT_TIME).split(":"))
    tz = _tz(tz_name)
    start = datetime(y, m, d, hh, mm, tzinfo=tz)
    end = start + timedelta(minutes=int(duration_min or DEFAULT_DURATION_MIN))
    return start, end, (tz_name or "UTC")


def _describe(o: Dict[str, Any], plan: Dict[str, Any]) -> str:
    parts = []
    if o.get("definition_of_done"):
        parts.append(f"Done when: {o['definition_of_done']}")
    if o.get("why_today"):
        parts.append(o["why_today"])
    if plan.get("goal"):
        parts.append(f"\nGoal: {plan['goal']}")
    parts.append("\nvia UpSprint.io Sprint Plans")
    return "\n".join(parts)


def _event_body(o: Dict[str, Any], plan: Dict[str, Any], time_str: Optional[str], tz_name: Optional[str]) -> Dict[str, Any]:
    start, end, tz_label = _event_window(o["date"], time_str, tz_name, o.get("est_minutes"))
    return {
        "summary": f"Sprint: {(o.get('objective') or 'Commitment')[:200]}",
        "description": _describe(o, plan),
        "start": {"dateTime": start.isoformat(), "timeZone": tz_label},
        "end": {"dateTime": end.isoformat(), "timeZone": tz_label},
        "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": 10}]},
        "extendedProperties": {
            "private": {
                "ultradia_plan_id": str(plan.get("plan_id") or ""),
                "ultradia_objective_set_id": str(
                    o.get("objective_set_id") or "__legacy__"
                ),
                "ultradia_objective_id": str(o.get("objective_id") or ""),
            }
        },
    }


def _event_identity(
    plan_id: str,
    user_id: str,
    objective: Dict[str, Any],
) -> str:
    """A Google-compatible, deterministic event ID for crash-safe inserts."""
    raw = "\x1f".join((
        user_id,
        plan_id,
        str(objective.get("objective_set_id") or "__legacy__"),
        str(objective.get("objective_id") or ""),
    ))
    # Google event IDs accept base32hex characters; lowercase hex is a subset.
    return "u" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def calendar_connected(user_id: str) -> bool:
    """True when the user has Google tokens we can use to write to their calendar.
    Checks google_tokens (Tasks/Calendar-sync flow) first, then db.users (main OAuth
    login flow, the two token stores were separate by design)."""
    tokens = await db.google_tokens.find_one({"user_id": user_id}, {"_id": 0})
    if tokens and (tokens.get("access_token") or tokens.get("refresh_token")):
        return True
    user = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "user_id": 1, "google_access_token": 1, "google_refresh_token": 1,
         "google_granted_scopes": 1},
    )
    if not (user and (user.get("google_access_token") or user.get("google_refresh_token"))):
        return False
    # A sign-in-only token can't write events: report "not connected" so the
    # plan shows its Connect Google prompt, which requests Calendar access.
    from services.google_scopes import missing_scope
    return not await missing_scope(db, user, "calendar")


async def _access_token(user_id: str) -> Optional[str]:
    """Return a usable access token, refreshing if expired. None if unavailable.
    Checks google_tokens first, then db.users (main Google OAuth login flow)."""
    tokens = await db.google_tokens.find_one({"user_id": user_id}, {"_id": 0})
    if tokens:
        access = tokens.get("access_token")
        needs_refresh = False
        expires_at = tokens.get("expires_at")
        if expires_at:
            try:
                exp = datetime.fromisoformat(expires_at)
                if exp.tzinfo is None:
                    exp = exp.replace(tzinfo=timezone.utc)
                if exp <= datetime.now(timezone.utc) + timedelta(seconds=60):
                    needs_refresh = True
            except Exception:
                needs_refresh = False
        if (not access or needs_refresh) and tokens.get("refresh_token"):
            try:
                from server import refresh_google_token  # lazy: avoids circular import
                tokens = await refresh_google_token(user_id, tokens)
                access = tokens.get("access_token")
            except Exception as e:
                logger.info(f"sprint-plan calendar token refresh failed: {e}")
        return access
    return await _access_token_from_users(user_id)


async def _access_token_from_users(user_id: str) -> Optional[str]:
    """Get/refresh a Google access token from the db.users document (main OAuth flow)."""
    import os
    user = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "google_access_token": 1, "google_refresh_token": 1, "google_token_expires_at": 1},
    )
    if not user:
        return None
    access = user.get("google_access_token")
    refresh = user.get("google_refresh_token")
    if not access and not refresh:
        return None
    needs_refresh = not access
    if access:
        expires_at = user.get("google_token_expires_at")
        if expires_at:
            try:
                exp = datetime.fromisoformat(expires_at)
                if exp.tzinfo is None:
                    exp = exp.replace(tzinfo=timezone.utc)
                if exp <= datetime.now(timezone.utc) + timedelta(seconds=60):
                    needs_refresh = True
            except Exception:
                pass
    if needs_refresh and refresh:
        client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
        client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "")
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "refresh_token": refresh,
                        "grant_type": "refresh_token",
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    access = data.get("access_token", access)
                    expires_in = data.get("expires_in", 3600)
                    await db.users.update_one(
                        {"user_id": user_id},
                        {"$set": {
                            "google_access_token": access,
                            "google_token_expires_at": (
                                datetime.now(timezone.utc) + timedelta(seconds=expires_in)
                            ).isoformat(),
                        }},
                    )
        except Exception as e:
            logger.info(f"sprint-plan calendar user-token refresh failed: {e}")
    return access


async def _force_refresh(user_id: str) -> Optional[str]:
    """Force a token refresh after Google returns 401/403 (the access token can be
    stale even when ``expires_at`` looks valid). None when no refresh is possible."""
    tokens = await db.google_tokens.find_one({"user_id": user_id}, {"_id": 0})
    if tokens and tokens.get("refresh_token"):
        try:
            from server import refresh_google_token  # lazy: avoids circular import
            tokens = await refresh_google_token(user_id, tokens)
            return tokens.get("access_token")
        except Exception as e:
            logger.info(f"sprint-plan calendar forced token refresh failed: {e}")
            return None
    import os
    user = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "google_refresh_token": 1},
    )
    if not user or not user.get("google_refresh_token"):
        return None
    client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
    client_secret = os.environ.get("GOOGLE_CLIENT_SECRET", "")
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "refresh_token": user["google_refresh_token"],
                    "grant_type": "refresh_token",
                },
            )
            if resp.status_code == 200:
                data = resp.json()
                access = data.get("access_token")
                expires_in = data.get("expires_in", 3600)
                await db.users.update_one(
                    {"user_id": user_id},
                    {"$set": {
                        "google_access_token": access,
                        "google_token_expires_at": (
                            datetime.now(timezone.utc) + timedelta(seconds=expires_in)
                        ).isoformat(),
                    }},
                )
                return access
    except Exception as e:
        logger.info(f"sprint-plan calendar forced user-token refresh failed: {e}")
    return None


def _retry_after_seconds(resp: "httpx.Response", default: float = 2.0, cap: float = 30.0) -> float:
    """Seconds to back off before retrying a 429, honoring Retry-After when set."""
    ra = resp.headers.get("Retry-After")
    if ra:
        try:
            return max(0.0, min(float(ra), cap))
        except Exception:
            pass
    return default


async def _gcal_request(client, method: str, url: str, user_id: str, access: str, json: Optional[dict] = None):
    """One Google Calendar HTTP call with bounded resilience: a single
    refresh-token-and-retry on 401/403, and a single backoff-and-retry on 429
    (rate limit). Returns ``(response, access)`` so callers reuse a refreshed
    token for the rest of the batch."""
    resp = await client.request(method, url, headers=_headers(access), json=json)
    if resp.status_code in (401, 403):
        new_access = await _force_refresh(user_id)
        if new_access and new_access != access:
            access = new_access
            resp = await client.request(method, url, headers=_headers(access), json=json)
    if resp.status_code == 429:
        await asyncio.sleep(_retry_after_seconds(resp))
        resp = await client.request(method, url, headers=_headers(access), json=json)
    return resp, access


async def _store_event_id(
    plan_id: str,
    objective_id: str,
    event_id: Optional[str],
    *,
    objective_set_id: Optional[str] = None,
    legacy_only: bool = False,
) -> None:
    objective_filter: Dict[str, Any] = {
        "objective_id": objective_id,
        "plan_id": plan_id,
    }
    if objective_set_id:
        objective_filter["objective_set_id"] = objective_set_id
    elif legacy_only:
        objective_filter["objective_set_id"] = {"$exists": False}
    await db.sprint_plan_objectives.update_one(
        objective_filter,
        {"$set": {"google_event_id": event_id}},
    )


async def _plan_owns_objective_set(
    plan_id: str,
    user_id: str,
    objective_set_id: Optional[str],
    legacy_only: bool,
) -> bool:
    plan_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user_id,
        "status": "active",
        "settings.calendar_sync_enabled": True,
    }
    if objective_set_id:
        plan_filter["active_objective_set_id"] = objective_set_id
    elif legacy_only:
        plan_filter["active_objective_set_id"] = {"$exists": False}
    else:
        return False
    return bool(await db.sprint_plans.find_one(plan_filter, {"_id": 1}))


async def _queue_set_cleanup(
    plan_id: str,
    user_id: str,
    objective_set_id: Optional[str],
    legacy_only: bool,
) -> None:
    marker = objective_set_id if objective_set_id else "__legacy__"
    if not objective_set_id and not legacy_only:
        return
    await db.sprint_plans.update_one(
        {"plan_id": plan_id, "user_id": user_id},
        {"$addToSet": {"calendar_cleanup_pending_set_ids": marker}},
    )


async def _record_created_event(
    client: httpx.AsyncClient,
    *,
    plan_id: str,
    user_id: str,
    objective_id: str,
    event_id: str,
    access: str,
    objective_set_id: Optional[str],
    legacy_only: bool,
) -> tuple[bool, str]:
    """Store a created ID, then remove it if its objective set lost ownership."""
    if not event_id:
        return False, access
    await _store_event_id(
        plan_id,
        objective_id,
        event_id,
        objective_set_id=objective_set_id,
        legacy_only=legacy_only,
    )
    if await _plan_owns_objective_set(
        plan_id, user_id, objective_set_id, legacy_only
    ):
        return True, access

    resp, access = await _gcal_request(
        client,
        "DELETE",
        f"{GCAL_BASE}/{event_id}",
        user_id,
        access,
    )
    if resp.status_code < 400 or resp.status_code in (404, 410):
        await _store_event_id(
            plan_id,
            objective_id,
            None,
            objective_set_id=objective_set_id,
            legacy_only=legacy_only,
        )
    else:
        await _queue_set_cleanup(
            plan_id, user_id, objective_set_id, legacy_only
        )
    return False, access


async def sync_plan_window(plan_id: str, user: Dict[str, Any], days: int = WINDOW_DAYS) -> Dict[str, Any]:
    """Insert/patch calendar events for every PENDING objective in the rolling
    window [today, today+days]. Idempotent via stored ``google_event_id``."""
    from services.freemium import has_pro_access
    if not await has_pro_access(user, db):
        return {"created": 0, "updated": 0, "skipped": 0, "status": "pro_required"}
    user_id = user["user_id"]
    plan = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user_id}, {"_id": 0})
    if not plan or not (plan.get("settings") or {}).get("calendar_sync_enabled"):
        return {"created": 0, "updated": 0, "skipped": 0}
    access = await _access_token(user_id)
    if not access:
        return {"created": 0, "updated": 0, "skipped": 0, "error": "no_token"}

    settings = plan.get("settings") or {}
    tz_name = settings.get("time_zone") or user.get("timezone")
    time_str = settings.get("default_sprint_time") or DEFAULT_SPRINT_TIME
    today = _today(tz_name)
    window_end = today + timedelta(days=days)

    objective_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user_id,
        "status": "pending",
    }
    legacy_only = "active_objective_set_id" not in plan
    active_set_id = plan.get("active_objective_set_id")
    if not legacy_only:
        objective_filter["objective_set_id"] = active_set_id if active_set_id else {"$in": []}
    else:
        objective_filter["objective_set_id"] = {"$exists": False}
    objs = await db.sprint_plan_objectives.find(
        objective_filter, {"_id": 0}
    ).to_list(length=None)

    created = updated = skipped = 0
    async with httpx.AsyncClient(timeout=15) as client:
        for o in objs:
            ds = o.get("date")
            if not ds:
                continue
            try:
                od = date.fromisoformat(ds)
            except Exception:
                continue
            if od < today or od > window_end:
                continue
            body = _event_body(o, plan, time_str, tz_name)
            try:
                if not await _plan_owns_objective_set(
                    plan_id, user_id, active_set_id, legacy_only
                ):
                    skipped += 1
                    continue
                event_id = o.get("google_event_id")
                if event_id:
                    resp, access = await _gcal_request(client, "PATCH", f"{GCAL_BASE}/{event_id}", user_id, access, body)
                    if resp.status_code == 404:  # event was deleted out-of-band → recreate
                        if not await _plan_owns_objective_set(
                            plan_id, user_id, active_set_id, legacy_only
                        ):
                            skipped += 1
                            continue
                        created_id = _event_identity(plan_id, user_id, o)
                        resp, access = await _gcal_request(
                            client,
                            "POST",
                            GCAL_BASE,
                            user_id,
                            access,
                            {**body, "id": created_id},
                        )
                        if resp.status_code == 409:
                            resp, access = await _gcal_request(
                                client,
                                "PATCH",
                                f"{GCAL_BASE}/{created_id}",
                                user_id,
                                access,
                                body,
                            )
                        if resp.status_code < 400:
                            accepted, access = await _record_created_event(
                                client,
                                plan_id=plan_id,
                                user_id=user_id,
                                objective_id=o["objective_id"],
                                event_id=created_id,
                                access=access,
                                objective_set_id=active_set_id,
                                legacy_only=legacy_only,
                            )
                            created += int(accepted)
                            skipped += int(not accepted)
                        else:
                            skipped += 1
                    elif resp.status_code < 400:
                        if await _plan_owns_objective_set(
                            plan_id, user_id, active_set_id, legacy_only
                        ):
                            updated += 1
                        else:
                            await _store_event_id(
                                plan_id,
                                o["objective_id"],
                                event_id,
                                objective_set_id=active_set_id,
                                legacy_only=legacy_only,
                            )
                            await _queue_set_cleanup(
                                plan_id, user_id, active_set_id, legacy_only
                            )
                            skipped += 1
                    else:
                        skipped += 1
                        logger.info(f"gcal patch failed {resp.status_code}: {resp.text[:200]}")
                else:
                    created_id = _event_identity(plan_id, user_id, o)
                    resp, access = await _gcal_request(
                        client,
                        "POST",
                        GCAL_BASE,
                        user_id,
                        access,
                        {**body, "id": created_id},
                    )
                    if resp.status_code == 409:
                        resp, access = await _gcal_request(
                            client,
                            "PATCH",
                            f"{GCAL_BASE}/{created_id}",
                            user_id,
                            access,
                            body,
                        )
                    if resp.status_code < 400:
                        accepted, access = await _record_created_event(
                            client,
                            plan_id=plan_id,
                            user_id=user_id,
                            objective_id=o["objective_id"],
                            event_id=created_id,
                            access=access,
                            objective_set_id=active_set_id,
                            legacy_only=legacy_only,
                        )
                        created += int(accepted)
                        skipped += int(not accepted)
                    else:
                        skipped += 1
                        logger.info(f"gcal insert failed {resp.status_code}: {resp.text[:200]}")
            except Exception as e:
                skipped += 1
                logger.info(f"gcal sync error for objective {o.get('objective_id')}: {e}")
    return {"created": created, "updated": updated, "skipped": skipped}


async def sync_objective_event(plan_id: str, objective_id: str, user: Dict[str, Any]) -> None:
    """Keep ONE objective's event in step with its status: pending → upsert into
    the window; done/skipped → remove the event. Best-effort, never raises."""
    from services.freemium import has_pro_access
    if not await has_pro_access(user, db):
        return
    user_id = user["user_id"]
    plan = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user_id}, {"_id": 0})
    if not plan or not (plan.get("settings") or {}).get("calendar_sync_enabled"):
        return
    objective_filter: Dict[str, Any] = {
        "objective_id": objective_id,
        "plan_id": plan_id,
        "user_id": user_id,
    }
    legacy_only = "active_objective_set_id" not in plan
    active_set_id = plan.get("active_objective_set_id")
    if not legacy_only:
        objective_filter["objective_set_id"] = active_set_id if active_set_id else {"$in": []}
    else:
        objective_filter["objective_set_id"] = {"$exists": False}
    o = await db.sprint_plan_objectives.find_one(objective_filter, {"_id": 0})
    if not o:
        return
    access = await _access_token(user_id)
    if not access:
        return
    settings = plan.get("settings") or {}
    tz_name = settings.get("time_zone") or user.get("timezone")
    time_str = settings.get("default_sprint_time") or DEFAULT_SPRINT_TIME
    event_id = o.get("google_event_id")

    async with httpx.AsyncClient(timeout=15) as client:
        try:
            if o.get("status") == "pending":
                if not await _plan_owns_objective_set(
                    plan_id, user_id, active_set_id, legacy_only
                ):
                    return
                body = _event_body(o, plan, time_str, tz_name)
                if event_id:
                    resp, access = await _gcal_request(client, "PATCH", f"{GCAL_BASE}/{event_id}", user_id, access, body)
                    if resp.status_code == 404:
                        if not await _plan_owns_objective_set(
                            plan_id, user_id, active_set_id, legacy_only
                        ):
                            return
                        created_id = _event_identity(plan_id, user_id, o)
                        resp, access = await _gcal_request(
                            client,
                            "POST",
                            GCAL_BASE,
                            user_id,
                            access,
                            {**body, "id": created_id},
                        )
                        if resp.status_code == 409:
                            resp, access = await _gcal_request(
                                client,
                                "PATCH",
                                f"{GCAL_BASE}/{created_id}",
                                user_id,
                                access,
                                body,
                            )
                        if resp.status_code < 400:
                            await _record_created_event(
                                client,
                                plan_id=plan_id,
                                user_id=user_id,
                                objective_id=objective_id,
                                event_id=created_id,
                                access=access,
                                objective_set_id=active_set_id,
                                legacy_only=legacy_only,
                            )
                else:
                    created_id = _event_identity(plan_id, user_id, o)
                    resp, access = await _gcal_request(
                        client,
                        "POST",
                        GCAL_BASE,
                        user_id,
                        access,
                        {**body, "id": created_id},
                    )
                    if resp.status_code == 409:
                        resp, access = await _gcal_request(
                            client,
                            "PATCH",
                            f"{GCAL_BASE}/{created_id}",
                            user_id,
                            access,
                            body,
                        )
                    if resp.status_code < 400:
                        await _record_created_event(
                            client,
                            plan_id=plan_id,
                            user_id=user_id,
                            objective_id=objective_id,
                            event_id=created_id,
                            access=access,
                            objective_set_id=active_set_id,
                            legacy_only=legacy_only,
                        )
            elif event_id:  # done/skipped → take it off the calendar
                resp, access = await _gcal_request(client, "DELETE", f"{GCAL_BASE}/{event_id}", user_id, access)
                if resp.status_code < 400 or resp.status_code in (404, 410):
                    await _store_event_id(plan_id, objective_id, None)
        except Exception as e:
            logger.info(f"gcal single-objective sync error: {e}")


async def clear_future_events(
    plan_id: str,
    user: Dict[str, Any],
    *,
    objective_set_id: Optional[str] = None,
    legacy_only: bool = False,
) -> Dict[str, Any]:
    """Delete future/today events and keep IDs until deletion is confirmed."""
    user_id = user["user_id"]
    plan = await db.sprint_plans.find_one({"plan_id": plan_id, "user_id": user_id}, {"_id": 0})
    tz_name = ((plan or {}).get("settings") or {}).get("time_zone") or user.get("timezone")
    today = _today(tz_name)
    objective_filter: Dict[str, Any] = {
        "plan_id": plan_id,
        "user_id": user_id,
    }
    if objective_set_id:
        objective_filter["objective_set_id"] = objective_set_id
    elif legacy_only:
        objective_filter["objective_set_id"] = {"$exists": False}
    objs = await db.sprint_plan_objectives.find(
        objective_filter, {"_id": 0}
    ).to_list(length=None)
    access = await _access_token(user_id)
    removed = 0
    skipped = 0

    async def _forget(objective_id: str):
        await _store_event_id(plan_id, objective_id, None)

    if not access:
        retryable = 0
        for o in objs:
            ds = o.get("date")
            try:
                if ds and date.fromisoformat(ds) < today:
                    continue
            except Exception:
                pass
            retryable += 1
        return {"removed": 0, "skipped": retryable, "error": "no_token"}

    async with httpx.AsyncClient(timeout=15) as client:
        for o in objs:
            ds = o.get("date")
            try:
                if ds and date.fromisoformat(ds) < today:
                    continue  # keep past events as history
            except Exception:
                pass
            try:
                event_id = o.get("google_event_id") or _event_identity(
                    plan_id, user_id, o
                )
                resp, access = await _gcal_request(client, "DELETE", f"{GCAL_BASE}/{event_id}", user_id, access)
                if resp.status_code < 400 or resp.status_code in (404, 410):
                    # Only forget the id once the event is confirmed gone (deleted,
                    # or already 404/410). On a transient failure keep the id so a
                    # later cleanup can retry instead of orphaning the event.
                    removed += 1
                    await _forget(o["objective_id"])
                else:
                    skipped += 1
                    logger.info(f"gcal delete failed {resp.status_code}: keeping event id for retry")
            except Exception as e:
                skipped += 1
                logger.info(f"gcal delete error: {e}")
    return {"removed": removed, "skipped": skipped}


async def topup_all() -> int:
    """Daily maintenance: extend the rolling window for every plan with sync on,
    so objectives entering the window get events. Returns total events created."""
    # The scheduler can start before the background index migration finishes.
    # Sync writes external events and google_event_id, so do not even read plans
    # while migrations are pending or failed.
    if not sprint_plan_indexes_ready():
        return 0
    plans = await db.sprint_plans.find(
        {
            "record_type": {"$ne": "sprint_plan_capacity_slot"},
            "status": "active",
            "settings.calendar_sync_enabled": True,
        }, {"_id": 0}
    ).to_list(length=None)
    total = 0
    for p in plans:
        user = await db.users.find_one({"user_id": p["user_id"]}, {"_id": 0})
        if not user:
            continue
        try:
            r = await sync_plan_window(p["plan_id"], user)
            total += r.get("created", 0)
        except Exception as e:
            logger.info(f"calendar topup failed for plan {p.get('plan_id')}: {e}")
    return total


async def run_calendar_topup_loop() -> None:
    """Leader-gated background loop (registered in server.py). Wakes every few
    hours to top up the rolling calendar window for all opted-in plans."""
    while True:
        try:
            n = await topup_all()
            if n:
                logger.info(f"Sprint Plans calendar top-up created {n} event(s)")
        except Exception as e:
            logger.info(f"calendar topup loop error: {e}")
        await asyncio.sleep(TOPUP_INTERVAL_SEC)

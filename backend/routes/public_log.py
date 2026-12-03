"""Opt-in public work log ("work in public").

Members can publish a small, read-only page at ``/log/<handle>`` that shows
their Sprint streak, recent Sprint counts, focus hours and (only when they
also opt in) the finish lines they marked Done.

Storage
-------
``users.preferences.public_log = {"enabled": bool, "handle": str,
"show_finish_lines": bool}``. Everything is off by default.

Handles are unique across members. Uniqueness is enforced by the
``public_log_handles`` collection whose ``_id`` *is* the handle, so the
built-in ``_id`` unique index makes a concurrent double-claim impossible.

Endpoints
---------
* ``GET  /api/profile/public-log``  (signed in) current settings + public URL
* ``PUT  /api/profile/public-log``  (signed in) update settings / claim handle
* ``GET  /api/public/log/{handle}`` (no auth)   the public, PII-free payload

``/api/profile/`` is exempt from the ended-trial gate, so Free members can
manage the setting. This router is mounted before the legacy ``api_router``
so ``/api/profile/public-log`` is matched before ``/api/profile/{user_id}``.
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import string
import unicodedata
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from db import db
from routes.teams import _get_user
from services.sprint_days import user_day

router = APIRouter(tags=["public-log"])

HANDLE_MIN = 3
HANDLE_MAX = 30
# Lowercase letters, digits and single hyphens; never starts/ends with "-".
HANDLE_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$")
RESERVED_HANDLES = frozenset({
    "about", "account", "admin", "administrator", "api", "app", "auth", "billing",
    "blog", "circles", "community", "dashboard", "help", "home", "log", "login",
    "logout", "me", "null", "official", "pricing", "privacy", "profile", "public",
    "root", "settings", "signup", "staff", "support", "system", "team", "terms",
    "ultradia", "undefined", "upsprint", "www",
})
FINISH_LINES_LIMIT = 20
FINISH_LINE_MAX_CHARS = 280
GRID_DAYS = 30
STREAK_LOOKBACK_DAYS = 730
# Successful public responses may be cached briefly; turning the log off
# therefore takes effect within about a minute at any shared cache.
PUBLIC_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300"


class HandleError(ValueError):
    """Raised with a member-facing message when a handle is not allowed."""


def normalize_handle(raw: Any) -> str:
    return str(raw or "").strip().lower()


def validate_handle(raw: Any) -> str:
    """Return the normalized handle or raise ``HandleError``."""
    handle = normalize_handle(raw)
    if len(handle) < HANDLE_MIN or len(handle) > HANDLE_MAX:
        raise HandleError(f"Use {HANDLE_MIN}–{HANDLE_MAX} characters.")
    if not HANDLE_RE.match(handle):
        raise HandleError(
            "Use lowercase letters, numbers and hyphens, starting and ending with a letter or number."
        )
    if "--" in handle:
        raise HandleError("Use single hyphens only.")
    if handle in RESERVED_HANDLES:
        raise HandleError("That handle is reserved. Try another.")
    return handle


def first_name(name: Any) -> str:
    parts = str(name or "").strip().split()
    return parts[0][:40] if parts else "A member"


def _slug(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", ascii_text.lower())


def suggestion_base(user: Dict[str, Any]) -> str:
    base = _slug(first_name(user.get("name")) if user.get("name") else "")[:20]
    return base if len(base) >= 2 else "sprinter"


def _suffix(seed: str) -> str:
    return hashlib.sha256(seed.encode()).hexdigest()[:4]


def public_log_settings(user: Dict[str, Any]) -> Dict[str, Any]:
    stored = ((user.get("preferences") or {}).get("public_log") or {})
    return {
        "enabled": stored.get("enabled") is True,
        "handle": normalize_handle(stored.get("handle")) or None,
        "show_finish_lines": stored.get("show_finish_lines") is True,
    }


def public_base_url() -> str:
    return (os.environ.get("PUBLIC_APP_URL") or "https://upsprint.io").rstrip("/")


async def _handle_owner(handle: str) -> Optional[str]:
    claim = await db.public_log_handles.find_one({"_id": handle}, {"user_id": 1})
    return claim.get("user_id") if claim else None


async def suggest_handle(user: Dict[str, Any]) -> str:
    """First name + short suffix, stable per member, avoiding taken handles."""
    base = suggestion_base(user)
    candidates = [f"{base}-{_suffix(str(user.get('user_id')))}"]
    alphabet = string.ascii_lowercase + string.digits
    candidates += [f"{base}-{''.join(secrets.choice(alphabet) for _ in range(5))}" for _ in range(5)]
    for candidate in candidates:
        owner = await _handle_owner(candidate)
        if owner in (None, user.get("user_id")):
            return candidate
    return candidates[-1]


def _settings_response(settings: Dict[str, Any], suggested: str) -> Dict[str, Any]:
    handle = settings["handle"]
    path = f"/log/{handle}" if handle else None
    return {
        **settings,
        "suggested_handle": suggested,
        "path": path,
        "public_url": f"{public_base_url()}{path}" if path else None,
    }


@router.get("/api/profile/public-log")
async def get_public_log_settings(request: Request):
    user = await _get_user(request)
    settings = public_log_settings(user)
    suggested = settings["handle"] or await suggest_handle(user)
    return _settings_response(settings, suggested)


class PublicLogUpdate(BaseModel):
    enabled: bool
    handle: Optional[str] = Field(default=None, max_length=64)
    show_finish_lines: bool = False


async def _claim(handle: str, user_id: str) -> None:
    try:
        await db.public_log_handles.insert_one({
            "_id": handle, "user_id": user_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    except DuplicateKeyError:
        if await _handle_owner(handle) != user_id:
            raise HTTPException(409, "That handle is taken. Try another.")


@router.put("/api/profile/public-log")
async def update_public_log_settings(body: PublicLogUpdate, request: Request):
    user = await _get_user(request)
    user_id = user["user_id"]
    current = public_log_settings(user)
    requested = body.handle if body.handle is not None and body.handle.strip() else None
    handle: Optional[str] = None
    if requested or current["handle"] or body.enabled:
        raw = requested or current["handle"] or await suggest_handle(user)
        try:
            handle = validate_handle(raw)
        except HandleError as exc:
            raise HTTPException(422, str(exc))
        await _claim(handle, user_id)

    settings = {
        "enabled": body.enabled,
        "handle": handle,
        "show_finish_lines": body.show_finish_lines,
    }
    stored = {**settings, "updated_at": datetime.now(timezone.utc).isoformat()}
    if isinstance(user.get("preferences"), dict):
        update = {"preferences.public_log": stored}
    else:
        # A null/missing preferences field cannot take a dotted $set.
        update = {"preferences": {"public_log": stored}}
    await db.users.update_one({"user_id": user_id}, {"$set": update})
    old = current["handle"]
    if old and old != handle:
        # Release the previous handle only when it is still ours.
        await db.public_log_handles.delete_one({"_id": old, "user_id": user_id})
    return _settings_response(settings, handle or await suggest_handle(user))


# ---------------------------------------------------------------------------
# Public payload
# ---------------------------------------------------------------------------

def _parse_day(value: Any) -> Optional[date]:
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None


def compute_streak(days: Iterable[Any], today: date) -> int:
    """Consecutive days with a completed Sprint ending today or yesterday."""
    have = {d for d in (_parse_day(v) for v in days) if d}
    cursor = today if today in have else today - timedelta(days=1)
    streak = 0
    while cursor in have:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def summarize(logs: List[Dict[str, Any]], today: date) -> Dict[str, Any]:
    """Counts for the week (Mon–today), last 30 days and the 30-day dot grid."""
    week_start = today - timedelta(days=today.weekday())
    window_start = today - timedelta(days=GRID_DAYS - 1)
    per_day: Dict[date, int] = {}
    minutes = 0
    week = 0
    for log in logs:
        day = _parse_day(log.get("date"))
        if not day or day > today or day < window_start:
            continue
        per_day[day] = per_day.get(day, 0) + 1
        if day >= week_start:
            week += 1
        try:
            minutes += max(0, min(180, int(log.get("duration_minutes") or 0)))
        except (TypeError, ValueError):
            pass
    grid = [
        {"date": (window_start + timedelta(days=i)).isoformat(),
         "sprints": per_day.get(window_start + timedelta(days=i), 0)}
        for i in range(GRID_DAYS)
    ]
    return {
        "sprints_this_week": week,
        "sprints_last_30_days": sum(per_day.values()),
        "focus_hours_last_30_days": round(minutes / 60, 1),
        "days": grid,
    }


async def build_public_log(handle: str) -> Optional[Dict[str, Any]]:
    owner = await _handle_owner(handle)
    if not owner:
        return None
    user = await db.users.find_one(
        {"user_id": owner},
        {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "timezone": 1, "preferences": 1},
    )
    if not user:
        return None
    settings = public_log_settings(user)
    if not settings["enabled"] or settings["handle"] != handle:
        return None

    today = date.fromisoformat(user_day(user))
    streak_days = await db.sprint_logs.distinct("date", {
        "user_id": owner, "completed": True,
        "date": {"$gte": (today - timedelta(days=STREAK_LOOKBACK_DAYS)).isoformat()},
    })
    window_start = (today - timedelta(days=GRID_DAYS - 1)).isoformat()
    recent = await db.sprint_logs.find(
        {"user_id": owner, "completed": True, "date": {"$gte": window_start}},
        {"_id": 0, "date": 1, "duration_minutes": 1},
    ).to_list(2000)
    finished = await db.sprint_day_sessions.count_documents({
        "user_id": owner, "result": "done", "date": {"$gte": window_start},
    })

    finish_lines: List[Dict[str, str]] = []
    if settings["show_finish_lines"]:
        rows = await db.sprint_day_sessions.find(
            {"user_id": owner, "result": "done"},
            {"_id": 0, "intention": 1, "date": 1},
        ).sort([("date", -1), ("ordinal", -1)]).limit(FINISH_LINES_LIMIT).to_list(FINISH_LINES_LIMIT)
        for row in rows:
            text = " ".join(str(row.get("intention") or "").split())[:FINISH_LINE_MAX_CHARS]
            if text:
                finish_lines.append({"text": text, "date": str(row.get("date") or "")[:10]})

    picture = user.get("picture")
    return {
        "handle": handle,
        "first_name": first_name(user.get("name")),
        "avatar_url": picture if isinstance(picture, str) and picture else None,
        "streak_days": compute_streak(streak_days, today),
        **summarize(recent, today),
        "finished_last_30_days": finished,
        "finish_lines_visible": settings["show_finish_lines"],
        "finish_lines": finish_lines,
    }


@router.get("/api/public/log/{handle}")
async def public_log(handle: str, response: Response):
    """PUBLIC, unauthenticated. Only what the member opted in to publish."""
    normalized = normalize_handle(handle)
    payload = None
    if HANDLE_RE.match(normalized) and HANDLE_MIN <= len(normalized) <= HANDLE_MAX:
        payload = await build_public_log(normalized)
    if payload is None:
        raise HTTPException(404, "This work log is not public.",
                            headers={"Cache-Control": "no-store"})
    response.headers["Cache-Control"] = PUBLIC_CACHE_CONTROL
    return payload

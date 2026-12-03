"""Timezone resolution for the time-of-day capacity feature.

The capacity feature must never state a confident band computed against a guessed
timezone. The old code silently defaulted to America/New_York, which quietly
mislabelled everyone outside US Eastern. Resolution order:

  1. A valid IANA timezone already stored on the user. In practice this is seeded
     from the browser (the app auto-POSTs the device timezone on load) or set
     from Google Calendar / manually, so it doubles as the GCal-then-browser
     resolution the change order asks for.
  2. A valid IANA timezone hinted this request (browser). Self-healing: the
     caller persists it so future requests, including background ones, are right.
  3. None. The caller treats timezone as a required setup item: low_confidence
     plus a neutral message plus a prompt to set it. We never guess Eastern.

Pure resolution (resolve_capacity_timezone) is separated from the DB write
(persist_browser_timezone) so the logic stays trivially testable.
"""

from __future__ import annotations

from typing import Any, Dict, Optional, Tuple


def valid_timezone(name: Any) -> Optional[str]:
    """Return the trimmed IANA name if it is a real timezone, else None."""
    if not name or not isinstance(name, str):
        return None
    candidate = name.strip()
    if not candidate:
        return None
    try:
        from zoneinfo import ZoneInfo

        ZoneInfo(candidate)
        return candidate
    except Exception:
        return None


def resolve_capacity_timezone(
    user: Dict[str, Any],
    browser_tz: Optional[str] = None,
) -> Tuple[Optional[str], str]:
    """Resolve the user's IANA timezone for the capacity feature.

    Returns (tz_name_or_None, source) where source is "user", "browser" or
    "none". Pure: never writes (see persist_browser_timezone for the self-heal).
    """
    stored = valid_timezone((user or {}).get("timezone"))
    if stored:
        return stored, "user"
    hinted = valid_timezone(browser_tz)
    if hinted:
        return hinted, "browser"
    return None, "none"


async def persist_browser_timezone(
    db,
    user: Dict[str, Any],
    browser_tz: Optional[str],
) -> None:
    """Self-heal: store a valid browser timezone when the user has none.

    Best-effort and never raises. Does not overwrite an existing stored value, so
    a manual or calendar-sourced timezone is never clobbered by a browser hint.
    """
    if not user:
        return
    if valid_timezone(user.get("timezone")):
        return
    tz = valid_timezone(browser_tz)
    if not tz:
        return
    try:
        from datetime import datetime, timezone as _tz

        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"timezone": tz, "timezone_updated_at": datetime.now(_tz.utc).isoformat()}},
        )
        user["timezone"] = tz
    except Exception:
        pass

"""
Auto Daily Calendar Analysis

Runs every morning at 6am (user-local time) for users with Google Calendar
connected. Stores the result in the `daily_analyses` collection so the
dashboard can show a "Pete read your day" card without recomputing.
"""

import asyncio
import logging
import os
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List
from zoneinfo import ZoneInfo

# Allow running both as a module and standalone
sys.path.insert(0, "/app/backend")

logger = logging.getLogger(__name__)

from db import db as _db


async def get_users_for_daily_analysis_at_6am() -> List[Dict[str, Any]]:
    """Return users where it's currently 6am local time AND Google is connected."""
    utc_now = datetime.now(timezone.utc)
    users = await _db.users.find(
        {
            "google_access_token": {"$exists": True, "$nin": [None, ""]},
            "$or": [
                {"notifications.daily_analysis": True},
                {"notifications.daily_analysis": {"$exists": False}},  # default on
            ],
        },
        {"_id": 0},
    ).to_list(1000)

    out = []
    for u in users:
        tz_str = u.get("timezone", "America/New_York")
        try:
            local = utc_now.astimezone(ZoneInfo(tz_str))
            if local.hour == 6:
                out.append(u)
        except Exception:
            continue
    return out


async def run_daily_analysis_for_user(user: Dict[str, Any]) -> bool:
    """Run a single day's analysis for the user and persist the result."""
    user_id = user.get("user_id")
    if not user_id:
        return False

    try:
        # Lazy imports, these touch FastAPI/Google libs.
        from server_legacy_routes import (
            get_google_calendar_service,
            _basic_classify_events,
        )
        from services.weekly_analysis import analyze_weekly_calendar

        tz_str = user.get("timezone", "America/New_York")
        tz = ZoneInfo(tz_str)
        local_now = datetime.now(timezone.utc).astimezone(tz)
        today_str = local_now.strftime("%Y-%m-%d")

        # Skip if we already produced today's analysis for this user.
        existing = await _db.daily_analyses.find_one(
            {"user_id": user_id, "date": today_str}, {"_id": 0}
        )
        if existing:
            return False

        try:
            service = await get_google_calendar_service(user)
        except Exception as e:
            logger.info(f"Skip daily analysis (no Google) for {user.get('email')}: {e}")
            return False

        # Build local-day window
        import pytz  # service code already uses pytz consistently
        py_tz = pytz.timezone(tz_str)
        start_dt = datetime.strptime(today_str, "%Y-%m-%d")
        local_start = py_tz.localize(datetime(start_dt.year, start_dt.month, start_dt.day, 0, 0, 0))
        local_end = py_tz.localize(datetime(start_dt.year, start_dt.month, start_dt.day, 23, 59, 59))

        prefs = user.get("calendar_preferences", {})
        enabled_calendars = prefs.get("enabled_calendars")
        if not enabled_calendars:
            try:
                calendar_list = service.calendarList().list().execute()
                enabled_calendars = [c.get("id") for c in calendar_list.get("items", [])]
            except Exception:
                enabled_calendars = ["primary"]

        all_events = []
        for cal_id in enabled_calendars:
            try:
                events_result = service.events().list(
                    calendarId=cal_id,
                    timeMin=local_start.isoformat(),
                    timeMax=local_end.isoformat(),
                    maxResults=250,
                    singleEvents=True,
                    orderBy="startTime",
                    timeZone=tz_str,
                ).execute()
                all_events.extend(events_result.get("items", []))
            except Exception as e:
                logger.warning(f"Daily analysis: calendar {cal_id} fetch failed: {e}")

        classified = _basic_classify_events(all_events, user.get("event_category_corrections", {}))

        # Run the deterministic (non-AI) analysis, fast enough for a scheduler.
        analysis = await analyze_weekly_calendar(
            events=classified,
            start_date=start_dt,
            end_date=start_dt,
            user_timezone=tz_str,
        )

        # Persist the result so the dashboard can pick it up.
        await _db.daily_analyses.insert_one({
            "user_id": user_id,
            "date": today_str,
            "timezone": tz_str,
            "analysis": analysis,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "dismissed_at": None,
        })
        logger.info(f"Auto daily analysis saved for {user.get('email')} on {today_str}")
        return True

    except Exception as e:
        logger.error(f"Auto daily analysis failed for {user.get('email')}: {e}")
        return False


async def run_auto_daily_analysis_round() -> Dict[str, int]:
    """Run a single 6am round across all eligible users."""
    users = await get_users_for_daily_analysis_at_6am()
    if not users:
        return {"processed": 0, "stored": 0}
    stored = 0
    for u in users:
        if await run_daily_analysis_for_user(u):
            stored += 1
        await asyncio.sleep(0.5)
    return {"processed": len(users), "stored": stored}

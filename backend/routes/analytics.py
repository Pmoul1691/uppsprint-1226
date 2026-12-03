# /app/backend/routes/analytics.py
"""
Analytics Routes for Upsprint
- Individual analytics
- Circle analytics
- Community benchmarks
"""

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from typing import List, Optional, Dict, Any, Literal
from datetime import datetime, timezone, timedelta
import logging

logger = logging.getLogger(__name__)

# Create router
router = APIRouter(prefix="/analytics", tags=["Analytics"])
admin_analytics_router = APIRouter(prefix="/admin/analytics", tags=["Analytics"])

# Dependencies
db = None
get_user_from_request = None


def init_analytics_routes(database, user_getter):
    """Initialize analytics routes with dependencies"""
    global db, get_user_from_request
    db = database
    get_user_from_request = user_getter


# Pydantic models
# Accepts the frontend's actual payload shape ({event, properties, session_id})
# as well as the legacy {event_type, event_data} shape so neither client 422s.
class TrackEvent(BaseModel):
    event: Optional[str] = None
    event_type: Optional[str] = None
    properties: Optional[Dict[str, Any]] = None
    event_data: Optional[Dict[str, Any]] = None
    session_id: Optional[str] = None


class UpgradeIntentPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feature_key: Literal[
        "progress", "rooms", "coach", "integrations", "planning",
        "projects", "people", "commitments", "other",
    ]
    surface: Literal[
        "feature_gate", "commitment_allowance", "commitment_limit", "billing",
        "trial_momentum", "trial_ended",
    ]

@router.post("/upgrade-intent")
async def record_upgrade_intent(request: Request, payload: UpgradeIntentPayload):
    """Record an authenticated, deduplicated upgrade-interest signal."""
    try:
        user = await get_user_from_request(request)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Authentication required")

    user_id = user.get("user_id") if isinstance(user, dict) else None
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        from services.free_to_pro_funnel import record_upgrade_intent as _record_intent

        recorded = await _record_intent(
            db,
            str(user_id),
            payload.feature_key,
            payload.surface,
            datetime.now(timezone.utc),
        )
    except Exception:
        # Telemetry is deliberately best-effort; an unavailable analytics store
        # must never turn a user-facing gate or billing interaction into 500.
        logger.warning("Failed to persist upgrade intent", exc_info=True)
        recorded = False
    return {"recorded": recorded}


@admin_analytics_router.get("/free-to-pro-funnel")
async def free_to_pro_funnel(request: Request, days: int = 30):
    """Admin-only aggregate Free-at-signup activation and conversion funnel."""
    user = await get_user_from_request(request)
    admin_emails = {
        str(email).strip().lower()
        for email in _ADMIN_EMAILS_ANALYTICS
        if str(email).strip()
    }
    if not (
        user.get("is_admin")
        or str(user.get("email") or "").strip().lower() in admin_emails
    ):
        raise HTTPException(status_code=403, detail="Admin access required")
    if days not in (7, 30, 90):
        raise HTTPException(status_code=422, detail="days must be one of 7, 30, or 90")

    from services.free_to_pro_funnel import build_free_to_pro_funnel

    return await build_free_to_pro_funnel(db, days=days)


async def _retention_admin(request: Request):
    """Exactly the Free-to-Pro report's admin check, including normalized email."""
    user = await get_user_from_request(request)
    emails = {str(e).strip().lower() for e in _ADMIN_EMAILS_ANALYTICS if str(e).strip()}
    if not (user.get("is_admin") or str(user.get("email") or "").strip().lower() in emails):
        raise HTTPException(status_code=403, detail="Admin access required")
    return emails


def _retention_date(value):
    from datetime import date
    today = datetime.now(timezone.utc).date()
    try:
        selected = date.fromisoformat(value) if value else today
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="Use a date in YYYY-MM-DD format")
    if selected < date(1970, 1, 1):
        raise HTTPException(status_code=422, detail="Choose a date on or after 1970-01-01")
    if selected > today:
        raise HTTPException(status_code=422, detail="Choose today or an earlier date")
    return selected


@admin_analytics_router.get("/retention-report")
async def retention_report(request: Request, as_of: Optional[str] = None):
    from fastapi.responses import JSONResponse
    from services.retention_report import build_report
    emails = await _retention_admin(request)
    result = await build_report(db, _retention_date(as_of), emails)
    return JSONResponse(result, headers={"Cache-Control": "no-store"})


@admin_analytics_router.get("/retention-report.csv")
async def retention_csv(request: Request, as_of: Optional[str] = None):
    import csv
    import io
    from fastapi.responses import StreamingResponse
    from services.retention_report import csv_pipeline, MAX_TIME_MS
    emails = await _retention_admin(request)
    selected = _retention_date(as_of)
    fields = (
        "name", "email", "signup_date", "activation_date", "group",
        "active_days_this_week", "completed_sprints_this_week", "last_sprint_date",
        "results_written_this_week", "reminder_driven_active_days_this_week", "own_active_days_this_week",
        "room_user", "team_name",
    )
    cursor = db.users.aggregate(
        csv_pipeline(selected, emails), allowDiskUse=True, maxTimeMS=MAX_TIME_MS, batchSize=500,
    )

    def safe_cell(value):
        text = str(value if value is not None else "")
        # Names and team names are user-supplied. Prevent spreadsheet formulas.
        return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")) else text

    async def stream():
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(fields)
        yield buffer.getvalue()
        async for row in cursor:
            buffer.seek(0)
            buffer.truncate(0)
            writer.writerow([safe_cell(row.get(key)) for key in fields])
            yield buffer.getvalue()

    return StreamingResponse(stream(), media_type="text/csv", headers={
        "Cache-Control": "no-store",
        "Content-Disposition": f'attachment; filename="upsprint-retention-{selected.isoformat()}.csv"',
    })


@admin_analytics_router.get("/retention-report/exclusions")
async def retention_exclusions(request: Request):
    from fastapi.responses import JSONResponse
    from services.retention_report import exclusions_pipeline, MAX_TIME_MS
    emails = await _retention_admin(request)
    accounts = await db.users.aggregate(
        exclusions_pipeline(emails), maxTimeMS=MAX_TIME_MS,
    ).to_list(length=None)
    return JSONResponse({"count": len(accounts), "accounts": accounts}, headers={"Cache-Control": "no-store"})


class RetentionExclusionsPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    emails: List[str]
    exclude: bool


@admin_analytics_router.put("/retention-report/exclusions")
async def retention_update_exclusions(request: Request, payload: RetentionExclusionsPayload):
    import re
    from fastapi.responses import JSONResponse
    from services.retention_report import normalized_email, admin_condition
    admins = await _retention_admin(request)
    if not 1 <= len(payload.emails) <= 500:
        raise HTTPException(status_code=422, detail="Paste between 1 and 500 email addresses")
    emails = sorted({email.strip().lower() for email in payload.emails})
    if any(len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) for email in emails):
        raise HTTPException(status_code=422, detail="Check the email addresses and try again")
    # Select all case-insensitive matches, but never change an automatic admin
    # exclusion. There are no inserts, deletes, or mutations outside this flag.
    query = {"$expr": {"$in": [normalized_email(), emails]}}
    rows = await db.users.aggregate([
        {"$match": query}, {"$project": {
            "_id": 0, "email": normalized_email(), "admin": admin_condition(admins),
        }},
    ], maxTimeMS=60_000).to_list(length=None)
    result = await db.users.update_many(
        {"$expr": {"$and": [query["$expr"], {"$not": [admin_condition(admins)]}]}},
        {"$set": {"exclude_from_metrics": payload.exclude}},
    )
    found = {row["email"] for row in rows}
    return JSONResponse({
        "matched": result.matched_count, "modified": result.modified_count,
        "not_found": sorted(set(emails) - found),
        "admins_unchanged": sorted({row["email"] for row in rows if row["admin"]}),
    }, headers={"Cache-Control": "no-store"})


@router.get("/individual")
async def get_individual_analytics(request: Request, days: int = 30):
    """Get individual user analytics"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    # Sprint statistics
    sprint_pipeline = [
        {"$match": {"user_id": user_id, "date": {"$gte": start_date}}},
        {"$group": {
            "_id": None,
            "total_sprints": {"$sum": {"$cond": ["$completed", 1, 0]}},
            "total_minutes": {"$sum": {"$cond": ["$completed", "$duration_minutes", 0]}},
            "avg_per_day": {"$avg": {"$cond": ["$completed", 1, 0]}}
        }}
    ]
    sprint_stats = await db.sprint_logs.aggregate(sprint_pipeline).to_list(1)
    sprint_data = sprint_stats[0] if sprint_stats else {"total_sprints": 0, "total_minutes": 0}
    
    # Daily breakdown
    daily_pipeline = [
        {"$match": {"user_id": user_id, "date": {"$gte": start_date}, "completed": True}},
        {"$group": {
            "_id": "$date",
            "sprints": {"$sum": 1},
            "minutes": {"$sum": "$duration_minutes"}
        }},
        {"$sort": {"_id": 1}}
    ]
    daily_stats = await db.sprint_logs.aggregate(daily_pipeline).to_list(days)
    
    # Commitment completion rate
    total_commitments = await db.commitments.count_documents({
        "user_id": user_id,
        "created_at": {"$gte": start_date}
    })
    completed_commitments = await db.commitments.count_documents({
        "user_id": user_id,
        "completed": True,
        "created_at": {"$gte": start_date}
    })
    
    completion_rate = (completed_commitments / total_commitments * 100) if total_commitments > 0 else 0
    
    # Streak info
    current_streak = user.get("current_streak", 0)
    longest_streak = user.get("longest_streak", 0)
    
    return {
        "period_days": days,
        "sprints": {
            "total": sprint_data.get("total_sprints", 0),
            "total_hours": round(sprint_data.get("total_minutes", 0) / 60, 1),
            "avg_per_day": round(sprint_data.get("total_sprints", 0) / days, 1)
        },
        "commitments": {
            "total": total_commitments,
            "completed": completed_commitments,
            "completion_rate": round(completion_rate, 1)
        },
        "streaks": {
            "current": current_streak,
            "longest": longest_streak
        },
        "daily_breakdown": daily_stats
    }


@router.get("/circle/{circle_id}")
async def get_circle_analytics(request: Request, circle_id: str, days: int = 7):
    """Get circle analytics"""
    user = await get_user_from_request(request)
    
    # Verify membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    })
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all members
    members = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"}
    ).to_list(100)
    member_ids = [m["user_id"] for m in members]
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    # Circle sprint totals
    circle_sprints = await db.sprint_logs.count_documents({
        "user_id": {"$in": member_ids},
        "date": {"$gte": start_date},
        "completed": True
    })
    
    # Per-member breakdown
    member_pipeline = [
        {"$match": {
            "user_id": {"$in": member_ids},
            "date": {"$gte": start_date},
            "completed": True
        }},
        {"$group": {
            "_id": "$user_id",
            "sprints": {"$sum": 1},
            "minutes": {"$sum": "$duration_minutes"}
        }},
        {"$sort": {"sprints": -1}}
    ]
    member_stats = await db.sprint_logs.aggregate(member_pipeline).to_list(100)
    
    # Add member names
    for stat in member_stats:
        member_user = await db.users.find_one({"user_id": stat["_id"]}, {"name": 1, "picture": 1})
        stat["name"] = member_user.get("name", "Unknown") if member_user else "Unknown"
        stat["picture"] = member_user.get("picture") if member_user else None
    
    return {
        "circle_id": circle_id,
        "period_days": days,
        "total_members": len(member_ids),
        "total_sprints": circle_sprints,
        "avg_sprints_per_member": round(circle_sprints / len(member_ids), 1) if member_ids else 0,
        "member_breakdown": member_stats
    }


@router.get("/community")
async def get_community_analytics(request: Request):
    """Get community-wide analytics"""
    await get_user_from_request(request)  # Require auth
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
    month_ago = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
    
    # Today's activity
    sprints_today = await db.sprint_logs.count_documents({"date": today, "completed": True})
    
    # This week
    sprints_week = await db.sprint_logs.count_documents({
        "date": {"$gte": week_ago},
        "completed": True
    })
    
    # Active users this week
    active_pipeline = [
        {"$match": {"date": {"$gte": week_ago}, "completed": True}},
        {"$group": {"_id": "$user_id"}}
    ]
    active_users = await db.sprint_logs.aggregate(active_pipeline).to_list(10000)
    
    # Total users
    total_users = await db.users.count_documents({})
    
    return {
        "today": {
            "sprints": sprints_today
        },
        "this_week": {
            "sprints": sprints_week,
            "active_users": len(active_users)
        },
        "total": {
            "users": total_users
        }
    }


@router.post("/track")
async def track_event(request: Request, data: TrackEvent):
    """Track a user event. Auth is optional so anonymous events never 422/401."""
    user = None
    try:
        user = await get_user_from_request(request)
    except Exception:
        user = None

    name = data.event or data.event_type
    props = data.properties if data.properties is not None else data.event_data

    await db.analytics_events.insert_one({
        "user_id": user["user_id"] if user else None,
        "event": name,
        "event_type": name,
        "properties": props or {},
        "event_data": props or {},
        "session_id": data.session_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

    return {"message": "Event tracked"}


# Accomplishments
@router.get("/accomplishments")
async def get_accomplishments(request: Request, days: int = 30):
    """Get user accomplishments"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    # Completed tasks with details
    completed_tasks = await db.commitments.find({
        "user_id": user_id,
        "completed": True,
        "completed_at": {"$gte": start_date}
    }, {"_id": 0}).sort("completed_at", -1).to_list(50)
    
    # Sprint milestones
    total_sprints = await db.sprint_logs.count_documents({
        "user_id": user_id,
        "completed": True
    })
    
    milestones = []
    for threshold in [10, 25, 50, 100, 250, 500, 1000]:
        if total_sprints >= threshold:
            milestones.append({
                "type": "sprint_milestone",
                "threshold": threshold,
                "achieved": True
            })
    
    return {
        "completed_tasks": completed_tasks,
        "total_sprints": total_sprints,
        "milestones": milestones,
        "current_streak": user.get("current_streak", 0),
        "longest_streak": user.get("longest_streak", 0)
    }


# ============================================================
# Landing-page hero A/B test
# Public POST (anonymous impressions + cta_clicks).
# Admin-only GET for the rollup.
# ============================================================
import os as _os_hero
import jwt as _jwt_hero
from pydantic import Field as _Field_hero
from motor.motor_asyncio import AsyncIOMotorClient as _MotorClient_hero

_MONGO_URL_HERO = _os_hero.environ.get("MONGO_URL")
_DB_NAME_HERO = _os_hero.environ.get("DB_NAME")
_JWT_SECRET_HERO = _os_hero.environ["JWT_SECRET"]
_db_hero = _MotorClient_hero(_MONGO_URL_HERO)[_DB_NAME_HERO]


class HeroEventPayload(BaseModel):
    variant: str = _Field_hero(..., pattern=r"^[AB]$")
    event: str = _Field_hero(..., pattern=r"^(impression|cta_click)$")
    section: Optional[str] = _Field_hero(
        None,
        pattern=r"^(nav|hero|rhythm_bridge|results|pricing|final_invitation)$",
    )
    plan: Optional[str] = None
    session_id: Optional[str] = None
    path: Optional[str] = None
    referrer: Optional[str] = None


@router.post("/landing-hero")
async def log_hero_event(payload: HeroEventPayload, request: Request):
    """Public, log a landing-hero impression or CTA click. Best-effort."""
    ua = request.headers.get("user-agent", "")[:240]
    ip = (
        request.headers.get("cf-connecting-ip")
        or (request.headers.get("x-forwarded-for", "") or "").split(",")[0].strip()
        or None
    )
    try:
        await _db_hero.landing_hero_events.insert_one({
            "variant": payload.variant,
            "event": payload.event,
            "section": payload.section,
            "plan": payload.plan,
            "session_id": payload.session_id,
            "path": payload.path,
            "referrer": payload.referrer,
            "user_agent": ua,
            "ip": ip,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    except Exception as e:
        logger.error(f"Failed to log hero event: {e}")
    return {"ok": True}


@router.get("/landing-hero/summary")
async def hero_summary(request: Request):
    """Admin-only rollup of variant performance + CTR."""
    auth = request.headers.get("Authorization", "")
    bearer = auth.split(" ", 1)[1].strip() if auth.startswith("Bearer ") else None
    if not bearer or bearer.lower() in ("null", "undefined"):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        token_payload = _jwt_hero.decode(bearer, _JWT_SECRET_HERO, algorithms=["HS256"])
    except _jwt_hero.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    me = await _db_hero.users.find_one({"user_id": token_payload.get("user_id")}, {"_id": 0})
    if not me or not me.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    pipeline = [
        {"$group": {"_id": {"variant": "$variant", "event": "$event"}, "count": {"$sum": 1}}}
    ]
    rows = await _db_hero.landing_hero_events.aggregate(pipeline).to_list(length=None)
    variants = {"A": {"impressions": 0, "cta_clicks": 0}, "B": {"impressions": 0, "cta_clicks": 0}}
    for r in rows:
        v, e = r["_id"].get("variant"), r["_id"].get("event")
        if v in variants and e == "impression":
            variants[v]["impressions"] = r["count"]
        elif v in variants and e == "cta_click":
            variants[v]["cta_clicks"] = r["count"]
    for v, d in variants.items():
        d["ctr"] = round(d["cta_clicks"] / d["impressions"], 4) if d["impressions"] else 0
    total = sum(d["impressions"] for d in variants.values())

    section_pipeline = [
        {"$match": {"event": "cta_click", "section": {"$ne": None}}},
        {"$group": {
            "_id": "$section",
            "clicks": {"$sum": 1},
            "sessions": {"$addToSet": "$session_id"},
        }},
    ]
    section_rows = await _db_hero.landing_hero_events.aggregate(section_pipeline).to_list(length=None)
    by_section = {}
    for row in section_rows:
        sessions = {s for s in row.get("sessions", []) if s}
        by_section[row["_id"]] = {
            "clicks": row.get("clicks", 0),
            "unique_sessions": len(sessions),
        }
    return {
        "variants": variants,
        "by_section": by_section,
        "total_impressions": total,
        "as_of": datetime.now(timezone.utc).isoformat(),
    }


_HOMEPAGE_CTA_SECTIONS = (
    "nav", "hero", "rhythm_bridge", "results", "pricing", "final_invitation",
)


def _homepage_section_match(section: str) -> Dict[str, Any]:
    """Match both the new section key and the temporary section alias."""
    return {
        "event": "signup_started",
        "$or": [
            {"properties.homepage_section": section},
            {"properties.section": section},
        ],
    }


@router.get("/homepage/summary")
async def homepage_summary(request: Request, days: int = 0):
    """Admin-only homepage CTA → signup → account creation rollup.

    Signup starts are unique anonymous sessions and account creations are
    unique users. This keeps repeated CTA clicks or duplicate telemetry from
    inflating the funnel.
    """
    auth = request.headers.get("Authorization", "")
    bearer = auth.split(" ", 1)[1].strip() if auth.startswith("Bearer ") else None
    if not bearer or bearer.lower() in ("null", "undefined"):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        token_payload = _jwt_hero.decode(bearer, _JWT_SECRET_HERO, algorithms=["HS256"])
    except _jwt_hero.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    me = await _db_hero.users.find_one(
        {"user_id": token_payload.get("user_id")},
        {"_id": 0, "email": 1, "is_admin": 1},
    )
    if not me or not (me.get("is_admin") or me.get("email") in _ADMIN_EMAILS_ANALYTICS):
        raise HTTPException(status_code=403, detail="Admin access required")

    cutoff = None
    if days and days > 0:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()

    def with_cutoff(match: Dict[str, Any], collection: str) -> Dict[str, Any]:
        if not cutoff:
            return match
        timestamp_field = "created_at"
        return {**match, timestamp_field: {"$gte": cutoff}}

    sections = {}
    for section in _HOMEPAGE_CTA_SECTIONS:
        click_match = with_cutoff({"event": "cta_click", "section": section}, "landing_hero_events")
        signup_match = with_cutoff(_homepage_section_match(section), "analytics_events")
        account_match = with_cutoff({
            "event": "account_created",
            "$or": [
                {"properties.homepage_section": section},
                {"properties.section": section},
            ],
        }, "analytics_events")

        click_sessions = {
            value for value in await _db_hero.landing_hero_events.distinct("session_id", click_match)
            if value
        }
        signup_sessions = {
            value for value in await _db_hero.analytics_events.distinct("session_id", signup_match)
            if value
        }
        account_users = {
            value for value in await _db_hero.analytics_events.distinct("user_id", account_match)
            if value
        }
        signup_count = len(signup_sessions)
        account_count = len(account_users)
        sections[section] = {
            "cta_clicks": await _db_hero.landing_hero_events.count_documents(click_match),
            "cta_unique_sessions": len(click_sessions),
            "signup_starts": signup_count,
            "account_creations": account_count,
            "signup_to_account_rate": round(account_count / signup_count, 4) if signup_count else 0,
        }

    return {
        "sections": sections,
        "period_days": days if days and days > 0 else "all",
        "as_of": datetime.now(timezone.utc).isoformat(),
    }


# ============================================================
# Admin: registrations by acquisition source
# Counts user documents grouped by registration_source so we can answer
# "which channel drove how many completed registrations?" without re-deriving
# it from scattered analytics events. Optional ?days=N windows by created_at.
# ============================================================
_ADMIN_EMAILS_ANALYTICS = [
    e.strip()
    for e in _os_hero.environ.get("ADMIN_EMAILS", "peter@1691inc.com").split(",")
    if e.strip()
]

_REGISTRATION_CHANNELS = (
    "google_ads", "organic", "content_site", "email_broadcast", "referral", "direct",
)

# Quick Launch shipped before production telemetry was available. Keep the
# initial nav decision explicit in the admin report so later usage data can
# be compared against a known baseline rather than silently changing policy.
_QUICKLAUNCH_NAV_DECISION = {
    "recorded_on": "2026-08-21",
    "keep": ["sprint", "room", "commitments", "coach", "plan"],
    "demote": ["people"],
    "basis": "No production picks are recorded yet; this first pass prioritizes the daily work loop.",
}


@router.get("/registrations/by-source")
async def registrations_by_source(request: Request, days: int = 0):
    """Admin-only: completed registrations grouped by acquisition channel."""
    user = await get_user_from_request(request)
    if not (user.get("is_admin") or user.get("email") in _ADMIN_EMAILS_ANALYTICS):
        raise HTTPException(status_code=403, detail="Admin access required")

    match: Dict[str, Any] = {}
    if days and days > 0:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        match = {"created_at": {"$gte": cutoff}}

    pipeline: List[Dict[str, Any]] = []
    if match:
        pipeline.append({"$match": match})
    pipeline += [
        {"$group": {"_id": {"$ifNull": ["$registration_source", "direct"]}, "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
    ]
    rows = await db.users.aggregate(pipeline).to_list(length=None)

    by_source = {ch: 0 for ch in _REGISTRATION_CHANNELS}
    other = 0
    for r in rows:
        src = r.get("_id") or "direct"
        if src in by_source:
            by_source[src] = r["count"]
        else:
            other += r["count"]
    if other:
        by_source["other"] = other
    total = sum(by_source.values())

    return {
        "by_source": by_source,
        "total": total,
        "period_days": days if (days and days > 0) else "all",
        "as_of": datetime.now(timezone.utc).isoformat(),
    }


# ============================================================
# Admin: Quick Launch popup action summary
# Aggregates tile picks per action_key + dismiss-forever counts
# so we can see which launcher destinations members actually use.
# ============================================================

@router.get("/quicklaunch/summary")
async def quicklaunch_summary(request: Request, days: int = 0):
    """
    Admin-only: aggregate Quick Launch popup usage.
    Returns per-action pick counts and dismiss-forever count.
    Optional ?days=N to window by created_at (0 = all time).
    Self-contained auth (same pattern as landing-hero/summary) since
    init_analytics_routes is not called for this router in server.py.
    """
    auth = request.headers.get("Authorization", "")
    bearer = auth.split(" ", 1)[1].strip() if auth.startswith("Bearer ") else None
    if not bearer or bearer.lower() in ("null", "undefined"):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        token_payload = _jwt_hero.decode(bearer, _JWT_SECRET_HERO, algorithms=["HS256"])
    except _jwt_hero.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    me = await _db_hero.users.find_one({"user_id": token_payload.get("user_id")}, {"_id": 0, "email": 1, "is_admin": 1})
    if not me or not (me.get("is_admin") or me.get("email") in _ADMIN_EMAILS_ANALYTICS):
        raise HTTPException(status_code=403, detail="Admin access required")

    time_match: Dict[str, Any] = {}
    if days and days > 0:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        time_match = {"created_at": {"$gte": cutoff}}

    # --- tile picks aggregated by action_key ---
    pick_match: Dict[str, Any] = {"event": "quicklaunch_action_picked"}
    if time_match:
        pick_match.update(time_match)

    pick_pipeline: List[Dict[str, Any]] = [
        {"$match": pick_match},
        {"$group": {
            "_id": "$properties.action_key",
            "count": {"$sum": 1},
            "last_seen": {"$max": "$created_at"},
        }},
        {"$sort": {"count": -1}},
    ]
    pick_rows = await _db_hero.analytics_events.aggregate(pick_pipeline).to_list(length=None)

    picks_by_action = [
        {
            "action_key": r.get("_id") or "unknown",
            "count": r["count"],
            "last_seen": r.get("last_seen"),
        }
        for r in pick_rows
    ]
    total_picks = sum(r["count"] for r in pick_rows)

    # --- dismiss-forever count ---
    dismiss_match: Dict[str, Any] = {"event": "quicklaunch_dismissed_forever"}
    if time_match:
        dismiss_match.update(time_match)
    dismiss_count = await _db_hero.analytics_events.count_documents(dismiss_match)

    return {
        "picks_by_action": picks_by_action,
        "total_picks": total_picks,
        "dismiss_forever_count": dismiss_count,
        "nav_decision": _QUICKLAUNCH_NAV_DECISION,
        "period_days": days if (days and days > 0) else "all",
        "as_of": datetime.now(timezone.utc).isoformat(),
    }

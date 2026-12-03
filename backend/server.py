# /app/backend/server.py
"""
Upsprint API Server - Modular Architecture
A productivity app based on Ultradian Rhythms
"""

from fastapi import FastAPI, APIRouter, HTTPException, Response, Request, Depends, UploadFile, File, Form
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from cors_policy import allowed_origins
from starlette.middleware.sessions import SessionMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict, EmailStr, ValidationError, StrictBool, StrictStr
from typing import List, Optional, Dict, Any, Literal
import uuid
from datetime import datetime, timezone, timedelta
import hashlib
import secrets
import jwt
import urllib.parse
# sentry_sdk is imported conditionally: only when SENTRY_DSN is set (production).
# In development (no SENTRY_DSN) this avoids importing sentry_sdk which pulls in
# gevent + greenlet (~1.3 s of cold-start cost that is otherwise unavoidable).
# In production the import happens at module level as before, so startup errors
# are captured from the very first line that executes after the import block.
SENTRY_DSN = os.environ.get('SENTRY_DSN')
if SENTRY_DSN:
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration
    from sentry_sdk.integrations.starlette import StarletteIntegration

# task_classifier is deferred to a startup event: it pulls in pydantic sub-models
# that add ~50–100 ms to cold-start. All names it exports are written into this
# module's globals() so the exec'd legacy routes can still access them by name.

from services.calendar_analytics import (
    classify_calendar_events,
    analyze_calendar_time,
    suggest_sprint_times,
    create_sprint_calendar_event,
    EVENT_CATEGORIES,
    SPRINT_SCHEDULE
)

from services.weekly_analysis import analyze_weekly_calendar

# Import caching utilities
from utils.cache import (
    get_user_prefs_cached, set_user_prefs_cached, invalidate_user_prefs_cache,
    get_calendar_list_cached, set_calendar_list_cached, invalidate_calendar_list_cache
)

# Import models
from models import (
    User, NotificationPreferences, UserResponse, UserRegister, UserLogin,
    TimezoneUpdate, LinkedInImport, UserProfile, UserProfileUpdate, UserStats,
    Circle, CircleCreate, CircleMembership, CircleJoinRequest,
    CircleJoinRequestCreate, CircleJoinRequestAction, CircleWithMembers,
    CircleMemberInfo, CircleDetail, CircleDiscover,
    Commitment, CommitmentCreate, CommitmentUpdate,
    SprintLog, SprintLogCreate, QuickSprintComplete,
    FeedItem,
    SubscriptionTier, SUBSCRIPTION_TIERS,
    PaymentTransaction,
    Coach, CoachCreate, CoachUpdate, CoachClientAssignment,
    UserCoachSelection, CoachChangeRequest,
    SprintCalendarSync, CalendarEvent,
)

# Additional models used by legacy routes
class CircleMessageCreate(BaseModel):
    """Create a new circle message"""
    message_type: str = "text"
    content: str

class TestimonialCreate(BaseModel):
    """Create a new testimonial"""
    name: str
    role: str
    company: Optional[str] = None
    content: str
    avatar_url: Optional[str] = None
    rating: int = 5

class Testimonial(BaseModel):
    """A user testimonial"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    role: str
    company: Optional[str] = None
    content: str
    avatar_url: Optional[str] = None
    rating: int = 5
    is_featured: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: Optional[str] = None

class CircleMessage(BaseModel):
    """A message in a circle"""
    message_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    circle_id: str
    user_id: str
    user_name: str
    user_picture: Optional[str] = None
    message_type: str = "text"
    content: str
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class CircleDigest(BaseModel):
    """Daily digest for a circle"""
    digest_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    circle_id: str
    date: str
    messages: List[Dict[str, Any]] = []
    member_stats: List[Dict[str, Any]] = []
    generated_at: Optional[str] = None

class TwoWaySyncResult(BaseModel):
    """Result of two-way calendar sync"""
    synced_to_calendar: int = 0
    synced_from_calendar: int = 0
    conflicts_detected: int = 0
    errors: List[str] = []

# --------------------------------------------
# CONFIGURATION
# --------------------------------------------

ROOT_DIR = Path(__file__).parent
# IMPORTANT: override=False so production-injected env vars (MONGO_URL, DB_NAME,
# JWT_SECRET, etc.) ALWAYS win over backend/.env. The Replit deploy ships a snapshot
# of the workspace, so the gitignored backend/.env — which points MONGO_URL at the
# LOCAL dev mongod — IS present in production. With override=True, load_dotenv would
# overwrite the injected Atlas MONGO_URL with that localhost value; since the deploy
# runs no local mongod, every DB call then hangs and the server never finishes
# startup (port never opens → "Internal Server Error"). Dev has no injected
# MONGO_URL, so override=False still loads dev values from .env there.
# DO NOT change this back to override=True.
load_dotenv(ROOT_DIR / '.env', override=False)

# The production Atlas MONGO_URL lives in a GLOBAL Replit Secret (kept out of the
# committed .replit). Global Secrets are injected in development too, so force the
# local mongod in dev or the dev server (and its background loops) would hit the
# PRODUCTION database. REPLIT_DEPLOYMENT is the sole authoritative prod signal for
# DB-URL choice (see db.py for full rationale — frontend/build presence is
# intentionally NOT used here). Runs before `from db import ...` and before the
# lazily-imported scheduler modules so they all read the corrected value.
if not os.environ.get('REPLIT_DEPLOYMENT'):
    os.environ['MONGO_URL'] = os.environ.get('DEV_MONGO_URL', 'mongodb://127.0.0.1:27017')

# Initialize Sentry (SENTRY_DSN already read above; sentry_sdk already imported
# if DSN is set — no re-import needed here).
if SENTRY_DSN:
    def _sanitize_sentry_event(event):
        import re
        def sanitize_string(s):
            if not isinstance(s, str):
                return s
            s = re.sub(r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}', '[EMAIL_REDACTED]', s)
            s = re.sub(r'eyJ[a-zA-Z0-9_-]*\.eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*', '[TOKEN_REDACTED]', s)
            s = re.sub(r'sk[_-][a-zA-Z0-9]{20,}', '[API_KEY_REDACTED]', s)
            return s
        if event.get('exception', {}).get('values'):
            for exception in event['exception']['values']:
                if exception.get('value'):
                    exception['value'] = sanitize_string(exception['value'])
        if event.get('breadcrumbs', {}).get('values'):
            for breadcrumb in event['breadcrumbs']['values']:
                if breadcrumb.get('message'):
                    breadcrumb['message'] = sanitize_string(breadcrumb['message'])
        return event
    
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[
            StarletteIntegration(transaction_style="endpoint"),
            FastApiIntegration(transaction_style="endpoint"),
        ],
        environment="production",
        traces_sample_rate=0.2,
        send_default_pii=False,
        before_send=_sanitize_sentry_event,
    )
    print("Sentry initialized for backend error tracking")


# Throttled DB-outage alerting for the /api/health/db readiness probe. An
# uptime monitor may hit the probe every few seconds, so during a sustained
# outage we report to Sentry at most once per interval (per worker) to avoid
# alert spam.
_DB_ALERT_STATE = {"last": 0.0}
_DB_ALERT_INTERVAL_SEC = 300


def maybe_alert_db_down(exc):
    """Capture a DB-primary outage to Sentry, throttled per worker."""
    if not SENTRY_DSN:
        return
    import time
    now = time.monotonic()
    if now - _DB_ALERT_STATE["last"] < _DB_ALERT_INTERVAL_SEC:
        return
    _DB_ALERT_STATE["last"] = now
    try:
        sentry_sdk.capture_exception(exc)
    except Exception:
        pass


# MongoDB — single shared client/pool for the whole process (see db.py)
from db import client, db

# Shared data-health helpers (used by GET /api/commitments and the admin
# data-health report/repair endpoints, which live in the exec'd legacy file).
from utils.data_health import (
    validate_docs,
    analyze_doc,
    summarize_health,
    DATA_HEALTH_REGISTRY,
)

# JWT Settings
JWT_SECRET = os.environ["JWT_SECRET"]
if not JWT_SECRET.strip():
    raise RuntimeError("JWT_SECRET must be configured")
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_DAYS = 7

# Google OAuth
GOOGLE_CLIENT_ID = os.environ.get('GOOGLE_CLIENT_ID')
GOOGLE_CLIENT_SECRET = os.environ.get('GOOGLE_CLIENT_SECRET')

# Admin emails
ADMIN_EMAILS = os.environ.get('ADMIN_EMAILS', 'peter@1691inc.com').split(',')

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# --------------------------------------------
# APP INITIALIZATION
# --------------------------------------------

app = FastAPI(title="Upsprint API", version="2.0.0", redirect_slashes=False)

app.add_middleware(
    SessionMiddleware, 
    secret_key=JWT_SECRET,
    same_site="none",
    https_only=True,
    max_age=3600
)

# Replit can attach multiple custom domains to one deployment, but it does not
# provide registrar-style domain-to-domain redirects. Keep the public URLs
# canonical at the application edge so old links, SEO, and shared links converge
# on Upsprint.io without buffering or re-streaming any response body.
CANONICAL_PUBLIC_HOST = "upsprint.io"
REDIRECT_PUBLIC_HOSTS = {
    "www.upsprint.io",
    "upsprint.pro",
    "www.upsprint.pro",
    "ultradians.com",
    "www.ultradians.com",
    "ultradia.io",
    "www.ultradia.io",
}


@app.middleware("http")
async def redirect_noncanonical_public_hosts(request: Request, call_next):
    """Redirect browser requests from alternate public hosts to Upsprint.io."""
    if request.method in {"GET", "HEAD"}:
        forwarded_host = request.headers.get("x-forwarded-host")
        host = (forwarded_host or request.headers.get("host", "")).split(",", 1)[0].strip().lower()
        host = host.split(":", 1)[0]
        if host in REDIRECT_PUBLIC_HOSTS:
            destination = f"https://{CANONICAL_PUBLIC_HOST}{request.url.path}"
            if request.url.query:
                destination += f"?{request.url.query}"
            return RedirectResponse(url=destination, status_code=308)
    return await call_next(request)

# NOTE: Do NOT add Starlette's GZipMiddleware here. It buffers and re-emits the
# response stream, which breaks file-streaming responses (StaticFiles for
# /static/*, and FileResponse for index.html and images) mid-stream behind the
# production proxy: every CSS/JS/image and "/" request 500s while small JSON API
# responses survive. It is not reproducible locally, only in the proxied prod
# environment. Compression is handled at the deployment edge proxy instead.

# Create main API router
from services.circle_layer import legacy_boundary
api_router = APIRouter(prefix="/api", dependencies=[Depends(legacy_boundary)])

# --------------------------------------------
# CORE HELPER FUNCTIONS (shared across routes)
# --------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    hashed = hashlib.sha256(f"{password}{salt}".encode()).hexdigest()
    return f"{salt}:{hashed}"

def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, hashed = stored_hash.split(":")
        return hashlib.sha256(f"{password}{salt}".encode()).hexdigest() == hashed
    except:
        return False

def create_jwt_token(user_id: str, email: str) -> str:
    payload = {
        "user_id": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRATION_DAYS),
        "iat": datetime.now(timezone.utc)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_jwt_token(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def get_user_from_request(request: Request) -> dict:
    """Get authenticated user from request"""
    session_token = request.cookies.get("session_token")
    
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:]
        try:
            payload = decode_jwt_token(token)
            user_id = payload["user_id"]
        except (HTTPException, KeyError, TypeError):
            user_doc = None
        else:
            # A database outage is not an invalid credential. Propagate it as
            # a server error so clients retain their saved sign-in.
            user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        if user_doc:
            from services.fulton_grace_access import resolve_access
            return await resolve_access(db, user_doc, request)
        session_token = token
    
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    session_doc = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
    if not session_doc:
        raise HTTPException(status_code=401, detail="Invalid session")
    
    expires_at = session_doc.get("expires_at")
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Session expired")
    
    user_doc = await db.users.find_one({"user_id": session_doc["user_id"]}, {"_id": 0})
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    
    from services.fulton_grace_access import resolve_access
    return await resolve_access(db, user_doc, request)

async def get_google_tokens(user: dict) -> dict:
    tokens = await db.google_tokens.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not tokens:
        raise HTTPException(status_code=400, detail="Google not connected")
    return tokens

async def refresh_google_token(user_id: str, tokens: dict) -> dict:
    if not tokens.get("refresh_token"):
        raise HTTPException(status_code=400, detail="No refresh token")
    
    import httpx
    async with httpx.AsyncClient() as http_client:
        response = await http_client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "refresh_token": tokens["refresh_token"],
                "grant_type": "refresh_token"
            }
        )
        if response.status_code != 200:
            raise HTTPException(status_code=400, detail="Failed to refresh token")
        new_tokens = response.json()
        await db.google_tokens.update_one(
            {"user_id": user_id},
            {"$set": {
                "access_token": new_tokens["access_token"],
                "expires_at": (datetime.now(timezone.utc) + timedelta(seconds=new_tokens.get("expires_in", 3600))).isoformat()
            }}
        )
        tokens["access_token"] = new_tokens["access_token"]
        return tokens

# --------------------------------------------
# LOAD MODULAR ROUTES
# --------------------------------------------

from routes.posts import router as posts_router
app.include_router(posts_router)

from routes.opinly import router as opinly_router
app.include_router(opinly_router)

from routes.external_posts import router as external_posts_router
app.include_router(external_posts_router)

from routes.community import router as community_router
app.include_router(community_router)

from routes.subscription_cancel import router as subscription_cancel_router
app.include_router(subscription_cancel_router)

from routes.promo import router as promo_router
app.include_router(promo_router)

# Relationships/CRM retired (FUB + Google Contacts): routers no longer mounted.
# The Mongo collections (relationship_touches, google_contacts) are intentionally
# left intact — only the HTTP endpoints are switched off.

from routes.teams import router as teams_router
app.include_router(teams_router)
from routes.sprint_model import router as sprint_model_router
app.include_router(sprint_model_router)
from routes.sprint_days import router as sprint_days_router
app.include_router(sprint_days_router)
from routes.features import router as features_router
app.include_router(features_router)
from routes.circle_layer import router as circle_layer_router
app.include_router(circle_layer_router)
from routes.execution_snapshot import router as execution_snapshot_router
app.include_router(execution_snapshot_router)

from routes.experiences import router as experiences_router
app.include_router(experiences_router)

from routes.magic_link import router as magic_link_router, init_email_link_router
init_email_link_router(db)
app.include_router(magic_link_router)

# Optional routers — never let a single broken module crash the server.
# Production deploys can have stale pip caches or missing env vars; in those
# cases we want the rest of the app to keep working and just degrade those
# specific endpoints.
import logging as _opt_logging
_opt_logger = _opt_logging.getLogger("optional-routes")
for _label, _mod, _attr in (
    ("sprint_rooms", "routes.sprint_rooms", "router"),
    ("sprint_syncs", "routes.sprint_syncs", "router"),
    ("coworking",    "routes.coworking",    "router"),
    ("scheduled_rooms", "routes.scheduled_rooms", "router"),
    ("unified_sprints", "routes.unified_sprints", "router"),
    ("member_messages", "routes.member_messages", "router"),
    ("presence",     "routes.presence",     "router"),
    ("onboarding",   "routes.onboarding",   "router"),
    ("live_rooms",   "routes.live_rooms",   "router"),
    ("room_pass",    "routes.room_pass",    "router"),
    ("cowork_history", "routes.cowork_history", "router"),
    ("cowork_calendar", "routes.cowork_calendar", "router"),
    ("sprint_reflections", "routes.sprint_reflections", "router"),
    ("public_stats", "routes.public_stats", "router"),
    ("public_log",   "routes.public_log",   "router"),
    ("student_verification", "routes.student_verification", "router"),
    ("sms",          "routes.sms",          "router"),
    ("sprint_plans", "routes.sprint_plans", "router"),
    ("focus_ai",     "routes.focus_ai",     "router"),
    ("coach",        "routes.coach",        "router"),
    ("operating_plans", "routes.operating_plans", "router"),
    ("projects",     "routes.projects",     "router"),
    ("recordings",   "routes.recordings",   "router"),
    ("meeting_reports", "routes.meeting_reports", "router"),
    ("attio",        "routes.attio",        "router"),
    ("account",      "routes.account",      "router"),
    ("sprint_ics",   "routes.sprint_ics",   "router"),
    ("people_google", "routes.people_google", "router"),
):
    try:
        _m = __import__(_mod, fromlist=[_attr])
        app.include_router(getattr(_m, _attr))
        if _label == "member_messages":
            app.add_exception_handler(
                _m.MemberMessageHTTPException,
                _m._member_message_exception_handler,
            )
        _opt_logger.info(f"Mounted optional router: {_label}")
    except Exception as _e:
        _opt_logger.warning(f"Skipping optional router {_label}: {_e}")

from routes.analytics import (
    router as analytics_router,
    admin_analytics_router,
    init_analytics_routes,
)
from mcp_server import router as mcp_router
app.include_router(mcp_router)

# --------------------------------------------
# LOAD ALL ROUTES FROM LEGACY FILE
# (Routes will be gradually migrated to modular files)
# --------------------------------------------

exec(compile(open(ROOT_DIR / 'server_legacy_routes.py').read(), 'server_legacy_routes.py', 'exec'))

# Maintained coaching workbench routes.  Mounted after the legacy exec so they
# can reuse its authenticated/admin helpers without adding to the legacy blob.
from routes.coaching_clients import router as coaching_clients_router, init_coaching_router
init_coaching_router(db, get_user_from_request, verify_admin)
app.include_router(coaching_clients_router)
from routes.coaching_week import router as coaching_week_router, init_coaching_week
init_coaching_week(db, get_user_from_request, verify_admin)
app.include_router(coaching_week_router)
from routes.rg_classroom import router as rg_classroom_router
app.include_router(rg_classroom_router, prefix="/api/coaching-week")
from routes.mentor_schedule import router as mentor_schedule_router
app.include_router(mentor_schedule_router)

# Universal profile completion and the guarded retroactive campaign.  Mounted
# after the legacy exec so it can reuse the canonical auth/admin helpers.
from routes.profile_completion import router as profile_completion_router, init_profile_completion_router
init_profile_completion_router(db, get_user_from_request, verify_admin)
app.include_router(profile_completion_router)

from routes.assignment_importer import router as assignment_importer_router, init_assignment_importer_router
init_assignment_importer_router(get_user_from_request)
app.include_router(assignment_importer_router)

from routes.oneday import router as oneday_router, init_oneday_router
init_oneday_router(get_user_from_request)
app.include_router(oneday_router)
from routes.focus_price_interest import router as focus_price_interest_router, init_focus_price_interest_router
init_focus_price_interest_router(get_user_from_request, verify_admin)
app.include_router(focus_price_interest_router)
from routes.walkthrough import router as walkthrough_router, init_walkthrough_router
init_walkthrough_router(get_user_from_request, verify_admin)
app.include_router(walkthrough_router)
from routes.oneday_staff import router as oneday_staff_router, init_oneday_staff_router
init_oneday_staff_router(get_user_from_request)
app.include_router(oneday_staff_router)
from routes.oneday_invites import router as oneday_invites_router, init_oneday_invites_router
init_oneday_invites_router(get_user_from_request, verify_admin)
app.include_router(oneday_invites_router)
from routes.oneday_monthly_codes import (
    router as oneday_monthly_codes_router,
    init_oneday_monthly_codes_router,
)
init_oneday_monthly_codes_router(get_user_from_request)
app.include_router(oneday_monthly_codes_router)
from routes.partner_organizations import (
    router as partner_organizations_router,
    init_partner_organizations_router,
    bootstrap_oneday_partner,
)
init_partner_organizations_router(get_user_from_request, verify_admin)
app.include_router(partner_organizations_router)
from routes.fulton_grace_rooms import router as fulton_grace_rooms_router
app.include_router(fulton_grace_rooms_router)
from routes.white_label_spaces import router as white_label_spaces_router
app.include_router(white_label_spaces_router)

_fulton_seat_worker = None


@app.on_event("startup")
async def start_fulton_seat_alert_worker():
    global _fulton_seat_worker
    from services.admin_login_alerts import _is_production
    if _is_production():
        import asyncio
        from services.fulton_grace_access import alert_worker
        _fulton_seat_worker = asyncio.create_task(alert_worker(db))


@app.on_event("shutdown")
async def stop_fulton_seat_alert_worker():
    if _fulton_seat_worker:
        _fulton_seat_worker.cancel()

from routes.group_spaces import router as group_spaces_router, init_group_spaces
from services.group_spaces import ensure_group_spaces
init_group_spaces(get_user_from_request, verify_admin)
app.include_router(group_spaces_router)

# --------------------------------------------
# INCLUDE ROUTER & MIDDLEWARE
# --------------------------------------------

from routes.outreach import router as outreach_router
app.include_router(outreach_router)
app.include_router(api_router)

# Analytics router is mounted AFTER the legacy routes so the maintained legacy
# implementations of /analytics/{track,individual,community,circle} take
# precedence (the modular copies were never dependency-initialized). The
# modular router still uniquely serves /analytics/landing-hero (self-contained).
init_analytics_routes(db, get_user_from_request)
app.include_router(analytics_router, prefix="/api")
app.include_router(admin_analytics_router, prefix="/api")

# Google Tasks is READ-ONLY (import-only). Reading task lists and importing
# tasks -> commitments is supported; every WRITE-BACK path (two-way sync) stays
# retired and returns 410 Gone. These routes still live in the 13k-line legacy
# blob, so we gate by method+path here rather than editing that exec'd file.
# Added before CORS so CORS wraps the 410 response. Mongo data is untouched.
_TASK_LISTS_PREFIX = "/api/tasks/lists"
_WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _is_retired_write(method: str, path: str) -> bool:
    # Full two-way sync + single-commitment push to Google are retired.
    if path == "/api/tasks/sync-two-way":
        return True
    if path.startswith("/api/commitments/") and path.endswith("/sync-to-google"):
        return True
    # Direct writes to Google task lists/tasks are retired; GET (read) is allowed
    # so on-demand import can list task lists and their tasks.
    if (path == _TASK_LISTS_PREFIX or path.startswith(_TASK_LISTS_PREFIX + "/")) and method in _WRITE_METHODS:
        return True
    return False


class _RetiredEndpointGate:
    """Pure-ASGI gate returning 410 for retired Google Tasks write-back routes.

    Implemented as raw ASGI middleware (NOT ``@app.middleware("http")`` /
    BaseHTTPMiddleware) on purpose. BaseHTTPMiddleware buffers the downstream
    response through an anyio memory stream and re-raises any mid-stream error
    as a 500. Behind the production proxy that turned multi-chunk static
    streaming (the large CRA JS/CSS bundles) into hard 500s while small,
    single-chunk files served fine. A raw ASGI passthrough never wraps the
    response stream, so StaticFiles streams directly to the client.

    Only ``/api/`` writes can ever be retired, so everything else (static
    assets, the SPA shell, all GETs) bypasses the gate immediately.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            path = scope.get("path", "")
            if path.startswith("/api/") and _is_retired_write(scope.get("method", ""), path):
                response = JSONResponse(
                    status_code=410,
                    content={"detail": "Google Tasks two-way sync has been retired; import is read-only."},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)
app.add_middleware(_RetiredEndpointGate)


_PROTECTED_PREFIXES = (
    "/api/ai/",
    "/api/cognitive/",
    "/api/calendar/",
    "/api/focus/",
    "/api/operating-plans",
    "/api/sprint-plans",
    "/api/projects",
    "/api/people/",
    "/api/meeting-reports",
    "/api/recordings",
    "/api/attio",
    "/api/sprint-syncs",
)


_PROTECTED_COACH_ROUTES = {
    ("POST", "/api/coach/ask"),
    ("POST", "/api/coach/recommend"),
    ("POST", "/api/coach/recommendation"),
    ("POST", "/api/coach/schedule-sprint"),
    ("GET", "/api/coach/history"),
    ("GET", "/api/coach/results-insight"),
    ("GET", "/api/coach/results-narration"),
}


def _requires_pro_access(method: str, path: str) -> bool:
    """Keep analytical, AI, integration, and advanced-planning APIs Pro-only."""
    if (method, path) in {
        ("POST", "/api/cognitive/sprint-complete"),
        ("POST", "/api/cognitive/record-break"),
    }:
        # Completing the timer and recording the basic post-sprint break/check-in
        # are part of the Free core loop.
        return False
    if any(path.startswith(prefix) for prefix in _PROTECTED_PREFIXES):
        return True
    if (method, path) in _PROTECTED_COACH_ROUTES:
        return True
    if path in {"/api/analytics/individual", "/api/sprints/stats"}:
        return True
    if method == "GET" and path in {
        "/api/stats/community-comparison",
        "/api/stats/circle-comparison",
    }:
        return True
    if path == "/api/sprints/reflections" and method == "GET":
        return True
    if path.startswith("/api/analytics/circle/"):
        return True
    if path.startswith("/api/tasks/"):
        # Connected-app settings remain visible, and a member may always turn
        # an existing integration off. Every import, sync, and Google task read
        # requires Pro.
        if path == "/api/tasks/sync-settings":
            return method == "POST"
        return True
    if path.startswith("/api/calendar/"):
        return True
    if path == "/api/cowork/schedule/book" and method == "POST":
        return True
    if path == "/api/live-rooms/live-count" or path == "/api/live-rooms/peek":
        return False
    # Live Room joins are NOT gated here: the join endpoint allows Pro or the
    # Free plan's weekly Room pass (services/room_pass.py).
    if path in {
        "/api/scheduled-rooms",
        "/api/scheduled-rooms/instant",
        "/api/scheduled-rooms/join",
    } and method == "POST":
        # Guests retain their existing public first-session flow; the join
        # handler applies the entitlement only after resolving an auth user.
        return path != "/api/scheduled-rooms/join"
    if (
        path.startswith("/api/scheduled-rooms/")
        and path.endswith("/invite")
        and method == "POST"
    ):
        return True
    if path == "/api/sprint-rooms/join" and method == "POST":
        return True
    if path == "/api/sprints/calendar-email" and method == "POST":
        return True
    if path.startswith("/api/sprint-syncs"):
        return True
    if (
        path.startswith("/api/sprints/")
        and path.endswith("/room")
        and method == "POST"
    ):
        return True
    return False


class _ProEntitlementGate:
    """ASGI route gate for Pro-only API families, without BaseHTTPMiddleware."""

    def __init__(self, application):
        self.application = application

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.application(scope, receive, send)
            return

        method = scope.get("method", "")
        path = scope.get("path", "")
        if not _requires_pro_access(method, path):
            await self.application(scope, receive, send)
            return

        # Disabling Google Tasks sync is an allowed free action. Only a strict
        # JSON boolean false is considered a disable; malformed or truthy
        # lookalikes must never skip the Pro check.
        downstream_receive = receive
        if path == "/api/tasks/sync-settings" and method == "POST":
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] != "http.request":
                    continue
                body.extend(message.get("body", b""))
                if not message.get("more_body", False):
                    break
            try:
                settings = __import__("json").loads(body or b"{}")
            except (TypeError, ValueError):
                settings = {}
            if isinstance(settings, dict) and settings.get("enabled") is False:
                sent = False

                async def replay_receive():
                    nonlocal sent
                    if not sent:
                        sent = True
                        return {"type": "http.request", "body": bytes(body), "more_body": False}
                    return await receive()

                await self.application(scope, replay_receive, send)
                return

            sent = False

            async def replay_receive():
                nonlocal sent
                if not sent:
                    sent = True
                    return {"type": "http.request", "body": bytes(body), "more_body": False}
                return await receive()

            downstream_receive = replay_receive

        try:
            request = Request(scope, receive=downstream_receive)
            user = await get_user_from_request(request)
            from services.freemium import ensure_pro_access
            await ensure_pro_access(user, db)
        except HTTPException as exc:
            response = JSONResponse(
                status_code=exc.status_code,
                content={"detail": exc.detail},
                headers=exc.headers,
            )
            await response(scope, downstream_receive, send)
            return

        await self.application(scope, downstream_receive, send)


app.add_middleware(_ProEntitlementGate)


async def _buffer_sync_disable(receive):
    """Read a sync-settings body once; return a replaying receive and whether
    the request strictly disables sync (``{"enabled": false}``)."""
    body = bytearray()
    while True:
        message = await receive()
        if message["type"] != "http.request":
            continue
        body.extend(message.get("body", b""))
        if not message.get("more_body", False):
            break
    try:
        settings = __import__("json").loads(body or b"{}")
    except (TypeError, ValueError):
        settings = {}
    sent = False

    async def replay_receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}
        return await receive()

    return replay_receive, isinstance(settings, dict) and settings.get("enabled") is False


class _WorkspaceTrialGate:
    """Enforce the ended-trial boundary on authenticated APIs, not just the UI."""

    def __init__(self, application):
        self.application = application

    async def __call__(self, scope, receive, send):
        from services.workspace_trial import (
            trial_gate_exempt,
        )
        path = scope.get("path", "")
        if (
            scope.get("type") == "http"
            and scope.get("method") == "POST"
            and path == "/api/tasks/sync-settings"
        ):
            # Turning Google Tasks sync off stays available after a trial ends.
            # Only a strict JSON boolean false counts; anything else is gated.
            receive, disabling = await _buffer_sync_disable(receive)
            if disabling:
                await self.application(scope, receive, send)
                return
        if (
            scope.get("type") == "http"
            and scope.get("method") != "OPTIONS"
            and path.startswith("/api/")
            and not trial_gate_exempt(path)
        ):
            try:
                user = await get_user_from_request(Request(scope, receive=receive))
            except HTTPException as exc:
                if exc.status_code not in {401, 404}:
                    raise
            else:
                if user.get("requires_checkout"):
                    response = JSONResponse(status_code=402, content={"detail": {
                        "code": "subscription_required",
                        "message": "Your trial has ended. Choose a subscription to continue.",
                    }})
                    await response(scope, receive, send)
                    return
        await self.application(scope, receive, send)


app.add_middleware(_WorkspaceTrialGate)


app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=allowed_origins(os.environ),
    allow_methods=["*"],
    allow_headers=["*"],
)


def _normalized_project_name(name):
    return " ".join(str(name or "").split()).strip()[:60]
async def _create_db_indexes_impl():
    """Create database indexes.

    Each index is wrapped in its own try/except so one pre-existing index
    (with auto-generated name + different unique flag) cannot abort the
    creation of the rest of the indexes for the rest of the collections.
    Runs as a fire-and-forget background task so the startup handler returns
    immediately, keeping total boot time under Replit's ~30 s startup deadline.
    """
    async def _idx(col, keys, **kw):
        try:
            await col.create_index(keys, **kw)
        except Exception as e:
            logger.debug(f"Index skipped on {col.name} {keys}: {e}")

    await _idx(db.auth_handoffs, "expires_at", expireAfterSeconds=0)
    await _idx(db.legacy_magic_claims, "expires_at", expireAfterSeconds=0)

    # Remote MCP OAuth state is short-lived; token and audit queries are always
    # scoped by user/client.  These are additive indexes and safe on old DBs.
    await _idx(db.mcp_clients, "client_id", unique=True)
    await _idx(db.mcp_codes, "code_hash", unique=True)
    await _idx(db.mcp_codes, "expires_at", expireAfterSeconds=0)
    await _idx(db.mcp_tokens, "token_hash", unique=True)
    await _idx(db.mcp_tokens, [("user_id", 1), ("client_id", 1)])
    await _idx(db.mcp_tokens, "expires_at", expireAfterSeconds=0)
    await _idx(db.mcp_consents, "expires_at", expireAfterSeconds=0)
    await _idx(db.mcp_audit_logs, [("user_id", 1), ("created_at", -1)])

    # Cowork calendar bookings (routes/cowork_calendar.py): one booking per
    # user per session slot; day-schedule reads by slot_start range.
    await _idx(db.cowork_bookings, [("user_id", 1), ("slot_start", 1)], unique=True)
    await _idx(db.cowork_bookings, "slot_start")
    await _idx(db.cowork_bookings, "calendar_needs_sync", sparse=True)
    await _idx(db.cowork_calendar_invites, [("status", 1), ("user_id", 1)])
    await _idx(db.cowork_calendar_invites, [("user_id", 1), ("slot_start", 1)])
    await _idx(db.cowork_calendar_invites, [("active", 1), ("reconciled_at", 1)])
    # Cowork session reminders + partner-match notifications
    # (cowork_notifications.py): reserve-before-send dedupe rows.
    await _idx(db.cowork_reminder_log,
               [("user_id", 1), ("slot_start", 1), ("kind", 1)], unique=True)
    await _idx(db.cowork_match_notified,
               [("user_id", 1), ("slot_start", 1)], unique=True)
    # Feedback screenshots are deleted independently from their feedback rows
    # after their retention window; this index keeps opportunistic sweeps fast.
    await _idx(db.alpha_feedback, "screenshot_expires_at", sparse=True)
    await _idx(db.commitments, "user_id")
    await _idx(db.commitments, [("user_id", 1), ("status", 1)])
    await _idx(db.coaching_client_requests, "request_id", unique=True)
    await _idx(
        db.coaching_client_requests, [("user_id", 1), ("status", 1)],
        unique=True, partialFilterExpression={"status": "pending"},
    )
    await _idx(db.users, [("coaching_client_active", 1), ("user_id", 1)])
    await _idx(db.coaching_summary_drafts, "draft_id", unique=True)
    await _idx(db.coaching_summary_drafts, [("user_id", 1), ("status", 1)])
    await _idx(db.coaching_transcripts, "retention_expires_at", expireAfterSeconds=0)
    await _idx(db.users, [("profile_completed_at", 1), ("email", 1)])
    await _idx(db.profile_completion_campaigns, "draft_id", unique=True)
    await _idx(db.profile_completion_campaigns, [("status", 1), ("expires_at", 1)])
    await _idx(
        db.profile_completion_campaign_deliveries,
        [("campaign_key", 1), ("email", 1)],
        unique=True,
    )
    await _idx(db.google_link_intents, "expires_at", expireAfterSeconds=0)
    await _idx(db.commitments, [("user_id", 1), ("google_task_id", 1)])
    # Curated Partner Experiences: team catalogue reads and one enrollment per
    # member/experience. The unique enrollment index makes join idempotent.
    await _idx(db.partner_experiences, [("team_id", 1), ("status", 1), ("start_date", 1)])
    await _idx(db.partner_experiences, "experience_id", unique=True)
    await _idx(
        db.experience_enrollments,
        [("experience_id", 1), ("team_id", 1), ("user_id", 1)],
        unique=True,
    )
    # Per-user AI rate limiting (services/rate_limit.py): the unique index makes
    # the fixed-window counter upsert race-safe across workers; the TTL index
    # garbage-collects closed windows.
    await _idx(
        db.rate_limits,
        [("user_id", 1), ("feature", 1), ("window_start", 1)],
        unique=True,
    )
    await _idx(db.rate_limits, "expires_at", expireAfterSeconds=0)
    await _idx(db.coaching_weeks, [("organization_id", 1), ("member_id", 1), ("session_date", -1)])
    await _idx(db.coaching_objectives, [("organization_id", 1), ("user_id", 1)])
    await _idx(db.rg_classroom_items, [("organization_id", 1), ("position", 1)])
    await _idx(db.rg_classroom_progress, [("user_id", 1), ("item_key", 1)])
    await _idx(db.mentor_office_hours, [("organization_id", 1), ("mentor_id", 1), ("status", 1), ("ends_at", 1)])
    await _idx(db.mentor_participation, [("organization_id", 1), ("member_id", 1), ("kind", 1)])
    await _idx(db.mentor_appointments, [("organization_id", 1), ("member_id", 1), ("mentor_id", 1), ("generation", 1)])
    # OneDay assignment importer: drafts contain only editable extracted rows and
    # expire automatically; fingerprints make apply retries race-safe.
    await _idx(db.assignment_import_drafts, "draft_id", unique=True)
    await _idx(db.assignment_import_drafts, "expires_at", expireAfterSeconds=0)
    await _idx(db.oneday_memberships, "user_id", unique=True)
    await _idx(db.oneday_memberships, [("status", 1), ("role", 1)])
    await _idx(db.oneday_invites, "invite_id", unique=True)
    await _idx(db.oneday_invites, "token_hash", unique=True)
    await _idx(db.oneday_invites, [("status", 1), ("expires_at", 1)])
    await _idx(db.oneday_invites, [("kind", 1), ("accepted_user_ids", 1)])
    await _idx(
        db.oneday_invites,
        [("kind", 1), ("period", 1), ("access_kind", 1)],
        unique=True,
        partialFilterExpression={"kind": "monthly_code"},
    )
    await _idx(db.oneday_cohorts, [("status", 1), ("created_at", -1)])
    await _idx(db.oneday_cohort_memberships, [("cohort_id", 1), ("status", 1)])
    await _idx(db.oneday_cohort_memberships, [("user_id", 1), ("status", 1)])
    await _idx(db.oneday_mentor_assignments, [("mentor_id", 1), ("status", 1)])
    await _idx(db.oneday_mentor_assignments, [("student_id", 1), ("status", 1)])
    await _idx(
        db.oneday_mentor_assignments,
        [("cohort_id", 1), ("mentor_id", 1), ("student_id", 1)],
        unique=True,
    )
    await _idx(db.oneday_help_requests, [("student_id", 1), ("status", 1), ("updated_at", -1)])
    # Generic Partner Programs.  These collections are deliberately separate
    # from legacy OneDay data until an explicit migration is approved.
    await _idx(db.partner_organizations, "organization_id", unique=True)
    await _idx(db.partner_organizations, "slug", unique=True)
    await _idx(db.partner_memberships, [("organization_id", 1), ("user_id", 1)], unique=True)
    await _idx(db.partner_memberships, [("organization_id", 1), ("status", 1), ("role", 1)])
    await _idx(db.partner_code_redemptions,
               [("organization_id", 1), ("user_id", 1), ("month", 1), ("role", 1)],
               unique=True)
    await _idx(db.partner_code_redemptions, [("organization_id", 1), ("month", 1), ("role", 1)])
    await _idx(db.partner_cohorts, [("organization_id", 1), ("status", 1), ("created_at", -1)])
    await _idx(db.partner_rosters, [("organization_id", 1), ("cohort_id", 1), ("user_id", 1)], unique=True)
    await _idx(db.partner_assignments, [("organization_id", 1), ("cohort_id", 1), ("mentor_id", 1), ("member_id", 1)], unique=True)
    await _idx(db.partner_assignments, [("organization_id", 1), ("mentor_id", 1), ("status", 1)])
    await _idx(db.partner_help_requests, [("organization_id", 1), ("member_id", 1), ("status", 1), ("updated_at", -1)])
    await bootstrap_oneday_partner()
    from services.brokerage_programs import bootstrap_fulton_grace
    await bootstrap_fulton_grace(db)
    await _idx(db.group_space_commitments, [("space_id", 1), ("week_start", 1), ("user_id", 1)])
    await ensure_group_spaces(db)
    await _idx(db.users, "oneday_cohort_member", sparse=True)
    await _idx(db.sprint_logs, [("user_id", 1), ("completed", 1), ("completed_at", -1)])
    await _idx(db.commitments, [("user_id", 1), ("completed", 1), ("completed_at", -1)])
    await _idx(db.commitments, [("user_id", 1), ("source", 1), ("created_at", -1)])
    await _idx(db.live_room_joins, [("user_id", 1), ("room_key", 1), ("joined_at", -1)])
    await _idx(
        db.commitments,
        [("user_id", 1), ("import_fingerprint", 1)],
        unique=True,
        partialFilterExpression={"source": "oneday_assignment_import"},
    )
    # "My Plan" operating plans: one active plan per user, looked up by user+status.
    await _idx(db.operating_plans, [("user_id", 1), ("status", 1)])
    await _idx(db.projects, [("user_id", 1), ("status", 1)])
    await _idx(db.projects, "project_id")
    await _backfill_project_name_keys()
    try:
        await db.projects.create_index(
            [("user_id", 1), ("name_key", 1)],
            unique=True,
            partialFilterExpression={"status": "active", "name_key": {"$exists": True}},
        )
    except Exception as exc:
        logger.error(
            "Mandatory active Project-name uniqueness index failed: %s",
            type(exc).__name__,
        )
        raise RuntimeError("mandatory Project-name uniqueness index is unavailable") from exc
    await _create_mandatory_project_apply_indexes()
    await _idx(db.operating_plans, "plan_id")
    # "My Plan" daily seed log: the once-per-(user, day) idempotency guard for the
    # weekday core-action commitment + calendar block (reserve-before-create).
    await _idx(
        db.operating_plan_log,
        [("user_id", 1), ("kind", 1), ("local_date", 1)],
        unique=True,
    )
    # "My Plan" seeded commitments: at most one per (user, plan, day) so a retry
    # after a partial seed can't duplicate the day's core action. Partial so it
    # only constrains operating-plan seeds — never the user's own commitments.
    await _idx(
        db.commitments,
        [("user_id", 1), ("operating_plan_id", 1), ("scheduled_date", 1)],
        unique=True,
        partialFilterExpression={"source": "operating_plan"},
    )
    # Blog posts: slug lookups for the unified /blog article pages + uniqueness
    # of programmatically-published slugs (build_post_doc already de-dupes, but
    # the index makes the lookup fast and guards against races).
    await _idx(db.posts, "slug")
    await _idx(db.sprint_logs, "user_id")
    await _idx(db.sprint_logs, [("user_id", 1), ("date", -1)])
    await _idx(db.sprint_logs, [("user_id", 1), ("completed", 1)])
    # Post-sprint popup honest data layer. daily_focus_events is the at-most-once
    # idempotency ledger (one row per client completion_event_id) that guards the
    # $inc into daily_focus_stats, so a retry/double-click can't double-count.
    # daily_focus_stats is the authoritative per-(user, LOCAL-day) roll-up the
    # "Sprint Complete!" popup reads (sprints / focus minutes / breaks).
    await _idx(
        db.daily_focus_events,
        [("user_id", 1), ("completion_event_id", 1)],
        unique=True,
    )
    await _idx(
        db.daily_focus_stats,
        [("user_id", 1), ("local_date", 1)],
        unique=True,
    )
    await _idx(db.users, "user_id")
    # Authenticated member directory name search for starting a message.
    await _idx(db.users, "name", sparse=True)
    await _idx(db.users, "email", sparse=True)
    await _idx(db.users, "google_id", sparse=True)
    await _idx(db.users, "referral_code", sparse=True)
    # Referral attribution ledger: one row per invitee (idempotent counting) +
    # fast "who did X refer?" lookups driving the reward recompute.
    await _idx(db.referrals, "invitee_id", unique=True)
    await _idx(db.referrals, [("referrer_id", 1), ("status", 1)])
    # Anti-replay for SheerID student verification: a given verification_id may be
    # claimed by exactly ONE account. Partial so only users who actually hold a
    # verification are constrained (everyone else has no such field).
    await _idx(
        db.users,
        "student_verification.verification_id",
        unique=True,
        partialFilterExpression={"student_verification.verification_id": {"$exists": True}},
    )
    await _idx(db.circle_memberships, [("user_id", 1), ("status", 1)])
    await _idx(db.room_ritual_capabilities, "expires_at", expireAfterSeconds=0)
    await _idx(db.circle_notifications, [("recipient_id", 1), ("read", 1)])
    await _idx(db.sprint_day_sessions, [("user_id", 1), ("date", 1), ("ordinal", 1)])
    await _idx(db.sprint_day_sessions, [("room_id", 1), ("occurrence_start", 1)])
    await _idx(db.circle_memberships, [("circle_id", 1), ("status", 1)])
    await _idx(db.circles, "circle_id")
    await _idx(db.posts, "slug", sparse=True)
    await _idx(db.posts, "embed_url", sparse=True)
    # --- Sprint Rooms marketplace + favorites + onboarding hot paths ---
    await _idx(db.scheduled_rooms, "id", unique=True)
    await _idx(db.scheduled_rooms, [("status", 1), ("privacy", 1)])
    await _idx(db.scheduled_rooms, [("status", 1), ("privacy", 1), ("category", 1)])
    await _idx(db.scheduled_rooms, "owner_user_id")
    await _idx(db.scheduled_rooms, [("status", 1), ("featured", 1)])
    # --- Unified Sprint model (Sprint owns Room) ---
    await _idx(db.sprints, "sprint_id", unique=True)
    await _idx(db.sprints, [("owner_user_id", 1), ("status", 1)])
    # Idempotency for POST /api/sprints: a client-supplied client_key dedupes
    # rapid double-submits. Sparse compound unique (partial on client_key) so
    # only docs that carry a client_key participate — legacy/keyless sprints are
    # unaffected. A DuplicateKeyError here is caught and the existing sprint is
    # returned (see routes.unified_sprints.create_sprint).
    await _idx(
        db.sprints,
        [("owner_user_id", 1), ("client_key", 1)],
        unique=True,
        partialFilterExpression={"client_key": {"$exists": True}},
    )
    # Member messaging: deterministic private pair conversations, newest-first
    # pages, and recipient queue release/read updates.
    await _idx(db.member_message_conversations, "conversation_id", unique=True)
    await _idx(db.member_message_conversations, [("participant_ids", 1), ("updated_at", -1)])
    await _idx(db.member_messages, [("conversation_id", 1), ("created_at", -1)])
    await _idx(db.member_messages, [("sender_user_id", 1), ("recipient_user_id", 1), ("content", 1), ("created_at", -1)])
    await _idx(db.member_messages, [("sender_user_id", 1), ("recipient_user_id", 1), ("content_fingerprint", 1), ("created_at", -1)])
    await _idx(db.member_messages, [("recipient_user_id", 1), ("delivery_state", 1), ("release_claimed_at", 1)])
    await _idx(
        db.member_messages,
        [("recipient_user_id", 1), ("delivery_state", 1), ("created_at", -1)],
    )
    await _idx(db.member_favorites, [("user_id", 1), ("favorite_user_id", 1)], unique=True)
    await _idx(db.member_favorites, "favorite_user_id")
    await _idx(db.member_blocks, [("blocker_user_id", 1), ("blocked_user_id", 1)], unique=True)
    await _idx(db.member_blocks, "blocked_user_id")
    await _idx(db.member_message_reports, [("reporter_user_id", 1), ("conversation_id", 1), ("reason", 1), ("created_at", -1)])
    await _idx(db.member_message_reports, "dedupe_key", unique=True, sparse=True)
    await _idx(db.member_message_reports, [("status", 1), ("created_at", -1)])
    await _idx(db.member_message_rate_limits, [("key", 1), ("window_start", 1)], unique=True)
    await _idx(db.member_message_rate_limits, "expires_at", expireAfterSeconds=0)
    await _idx(db.member_message_pair_locks, "pair_key", unique=True)
    await _idx(db.member_message_pair_locks, "locked_until", expireAfterSeconds=0)
    await _idx(db.room_favorites, [("user_id", 1), ("room_id", 1)], unique=True)
    await _idx(db.room_favorites, "room_id")
    # Coworking-room join ledgers. The onboarding "Joined a Coworking Room" step
    # does an existence check across all three on every logged-in checklist load,
    # and these collections grow one row per join, so index the lookup key.
    await _idx(db.live_room_joins, "user_id")
    # Cowork history: "who overlapped my session" scans by room + join time,
    # and requests are looked up from both sides of the pair.
    await _idx(db.live_room_joins, [("room_key", 1), ("joined_at", -1)])
    await _idx(db.cowork_requests, "request_id", unique=True)
    await _idx(db.cowork_requests, [("to_user_id", 1), ("status", 1)])
    await _idx(db.cowork_requests, [("from_user_id", 1), ("status", 1)])
    # --- Post-sprint accountability check-ins: idempotent upsert per completion
    # event + newest-first listing on the Results tab. ---
    await _idx(db.sprint_reflections, [("user_id", 1), ("completion_event_id", 1)], unique=True)
    await _idx(db.sprint_reflections, [("user_id", 1), ("created_at", -1)])
    await _idx(db.sprint_reflections, [("user_id", 1), ("date", 1)])
    await _idx(db.sprint_rooms, "joined_user_ids")
    await _idx(db.scheduled_room_sessions, "identities")
    # --- Anchor-room email capture + reminder fan-out (public landing) ---
    # One signup per (email, room) and at-most-once reminder per occurrence.
    await _idx(db.room_reminder_signups, "dedupe_key", unique=True)
    await _idx(db.room_reminder_signups, "room_id")
    await _idx(db.room_reminder_sends, "reminder_id", unique=True)
    # --- Social feed (currently scanning 168 docs unindexed) ---
    await _idx(db.feed_items, [("created_at", -1)])
    await _idx(db.feed_items, [("user_id", 1), ("created_at", -1)])
    await _idx(db.feed_reactions, [("feed_item_id", 1), ("user_id", 1)])
    # --- Session lookup (auth-on-every-request) ---
    await _idx(db.user_sessions, "session_token", unique=True, sparse=True)
    await _idx(db.user_sessions, "user_id")
    # --- Activity log digests ---
    await _idx(db.activity_logs, [("user_id", 1), ("created_at", -1)])
    # --- Magic-link email tokens (auto-expire via TTL on expires_at) ---
    await _idx(db.magic_email_tokens, "expires_at", expireAfterSeconds=0)
    await _idx(db.magic_link_ip_limits, "expires_at", expireAfterSeconds=0)
    await _idx(db.magic_email_tokens, [("email", 1), ("created_at", -1)])
    await _idx(db.magic_email_tokens, [("email", 1), ("nonce", 1)], unique=True)
    # --- PERF (1.9): support new aggregations + digest hot paths ---
    await _idx(db.sprint_logs, [("user_id", 1), ("completed", 1), ("date", 1)])
    await _idx(db.commitments, [("user_id", 1), ("title", 1), ("scheduled_date", 1)])
    await _idx(db.circles, [("is_public", 1)])
    await _idx(db.relationship_touches, [("user_id", 1), ("date", 1)])
    await _idx(db.relationship_touches, [("user_id", 1), ("action", 1), ("date", 1)])
    await _idx(db.relationship_touches, [("user_id", 1), ("touch_type", 1)])
    await _idx(db.google_contacts, [("user_id", 1), ("birthday.month", 1)])
    # --- Live visitor monitor (admin) + analytics funnels: time-window scans ---
    await _idx(db.analytics_events, [("created_at", -1)])
    await _idx(db.analytics_events, [("created_at", -1), ("session_id", 1)])
    await _idx(db.users, [("created_at", -1)])
    await _idx(db.upgrade_intents, [("user_id", 1), ("created_at", 1)])
    await _idx(db.stripe_revenue_events, [("user_id", 1), ("paid_at", 1)])
    await _idx(db.stripe_revenue_events, [("stripe_customer_id", 1), ("paid_at", 1)])
    # --- SMS morning reminders: atomic once-per-(user, kind, local day) dedupe.
    # The reminder loop reserves a row by inserting it; this unique index makes
    # that reservation the source of truth so restarts/races can't double-send. ---
    await _idx(
        db.sms_reminder_log,
        [("user_id", 1), ("kind", 1), ("local_date", 1)],
        unique=True,
    )
    # Inbound SMS replies (accountability check-in): Twilio's MessageSid is the
    # idempotency key so a webhook retry can't re-apply the same reply.
    await _idx(db.sms_inbound_events, "message_sid", unique=True, sparse=True)
    # AI SMS coach: MessageSid reserve = at-most-one reply per inbound message;
    # (user_id, date, status) backs the per-user daily cap count.
    await _idx(db.sms_coach_log, "message_sid", unique=True, sparse=True)
    await _idx(db.sms_coach_log, [("user_id", 1), ("date", 1), ("status", 1)])
    # Live-room nudge weekly cap: count a user's recent nudges fast (rolling
    # 7-day window) so the <=3/week limit doesn't scan. The 1/day cap reuses the
    # unique (user_id, kind, local_date) index above.
    await _idx(db.sms_reminder_log, [("user_id", 1), ("kind", 1), ("reserved_at", -1)])
    # Cross-category SMS budget history and reviewable skipped-send reasons.
    await _idx(db.sms_automated_send_log, [("user_id", 1), ("sent_at", -1)])
    await _idx(db.sms_automated_send_log, [("created_at", -1), ("status", 1)])
    # --- Email room nudges (email_nudges.py): atomic once-per-(user, local day)
    # reservation, shared across both nudge kinds (combined 1/day cap), plus the
    # rolling weekly-cap count. ---
    await _idx(
        db.email_nudge_log,
        [("user_id", 1), ("kind", 1), ("local_date", 1)],
        unique=True,
    )
    await _idx(db.email_nudge_log, [("user_id", 1), ("kind", 1), ("reserved_at", -1)])
    # --- Weekly Results email: at most once per (user, ISO week). The Friday
    # 3 PM send reserves a row here before sending so a restart inside the hour
    # can't double-send the weekly recap. ---
    await _idx(
        db.weekly_results_log,
        [("user_id", 1), ("kind", 1), ("local_week", 1)],
        unique=True,
    )
    # --- Sprint Plans (AI goal plans) ---
    from services.sprint_plan_indexes import (
        migrate_objective_set_date_index,
        migrate_plan_id_index,
    )
    from services.sprint_plan_readiness import (
        mark_migrations_failed,
        mark_migrations_ready,
        mark_migrations_started,
    )
    mark_migrations_started()
    try:
        await migrate_plan_id_index(db)
        await migrate_objective_set_date_index(db)
    except Exception as e:
        mark_migrations_failed(e)
        logger.exception(
            "CRITICAL: Sprint Plan index migration failed; mutating Sprint Plan APIs remain disabled"
        )
    else:
        mark_migrations_ready()
        logger.info("Sprint Plan index migrations complete; writes enabled")
    await _idx(db.sprint_plans, [("user_id", 1), ("status", 1)])
    await _idx(db.sprint_plans, [("user_id", 1), ("created_at", -1)])
    await _idx(db.sprint_plan_objectives, "objective_id", unique=True)
    await _idx(db.sprint_plan_objectives, [("user_id", 1), ("date", 1)])
    await _idx(db.sprint_plan_objectives, [("plan_id", 1), ("status", 1)])
    await _idx(db.sprint_plan_objectives, "google_event_id", sparse=True)
    await _idx(db.sprint_plan_events, [("user_id", 1), ("created_at", -1)])
    await _idx(db.sprint_plan_events, [("plan_id", 1), ("event", 1)])
    # --- Meeting Recordings (Phase 3) ---
    await _idx(db.recordings, "recording_id", unique=True)
    await _idx(db.recordings, [("host_user_id", 1), ("created_at", -1)])
    # At most ONE active (recording|processing) recording per room. active_room_name holds
    # the room name only while active and is $unset on every terminal finalize write, so a
    # unique+sparse index makes /start an atomic one-active-per-room reservation (the recap
    # reaches every attendee, so a duplicate concurrent recording would double-email the room).
    await _idx(db.recordings, "active_room_name", unique=True, sparse=True)
    await _idx(db.recording_events, [("user_id", 1), ("created_at", -1)])
    await _idx(db.recording_events, [("recording_id", 1), ("event", 1)])
    # --- Private layered meeting reports ---
    await _idx(db.meeting_reports, "report_id", unique=True)
    await _idx(db.meeting_reports, [("authorized_user_ids", 1), ("created_at", -1)])
    await _idx(db.meeting_reports, [("recording_id", 1), ("scope", 1)])
    await _idx(db.report_brand_assets, "asset_id", unique=True)
    await _idx(db.meeting_transcripts, "recording_id", unique=True)
    # Hard 90-day transcript retention. The explicit sweeper deletes due rows
    # promptly; TTL is the database-level safety net after worker downtime.
    await _idx(db.meeting_transcripts, "expires_at", expireAfterSeconds=0)
    await _idx(db.meeting_report_deliveries, "delivery_key", unique=True)
    await _idx(
        db.meeting_report_deliveries,
        [("status", 1), ("lease_until", 1)],
    )
    await _idx(db.meeting_report_digest_log, "digest_key", unique=True)
    await _idx(db.meeting_report_digest_log, [("status", 1), ("lease_until", 1)])
    await _idx(db.meeting_report_digest_settings, "user_id", unique=True)
    # --- Resend email delivery webhook events ---
    # Svix delivers at-least-once, so svix_id is the idempotency key (reject dupes).
    await _idx(db.email_events, "svix_id", unique=True, sparse=True)
    # Per-broadcast stat rollups + unique-recipient counts.
    await _idx(db.email_events, [("broadcast_id", 1), ("type", 1)])
    await _idx(db.email_events, [("type", 1), ("email_id", 1)])
    # --- People (Lite CRM) ---
    # contacts: primary list + due-today card query + Google dedupe re-import
    await _idx(db.contacts, [("user_id", 1), ("archived_at", 1)])
    await _idx(db.contacts, [("user_id", 1), ("next_touch_date", 1)])
    await _idx(db.contacts, "google_contact_id", sparse=True)
    # contact_emails: email lookup for Gmail/Calendar matching
    await _idx(db.contact_emails, [("user_id", 1), ("email", 1)])
    await _idx(db.contact_emails, "contact_id")
    # contact_activities: unique (contact_id, external_id) prevents any sync job
    # from creating duplicate rows on a re-run. partialFilterExpression scopes the
    # unique constraint to rows that actually carry an external_id (sync activities)
    # so manual activities (external_id absent/null) are never subject to it.
    await _idx(
        db.contact_activities,
        [("contact_id", 1), ("external_id", 1)],
        unique=True,
        partialFilterExpression={"external_id": {"$exists": True, "$ne": None}},
    )
    await _idx(db.contact_activities, "contact_id")
    await _idx(db.contact_activities, [("user_id", 1), ("at", -1)])
    # commitment_contacts join table: one row per (commitment, contact) pair;
    # user_id index covers purge-on-delete and ownership checks.
    await _idx(
        db.commitment_contacts,
        [("commitment_id", 1), ("contact_id", 1)],
        unique=True,
    )
    await _idx(db.commitment_contacts, "user_id")
    await _idx(db.commitment_contacts, "contact_id")
    logger.info("Database indexes created/verified")


# Module-level references so these fire-and-forget startup tasks aren't garbage-
# collected mid-run (asyncio keeps only a weak reference to a bare create_task()).
_index_task = None
_seed_task = None
_unified_migration_task = None


def _log_startup_task_exc(task):
    """Done-callback: surface a crashed startup task (create_task swallows it)."""
    import asyncio as _asyncio
    try:
        exc = task.exception()
    except (_asyncio.CancelledError, Exception):
        # Cancelled at shutdown (CancelledError is BaseException, not Exception)
        # or no result yet — nothing to report.
        return
    if exc is not None:
        logger.warning(f"startup background task failed: {exc!r}")


@app.on_event("startup")
async def create_db_indexes():
    """Schedule DB index creation as a non-blocking background task.

    Returning immediately keeps the worker's startup under Replit's ~30 s boot
    deadline. The actual index work runs concurrently in the already-running
    event loop — indexes are idempotent so missing them for a few extra seconds
    on a redeploy is harmless.
    """
    global _index_task
    import asyncio as _asyncio
    _index_task = _asyncio.create_task(_create_db_indexes_impl())
    _index_task.add_done_callback(_log_startup_task_exc)
    from services.team_invite_tokens import migrate_invite_tokens
    invite_migration = _asyncio.create_task(migrate_invite_tokens(db))
    invite_migration.add_done_callback(_log_startup_task_exc)
    from services.commitment_priority import migrate_priorities
    import asyncio
    priority_migration = asyncio.create_task(migrate_priorities(db))
    priority_migration.add_done_callback(_log_startup_task_exc)


async def _seed_public_rooms_impl():
    """Idempotently seed public Sprint Rooms.

    Safe to run on every boot: deterministic ids + upsert, stable share_token,
    and the recurrence window rolls forward so it never expires. Runs in every
    environment (preview + production), so a deploy self-seeds production too.
    Runs as a fire-and-forget background task so the startup handler returns
    immediately, keeping total boot time under Replit's ~30 s startup deadline.
    """
    import secrets as _secrets
    from datetime import datetime as _dt, timezone as _tz, date as _date, timedelta as _td
    try:
        host_email = os.environ.get("SEED_HOST_EMAIL", "peter@1691inc.com")
        host = await db.users.find_one(
            {"email": host_email}, {"_id": 0, "user_id": 1, "team_id": 1, "title": 1}
        )
        if not host:
            logger.info(f"seed_public_rooms: host {host_email} not found; skipping")
            return
        uid = host["user_id"]
        # Make the host card credible if the title is empty/placeholder.
        if (host.get("title") or "").strip().lower() in ("", "test"):
            await db.users.update_one({"user_id": uid}, {"$set": {"title": "Founder, UpSprint.io"}})

        today = _date.today().isoformat()
        end = (_date.today() + _td(days=365)).isoformat()
        now_iso = _dt.now(_tz.utc).isoformat()
        rooms = [
            {
                "id": "seed_pub_cold_call",
                "name": "Sprint 1 · Revenue Generation",
                "description": "The non-negotiable first sprint. Your highest-value 75 minutes — sales, outreach, proposals — when cortisol peaks and focus is sharpest. Phone away, one app open, mics lock. New here? Drop in and try a sprint.",
                "category": "cold_calling", "start_local_time": "07:30", "duration_minutes": 90, "featured": True,
            },
            {
                "id": "seed_pub_deep_work",
                "name": "Sprint 2 · Creative & Strategic Work",
                "description": "Cameras on, mics locked, zero talking. Deep thinking, proposals, content, strategy — the work that requires you to actually think. One clean 75-minute block.",
                "category": "heads_down", "start_local_time": "09:15", "duration_minutes": 90, "featured": False,
            },
            {
                "id": "seed_pub_admin",
                "name": "Sprint 3 · The Revenue Rhythm",
                "description": "The relationship-building system: CRM activation, direct calls and video, nurturing, and brand reinforcement. Build the relationships that drive the business, alongside others doing the same.",
                "category": "admin", "start_local_time": "11:00", "duration_minutes": 90, "featured": False,
            },
        ]
        for r in rooms:
            rec = {
                "kind": "daily", "days_of_week": [], "start_local_time": r["start_local_time"],
                "timezone": "America/Chicago", "duration_minutes": r["duration_minutes"],
                "first_date": today, "end_date": end,
            }
            await db.scheduled_rooms.update_one(
                {"id": r["id"]},
                {
                    "$set": {
                        "owner_user_id": uid, "owner_team_id": host.get("team_id"),
                        "name": r["name"], "description": r["description"], "category": r["category"],
                        "privacy": "shareable", "recurrence": rec, "invitees": [],
                        "status": "active", "featured": r["featured"], "updated_at": now_iso, "is_seed": True,
                    },
                    "$setOnInsert": {
                        "id": r["id"], "created_at": now_iso, "share_token": _secrets.token_urlsafe(16),
                    },
                },
                upsert=True,
            )
        logger.info(f"seed_public_rooms: ensured {len(rooms)} public rooms for {host_email}")
    except Exception as e:
        logger.warning(f"seed_public_rooms failed: {e}")


@app.on_event("startup")
async def seed_public_rooms():
    """Schedule public-room seeding as a non-blocking background task.

    Returning immediately keeps the worker's startup under Replit's ~30 s boot
    deadline. The seeding is idempotent so running it slightly after requests
    start being served is harmless.
    """
    global _seed_task
    import asyncio as _asyncio
    _seed_task = _asyncio.create_task(_seed_public_rooms_impl())
    _seed_task.add_done_callback(_log_startup_task_exc)

@app.on_event("startup")
async def backfill_unified_sprints():
    """Fire-and-forget backfill of sprint docs for active instant rooms lacking
    sprint_id (see routes.unified_sprints.migrate_unified_sprints). Idempotent,
    so running it after requests start being served is harmless. Deferred to
    keep boot under Replit's ~30 s startup deadline."""
    global _unified_migration_task
    import asyncio as _asyncio

    async def _run():
        try:
            from routes.unified_sprints import migrate_unified_sprints
            await migrate_unified_sprints()
        except Exception as e:
            logger.warning(f"backfill_unified_sprints failed: {e}")

    _unified_migration_task = _asyncio.create_task(_run())
    _unified_migration_task.add_done_callback(_log_startup_task_exc)
async def start_substack_sync():
    """Start the periodic Substack→blog sync loop (leader-gated; see below)."""
    import asyncio
    
    async def sync_loop():
        await asyncio.sleep(10)  # Wait for app to fully start
        while True:
            try:
                import httpx, feedparser, uuid, re, html as html_mod
                from email.utils import parsedate_to_datetime
                from datetime import datetime, timezone
                
                async with httpx.AsyncClient(timeout=15) as http_client:
                    resp = await http_client.get("https://peterrmoulton.substack.com/feed")
                    resp.raise_for_status()
                
                feed = feedparser.parse(resp.text)
                created = 0
                
                for entry in feed.entries:
                    is_audio = any(l.get("type", "").startswith("audio/") for l in entry.get("links", []))
                    if is_audio:
                        continue
                    is_audio = any(e.get("type", "").startswith("audio/") for e in entry.get("enclosures", []))
                    if is_audio:
                        continue
                    
                    source_url = entry.get("link", "")
                    if not source_url:
                        continue
                    
                    existing = await db.posts.find_one({"embed_url": source_url})
                    if existing:
                        continue
                    
                    title = html_mod.unescape(entry.get("title", ""))
                    desc = entry.get("summary", entry.get("description", ""))
                    excerpt = desc.replace("<p>", "").replace("</p>", "").strip() if desc else ""
                    excerpt = html_mod.unescape(excerpt)
                    if len(excerpt) > 500:
                        excerpt = excerpt[:497] + "..."
                    
                    image_url = ""
                    for link in entry.get("links", []):
                        if link.get("type", "").startswith("image/"):
                            image_url = link.get("href", "")
                    
                    slug = re.sub(r'[^\w\s-]', '', title.lower().strip())
                    slug = re.sub(r'[\s_]+', '-', slug)
                    slug = re.sub(r'-+', '-', slug).strip('-')[:120]
                    
                    base_slug = slug
                    counter = 1
                    while await db.posts.find_one({"slug": slug}):
                        slug = f"{base_slug}-{counter}"
                        counter += 1
                    
                    try:
                        pub_date = parsedate_to_datetime(entry.get("published", "")).isoformat()
                    except Exception:
                        pub_date = datetime.now(timezone.utc).isoformat()
                    
                    await db.posts.insert_one({
                        "post_id": str(uuid.uuid4())[:8],
                        "slug": slug,
                        "title": title,
                        "excerpt": excerpt,
                        "content": "",
                        "type": "article",
                        "embed_url": source_url,
                        "embed_type": "article",
                        "thumbnail_url": image_url,
                        "tags": ["substack"],
                        "source_name": "Substack",
                        "published": True,
                        "author_id": "substack_sync",
                        "author_name": entry.get("author", "Peter Moulton"),
                        "published_at": pub_date,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    })
                    created += 1
                
                if created > 0:
                    logger.info(f"Substack sync: {created} new articles imported")
                    
            except Exception as e:
                logger.warning(f"Substack sync error: {e}")
            
            await asyncio.sleep(6 * 60 * 60)  # Every 6 hours
    
    asyncio.create_task(sync_loop())


async def start_favorite_notification_loop():
    """Wakes every 5 minutes to fan out 15-minute reminders to users who
    favorited a room that's about to start."""
    try:
        import asyncio
        from routes.scheduled_rooms import _notify_favorite_loop
        asyncio.create_task(_notify_favorite_loop())
        logger.info("Started favorite-room notification loop")
    except Exception as e:
        logger.warning(f"Could not start favorite notification loop: {e}")


async def start_sms_reminder_loop():
    """Launch the opt-in 7 AM weekday SMS reminder loop (production-gated;
    see sms_reminders.run_sms_reminder_loop)."""
    try:
        import asyncio
        from sms_reminders import run_sms_reminder_loop
        asyncio.create_task(run_sms_reminder_loop())
        logger.info("Started SMS morning-reminder loop")
    except Exception as e:
        logger.warning(f"Could not start SMS reminder loop: {e}")


async def start_sms_checkin_loop():
    """Launch the opt-in 6 PM weekday accountability check-in loop
    (production-gated; see sms_checkin.run_sms_checkin_loop)."""
    try:
        import asyncio
        from sms_checkin import run_sms_checkin_loop
        asyncio.create_task(run_sms_checkin_loop())
        logger.info("Started SMS evening check-in loop")
    except Exception as e:
        logger.warning(f"Could not start SMS check-in loop: {e}")


async def start_sms_nudge_loop():
    """Launch the opt-in "a room is live right now" social nudge loop
    (production-gated; see sms_nudges.run_sms_nudge_loop)."""
    try:
        import asyncio
        from sms_nudges import run_sms_nudge_loop
        asyncio.create_task(run_sms_nudge_loop())
        logger.info("Started SMS live-room nudge loop")
    except Exception as e:
        logger.warning(f"Could not start SMS live-room nudge loop: {e}")


async def start_email_nudge_loop():
    """Launch the opt-in email room-nudge loop ("your room is live" +
    "a familiar face is coworking"; production-gated; see
    email_nudges.run_email_nudge_loop)."""
    try:
        import asyncio
        from email_nudges import run_email_nudge_loop
        asyncio.create_task(run_email_nudge_loop())
        logger.info("Started email room-nudge loop")
    except Exception as e:
        logger.warning(f"Could not start email room-nudge loop: {e}")


async def start_sprint_plan_calendar_loop():
    """Launch the Sprint Plans Google Calendar top-up loop (opt-in per plan;
    see services.sprint_plan_calendar.run_calendar_topup_loop)."""
    try:
        import asyncio
        from services.sprint_plan_calendar import run_calendar_topup_loop
        asyncio.create_task(run_calendar_topup_loop())
        logger.info("Started Sprint Plans calendar top-up loop")
    except Exception as e:
        logger.warning(f"Could not start Sprint Plans calendar loop: {e}")


async def start_operating_plan_daily_loop():
    """Launch the "My Plan" weekday core-action seeding loop (opt-in per plan;
    see services.operating_plan_daily.run_operating_plan_daily_loop)."""
    try:
        import asyncio
        from services.operating_plan_daily import run_operating_plan_daily_loop
        asyncio.create_task(run_operating_plan_daily_loop())
        logger.info("Started My Plan daily-seed loop")
    except Exception as e:
        logger.warning(f"Could not start My Plan daily-seed loop: {e}")


async def start_recordings_sweeper_loop():
    """Launch the meeting-recordings recovery sweeper. Finalizes stopped recordings
    that no request ever woke up (host closed the tab after a chunk was lost) so
    transient transcript text is never retained indefinitely
    (see routes.recordings.run_recordings_sweeper_loop)."""
    try:
        import asyncio
        from routes.recordings import run_recordings_sweeper_loop
        asyncio.create_task(run_recordings_sweeper_loop())
        logger.info("Started meeting-recordings recovery sweeper loop")
    except Exception as e:
        logger.warning(f"Could not start recordings sweeper loop: {e}")


async def start_feedback_screenshot_retention_loop():
    """Remove expired feedback screenshots daily without deleting feedback rows."""
    import asyncio as _asyncio

    async def _run():
        while True:
            await _prune_expired_feedback_screenshots()
            await _asyncio.sleep(24 * 60 * 60)

    try:
        _asyncio.create_task(_run())
        logger.info("Started feedback screenshot retention loop")
    except Exception as e:
        logger.warning(f"Could not start feedback screenshot retention loop: {e}")


async def start_room_reminder_loop():
    """Launch the anchor-room email-reminder loop for anonymous landing-page
    signups (leader-gated; see routes.scheduled_rooms._room_reminder_loop)."""
    try:
        import asyncio
        from routes.scheduled_rooms import _room_reminder_loop
        asyncio.create_task(_room_reminder_loop())
        logger.info("Started anchor-room reminder loop")
    except Exception as e:
        logger.warning(f"Could not start anchor-room reminder loop: {e}")


# Module-level reference so the leader-election task isn't garbage-collected
# (asyncio keeps only a weak reference to a bare create_task() result).
async def start_cowork_reminder_loop():
    """Launch the booked-coworking-session email reminder loop
    (production-gated; see cowork_notifications.run_reminder_loop)."""
    try:
        import asyncio
        from cowork_notifications import run_reminder_loop
        asyncio.create_task(run_reminder_loop())
        logger.info("Started cowork session-reminder loop")
    except Exception as e:
        logger.warning(f"Could not start cowork session-reminder loop: {e}")

async def start_people_sync_loop():
    """Launch the People → Google Gmail + Calendar sync loop (every 30 min).
    Only syncs users who have enable_people=True AND google_people_sync_enabled=True.
    Errors in individual users are isolated; one bad token never crashes the loop."""
    try:
        import asyncio
        from services.people_google_sync import run_people_sync_loop
        asyncio.create_task(run_people_sync_loop())
        logger.info("Started People Google sync loop")
    except Exception as e:
        logger.warning(f"Could not start People Google sync loop: {e}")
async def start_digest_scheduler_loop():
    """Launch the hourly digest scheduler (6 AM briefings, daily digests,
    Monday burnout checks, Friday results / six-touch / team scoreboard,
    midnight recurring tasks). Before this, it only ran via `python
    digest_scheduler.py`, which the deployment never started.

    Off unless DIGEST_SCHEDULER_ENABLED=true, so turning these emails on is a
    deliberate decision.
    """
    if os.environ.get("DIGEST_SCHEDULER_ENABLED", "").strip().lower() not in {"1", "true", "yes"}:
        logger.info("Digest scheduler disabled (set DIGEST_SCHEDULER_ENABLED=true to enable)")
        return
    try:
        import asyncio
        from digest_scheduler import run_scheduler
        _digest_task = asyncio.create_task(run_scheduler())
        _BACKGROUND_TASKS.add(_digest_task)
        _digest_task.add_done_callback(_BACKGROUND_TASKS.discard)
        logger.info("Started digest scheduler loop")
    except Exception as e:
        logger.error(f"Could not start digest scheduler loop: {e}")


_BACKGROUND_TASKS: set = set()


async def _start_background_loops():
    """Launch every in-process background loop. Runs on exactly one worker."""
    import asyncio
    await start_substack_sync()
    await start_favorite_notification_loop()
    await start_sms_reminder_loop()
    await start_sms_checkin_loop()
    await start_sms_nudge_loop()
    await start_email_nudge_loop()
    await start_sprint_plan_calendar_loop()
    await start_operating_plan_daily_loop()
    await start_recordings_sweeper_loop()
    await start_feedback_screenshot_retention_loop()
    await start_room_reminder_loop()
    await start_cowork_reminder_loop()
    await start_people_sync_loop()
    from services.outreach_runner import run_loop as outreach_loop
    asyncio.create_task(outreach_loop())
    from services.leader_weekly_email import run_loop as weekly_group_report_loop
    asyncio.create_task(weekly_group_report_loop(db))
    logger.info("Started weekly group-report loop (automated delivery is production-only)")
    from services.circle_lifecycle import run_loop as circle_layer_loop
    asyncio.create_task(circle_layer_loop())
    await start_digest_scheduler_loop()


@app.on_event("startup")
async def start_background_loops_when_leader():
    """Start background loops on EXACTLY ONE worker.

    Under `uvicorn --workers N` every worker runs startup events, so without
    gating we'd start N copies of each loop → duplicate notifications and
    writes. A single VM-wide file lock elects one leader to run them; the other
    workers stand by and take over within ~60s if the leader dies (leader.py).
    """
    global _leader_task
    import asyncio
    from leader import run_when_leader
    _leader_task = asyncio.create_task(run_when_leader(_start_background_loops))


@app.on_event("startup")
async def _import_task_classifier():
    """Deferred import of task_classifier (saves ~50–100 ms cold-start).
    Runs synchronously inside the startup event so every name is in globals()
    before the first request arrives.  The exec'd legacy routes read these names
    directly from this module's global namespace."""
    from services.task_classifier import (
        classify_task,
        classify_multiple_tasks,
        sort_and_prioritize_tasks,
        SPRINT_METADATA,
        COGNITIVE_LEVELS,
        ENERGY_LEVELS,
        PRIORITY_LEVELS,
    )
    g = globals()
    g['classify_task'] = classify_task
    g['classify_multiple_tasks'] = classify_multiple_tasks
    g['sort_and_prioritize_tasks'] = sort_and_prioritize_tasks
    g['SPRINT_METADATA'] = SPRINT_METADATA
    g['COGNITIVE_LEVELS'] = COGNITIVE_LEVELS
    g['ENERGY_LEVELS'] = ENERGY_LEVELS
    g['PRIORITY_LEVELS'] = PRIORITY_LEVELS


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()


# --------------------------------------------
# SEO ENDPOINTS (sitemap.xml, robots.txt)
# --------------------------------------------
# The authoritative public-route list, sitemap/robots content, and per-route
# <head> metadata all live in seo_meta.py so they stay a single source of truth
# shared with the SPA shell renderer in the frontend-serving block below.
from seo_meta import build_sitemap_xml, build_robots_txt, build_llms_txt, build_llms_full_txt, build_review_ld, render_index_html, render_blog_index_html, render_blog_404_html
from services.partner_hosts import FultonGraceHostMiddleware

app.add_middleware(FultonGraceHostMiddleware)

@app.get("/sitemap.xml", response_class=Response)
async def sitemap():
    # Static public pages (single source of truth) + any published dynamic blog
    # posts living at /blog/<slug>.
    from seo_meta import _esc as _xesc

    rows = []
    posts = await db.posts.find(
        {"published": True, "type": "blog", "slug": {"$exists": True, "$ne": ""}},
        {"_id": 0, "slug": 1, "updated_at": 1, "published_at": 1},
    ).to_list(length=1000)
    for p in posts:
        slug = (p.get("slug") or "").strip()
        if not slug:
            continue
        lastmod = (p.get("updated_at") or p.get("published_at") or "")[:10]
        lastmod_tag = f"\n    <lastmod>{_xesc(lastmod)}</lastmod>" if lastmod else ""
        rows.append(
            "  <url>\n"
            f"    <loc>{_xesc('https://upsprint.io/blog/' + slug)}</loc>{lastmod_tag}\n"
            "    <changefreq>monthly</changefreq>\n"
            "    <priority>0.7</priority>\n"
            "  </url>"
        )
    return Response(
        content=build_sitemap_xml("\n".join(rows)), media_type="application/xml"
    )

@app.get("/robots.txt", response_class=Response)
async def robots():
    return Response(content=build_robots_txt(), media_type="text/plain")

@app.get("/llms.txt", response_class=Response)
async def llms_txt():
    return Response(content=build_llms_txt(), media_type="text/plain; charset=utf-8")


@app.get("/llms-full.txt", response_class=Response)
async def llms_full_txt():
    return Response(content=build_llms_full_txt(), media_type="text/plain; charset=utf-8")


# Permanent personal referral links: https://upsprint.io/r/<code>. Redirect to the
# register-first auth screen, carrying the code as ?ref= (kept DISTINCT from the
# promo ?code= param) so the SPA can persist it and attribute the signup. 302 so
# browsers/proxies don't cache the redirect.
@app.get("/r/{code}")
async def referral_redirect(code: str):
    from urllib.parse import quote
    safe = quote((code or "").strip()[:64], safe="")
    return RedirectResponse(url=f"/auth?mode=signup&ref={safe}", status_code=302)


# --------------------------------------------
# SERVE FRONTEND (production single-port)
# --------------------------------------------
# When a production build of the React frontend exists, serve it from this same
# FastAPI process so the deployment can run on a single port. This is a no-op in
# development (the build directory does not exist there); in dev the frontend is
# served by the craco dev server, which proxies /api back to this backend.
from fastapi.staticfiles import StaticFiles as _StaticFiles
from fastapi.responses import FileResponse as _FileResponse, HTMLResponse as _HTMLResponse
from seo_meta import PUBLIC_PAGES as _PUBLIC_PAGES

_FRONTEND_BUILD = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "frontend", "build")
)
# Marketing SSG "island": prerendered, fully-rendered static HTML for the public
# marketing routes (built by `npm run build:marketing` into frontend/marketing-
# build/). When present, it takes precedence over the CRA shell + seo_meta
# injection for the specific routes it has prerendered; every other route falls
# through to the CRA SPA exactly as before. It is built ALONGSIDE the CRA app and
# does NOT exist in the current production deploy (it is added to the build step
# only at final cutover), so this whole island path is a no-op in production
# until then.
_MARKETING_BUILD = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "frontend", "marketing-build", "client")
)

class _ImmutableStaticFiles(_StaticFiles):
    """Serve content-hashed assets (CRA /static/**, island /assets/**) with a
    long, immutable cache. Their filenames change whenever their contents
    change, so browsers can safely cache them forever and skip the network on
    repeat visits."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


_CRA_ENABLED = os.path.isdir(_FRONTEND_BUILD)
_MARKETING_ENABLED = os.path.isdir(_MARKETING_BUILD)

_NO_STORE_HTML = {
    # HTML carries references to content-hashed JS/CSS, so a stale copy would
    # point browsers at filenames that no longer exist after a deploy. Never
    # cache it.
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
}

# CRA content-hashed assets (/static/**).
if _CRA_ENABLED:
    _static_dir = os.path.join(_FRONTEND_BUILD, "static")
    if os.path.isdir(_static_dir):
        app.mount("/static", _ImmutableStaticFiles(directory=_static_dir), name="static")

# Island content-hashed assets (/assets/**).
if _MARKETING_ENABLED:
    _marketing_assets = os.path.join(_MARKETING_BUILD, "assets")
    if os.path.isdir(_marketing_assets):
        app.mount(
            "/assets",
            _ImmutableStaticFiles(directory=_marketing_assets),
            name="marketing_assets",
        )

# ── Room-preview static asset ────────────────────────────────────────────────
# Publicly accessible PNG snapshot of the Sprint Room dashboard, used in
# marketing emails: https://upsprint.io/room-preview.png
# Source HTML: backend/static/room-preview-capture.html
# PNGs generated by: backend/static/generate_preview.py

_STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")

@app.api_route("/downloads/your-first-day-with-your-other-brain.pdf", methods=["GET", "HEAD"], include_in_schema=False)
async def book_download_pdf():
    # Deliberately bypass SPA fallback: an absent upload is a real 404.
    path = os.path.abspath(os.path.join(
        os.path.dirname(__file__), "..", "frontend", "public", "downloads",
        "your-first-day-with-your-other-brain.pdf",
    ))
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Guide PDF has not been uploaded yet")
    return _FileResponse(
        path, media_type="application/pdf",
        filename="your-first-day-with-your-other-brain.pdf",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/room-preview-capture", include_in_schema=False)
async def _room_preview_capture():
    html_path = os.path.join(_STATIC_DIR, "room-preview-capture.html")
    with open(html_path, encoding="utf-8") as fh:
        return _HTMLResponse(content=fh.read())


@app.get("/room-preview.png", include_in_schema=False)
async def _room_preview_png():
    path = os.path.join(_STATIC_DIR, "room-preview.png")
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Image not yet generated — run generate_preview.py")
    return _FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/room-preview-600.png", include_in_schema=False)
async def _room_preview_600():
    path = os.path.join(_STATIC_DIR, "room-preview-600.png")
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Image not yet generated — run generate_preview.py")
    return _FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# ── Sprint-day schedule static asset ─────────────────────────────────────────
# Publicly accessible PNG of the "90-Minute Sprint Day" schedule, used in
# marketing emails: https://upsprint.io/sprint-day.png
# Source HTML:  backend/static/sprint-day-capture.html
#               (regenerate via backend/static/build_sprint_day_capture.js)
# PNGs generated by: backend/static/generate_preview.py


@app.get("/sprint-day-capture", include_in_schema=False)
async def _sprint_day_capture():
    html_path = os.path.join(_STATIC_DIR, "sprint-day-capture.html")
    with open(html_path, encoding="utf-8") as fh:
        return _HTMLResponse(content=fh.read())


@app.get("/sprint-day.png", include_in_schema=False)
async def _sprint_day_png():
    path = os.path.join(_STATIC_DIR, "sprint-day.png")
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Image not yet generated — run generate_preview.py")
    return _FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/sprint-day-600.png", include_in_schema=False)
async def _sprint_day_600():
    path = os.path.join(_STATIC_DIR, "sprint-day-600.png")
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Image not yet generated — run generate_preview.py")
    return _FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


# Backward-compatible redirect for older emails that used the retired gold mark.

@app.get("/bloom-logo.png", include_in_schema=False)
async def _bloom_logo_png():
    return RedirectResponse(url="/upsprint-logo-red-dots.png", status_code=308)


if _CRA_ENABLED or _MARKETING_ENABLED:
    _INDEX_HTML = os.path.join(_FRONTEND_BUILD, "index.html")
    _HTML_CACHE = {}

    def _read_html(path):
        if path not in _HTML_CACHE:
            with open(path, "r", encoding="utf-8") as f:
                _HTML_CACHE[path] = f.read()
        return _HTML_CACHE[path]

    def _island_html_for_route(route: str):
        """Absolute path to the prerendered island HTML that OWNS this route, or
        None.

        Owned == a public page (per seo_meta.PUBLIC_PAGES) that has actually
        been prerendered. "/" maps to the island's root index.html (the
        prerendered anonymous home page); every other owned route maps to its
        own `<route>/index.html`. Logged-in visitors are bounced off "/" to the
        CRA app by a pre-paint script baked into the prerendered HTML.
        """
        if not _MARKETING_ENABLED or route not in _PUBLIC_PAGES:
            return None
        candidate = os.path.realpath(
            os.path.join(_MARKETING_BUILD, route.strip("/"), "index.html")
        )
        if candidate.startswith(_MARKETING_BUILD + os.sep) and os.path.isfile(candidate):
            return candidate
        return None

    # Homepage Review + AggregateRating JSON-LD, sourced from the featured
    # testimonials actually rendered on the home page (same query as
    # GET /api/testimonials). Computed lazily and cached with a short TTL so the
    # most-hit route does not run a DB query on every request. Best-effort: any
    # failure yields an empty block (no markup, never an error). The cache holds
    # an immutable string, so injecting it never mutates _HTML_CACHE.
    _REVIEW_LD = {"block": "", "expires": 0.0}
    _REVIEW_LD_TTL = 300.0

    async def _homepage_review_ld() -> str:
        import time as _time
        now = _time.monotonic()
        if now < _REVIEW_LD["expires"]:
            return _REVIEW_LD["block"]
        block = ""
        try:
            docs = (
                await db.testimonials.find({"is_featured": True}, {"_id": 0})
                .sort("created_at", -1)
                .limit(6)
                .to_list(length=6)
            )
            block = build_review_ld(docs)
        except Exception as exc:
            logger.warning("Homepage review JSON-LD build failed (non-fatal): %s", exc)
        _REVIEW_LD["block"] = block
        _REVIEW_LD["expires"] = now + _REVIEW_LD_TTL
        return block

    @app.get("/coaching", include_in_schema=False)
    async def coaching_redirect():
        return RedirectResponse(url="/focus", status_code=301)
    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    async def serve_spa(request: Request, full_path: str):
        from services.partner_hosts import (
            TRUSTED_PARTNER_HOSTS, is_fulton_grace_request, render_fulton_grace_html,
        )
        # Never hijack API routes — let them 404 through FastAPI as usual.
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not Found")

        route = "/" + full_path.strip("/") if full_path else "/"
        fulton_grace_shell = is_fulton_grace_request(request) and _CRA_ENABLED
        request_host = request.headers.get("host", "").split(":", 1)[0].strip().lower()
        is_partner_home = request_host in TRUSTED_PARTNER_HOSTS and route == "/"

        # 0) Server-side redirects for retired public marketing routes.
        #    Bots and crawlers never run JavaScript, so client-side <Navigate>
        #    is invisible to them.  These permanent redirects (301) tell search
        #    engines the canonical destination immediately; 410 signals that a
        #    route is intentionally gone and should be dropped from any index.
        _RETIRED_REDIRECTS: dict[str, str | int] = {
            "/testimonials":   "/about",
            "/philosophy":     "/about",
            "/media":          "/blog",
            "/coworking-demo": "/?cowork=1",    # matches SPA client behaviour
            "/research":       "/science",      # canonical science page
            "/preview":        410,             # intentionally retired, no replacement
            # Forward alias: the flagship ADHD page currently lives at
            # /body-doubling-for-adhd. Sending the shorter canonical slug there
            # fixes its 404 today; when the bespoke ADHD page is ported this
            # flips (the short slug becomes canonical, old path redirects back).
            "/body-doubling-adhd": "/body-doubling-for-adhd",
        }
        if route in _RETIRED_REDIRECTS and not fulton_grace_shell:
            dest = _RETIRED_REDIRECTS[route]
            if isinstance(dest, int):
                raise HTTPException(status_code=dest, detail="Gone")
            return RedirectResponse(url=dest, status_code=301)
        # /media/<slug> → /blog (slug-to-slug mapping is not feasible; send
        # to the blog index so inbound links land on real content)
        if route.startswith("/media/") and not fulton_grace_shell:
            return RedirectResponse(url="/blog", status_code=301)
        # Coaching Summaries feature was removed (off-thesis); keep stale
        # links alive by sending them to the Focus dashboard.
        if (route == "/coaching" or route.startswith("/coaching/")) and not fulton_grace_shell:
            return RedirectResponse(url="/focus", status_code=301)

        # 0b) /blog index: server-render the combined static + published article
        #    list so non-JS crawlers discover dynamic CMS posts, not only the
        #    static pillar posts baked into the island or client app. Must run
        #    before the island check so we can inject dynamic data into whichever
        #    HTML source (island or CRA) is available.
        if route == "/blog" and not fulton_grace_shell:
            _blog_raw = None
            _blog_island = _island_html_for_route("/blog")
            if _blog_island:
                # Defensive: a corrupt prerendered /blog island artifact must not
                # 500 the blog index — fall back to the CRA shell below.
                try:
                    _blog_raw = render_index_html(_read_html(_blog_island), "/blog")
                except Exception as exc:
                    logger.warning(
                        "Blog island render failed (%s); falling back to SPA shell",
                        type(exc).__name__,
                    )
            if _blog_raw is None and _CRA_ENABLED:
                _blog_raw = render_index_html(_read_html(_INDEX_HTML), "/blog")
            if _blog_raw is not None:
                try:
                    _db_posts = await db.posts.find(
                        {"published": True, "type": "blog"},
                        {"slug": 1, "title": 1, "_id": 0},
                    ).sort("published_at", -1).limit(100).to_list(length=100)
                except Exception:
                    _db_posts = []
                return _HTMLResponse(
                    content=render_blog_index_html(_blog_raw, _db_posts),
                    headers=_NO_STORE_HTML,
                )

        # 1) Marketing island: prerendered, fully-rendered HTML for the public
        #    routes it owns. No-store (references content-hashed /assets/**).
        #    Defensive: if the prerendered file is unreadable for any reason
        #    (e.g. a corrupt artifact written during deploy — os.path.isfile is
        #    True / HEAD 200, but the bytes won't UTF-8 decode), fall THROUGH to
        #    the SPA shell below instead of letting the exception become a hard
        #    500. A working client-rendered page with the correct per-route
        #    <head> meta is strictly better than a 500 on a public marketing /
        #    SEO route. We log the route + exception type (never content) so a
        #    bad island artifact is still visible in the deploy logs.
        # Partner custom domains own distinct CRA-rendered home pages.
        # Do not let the generic prerendered UpSprint homepage intercept "/"
        # before the client can apply its host-aware partner route.
        island = None if is_partner_home or fulton_grace_shell else _island_html_for_route(route)
        if island:
            try:
                html = render_index_html(_read_html(island), route)
                if route == "/":
                    review_ld = await _homepage_review_ld()
                    if review_ld:
                        html = html.replace("</head>", review_ld + "\n</head>", 1)
                return _HTMLResponse(content=html, headers=_NO_STORE_HTML)
            except Exception as exc:
                logger.warning(
                    "Marketing island render failed for %s (%s); "
                    "falling back to SPA shell",
                    route, type(exc).__name__,
                )

        # 2) Static files from the CRA build (root-level files + nested assets).
        if _CRA_ENABLED and full_path:
            # Resolve and confine to the build directory to prevent path
            # traversal (e.g. encoded "../" escaping frontend/build).
            candidate = os.path.realpath(os.path.join(_FRONTEND_BUILD, full_path))
            if (
                candidate == _FRONTEND_BUILD
                or candidate.startswith(_FRONTEND_BUILD + os.sep)
            ) and os.path.isfile(candidate) and os.path.basename(candidate) != "index.html":
                # Root-level files (favicon, manifest, svg) are not content-hashed,
                # so revalidate hourly rather than caching them immutably.
                # index.html is excluded on purpose: it must fall through to the
                # no-cache SPA fallback below so it never serves stale chunk refs.
                return _FileResponse(
                    candidate,
                    headers={"Cache-Control": "public, max-age=3600"},
                )

        # 2b) Root-level static files from the marketing island build (favicon,
        #     logos, OG images, etc.). These are NOT content-hashed, so they are
        #     served here (with hourly revalidation) rather than from the
        #     immutable /assets mount. This makes the island self-sufficient even
        #     when the CRA build is absent (e.g. local-dev island verification),
        #     where these root assets would otherwise 404. Confined to the island
        #     dir to prevent path traversal; index.html is excluded so it falls
        #     through to the island/SPA HTML handlers.
        if _MARKETING_ENABLED and full_path and not fulton_grace_shell:
            candidate = os.path.realpath(os.path.join(_MARKETING_BUILD, full_path))
            if (
                candidate.startswith(_MARKETING_BUILD + os.sep)
                and os.path.isfile(candidate)
                and os.path.basename(candidate) != "index.html"
            ):
                return _FileResponse(
                    candidate,
                    headers={"Cache-Control": "public, max-age=3600"},
                )

        # 2b) Dynamic blog article: /blog/<slug> not owned by a static island
        #     page. Look up a published DB post and render its <head> metadata +
        #     JSON-LD + a crawler-visible body into the SPA shell. Returns a
        #     genuine HTTP 404 with a noindex shell when no post is found, so
        #     crawlers do not treat soft-404s as valid indexed pages.
        if (
            _CRA_ENABLED
            and route.startswith("/blog/")
            and route not in _PUBLIC_PAGES
            and not fulton_grace_shell
        ):
            slug = route[len("/blog/"):].strip("/")
            if slug and "/" not in slug:
                post = await db.posts.find_one(
                    {"slug": slug, "published": True}, {"_id": 0}
                )
                if post:
                    from routes.posts import render_markdown, extract_sources, sources_footer_html
                    from seo_meta import render_post_html
                    clean_md, sources = extract_sources(post.get("content", ""))
                    body_html = render_markdown(clean_md) if clean_md else ""
                    body_html += sources_footer_html(sources)
                    return _HTMLResponse(
                        content=render_post_html(_read_html(_INDEX_HTML), post, body_html),
                        headers=_NO_STORE_HTML,
                    )
                # No published post at this slug — return a genuine 404 so
                # crawlers don't treat the soft-404 SPA shell as a valid page.
                return _HTMLResponse(
                    content=render_blog_404_html(_read_html(_INDEX_HTML)),
                    status_code=404,
                    headers=_NO_STORE_HTML,
                )

        # 3) SPA fallback: CRA index.html with per-route SEO metadata injected so
        #    crawlers and social link-preview bots (which don't run JS) receive
        #    the correct per-page <title>, description, canonical and OG tags.
        if _CRA_ENABLED:
            html = _read_html(_INDEX_HTML)
            html = render_fulton_grace_html(html, route) if fulton_grace_shell else render_index_html(html, route)
            if not fulton_grace_shell:
                from services.installable_apps import render_install_head
                html = render_install_head(
                    html, request.headers.get("x-forwarded-host") or request.headers.get("host", ""))
            if route == "/" and not is_partner_home:
                review_ld = await _homepage_review_ld()
                if review_ld:
                    html = html.replace("</head>", review_ld + "\n</head>", 1)
            headers = {**_NO_STORE_HTML, "X-Robots-Tag": "noindex, nofollow"} if fulton_grace_shell else _NO_STORE_HTML
            return _HTMLResponse(content=html, headers=headers)

        # Only the island build exists (e.g. local-dev verification before the
        # CRA build is present) and it does not own this route — nothing to serve.
        raise HTTPException(status_code=404, detail="Not Found")

    @app.get("/coaching/{path:path}", include_in_schema=False)
    async def coaching_redirect_sub(path: str):
        return RedirectResponse(url="/focus", status_code=301)

async def _dedupe_project_apply_constraints():
    """Resolve pre-index races deterministically before enforcing uniqueness."""
    duplicate_operations = await db.project_apply_operations.aggregate([
        {"$addFields": {"_complete_rank": {"$cond": [{"$eq": ["$status", "complete"]}, 0, 1]}}},
        {"$sort": {"_complete_rank": 1, "created_at": 1, "_id": 1}},
        {"$group": {
            "_id": {"user_id": "$user_id", "apply_id": "$apply_id"},
            "ids": {"$push": "$_id"},
            "count": {"$sum": 1},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]).to_list(length=None)
    removed_operations = 0
    for duplicate in duplicate_operations:
        stale_ids = duplicate["ids"][1:]
        result = await db.project_apply_operations.delete_many({"_id": {"$in": stale_ids}})
        removed_operations += result.deleted_count

    duplicate_actions = await db.commitments.aggregate([
        {"$match": {
            "project_apply_id": {"$exists": True},
            "project_action_index": {"$exists": True},
        }},
        {"$sort": {"created_at": 1, "_id": 1}},
        {"$group": {
            "_id": {
                "user_id": "$user_id",
                "project_apply_id": "$project_apply_id",
                "project_action_index": "$project_action_index",
            },
            "ids": {"$push": "$_id"},
            "count": {"$sum": 1},
        }},
        {"$match": {"count": {"$gt": 1}}},
    ]).to_list(length=None)
    removed_actions = 0
    for duplicate in duplicate_actions:
        stale_ids = duplicate["ids"][1:]
        result = await db.commitments.delete_many({"_id": {"$in": stale_ids}})
        removed_actions += result.deleted_count

    if removed_operations or removed_actions:
        logger.warning(
            "Resolved pre-index Project Apply duplicates: operations=%d commitments=%d",
            removed_operations,
            removed_actions,
        )

async def _create_mandatory_project_apply_indexes():
    await _dedupe_project_apply_constraints()
    try:
        await db.project_apply_operations.create_index(
            [("user_id", 1), ("apply_id", 1)],
            unique=True,
        )
        await db.commitments.create_index(
            [("user_id", 1), ("project_apply_id", 1), ("project_action_index", 1)],
            unique=True,
            partialFilterExpression={
                "project_apply_id": {"$exists": True},
                "project_action_index": {"$exists": True},
            },
        )
        operation_indexes = await db.project_apply_operations.index_information()
        commitment_indexes = await db.commitments.index_information()
        operation_ready = any(
            index.get("unique")
            and list(index.get("key") or []) == [("user_id", 1), ("apply_id", 1)]
            for index in operation_indexes.values()
        )
        commitment_ready = any(
            index.get("unique")
            and list(index.get("key") or []) == [
                ("user_id", 1),
                ("project_apply_id", 1),
                ("project_action_index", 1),
            ]
            for index in commitment_indexes.values()
        )
        if not operation_ready:
            raise RuntimeError("operation uniqueness index verification failed")
        if not commitment_ready:
            raise RuntimeError("Commitment uniqueness index verification failed")
    except Exception as exc:
        logger.error(
            "Mandatory Project Apply idempotency indexes failed: %s",
            type(exc).__name__,
        )
        raise RuntimeError("mandatory Project Apply idempotency indexes are unavailable") from exc

async def _backfill_project_name_keys():
    """Make legacy active Project names unique without deleting member data."""
    projects = await db.projects.find(
        {"status": "active", "name": {"$type": "string"}},
        {"_id": 1, "user_id": 1, "project_id": 1, "name": 1, "created_at": 1},
    ).sort([
        ("user_id", 1),
        ("created_at", 1),
        ("project_id", 1),
        ("_id", 1),
    ]).to_list(length=None)

    by_user = {}
    for project in projects:
        by_user.setdefault(project.get("user_id"), []).append(project)

    renamed = 0
    for user_projects in by_user.values():
        original_keys = {
            _normalized_project_name(project.get("name")).casefold()
            for project in user_projects
            if _normalized_project_name(project.get("name"))
        }
        used_keys = set()
        for project in user_projects:
            clean_name = _normalized_project_name(project.get("name"))
            if not clean_name:
                continue
            final_name = clean_name
            final_key = clean_name.casefold()
            if final_key in used_keys:
                suffix_number = 2
                while True:
                    candidate = _suffixed_project_name(clean_name, suffix_number)
                    candidate_key = candidate.casefold()
                    if candidate_key not in used_keys and candidate_key not in original_keys:
                        final_name, final_key = candidate, candidate_key
                        break
                    suffix_number += 1
                renamed += 1
            await db.projects.update_one(
                {"_id": project["_id"]},
                {"$set": {"name": final_name, "name_key": final_key}},
            )
            used_keys.add(final_key)
    if renamed:
        logger.warning(
            "Resolved %d colliding legacy active Project names with numeric suffixes",
            renamed,
        )

def _suffixed_project_name(name, suffix_number):
    suffix = f" ({suffix_number})"
    return f"{name[:max(1, 60 - len(suffix))].rstrip()}{suffix}"

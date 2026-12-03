"""
Pydantic Models for Upsprint Backend
"""
from pydantic import BaseModel, Field, ConfigDict, EmailStr, field_validator, model_validator
from typing import List, Optional, Dict, Any, Literal
from datetime import datetime, timezone
import uuid
import secrets


# --------------------------------------------
# USER MODELS
# --------------------------------------------

class User(BaseModel):
    model_config = ConfigDict(extra="ignore")
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    auth_type: str = "google"  # "google" or "email"
    subscription_tier: str = "free"  # "free", "pro", "coaching"
    subscription_status: str = "active"  # "active", "cancelled", "expired"
    stripe_customer_id: Optional[str] = None
    stripe_subscription_id: Optional[str] = None
    student_verified: bool = False  # set true once third-party student verification succeeds
    student_verification: Optional[Dict[str, Any]] = None  # {provider, verification_id, verified_at, expires_at}
    coach_id: Optional[str] = None  # If user has a coach
    occupation: Optional[str] = None  # What the user does (set via first-login prompt)
    industry: Optional[str] = None  # The user's industry/field (set via first-login prompt; feeds the My Plan calculator)
    # Declared chronotype: "early" | "afternoon" | "evening". Anchors the
    # time-of-day capacity curve (services/capacity_model.py). Null = never
    # declared -> the model falls back to a population default + low_confidence.
    chronotype: Optional[str] = None
    # Opt-in SMS text reminders (Twilio). Phone is OPTIONAL; sms_consent must be an
    # explicit, unchecked-by-default opt-in. sms_opted_out is set when the user
    # texts STOP (see routes/sms.py webhook) and gates all sends.
    phone: Optional[str] = None  # E.164, e.g. +14155551234
    sms_consent: bool = False
    sms_consent_at: Optional[str] = None  # ISO timestamp of most recent opt-in
    sms_opted_out: bool = False
    sms_opted_out_at: Optional[str] = None
    # Referral + acquisition attribution (services/referral_service.py +
    # services/attribution.py). registration_source is one of:
    # google_ads|organic|content_site|email_broadcast|referral|direct.
    referral_code: Optional[str] = None
    referred_by: Optional[str] = None
    referrals_count: int = 0
    pro_credits_months: int = 0
    referral_months_granted: int = 0
    registration_source: Optional[str] = None
    registration_utm: Optional[Dict[str, Any]] = None
    registration_landing_page: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    notifications: Dict[str, Any] = Field(default_factory=lambda: {
        "daily_digest": True,
        "digest_time": "07:00",
        "circle_activity": True,
        "sprint_reminders": True,
        "weekly_summary": True,
        "meeting_report_emails": True,
        "partner_match_alerts": True,
        "member_messages": True,
    })

class NotificationPreferences(BaseModel):
    daily_digest: bool = True
    digest_time: str = "07:00"
    circle_activity: bool = True
    sprint_reminders: bool = True
    weekly_summary: bool = True
    meeting_report_emails: bool = True
    # Email notification when a booked coworking session gets a body-double
    # partner. Booking the session is the opt-in signal, so this defaults on.
    partner_match_alerts: bool = True
    # Whether other members may start or send a direct member message.
    member_messages: bool = True
    # Email reminders for booked coworking sessions. Booking is the opt-in
    # signal, so this remains enabled by default while allowing an explicit opt-out.
    cowork_session_reminders: bool = True
    daily_analysis: bool = True
    team_scoreboard: bool = True
    # Favorite-room reminders (scheduled_rooms loop). Was missing from this
    # model so the old whole-subdoc prefs PUT silently wiped the flag. The PUT
    # now $sets per-key dotted paths, so keys outside this model (e.g.
    # daily_briefing, sprint_sync — owned by other endpoints) are never touched.
    favorite_room_reminders: bool = True
    # Email room nudges (email_nudges.py) — strictly opt-in.
    room_live_alerts: bool = False
    familiar_faces_alerts: bool = False
    # Whether OTHER people you've coworked with may be told you're in a room
    # (your name only, never your email). Opt-out.
    announce_presence: bool = True
    # Daily Digest content sections (Preferences page checkboxes).
    digest_include_sprints: bool = True
    digest_include_commitments: bool = True
    digest_include_circle: bool = True

class UserResponse(BaseModel):
    user_id: str
    email: str
    name: str
    picture: Optional[str] = None
    subscription_tier: str = "free"
    subscription_status: str = "active"
    coach_id: Optional[str] = None
    occupation: Optional[str] = None
    industry: Optional[str] = None
    chronotype: Optional[str] = None
    timezone: Optional[str] = None
    is_admin: bool = False
    requires_checkout: bool = False
    entitlements: Dict[str, Any] = Field(default_factory=lambda: {
        "pro": False,
        "commitment_daily_limit": 3,
    })
    trial_expires_at: Optional[str] = None
    stripe_customer_id: Optional[str] = None
    stripe_subscription_id: Optional[str] = None
    promo_code_redeemed: Optional[str] = None
    oneday_cohort_member: bool = False
    oneday_role: Optional[str] = None
    oneday_staff_role: Optional[str] = None
    oneday_is_mentor: bool = False
    oneday_is_admin: bool = False
    oneday_is_owner: bool = False
    student_verified: bool = False
    account_level: str = "individual"
    business_setup_required: bool = False
    business_setup_complete: bool = False
    is_account_owner: bool = False

class UserRegister(BaseModel):
    email: EmailStr
    password: str
    name: str
    referral_code: Optional[str] = None
    timezone: Optional[str] = None
    # Acquisition attribution captured by the frontend at signup time.
    utm: Optional[Dict[str, Any]] = None
    landing_page: Optional[str] = None
    cta: Optional[str] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class TimezoneUpdate(BaseModel):
    timezone: str

class LinkedInImport(BaseModel):
    linkedin_url: Optional[str] = None
    manual_data: Optional[Dict[str, Any]] = None


# --------------------------------------------
# CIRCLE MODELS
# --------------------------------------------

class Circle(BaseModel):
    model_config = ConfigDict(extra="ignore")
    circle_id: str = Field(default_factory=lambda: f"circle_{uuid.uuid4().hex[:12]}")
    name: str
    description: Optional[str] = None
    circle_type: str = "private"  # "private", "coach", "open"
    invite_code: str = Field(default_factory=lambda: secrets.token_urlsafe(8))
    owner_id: str
    coach_id: Optional[str] = None
    max_members: int = 10
    is_public: bool = False  # True = discoverable, False = invite-only
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class CircleCreate(BaseModel):
    name: str
    description: Optional[str] = None
    circle_type: str = "private"
    max_members: int = 10
    is_public: bool = False  # True = discoverable, False = invite-only

class CircleMembership(BaseModel):
    model_config = ConfigDict(extra="ignore")
    membership_id: str = Field(default_factory=lambda: f"mem_{uuid.uuid4().hex[:12]}")
    circle_id: str
    user_id: str
    role: str = "member"  # "owner", "coach", "member"
    joined_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    status: str = "active"  # "active", "pending", "removed"

class CircleJoinRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    request_id: str = Field(default_factory=lambda: f"req_{uuid.uuid4().hex[:12]}")
    circle_id: str
    user_id: str
    message: Optional[str] = None
    status: str = "pending"  # "pending", "approved", "rejected"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    reviewed_at: Optional[datetime] = None
    reviewed_by: Optional[str] = None

class CircleJoinRequestCreate(BaseModel):
    message: Optional[str] = None

class CircleJoinRequestAction(BaseModel):
    action: str  # "approve" or "reject"

class CircleWithMembers(BaseModel):
    circle_id: str
    name: str
    description: Optional[str] = None
    circle_type: str
    owner_id: str
    owner_name: str
    max_members: int
    member_count: int
    is_member: bool = False
    is_leader: bool = False
    has_pending_request: bool = False
    created_at: datetime

class CircleMemberInfo(BaseModel):
    user_id: str
    name: str
    picture: Optional[str] = None
    role: str
    completion_rate: float = 0.0
    current_streak: int = 0
    joined_at: datetime

class CircleDetail(BaseModel):
    circle_id: str
    name: str
    description: Optional[str] = None
    circle_type: str
    invite_code: str
    owner_id: str
    max_members: int
    member_count: int
    members: List[CircleMemberInfo] = []
    pending_requests: List[dict] = []
    created_at: datetime

class CircleDiscover(BaseModel):
    circle_id: str
    name: str
    description: Optional[str] = None
    owner_name: str
    member_count: int
    max_members: int
    avg_completion_rate: float = 0.0
    has_pending_request: bool = False


# --------------------------------------------
# COMMITMENT MODELS
# --------------------------------------------

class CommitmentPriorityModel(BaseModel):
    @field_validator("priority", mode="before", check_fields=False)
    @classmethod
    def canonical_priority(cls, value):
        from services.commitment_priority import normalize_priority
        return normalize_priority(value) if value is not None else None


class Commitment(CommitmentPriorityModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    idempotency_key: Optional[str] = Field(default=None, exclude=True)
    user_id: str
    title: str
    description: Optional[str] = None
    priority: str = "Med"
    category: str = "admin"  # revenue, relationship, creative, admin, personal
    due: str = "This Week"
    completed: bool = False
    cognitive_load: str = "moderate"
    sprint_slot: int = 4
    estimated_minutes: int = 45
    duration_minutes: Optional[int] = None
    completed_at: Optional[str] = None
    google_task_id: Optional[str] = None
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    deadline: Optional[str] = None
    recurrence: Optional[str] = None  # 'none', 'daily', 'weekdays', 'weekly', 'monthly'
    project_id: Optional[str] = None  # Projects grouping layer (db.projects); optional
    parent_commitment_id: Optional[str] = None  # For recurring tasks, points to the original
    assignee: Optional[str] = None  # For team features / bulk import
    custom_field: Optional[str] = None  # User-defined custom field
    imported_from_bulk: Optional[bool] = None  # Flag for bulk imported tasks
    imported_from_google: Optional[bool] = None  # Created by a Google Tasks import/sync pull
    google_list_id: Optional[str] = None  # Google Tasks list this commitment is linked to
    google_sync_excluded: Optional[bool] = None  # Explicitly keep this local Commitment out of the linked Google list
    google_save_notice: Optional[str] = None  # Transient create result, never a provider error
    merged_from_google_at: Optional[str] = None  # Set when a both-sides edit conflict resolved in Google's favor
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @model_validator(mode="before")
    @classmethod
    def stable_id_from_idempotency_key(cls, values):
        if not isinstance(values, dict):
            return values
        key = values.get("idempotency_key")
        user_id = values.get("user_id")
        if key and user_id:
            values = dict(values)
            values["id"] = "commit_" + uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"upsprint:commitment-idempotency:{user_id}:{key}",
            ).hex
        return values


class CommitmentCreate(CommitmentPriorityModel):
    save_destination: Optional[Literal["google", "app"]] = None
    idempotency_key: Optional[str] = Field(default=None, min_length=1, max_length=200)
    title: str
    description: Optional[str] = None
    priority: str = "Med"
    category: str = "admin"  # revenue, relationship, creative, admin, personal
    due: str = "This Week"
    cognitive_load: str = "moderate"
    sprint_slot: int = 4
    estimated_minutes: int = 45
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    deadline: Optional[str] = None
    recurrence: Optional[str] = None  # 'none', 'daily', 'weekdays', 'weekly', 'monthly'
    google_sync_excluded: Optional[bool] = None
    project_id: Optional[str] = None  # Projects grouping layer (db.projects); optional

class CommitmentUpdate(CommitmentPriorityModel):
    title: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[str] = None
    category: Optional[str] = None  # revenue, relationship, creative, admin, personal
    due: Optional[str] = None
    completed: Optional[bool] = None
    status: Optional[str] = None
    cognitive_load: Optional[str] = None
    sprint_slot: Optional[int] = None
    estimated_minutes: Optional[int] = None
    duration_minutes: Optional[int] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    deadline: Optional[str] = None
    recurrence: Optional[str] = None  # 'none', 'daily', 'weekly', 'monthly'
    project_id: Optional[str] = None  # Projects grouping layer (db.projects); optional


# --------------------------------------------
# SPRINT MODELS
# --------------------------------------------

class SprintLog(BaseModel):
    model_config = ConfigDict(extra="ignore")
    log_id: str = Field(default_factory=lambda: f"log_{uuid.uuid4().hex[:12]}")
    user_id: str
    sprint_number: int  # 1-6
    date: str  # YYYY-MM-DD
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    duration_minutes: int = 0
    phase: str = "execution"  # "execution" or "recovery"
    goal: Optional[str] = None
    proof_link: Optional[str] = None
    completed: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class SprintLogCreate(BaseModel):
    sprint_number: int
    goal: Optional[str] = None
    proof_link: Optional[str] = None

class QuickSprintComplete(BaseModel):
    sprint_number: int
    date: str  # YYYY-MM-DD format
    duration_minutes: Optional[int] = 75
    # --- Post-sprint popup context (UX stats only, never gates entitlements) ---
    # Idempotency key generated once per completion on the client so retries /
    # double-clicks can't double-count today's focus stats.
    completion_event_id: Optional[str] = None
    timezone: Optional[str] = None  # IANA tz from the browser (authoritative)
    local_date: Optional[str] = None  # browser local date, fallback if tz invalid
    local_hour: Optional[int] = None  # browser local hour 0-23, fallback


# --------------------------------------------
# FEED MODELS
# --------------------------------------------

class FeedItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    feed_id: str = Field(default_factory=lambda: f"feed_{uuid.uuid4().hex[:12]}")
    circle_id: str
    user_id: str
    user_name: str
    action: str
    action_type: str  # "sprint", "commitment", "recovery", "milestone"
    metadata: Dict[str, Any] = {}
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# --------------------------------------------
# SUBSCRIPTION MODELS
# --------------------------------------------

class SubscriptionTier(BaseModel):
    tier_id: str
    name: str
    price_monthly: float
    price_annual: float
    features: List[str]

SUBSCRIPTION_TIERS = {
    "trial": SubscriptionTier(
        tier_id="trial",
        name="Trial",
        price_monthly=0.0,
        price_annual=0.0,
        features=["Everything in Pro", "7-day full access", "Experience Circle features", "Cancel anytime in app"]
    ),
    "pro": SubscriptionTier(
        tier_id="pro",
        name="Pro",
        price_monthly=29.0,
        price_annual=265.0,
        features=["Ultradian Circle (6-12 peers)", "Choose your daily Sprints: 75 minutes focus + 15 minutes recovery", "What's Next Engine with Google Tasks", "Google Calendar sync", "Visible dashboards, streaks, completion rates", "Weekly Circle meetings", "Daily recap emails at 5pm", "Built-in focus sounds"]
    ),
    "student": SubscriptionTier(
        tier_id="student",
        name="Teachers & Students",
        price_monthly=10.0,
        price_annual=96.0,
        features=["Everything in Pro", "Discounted teacher & student pricing", "Access to the Study Hall live room", "Cancel anytime in app"]
    ),
    "coaching": SubscriptionTier(
        tier_id="coaching",
        name="Coaching",
        price_monthly=0.0,
        price_annual=0.0,
        features=["Everything in Pro", "Coach reporting", "Priority support", "Group coaching access", "Meeting recordings"]
    )
}


def is_verified_student(user: Optional[Dict[str, Any]]) -> bool:
    """True if the user currently holds a non-expired third-party student verification.

    Kept independent of subscription_tier: a verified student may still be on
    trial/free until they actually pay for the discounted plan.
    """
    if not user or not user.get("student_verified"):
        return False
    sv = user.get("student_verification") or {}
    exp = sv.get("expires_at")
    if not exp:
        return True
    try:
        exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00")) if isinstance(exp, str) else exp
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        return exp_dt > datetime.now(timezone.utc)
    except Exception:
        # Malformed expiry: fail open to "verified" rather than locking out a paid student.
        return True


# --------------------------------------------
# PAYMENT MODELS
# --------------------------------------------

class PaymentTransaction(BaseModel):
    model_config = ConfigDict(extra="ignore")
    transaction_id: str = Field(default_factory=lambda: f"txn_{uuid.uuid4().hex[:12]}")
    user_id: str
    email: str
    amount: float
    currency: str = "usd"
    session_id: str
    payment_status: str = "pending"  # "pending", "paid", "failed", "expired"
    subscription_tier: str
    billing_period: str  # "monthly" or "annual"
    metadata: Dict[str, Any] = {}
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# --------------------------------------------
# COACH MODELS
# --------------------------------------------

class Coach(BaseModel):
    model_config = ConfigDict(extra="ignore")
    coach_id: str = Field(default_factory=lambda: f"coach_{uuid.uuid4().hex[:12]}")
    email: str
    name: str
    picture: Optional[str] = None
    google_id: Optional[str] = None
    bio: Optional[str] = None
    title: Optional[str] = "Coach"
    specialties: List[str] = []
    is_active: bool = True
    clients_count: int = 0
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class CoachCreate(BaseModel):
    email: EmailStr
    name: str
    bio: Optional[str] = None
    title: Optional[str] = "Coach"
    specialties: List[str] = []

class CoachUpdate(BaseModel):
    name: Optional[str] = None
    bio: Optional[str] = None
    title: Optional[str] = None
    specialties: Optional[List[str]] = None
    is_active: Optional[bool] = None

class CoachClientAssignment(BaseModel):
    user_id: str
    coach_id: str

class UserCoachSelection(BaseModel):
    coach_id: str
    consent_given: bool = True

class CoachChangeRequest(BaseModel):
    reason: Optional[str] = None
    new_coach_id: Optional[str] = None


# --------------------------------------------
# USER PROFILE & STATS MODELS
# --------------------------------------------

class UserProfile(BaseModel):
    model_config = ConfigDict(extra="ignore")
    user_id: str
    name: str
    picture: Optional[str] = None
    bio: Optional[str] = None
    title: Optional[str] = None
    total_sprints_completed: int = 0
    total_commitments_completed: int = 0
    current_streak_days: int = 0
    longest_streak_days: int = 0
    completion_rate: float = 0.0
    member_since: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    last_active: Optional[datetime] = None
    circles_count: int = 0
    subscription_tier: str = "free"

class UserProfileUpdate(BaseModel):
    bio: Optional[str] = None
    title: Optional[str] = None
    picture: Optional[str] = None
    occupation: Optional[str] = None
    industry: Optional[str] = None
    chronotype: Optional[str] = None
    do_not_disturb: Optional[bool] = None
    feature_guide_completed: Optional[bool] = None

    @field_validator("chronotype")
    @classmethod
    def _valid_chronotype(cls, v):
        # Only persist a recognized chronotype; anything else is dropped (None)
        # so the update filter never writes garbage to the user record.
        if v is None:
            return None
        v = str(v).strip().lower()
        return v if v in ("early", "afternoon", "evening") else None

class UserStats(BaseModel):
    total_sprints_completed: int = 0
    total_sprints_started: int = 0
    total_commitments_completed: int = 0
    total_commitments_created: int = 0
    current_streak_days: int = 0
    longest_streak_days: int = 0
    completion_rate: float = 0.0
    avg_sprints_per_day: float = 0.0
    total_focus_minutes: int = 0
    last_7_days_completed: int = 0
    last_30_days_completed: int = 0


# --------------------------------------------
# CALENDAR MODELS
# --------------------------------------------

class SprintCalendarSync(BaseModel):
    sprint_ids: List[int]
    week_start_date: str  # YYYY-MM-DD
    timezone: str = "UTC"

class CalendarEvent(BaseModel):
    summary: str
    description: Optional[str] = None
    start_time: str  # ISO format
    end_time: str  # ISO format
    timezone: str = "UTC"


# --------------------------------------------
# 6-WEEK SPRINT INTEGRATION PROGRAM MODELS
# --------------------------------------------

class SprintProgramProgress(BaseModel):
    """Tracks user's progress in the 6-week sprint integration program"""
    model_config = ConfigDict(extra="ignore")
    user_id: str
    program_start_date: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    current_week: int = 1  # 1-6
    preferred_sprint_duration: int = 75  # User's chosen duration: 20, 45, 60, 75, or 90 minutes
    preferred_break_duration: int = 15  # 10, 15, or 20 minutes
    sprints_target_today: int = 1  # Based on current week
    total_sprints_completed: int = 0
    current_streak_days: int = 0
    longest_streak_days: int = 0
    last_sprint_date: Optional[datetime] = None
    week_progress: Dict[str, Any] = Field(default_factory=lambda: {
        "week_1": {"target": 1, "days_completed": 0, "total_sprints": 0},
        "week_2": {"target": 2, "days_completed": 0, "total_sprints": 0},
        "week_3": {"target": 3, "days_completed": 0, "total_sprints": 0},
        "week_4": {"target": 4, "days_completed": 0, "total_sprints": 0},
        "week_5": {"target": 5, "days_completed": 0, "total_sprints": 0},
        "week_6": {"target": 6, "days_completed": 0, "total_sprints": 0},
    })
    program_completed: bool = False
    program_completed_date: Optional[datetime] = None

class SprintProgramEnroll(BaseModel):
    """Enrollment request for the 6-week program"""
    preferred_sprint_duration: int = 75  # 20, 45, 60, 75, or 90
    preferred_break_duration: int = 15  # 10, 15, or 20

class SprintProgramUpdate(BaseModel):
    """Update sprint preferences"""
    preferred_sprint_duration: Optional[int] = None
    preferred_break_duration: Optional[int] = None

class SprintSuggestion(BaseModel):
    """Gentle suggestion after sprint completion"""
    message: str
    suggestion_type: str  # "encouragement", "next_sprint", "week_complete", "milestone"
    show_next_sprint_prompt: bool = False
    sprints_completed_today: int = 0
    sprints_target_today: int = 1
    week_number: int = 1
    days_until_next_week: int = 7

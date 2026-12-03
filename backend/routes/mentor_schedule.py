"""RG scheduling with private, mentor-authorized Calendly verification."""
import asyncio
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit
import uuid

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from routes import coaching_week as week

router = APIRouter(prefix="/api/coaching-week/mentors", tags=["mentor-schedule"])


def https_url(value, calendly=False):
    value = value.strip()
    if calendly and not value:
        return value
    try:
        parsed = urlsplit(value)
        valid = (parsed.scheme == "https" and parsed.hostname and not parsed.username
                 and not parsed.password and parsed.port in (None, 443))
        if calendly:
            valid = (valid and parsed.hostname == "calendly.com" and not parsed.query
                     and not parsed.fragment and len([p for p in parsed.path.split("/") if p]) == 2)
        if not valid:
            raise ValueError()
    except ValueError:
        raise ValueError("Use an HTTPS Calendly event link" if calendly else "Use an HTTPS meeting link")
    return value


class MentorSettings(week.StrictModel):
    calendly_url: str = Field(max_length=1000)

    @field_validator("calendly_url")
    @classmethod
    def validate_link(cls, value):
        return https_url(value, calendly=True)


class OfficeHours(week.StrictModel):
    starts_at: datetime
    ends_at: datetime
    join_url: str = Field(max_length=2000)

    @field_validator("join_url")
    @classmethod
    def validate_link(cls, value):
        return https_url(value)

    @model_validator(mode="after")
    def validate_times(self):
        if any(t.tzinfo is None or t.utcoffset() is None for t in (self.starts_at, self.ends_at)):
            raise ValueError("Include a time zone for both times")
        current = datetime.now(timezone.utc)
        if not current < self.starts_at < current + timedelta(days=180):
            raise ValueError("Choose a future time within the next 180 days")
        if not timedelta(0) < self.ends_at - self.starts_at <= timedelta(hours=8):
            raise ValueError("Office hours must end after they start and last at most eight hours")
        return self


async def assigned(org_id, mentor_id, member_id):
    """Recheck both membership and cohort scope even if an old assignment survives."""
    mentor = await week.membership(org_id, mentor_id)
    member = await week.membership(org_id, member_id)
    if not mentor or mentor.get("role") != "mentor" or not member or member.get("role") != "member":
        return False
    rows = await week._db.partner_assignments.find({
        "organization_id": org_id, "mentor_id": mentor_id,
        "member_id": member_id, "status": "active",
    }).to_list(500)
    for row in rows:
        cohort_id = row.get("cohort_id")
        if not cohort_id:  # Retained organization-level pilot assignments.
            return True
        scope = {"organization_id": org_id, "cohort_id": cohort_id, "status": "active"}
        if (await week._db.partner_cohorts.find_one(scope)
                and await week._db.partner_rosters.find_one({**scope, "user_id": mentor_id, "role": "mentor"})
                and await week._db.partner_rosters.find_one({**scope, "user_id": member_id, "role": "member"})):
            return True
    return False


async def mentor_access(request):
    user, _, org, membership = await week.access(request)
    if not membership or membership.get("role") != "mentor":
        raise HTTPException(403, "Active mentor access is required")
    return user, org


async def member_pair(request, mentor_id):
    user, _, org, membership = await week.access(request)
    if not membership or membership.get("role") != "member" or not await assigned(
        org["organization_id"], mentor_id, user["user_id"],
    ):
        raise HTTPException(403, "An active mentor assignment is required")
    return user, org


async def participation(org_id, member_ids=None):
    query = {"organization_id": org_id}
    if member_ids is not None:
        query["member_id"] = {"$in": member_ids}
    totals = {
        "office_hour_joins": await week._db.mentor_participation.count_documents({**query, "kind": "office_hour_join"}),
        "booking_requests": await week._db.mentor_participation.count_documents({**query, "kind": "booking_request"}),
    }
    # No identities, times, event titles, answers, or links leave this aggregate boundary.
    counts = {"booked": 0, "canceled": 0, "rescheduled": 0}
    rows = await week._db.mentor_appointments.find(query).to_list(10000)
    for row in rows:
        settings = await week._db.mentor_settings.find_one({
            "_id": week.stable_id("ms_", org_id, row["mentor_id"]),
            "calendly_sync.enabled": True, "calendly_sync.generation": row["generation"],
        })
        if settings and await assigned(org_id, row["mentor_id"], row["member_id"]):
            if row.get("state") in counts and not row.get("previous_time"):
                counts[row["state"]] += 1
    totals["verified_bookings"] = counts
    return totals


@router.get("/schedule")
async def schedule(request: Request):
    user, admin, org, member = await week.access(request)
    org_id, uid = org["organization_id"], user["user_id"]
    role = (member or {}).get("role")
    result = {"can_manage": role == "mentor", "mentors": [], "office_hours": [],
              "own_settings": None, "own_sessions": [], "participation": None}
    if role == "admin" or (admin and role != "mentor"):
        result["participation"] = await participation(org_id)
        return result
    if role == "mentor":
        settings = await week._db.mentor_settings.find_one({"_id": week.stable_id("ms_", org_id, uid)})
        result["own_settings"] = {
            "calendly_url": (settings or {}).get("calendly_url", ""),
            "sync_enabled": bool((settings or {}).get("calendly_sync", {}).get("enabled")),
        }
        result["own_sessions"] = await week._db.mentor_office_hours.find(
            {"organization_id": org_id, "mentor_id": uid, "status": "active", "ends_at": {"$gt": week.now()}},
            {"_id": 0, "session_id": 1, "starts_at": 1, "ends_at": 1, "join_url": 1, "status": 1},
        ).sort("starts_at", 1).to_list(500)
        # Mentors see no attendee names or private Calendly invitee answers.
        return result
    if role != "member":
        raise HTTPException(403, "Active member access is required")
    assignments = await week._db.partner_assignments.find({
        "organization_id": org_id, "member_id": uid, "status": "active",
    }).to_list(500)
    for mentor_id in sorted({a["mentor_id"] for a in assignments}):
        if not await assigned(org_id, mentor_id, uid):
            continue
        person = await week._db.users.find_one({"user_id": mentor_id}, {"name": 1})
        settings = await week._db.mentor_settings.find_one({"_id": week.stable_id("ms_", org_id, mentor_id)})
        name = (person or {}).get("name") or "Your mentor"
        auth = (settings or {}).get("calendly_sync") or {}
        appointments, checked = [], None
        if auth.get("enabled"):
            appointments = await week._db.mentor_appointments.find({
                "organization_id": org_id, "mentor_id": mentor_id, "member_id": uid,
                "generation": auth["generation"],
            }, {"_id": 0, "state": 1, "starts_at": 1, "ends_at": 1, "previous_time": 1, "verified_at": 1}).sort("starts_at", -1).to_list(500)
            checked = await week._db.mentor_sync_checks.find_one({
                "_id": week.stable_id("mc_", org_id, mentor_id, uid, auth["generation"]),
            })
        requested = await week._db.mentor_participation.find_one({
            "_id": week.stable_id("mp_", org_id, uid, "booking_request", mentor_id),
        })
        result["mentors"].append({
            "mentor_id": mentor_id, "name": name,
            "booking_available": bool((settings or {}).get("calendly_url")),
            "requested": bool(requested), "sync_enabled": bool(auth.get("enabled")),
            "appointments": appointments, "checked_at": (checked or {}).get("verified_at"),
        })
        sessions = await week._db.mentor_office_hours.find({
            "organization_id": org_id, "mentor_id": mentor_id,
            "status": "active", "ends_at": {"$gt": week.now()},
        }, {"_id": 0, "session_id": 1, "mentor_id": 1, "starts_at": 1, "ends_at": 1}).to_list(500)
        for session in sessions:
            joined = await week._db.mentor_participation.find_one({
                "_id": week.stable_id("mp_", org_id, uid, "office_hour_join", session["session_id"]),
            })
            result["office_hours"].append({**session, "mentor_name": name, "joined": bool(joined)})
    result["office_hours"].sort(key=lambda s: s["starts_at"])
    return result


@router.put("/settings")
async def settings(body: MentorSettings, request: Request):
    user, org = await mentor_access(request)
    # Every link edit ends the previous authorization, including in-flight verification.
    await week._db.mentor_settings.update_one(
        {"_id": week.stable_id("ms_", org["organization_id"], user["user_id"])},
        {"$set": {"organization_id": org["organization_id"], "mentor_id": user["user_id"],
                  "calendly_url": body.calendly_url, "updated_at": week.now(),
                  "calendly_sync": {"enabled": False, "generation": uuid.uuid4().hex}}}, upsert=True,
    )
    return {"ok": True}


@router.post("/calendly/authorize")
async def authorize_calendly(request: Request):
    from services.mentor_calendly import verify_owner
    user, org = await mentor_access(request)
    key = week.stable_id("ms_", org["organization_id"], user["user_id"])
    row = await week._db.mentor_settings.find_one({"_id": key})
    if not row or not row.get("calendly_url"):
        raise HTTPException(409, "Save your dedicated Calendly link first")
    host, event = await verify_owner(user, row["calendly_url"])
    result = await week._db.mentor_settings.update_one(
        {"_id": key, "updated_at": row["updated_at"], "calendly_url": row["calendly_url"]},
        {"$set": {"calendly_sync": {
            "enabled": True, "generation": uuid.uuid4().hex, "url": row["calendly_url"],
            "user_uri": host, "event_type": event, "authorized_at": week.now(),
        }, "updated_at": week.now()}},
    )
    if not result.matched_count:
        raise HTTPException(409, "Your booking settings changed. Try again")
    return {"ok": True}


@router.delete("/calendly/authorize")
async def revoke_calendly(request: Request):
    user, org = await mentor_access(request)
    await week._db.mentor_settings.update_one(
        {"_id": week.stable_id("ms_", org["organization_id"], user["user_id"])},
        {"$set": {"calendly_sync": {"enabled": False, "generation": uuid.uuid4().hex},
                  "updated_at": week.now()}},
    )
    return {"ok": True}


@router.post("/{mentor_id}/sync")
async def check_calendly(mentor_id: str, request: Request):
    from services.mentor_calendly import sync_member
    user, org = await member_pair(request, mentor_id)
    org_id, uid = org["organization_id"], user["user_id"]
    row = await week._db.mentor_settings.find_one({"_id": week.stable_id("ms_", org_id, mentor_id)})
    if not row or not (row.get("calendly_sync") or {}).get("enabled"):
        raise HTTPException(409, "Your mentor has not authorized booking verification")
    # A lease bounds member-triggered provider work across processes.
    key, token = week.stable_id("ml_", org_id, mentor_id, uid), uuid.uuid4().hex
    try:
        await week._db.mentor_sync_locks.update_one({
            "_id": key, "$or": [{"until": {"$lt": week.now()}}, {"until": {"$exists": False}}],
        }, {"$set": {"token": token, "organization_id": org_id, "mentor_id": mentor_id,
                      "member_id": uid,
                      "until": (datetime.now(timezone.utc) + timedelta(seconds=90)).isoformat()}}, upsert=True)
    except DuplicateKeyError:
        raise HTTPException(429, "Calendly was checked recently. Try again in a minute") from None
    try:
        await asyncio.wait_for(sync_member(org_id, mentor_id, user, row), timeout=60)
    except asyncio.TimeoutError:
        raise HTTPException(504, "Calendly took too long. Your last verified state is unchanged") from None
    return {"ok": True}


@router.post("/office-hours")
async def create_office_hours(body: OfficeHours, request: Request):
    user, org = await mentor_access(request)
    session_id = "office_" + uuid.uuid4().hex
    await week._db.mentor_office_hours.insert_one({
        "_id": session_id, "session_id": session_id, "organization_id": org["organization_id"],
        "mentor_id": user["user_id"], "starts_at": body.starts_at.astimezone(timezone.utc).isoformat(),
        "ends_at": body.ends_at.astimezone(timezone.utc).isoformat(), "join_url": body.join_url,
        "status": "active", "created_at": week.now(),
    })
    return {"session_id": session_id}


@router.delete("/office-hours/{session_id}")
async def cancel_office_hours(session_id: str, request: Request):
    user, org = await mentor_access(request)
    result = await week._db.mentor_office_hours.update_one({
        "_id": session_id, "organization_id": org["organization_id"], "mentor_id": user["user_id"],
    }, {"$set": {"status": "cancelled", "updated_at": week.now()}})
    if not result.matched_count:
        raise HTTPException(404, "Your office hours were not found")
    return {"ok": True}


async def record(org_id, uid, mentor_id, kind, reference):
    await week._db.mentor_participation.update_one(
        {"_id": week.stable_id("mp_", org_id, uid, kind, reference)},
        {"$setOnInsert": {"organization_id": org_id, "member_id": uid, "mentor_id": mentor_id,
                          "kind": kind, "created_at": week.now()}}, upsert=True,
    )


@router.post("/{mentor_id}/booking")
async def booking(mentor_id: str, request: Request):
    user, org = await member_pair(request, mentor_id)
    row = await week._db.mentor_settings.find_one({"_id": week.stable_id("ms_", org["organization_id"], mentor_id)})
    if not row or not row.get("calendly_url"):
        raise HTTPException(409, "Your mentor has not added a booking link yet")
    await record(org["organization_id"], user["user_id"], mentor_id, "booking_request", mentor_id)
    return {"url": row["calendly_url"]}


@router.post("/office-hours/{session_id}/join")
async def join_office_hours(session_id: str, request: Request):
    # Authenticate and scope the lookup before touching a session in another organization.
    _, _, org, _ = await week.access(request)
    row = await week._db.mentor_office_hours.find_one({
        "_id": session_id, "organization_id": org["organization_id"], "status": "active",
    })
    if not row:
        raise HTTPException(404, "Office hours were not found")
    user, org = await member_pair(request, row["mentor_id"])
    current = week.now()
    if not row["starts_at"] <= current < row["ends_at"]:
        raise HTTPException(409, "You can join during the office-hour session")
    await record(org["organization_id"], user["user_id"], row["mentor_id"], "office_hour_join", session_id)
    return {"url": row["join_url"]}

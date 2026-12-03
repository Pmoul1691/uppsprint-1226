"""RG Group pilot: private progress reports, proposals, and member-owned execution."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo.errors import DuplicateKeyError

router = APIRouter(prefix="/api/coaching-week", tags=["coaching-week"])
_db = _get_user = _verify_admin = None
PILOT_KEY = "rg-weekly-coaching-pilot"


def init_coaching_week(database, get_user, verify_admin):
    global _db, _get_user, _verify_admin
    _db, _get_user, _verify_admin = database, get_user, verify_admin


def now():
    return datetime.now(timezone.utc).isoformat()


def stable_id(prefix, *parts):
    raw = json.dumps(parts, sort_keys=True, separators=(",", ":"), default=str)
    return prefix + hashlib.sha256(raw.encode()).hexdigest()[:32]


def public(row):
    return {k: v for k, v in row.items() if k not in {"_id", "fingerprint"}}


def is_rg(organization):
    name = re.sub(r"[^a-z0-9]", "", organization.get("name", "").lower())
    return name in {"rggroup", "therggroup"}


async def platform_admin(request):
    try:
        await _verify_admin(request)
        return True
    except HTTPException as exc:
        if exc.status_code not in {401, 403}:
            raise
        return False


async def pilot(require_enabled=True):
    settings = await _db.coaching_week_settings.find_one({"_id": PILOT_KEY})
    if not settings or (require_enabled and not settings.get("enabled")):
        return None
    return await _db.partner_organizations.find_one({
        "organization_id": settings["organization_id"], "status": "active",
    })


async def membership(org_id, user_id):
    return await _db.partner_memberships.find_one({
        "organization_id": org_id, "user_id": user_id, "status": "active",
    })


async def access(request):
    user = await _get_user(request)
    admin = await platform_admin(request)
    org = await pilot()
    if not org:
        raise HTTPException(404, "The weekly coaching pilot is not enabled")
    member = await membership(org["organization_id"], user["user_id"])
    if not admin and not member:
        raise HTTPException(403, "This experience is available to the pilot team only")
    return user, admin, org, member


async def member_access(request, member_id):
    user, admin, org, membership_row = await access(request)
    org_id = org["organization_id"]
    target_membership = await membership(org_id, member_id)
    target = await _db.users.find_one({"user_id": member_id}, {"_id": 0})
    if not target_membership or not target:
        raise HTTPException(404, "Active pilot member not found")
    assigned = bool(
        membership_row and membership_row["role"] == "mentor"
        and await _db.partner_assignments.find_one({
            "organization_id": org_id, "mentor_id": user["user_id"],
            "member_id": member_id, "status": "active",
        })
    )
    coach = admin or assigned
    self_access = user["user_id"] == member_id
    leader = bool(membership_row and membership_row["role"] == "admin")
    if not (coach or self_access or leader):
        raise HTTPException(403, "You can only review your own or assigned members' progress")
    return user, org, target, coach, self_access


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PilotSetup(StrictModel):
    organization_id: str = Field(min_length=1, max_length=160)
    enabled: bool


class ProposedAction(StrictModel):
    title: str = Field(min_length=1, max_length=500)
    due: date | None = None


class WeekInput(StrictModel):
    request_id: str = Field(min_length=8, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    session_date: date
    next_session_date: date | None = None
    objective_title: str = Field(min_length=1, max_length=250)
    shared_priority: str = Field(min_length=1, max_length=250)
    report_text: str = Field(min_length=1, max_length=80000)
    proposals: list[ProposedAction] = Field(min_length=1, max_length=20)

    @field_validator("next_session_date")
    @classmethod
    def next_date(cls, value, info):
        if value and info.data.get("session_date") and value < info.data["session_date"]:
            raise ValueError("The next session cannot be before this session")
        return value


class AcceptAction(ProposedAction):
    pass


class HelpInput(StrictModel):
    needs_help: bool


@router.get("/admin/setup")
async def get_setup(request: Request):
    await _verify_admin(request)
    rows = await _db.partner_organizations.find({"status": "active"}, {"_id": 0}).to_list(500)
    settings = await _db.coaching_week_settings.find_one({"_id": PILOT_KEY})
    return {
        "organizations": [
            {"organization_id": r["organization_id"], "name": r["name"]}
            for r in rows if is_rg(r)
        ],
        "pilot": public(settings) if settings else None,
    }


@router.put("/admin/setup")
async def configure_pilot(body: PilotSetup, request: Request):
    user = await _verify_admin(request)
    org = await _db.partner_organizations.find_one({
        "organization_id": body.organization_id, "status": "active",
    })
    if not org or not is_rg(org):
        raise HTTPException(422, "Choose the existing RG Group partner organization")
    # One fixed record limits the feature to one pilot, not a tenant-wide default.
    await _db.coaching_week_settings.update_one(
        {"_id": PILOT_KEY},
        {"$set": {**body.model_dump(), "updated_by": user["user_id"], "updated_at": now()}},
        upsert=True,
    )
    return {"ok": True}


@router.get("/context")
async def context(request: Request):
    user = await _get_user(request)
    admin = await platform_admin(request)
    org = await pilot()
    member = await membership(org["organization_id"], user["user_id"]) if org else None
    enabled = bool(org and (admin or member))
    role = "coach" if admin else (
        {"mentor": "coach", "admin": "leader"}.get((member or {}).get("role"), "member")
        if member else None
    )
    people = []
    if enabled:
        query = {"organization_id": org["organization_id"], "status": "active"}
        if role == "coach" and not admin:
            assignments = await _db.partner_assignments.find({
                **query, "mentor_id": user["user_id"],
            }).to_list(500)
            query["user_id"] = {"$in": list({a["member_id"] for a in assignments})}
        elif role == "member":
            query["user_id"] = user["user_id"]
        members = await _db.partner_memberships.find(query).to_list(500)
        ids = [m["user_id"] for m in members]
        people = await _db.users.find(
            {"user_id": {"$in": ids}}, {"_id": 0, "user_id": 1, "name": 1},
        ).sort("name", 1).to_list(500)
    return {
        "enabled": enabled, "is_platform_admin": admin,
        "organization": {"organization_id": org["organization_id"], "name": org["name"]} if enabled else None,
        "role": role if enabled else None, "members": people,
        "self_user_id": user["user_id"],
    }


@router.post("/extract-report")
async def extract_report(request: Request, report: UploadFile = File(...)):
    user, admin, _, member = await access(request)
    if not admin and (member or {}).get("role") != "mentor":
        raise HTTPException(403, "Coach access is required")
    from services.rate_limit import check_rate_limit
    from services.transcript_extraction import MAX_UPLOAD_BYTES, TranscriptExtractionError, extract_transcript
    await check_rate_limit(user["user_id"], "coaching_report_extract", 20, 3600)
    try:
        raw = await report.read(MAX_UPLOAD_BYTES + 1)
        text = extract_transcript(report.filename or "report.txt", raw)
        if len(text) > 80000:
            raise HTTPException(413, "The report is too long. Use a shorter progress report.")
        return {"report_text": text}
    except TranscriptExtractionError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        await report.close()


@router.post("/members/{member_id}/weeks")
async def propose_week(member_id: str, body: WeekInput, request: Request):
    user, org, _, coach, _ = await member_access(request, member_id)
    if not coach:
        raise HTTPException(403, "Only an assigned coach can propose a coaching week")
    data = body.model_dump(mode="json")
    week_id = stable_id("cw_", org["organization_id"], member_id, user["user_id"], body.request_id)
    fingerprint = stable_id("", data)
    row = {
        "_id": week_id, "week_id": week_id, "organization_id": org["organization_id"],
        "member_id": member_id, "coach_id": user["user_id"], "created_at": now(),
        **{k: v for k, v in data.items() if k not in {"request_id", "proposals"}},
        "fingerprint": fingerprint,
        "proposals": [
            {**p, "proposal_id": f"{week_id}:{i}", "status": "pending", "needs_help": False}
            for i, p in enumerate(data["proposals"])
        ],
    }
    try:
        await _db.coaching_weeks.insert_one(row)
    except DuplicateKeyError:
        row = await _db.coaching_weeks.find_one({"_id": week_id})
        if row.get("fingerprint") != fingerprint:
            raise HTTPException(409, "This saved request has different content. Start a new coaching week.")
    return public(row)


@router.get("/summary")
async def program_summary(request: Request):
    user, admin, org, member = await access(request)
    if not admin and (member or {}).get("role") not in {"admin", "mentor"}:
        raise HTTPException(403, "Coach or leader access is required")
    ctx = await context(request)
    people = []
    for person in ctx["members"]:
        rows = await _db.commitments.find({
            "user_id": person["user_id"], "coaching_organization_id": org["organization_id"],
            "coaching_objective_id": {"$exists": True},
        }, {"_id": 0, "id": 1, "completed": 1}).to_list(10000)
        accepted_ids = [r["id"] for r in rows]
        weeks = await _db.coaching_weeks.find({
            "organization_id": org["organization_id"], "member_id": person["user_id"],
            "proposals": {"$elemMatch": {
                "status": "accepted", "needs_help": True, "commitment_id": {"$in": accepted_ids},
            }},
        }, {"proposals": 1}).to_list(1000)
        people.append({
            **person, "accepted": len(rows), "completed": sum(bool(r.get("completed")) for r in rows),
            "needs_help": sum(
                bool(p.get("needs_help")) and p.get("commitment_id") in accepted_ids
                for w in weeks for p in w["proposals"] if p["status"] == "accepted"
            ),
        })
    from routes.mentor_schedule import participation
    mentor_participation = await participation(org["organization_id"], [p["user_id"] for p in people])
    return {
        "mentor_participation": mentor_participation,
        "members": people,
        "totals": {key: sum(p[key] for p in people) for key in ("accepted", "completed", "needs_help")},
        "scope": "Accepted program-linked Commitments",
    }


@router.get("/members/{member_id}")
async def review_member(member_id: str, request: Request):
    viewer, org, member, coach, self_access = await member_access(request, member_id)
    platform = await platform_admin(request)
    rows = await _db.coaching_weeks.find({
        "organization_id": org["organization_id"], "member_id": member_id,
    }).sort("session_date", -1).limit(52).to_list(52)
    private_access = coach or self_access
    # Only purpose-built, program-linked fields can enter a leader's response.
    weeks = []
    for row in rows:
        item = {k: row.get(k) for k in (
            "week_id", "session_date", "next_session_date", "objective_title", "shared_priority",
        )}
        # Account-wide execution visibility is not blanket permission to read
        # another coach's private report. Preserve its author/member boundary.
        report_access = self_access or platform or row.get("coach_id") == viewer["user_id"]
        item["report_text"] = row.get("report_text") if report_access else None
        item["proposals"] = [
            {k: p.get(k) for k in (
                "proposal_id", "title", "due", "status", "commitment_id", "needs_help",
                "accepted_title", "accepted_due",
            )}
            for p in row["proposals"]
            if private_access or p["status"] == "accepted"
        ]
        if not private_access:
            for p in item["proposals"]:
                p["title"], p["due"] = p["accepted_title"], p["accepted_due"]
        elif self_access:
            for original, projected in zip(row["proposals"], item["proposals"]):
                if original.get("status") == "accepting":
                    projected["acceptance"] = original.get("acceptance")
        # Do not leak an unaccepted Objective through an empty leader week.
        if private_access or item["proposals"]:
            weeks.append(item)
    commitments = await _db.commitments.find({
        "user_id": member_id, "coaching_organization_id": org["organization_id"],
        "coaching_objective_id": {"$exists": True},
    }, {"_id": 0, "id": 1, "title": 1, "due": 1, "completed": 1, "completed_at": 1,
        "coaching_week_id": 1, "coaching_proposal_id": 1}).sort("created_at", -1).to_list(1000)
    account_progress = None
    if private_access:
        account_progress = {
            "commitments": await _db.commitments.find(
                {"user_id": member_id},
                {"_id": 0, "id": 1, "title": 1, "completed": 1, "due": 1},
            ).sort("created_at", -1).to_list(20),
            "sprints": await _db.sprint_logs.find(
                {"user_id": member_id, "completed": True},
                {"_id": 0, "completed_at": 1, "duration_minutes": 1},
            ).sort("completed_at", -1).to_list(20),
        }
    return {
        "member": {"user_id": member_id, "name": member.get("name") or "Member"},
        "weeks": weeks, "commitments": commitments, "account_progress": account_progress,
    }


async def proposal_access(proposal_id, request, *, own=False, coach_only=False):
    try:
        week_id, index_text = proposal_id.rsplit(":", 1)
        index = int(index_text)
    except (ValueError, TypeError):
        raise HTTPException(404, "Proposal not found")
    row = await _db.coaching_weeks.find_one({"_id": week_id})
    if not row or index < 0 or index >= len(row["proposals"]):
        raise HTTPException(404, "Proposal not found")
    user, org, member, coach, self_access = await member_access(request, row["member_id"])
    if row["organization_id"] != org["organization_id"]:
        raise HTTPException(404, "Proposal not found")
    if own and not self_access:
        raise HTTPException(403, "Only the member can accept or change their proposal")
    if coach_only and not coach:
        raise HTTPException(403, "Assigned coach access is required")
    return row, index, user, member


@router.post("/proposals/{proposal_id}/accept")
async def accept_proposal(proposal_id: str, body: AcceptAction, request: Request):
    row, index, user, member = await proposal_access(proposal_id, request, own=True)
    prop = row["proposals"][index]
    snapshot = body.model_dump(mode="json")
    path = f"proposals.{index}"
    # Freeze the member's edits with the claim. A crash can be resumed using
    # exactly this snapshot, never a competing edit or an inferred acceptance.
    if prop["status"] == "pending":
        await _db.coaching_weeks.update_one(
            {"_id": row["_id"], f"{path}.status": "pending"},
            {"$set": {f"{path}.status": "accepting", f"{path}.acceptance": snapshot}},
        )
    current = await _db.coaching_weeks.find_one({"_id": row["_id"]})
    prop = current["proposals"][index]
    if prop["status"] not in {"accepting", "accepted"}:
        raise HTTPException(409, "This proposal is no longer available")
    if prop.get("acceptance") != snapshot:
        raise HTTPException(409, "Acceptance is already saved with different edits. Refresh to continue.")
    cid = stable_id("cwc_", proposal_id, user["user_id"])
    oid = stable_id("cwo_", row["organization_id"], user["user_id"], row["objective_title"])
    created_at = now()
    await _db.coaching_objectives.update_one(
        {"_id": oid},
        {"$setOnInsert": {
            "objective_id": oid, "organization_id": row["organization_id"],
            "user_id": user["user_id"], "title": row["objective_title"],
            "shared_priority": row["shared_priority"], "agreed_at": created_at,
        }}, upsert=True,
    )
    from services.commitment_allowance import create_commitment
    doc = {
        "id": cid, "user_id": user["user_id"], "title": snapshot["title"],
        "due": snapshot["due"] or "This Week", "completed": False, "status": "pending",
        "priority": "Med", "category": "admin", "cognitive_load": "moderate", "sprint_slot": 4,
        "source": "coaching_week", "description": f"Objective: {row['objective_title']}",
        "coaching_organization_id": row["organization_id"], "coaching_week_id": row["week_id"],
        "coaching_objective_id": oid, "coaching_proposal_id": proposal_id,
        "created_at": created_at, "updated_at": created_at,
    }
    inserted = await create_commitment(member, doc, _db)
    await _db.coaching_weeks.update_one(
        {"_id": row["_id"], f"{path}.status": {"$in": ["accepting", "accepted"]}},
        {"$set": {
            f"{path}.status": "accepted", f"{path}.commitment_id": cid,
            f"{path}.accepted_title": snapshot["title"], f"{path}.accepted_due": snapshot["due"],
        }},
    )
    if inserted:
        try:
            from services.google_tasks_sync import schedule_push_change
            schedule_push_change(user["user_id"], cid, "create")
        except Exception:
            pass
    return {"commitment_id": cid}


async def close_pending(proposal_id, request, status, coach_only=False):
    row, index, _, _ = await proposal_access(
        proposal_id, request, own=not coach_only, coach_only=coach_only,
    )
    path = f"proposals.{index}.status"
    result = await _db.coaching_weeks.update_one(
        {"_id": row["_id"], path: "pending"}, {"$set": {path: status}},
    )
    if not result.modified_count and row["proposals"][index]["status"] != status:
        raise HTTPException(409, "This proposal is no longer pending")
    return {"ok": True}


@router.post("/proposals/{proposal_id}/decline")
async def decline(proposal_id: str, request: Request):
    return await close_pending(proposal_id, request, "declined")


@router.post("/proposals/{proposal_id}/withdraw")
async def withdraw(proposal_id: str, request: Request):
    return await close_pending(proposal_id, request, "withdrawn", coach_only=True)


@router.post("/proposals/{proposal_id}/help")
async def request_help(proposal_id: str, body: HelpInput, request: Request):
    row, index, _, _ = await proposal_access(proposal_id, request, own=True)
    path = f"proposals.{index}"
    result = await _db.coaching_weeks.update_one(
        {"_id": row["_id"], f"{path}.status": "accepted"},
        {"$set": {f"{path}.needs_help": body.needs_help}},
    )
    if not result.matched_count:
        raise HTTPException(409, "Accept the Commitment before requesting help")
    return {"ok": True}

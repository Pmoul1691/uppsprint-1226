"""Curated, team-owned Partner Experiences.

This is the web foundation for future partner mini apps. Experiences are
first-party records owned by an existing Upsprint team. They may point members
to an existing product destination, but never copy or mutate the linked data.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from db import db
from routes.teams import _get_user


router = APIRouter(prefix="/api/experiences", tags=["experiences"])

ExperienceStatus = Literal["draft", "published", "archived"]
DestinationType = Literal["none", "sprint_rooms", "sprint_plans", "operating_plans"]
Accent = Literal["ember", "sage", "plum"]

DESTINATION_TABS = {
    "sprint_rooms": "Sprint Rooms",
    "sprint_plans": "Sprint Plans",
    "operating_plans": "My Plan",
}


class ExperienceCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=100)
    summary: str = Field(..., min_length=10, max_length=220)
    description: str = Field(default="", max_length=5000)
    audience: str = Field(default="", max_length=180)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    destination_type: DestinationType = "none"
    destination_id: Optional[str] = Field(default=None, max_length=160)
    accent: Accent = "ember"


class ExperienceUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=100)
    summary: Optional[str] = Field(default=None, min_length=10, max_length=220)
    description: Optional[str] = Field(default=None, max_length=5000)
    audience: Optional[str] = Field(default=None, max_length=180)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    destination_type: Optional[DestinationType] = None
    destination_id: Optional[str] = Field(default=None, max_length=160)
    accent: Optional[Accent] = None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_text(value: Optional[str]) -> Optional[str]:
    return value.strip() if isinstance(value, str) else value


def _parse_day(value: Optional[str], field: str) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"{field} must use YYYY-MM-DD") from exc


def _validate_dates(start_date: Optional[str], end_date: Optional[str]) -> None:
    start = _parse_day(start_date, "start_date")
    end = _parse_day(end_date, "end_date")
    if start and end and end < start:
        raise HTTPException(status_code=422, detail="end_date must be on or after start_date")


def _availability(doc: Dict[str, Any]) -> str:
    today = date.today()
    start = _parse_day(doc.get("start_date"), "start_date")
    end = _parse_day(doc.get("end_date"), "end_date")
    if start and today < start:
        return "upcoming"
    if end and today > end:
        return "ended"
    return "active"


async def _team_for_user(user: Dict[str, Any]) -> Dict[str, Any]:
    team_id = user.get("team_id")
    if not team_id:
        raise HTTPException(status_code=404, detail="Partner Experiences require a team account")
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    members = team.get("member_user_ids") or []
    if user["user_id"] != team.get("team_lead_user_id") and user["user_id"] not in members:
        raise HTTPException(status_code=403, detail="Team membership required")
    return team


def _is_admin(user: Dict[str, Any], team: Dict[str, Any]) -> bool:
    return user["user_id"] == team.get("team_lead_user_id")


async def _require_admin(user: Dict[str, Any]) -> Dict[str, Any]:
    team = await _team_for_user(user)
    if not _is_admin(user, team):
        raise HTTPException(status_code=403, detail="Team admin access required")
    return team


async def _validate_destination(
    destination_type: str,
    destination_id: Optional[str],
) -> None:
    if destination_type == "none":
        if destination_id:
            raise HTTPException(
                status_code=422,
                detail="Remove the destination ID when no destination is selected",
            )
        return
    if not destination_id:
        return
    raise HTTPException(
        status_code=422,
        detail="Specific destination links are not available yet",
    )


async def _destination_for_user(
    doc: Dict[str, Any], _user: Dict[str, Any]
) -> Dict[str, Any]:
    destination_type = doc.get("destination_type") or "none"
    tab = DESTINATION_TABS.get(destination_type)
    return {
        "type": destination_type,
        "id": None,
        "tab": tab,
        "available": bool(tab),
    }


async def _serialize(
    doc: Dict[str, Any],
    user: Dict[str, Any],
    team: Dict[str, Any],
    enrollment: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    public = {key: value for key, value in doc.items() if key != "_id"}
    public["team_name"] = team.get("team_name") or "Your team"
    public["is_admin"] = _is_admin(user, team)
    public["availability"] = _availability(doc)
    public["enrollment_status"] = (
        enrollment.get("status") if enrollment else "not_joined"
    )
    public["participant_count"] = await db.experience_enrollments.count_documents({
        "experience_id": doc["experience_id"],
        "team_id": doc["team_id"],
        "status": "active",
    })
    public["destination"] = await _destination_for_user(doc, user)
    return public


async def _experience_for_user(
    experience_id: str,
    user: Dict[str, Any],
    team: Dict[str, Any],
) -> Dict[str, Any]:
    doc = await db.partner_experiences.find_one(
        {"experience_id": experience_id, "team_id": team["team_id"]},
        {"_id": 0},
    )
    if not doc or doc.get("status") == "archived":
        raise HTTPException(status_code=404, detail="Experience not found")
    if doc.get("status") != "published" and not _is_admin(user, team):
        raise HTTPException(status_code=404, detail="Experience not found")
    return doc


@router.get("")
async def list_experiences(request: Request):
    user = await _get_user(request)
    team = await _team_for_user(user)
    query: Dict[str, Any] = {"team_id": team["team_id"], "status": {"$ne": "archived"}}
    if not _is_admin(user, team):
        query["status"] = "published"
    docs = await db.partner_experiences.find(query, {"_id": 0}).sort(
        [("start_date", 1), ("created_at", -1)]
    ).to_list(length=100)
    ids = [doc["experience_id"] for doc in docs]
    enrollments = await db.experience_enrollments.find(
        {
            "team_id": team["team_id"],
            "user_id": user["user_id"],
            "experience_id": {"$in": ids},
        },
        {"_id": 0},
    ).to_list(length=100)
    by_experience = {item["experience_id"]: item for item in enrollments}
    return {
        "team": {
            "team_id": team["team_id"],
            "team_name": team.get("team_name") or "Your team",
            "is_admin": _is_admin(user, team),
        },
        "experiences": [
            await _serialize(doc, user, team, by_experience.get(doc["experience_id"]))
            for doc in docs
        ],
    }


@router.get("/config")
async def experience_config(request: Request):
    """Tell the shell whether the current member has a valid team destination."""
    user = await _get_user(request)
    try:
        team = await _team_for_user(user)
    except HTTPException as exc:
        if exc.status_code in (403, 404):
            return {"enabled": False, "is_admin": False}
        raise
    return {
        "enabled": True,
        "is_admin": _is_admin(user, team),
        "team_name": team.get("team_name") or "Your team",
    }


@router.post("", status_code=201)
async def create_experience(payload: ExperienceCreate, request: Request):
    user = await _get_user(request)
    team = await _require_admin(user)
    data = payload.model_dump()
    data["title"] = _clean_text(data["title"])
    data["summary"] = _clean_text(data["summary"])
    data["description"] = _clean_text(data.get("description")) or ""
    data["audience"] = _clean_text(data.get("audience")) or ""
    data["destination_id"] = _clean_text(data.get("destination_id")) or None
    if data["destination_type"] == "none":
        data["destination_id"] = None
    _validate_dates(data.get("start_date"), data.get("end_date"))
    await _validate_destination(data["destination_type"], data.get("destination_id"))
    now = _now_iso()
    doc = {
        "experience_id": f"exp_{uuid.uuid4().hex[:16]}",
        "team_id": team["team_id"],
        **data,
        "status": "draft",
        "created_by_user_id": user["user_id"],
        "created_at": now,
        "updated_at": now,
        "published_at": None,
    }
    await db.partner_experiences.insert_one(doc)
    return {"experience": await _serialize(doc, user, team)}


@router.get("/{experience_id}")
async def get_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _team_for_user(user)
    doc = await _experience_for_user(experience_id, user, team)
    enrollment = await db.experience_enrollments.find_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "user_id": user["user_id"],
        },
        {"_id": 0},
    )
    return {"experience": await _serialize(doc, user, team, enrollment)}


@router.put("/{experience_id}")
async def update_experience(
    experience_id: str,
    payload: ExperienceUpdate,
    request: Request,
):
    user = await _get_user(request)
    team = await _require_admin(user)
    current = await db.partner_experiences.find_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "status": {"$ne": "archived"},
        },
        {"_id": 0},
    )
    if not current:
        raise HTTPException(status_code=404, detail="Experience not found")
    updates = payload.model_dump(exclude_unset=True)
    for field in ("title", "summary", "description", "audience", "destination_id"):
        if field in updates:
            updates[field] = _clean_text(updates[field])
    destination_type = updates.get(
        "destination_type", current.get("destination_type") or "none"
    )
    destination_id = updates.get("destination_id", current.get("destination_id"))
    if destination_type == "none":
        destination_id = None
        updates["destination_id"] = None
    _validate_dates(
        updates.get("start_date", current.get("start_date")),
        updates.get("end_date", current.get("end_date")),
    )
    await _validate_destination(destination_type, destination_id)
    updates["updated_at"] = _now_iso()
    await db.partner_experiences.update_one(
        {"experience_id": experience_id, "team_id": team["team_id"]},
        {"$set": updates},
    )
    updated = await db.partner_experiences.find_one(
        {"experience_id": experience_id, "team_id": team["team_id"]},
        {"_id": 0},
    )
    return {"experience": await _serialize(updated, user, team)}


@router.post("/{experience_id}/publish")
async def publish_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _require_admin(user)
    now = _now_iso()
    result = await db.partner_experiences.update_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "status": {"$ne": "archived"},
        },
        {"$set": {"status": "published", "published_at": now, "updated_at": now}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Experience not found")
    updated = await db.partner_experiences.find_one(
        {"experience_id": experience_id, "team_id": team["team_id"]},
        {"_id": 0},
    )
    return {"experience": await _serialize(updated, user, team)}


@router.post("/{experience_id}/unpublish")
async def unpublish_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _require_admin(user)
    result = await db.partner_experiences.update_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "status": {"$ne": "archived"},
        },
        {"$set": {"status": "draft", "updated_at": _now_iso()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Experience not found")
    updated = await db.partner_experiences.find_one(
        {"experience_id": experience_id, "team_id": team["team_id"]},
        {"_id": 0},
    )
    return {"experience": await _serialize(updated, user, team)}


@router.delete("/{experience_id}")
async def archive_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _require_admin(user)
    result = await db.partner_experiences.update_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "status": {"$ne": "archived"},
        },
        {"$set": {"status": "archived", "archived_at": _now_iso(), "updated_at": _now_iso()}},
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Experience not found")
    return {"ok": True}


@router.post("/{experience_id}/join")
async def join_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _team_for_user(user)
    doc = await _experience_for_user(experience_id, user, team)
    if doc.get("status") != "published":
        raise HTTPException(status_code=409, detail="Publish the experience before joining")
    if _availability(doc) == "ended":
        raise HTTPException(status_code=409, detail="This experience has ended")
    now = _now_iso()
    await db.experience_enrollments.update_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "user_id": user["user_id"],
        },
        {
            "$set": {"status": "active", "updated_at": now},
            "$setOnInsert": {
                "enrollment_id": f"enr_{uuid.uuid4().hex[:16]}",
                "joined_at": now,
            },
        },
        upsert=True,
    )
    enrollment = await db.experience_enrollments.find_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "user_id": user["user_id"],
        },
        {"_id": 0},
    )
    return {"experience": await _serialize(doc, user, team, enrollment)}


@router.delete("/{experience_id}/join")
async def leave_experience(experience_id: str, request: Request):
    user = await _get_user(request)
    team = await _team_for_user(user)
    doc = await _experience_for_user(experience_id, user, team)
    await db.experience_enrollments.update_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "user_id": user["user_id"],
            "status": "active",
        },
        {"$set": {"status": "withdrawn", "updated_at": _now_iso()}},
    )
    enrollment = await db.experience_enrollments.find_one(
        {
            "experience_id": experience_id,
            "team_id": team["team_id"],
            "user_id": user["user_id"],
        },
        {"_id": 0},
    )
    return {"experience": await _serialize(doc, user, team, enrollment)}
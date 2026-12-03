"""Private OneDay community progress and admin-only student ranking."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument

from db import db
from models.schemas import Commitment
from services.oneday_membership import (
    list_active_oneday_members,
    resolve_oneday_membership,
)

router = APIRouter(prefix="/api/oneday", tags=["oneday"])
_get_user = None


class OneDaySetupRequest(BaseModel):
    commitment_title: str = Field(min_length=2, max_length=200)
    work_choice: Literal["join_lounge", "start_room", "work_private"]
    work_context: Optional[Literal[
        "building_business",
        "studying_training",
        "client_professional",
        "other",
    ]] = None


def init_oneday_router(get_user_from_request):
    global _get_user
    _get_user = get_user_from_request


@router.post("/join")
async def join_open_oneday(request: Request):
    if _get_user is None:
        raise HTTPException(503, "OneDay is unavailable")
    from services.oneday_open_access import join_oneday
    await join_oneday(await _get_user(request))
    return {"ok": True}


async def _viewer(request: Request, require_admin: bool = False) -> tuple[dict, dict]:
    if _get_user is None:
        raise HTTPException(503, "OneDay is unavailable")
    user = await _get_user(request)
    membership = await resolve_oneday_membership(user)
    if not membership:
        raise HTTPException(403, "This page is available to OneDay members only")
    if require_admin and not membership["is_admin"]:
        raise HTTPException(403, "OneDay admin access is required")
    return user, membership


def _setup_commitment_id(user_id: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"upsprint:oneday:first-commitment:{user_id}"))


@router.get("/setup")
async def get_setup(request: Request):
    user, membership = await _viewer(request)
    if membership["role"] != "student":
        return {"setup_completed": True, "eligible": False}
    membership_record = await db.oneday_memberships.find_one(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0, "setup_required": 1},
    ) or {}
    if user.get("oneday_setup_completed_at") and membership_record.get("setup_required"):
        await db.oneday_memberships.update_one(
            {"user_id": user["user_id"], "status": "active"},
            {"$set": {"setup_required": False}},
        )
        membership_record["setup_required"] = False
    commitment = None
    commitment_id = user.get("oneday_setup_commitment_id")
    if commitment_id:
        commitment = await db.commitments.find_one(
            {"user_id": user["user_id"], "id": commitment_id},
            {"_id": 0},
        )
    return {
        "eligible": bool(membership_record.get("setup_required")),
        "setup_completed": bool(user.get("oneday_setup_completed_at")),
        "work_choice": user.get("oneday_setup_choice"),
        "work_context": user.get("oneday_work_context"),
        "commitment": commitment,
    }


@router.post("/setup/dismiss")
async def dismiss_setup(request: Request):
    user, membership = await _viewer(request)
    if membership["role"] != "student":
        raise HTTPException(403, "This setup is for OneDay members")
    now_iso = datetime.now(timezone.utc).isoformat()
    await db.oneday_memberships.update_one(
        {"user_id": user["user_id"], "status": "active", "role": "student"},
        {
            "$set": {"setup_required": False},
            "$unset": {
                "setup_claimed_at": "",
                "setup_claim_token": "",
            },
        },
    )
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "oneday_setup_required": False,
            "oneday_setup_dismissed_at": now_iso,
        }},
    )
    return {"ok": True, "setup_completed": False, "eligible": False}


async def _completed_setup_response(user_id: str) -> dict:
    stored_user = await db.users.find_one({"user_id": user_id}, {"_id": 0}) or {}
    membership = await db.oneday_memberships.find_one(
        {"user_id": user_id, "status": "active"},
        {"_id": 0, "setup_required": 1},
    ) or {}
    commitment = None
    commitment_id = stored_user.get("oneday_setup_commitment_id")
    if commitment_id:
        commitment = await db.commitments.find_one(
            {"user_id": user_id, "id": commitment_id},
            {"_id": 0},
        )
    choice = stored_user.get("oneday_setup_choice")
    next_url = stored_user.get("oneday_setup_next_url") or (
        "/coworking?room=oneday-lounge"
        if choice == "join_lounge"
        else "/focus" if choice == "work_private" else "/app"
    )
    return {
        "setup_completed": bool(stored_user.get("oneday_setup_completed_at")),
        "eligible": bool(membership.get("setup_required")),
        "work_choice": choice,
        "work_context": stored_user.get("oneday_work_context"),
        "commitment": commitment,
        "next": {"kind": choice, "url": next_url},
    }


@router.post("/setup")
async def complete_setup(payload: OneDaySetupRequest, request: Request):
    user, membership = await _viewer(request)
    if membership["role"] != "student":
        raise HTTPException(403, "This setup is for OneDay members")

    user_id = user["user_id"]
    commitment_id = _setup_commitment_id(user_id)
    title = payload.commitment_title.strip()
    if len(title) < 2:
        raise HTTPException(422, "Choose a Commitment with at least two characters")

    now = datetime.now(timezone.utc)
    claim_token = uuid.uuid4().hex
    claimed_at = now.isoformat()
    stale_before = (now - timedelta(minutes=5)).isoformat()
    claimed_membership = await db.oneday_memberships.find_one_and_update(
        {
            "user_id": user_id,
            "status": "active",
            "role": "student",
            "setup_required": True,
            "$or": [
                {"setup_claimed_at": {"$exists": False}},
                {"setup_claimed_at": {"$lt": stale_before}},
            ],
        },
        {"$set": {
            "setup_claimed_at": claimed_at,
            "setup_claim_token": claim_token,
        }},
        return_document=ReturnDocument.AFTER,
    )
    if not claimed_membership:
        current = await db.users.find_one({"user_id": user_id}, {"_id": 0}) or {}
        if current.get("oneday_setup_completed_at"):
            return await _completed_setup_response(user_id)
        membership_record = await db.oneday_memberships.find_one(
            {"user_id": user_id, "status": "active"},
            {"_id": 0, "setup_required": 1, "setup_claimed_at": 1},
        ) or {}
        if membership_record.get("setup_claimed_at"):
            raise HTTPException(409, "Your OneDay setup is already being saved.")
        raise HTTPException(409, "OneDay setup is not required for this account.")

    commitment_doc = Commitment(
        id=commitment_id,
        user_id=user_id,
        title=title,
        priority="High",
        category="creative",
        due="Today",
        sprint_slot=1,
        estimated_minutes=45,
    ).model_dump()
    commitment_doc["created_at"] = commitment_doc["created_at"].isoformat()
    commitment_doc["updated_at"] = commitment_doc["updated_at"].isoformat()
    commitment_doc["_id"] = f"oneday-first-commitment:{user_id}"
    from services.commitment_allowance import create_commitment
    await create_commitment(user, commitment_doc, db)

    next_url = "/focus" if payload.work_choice == "work_private" else "/app"
    try:
        if payload.work_choice == "join_lounge":
            next_url = "/coworking?room=oneday-lounge"
        elif payload.work_choice == "start_room":
            from routes.scheduled_rooms import (
                create_instant_room_doc,
                persist_sprint_and_link,
            )

            current_user = await db.users.find_one(
                {"user_id": user_id},
                {"_id": 0, "oneday_setup_next_url": 1},
            ) or {}
            existing_url = current_user.get("oneday_setup_next_url")
            if existing_url and "/join/" in existing_url:
                next_url = existing_url
            else:
                sprint_id = f"spr_{uuid.uuid4().hex[:12]}"
                room, next_url = await create_instant_room_doc(
                    user,
                    name=f"{title[:60]} Sprint",
                    duration_minutes=45,
                    timed=True,
                    sprint_id=sprint_id,
                    name_explicit=False,
                )
                await persist_sprint_and_link(
                    room=room,
                    user=user,
                    sprint_id=sprint_id,
                    duration_minutes=45,
                    timed=True,
                    task_name=title,
                )
                await db.users.update_one(
                    {"user_id": user_id},
                    {"$set": {"oneday_setup_next_url": next_url}},
                )

        setup_fields = {
            "oneday_setup_required": False,
            "oneday_setup_completed_at": now.isoformat(),
            "oneday_setup_choice": payload.work_choice,
            "oneday_work_context": payload.work_context,
            "oneday_setup_commitment_id": commitment_id,
            "oneday_setup_next_url": next_url,
        }
        user_result = await db.users.update_one(
            {"user_id": user_id},
            {"$set": setup_fields},
        )
        if user_result.matched_count != 1:
            raise RuntimeError("OneDay setup user could not be finalized")
        membership_result = await db.oneday_memberships.update_one(
            {
                "user_id": user_id,
                "status": "active",
                "setup_claim_token": claim_token,
            },
            {
                "$set": {"setup_required": False},
                "$unset": {
                    "setup_claimed_at": "",
                    "setup_claim_token": "",
                },
            },
        )
        if membership_result.matched_count != 1:
            raise RuntimeError("OneDay setup membership could not be finalized")
    except Exception:
        await db.oneday_memberships.update_one(
            {"user_id": user_id, "setup_claim_token": claim_token},
            {"$unset": {
                "setup_claimed_at": "",
                "setup_claim_token": "",
            }},
        )
        raise

    stored = await db.commitments.find_one(
        {"user_id": user_id, "id": commitment_id},
        {"_id": 0},
    )
    return {
        "setup_completed": True,
        "eligible": False,
        "work_choice": payload.work_choice,
        "work_context": payload.work_context,
        "commitment": stored,
        "next": {
            "kind": payload.work_choice,
            "url": next_url,
        },
    }


def _window(days: int) -> tuple[str, str]:
    end = datetime.now(timezone.utc)
    return (end - timedelta(days=days)).isoformat(), end.isoformat()


def _validate_days(days: int) -> int:
    if days not in {7, 30, 90}:
        raise HTTPException(422, "days must be 7, 30, or 90")
    return days


async def _counts_by_user(collection, match: dict) -> dict[str, int]:
    rows = await collection.aggregate([
        {"$match": match},
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
    ]).to_list(length=None)
    return {str(row["_id"]): int(row["count"]) for row in rows if row.get("_id")}


async def _sprint_usage(user_ids: list[str], start_iso: str, end_iso: str) -> tuple[dict[str, int], dict[str, int]]:
    rows = await db.sprint_logs.aggregate([
        {"$match": {
            "user_id": {"$in": user_ids},
            "completed": True,
            "completed_at": {"$gte": start_iso, "$lte": end_iso},
        }},
        {"$group": {
            "_id": "$user_id",
            "sprints": {"$sum": 1},
            "focus_minutes": {"$sum": {"$ifNull": ["$duration_minutes", 0]}},
        }},
    ]).to_list(length=None)
    return (
        {str(row["_id"]): int(row.get("sprints", 0)) for row in rows if row.get("_id")},
        {str(row["_id"]): int(row.get("focus_minutes", 0)) for row in rows if row.get("_id")},
    )


async def _usage_rows(member_rows: list[dict], days: int) -> list[dict]:
    user_ids = [row["user_id"] for row in member_rows]
    if not user_ids:
        return []
    start_iso, end_iso = _window(days)
    sprints, focus_minutes = await _sprint_usage(user_ids, start_iso, end_iso)
    commitments = await _counts_by_user(db.commitments, {
        "user_id": {"$in": user_ids},
        "completed": True,
        "completed_at": {"$gte": start_iso, "$lte": end_iso},
    })
    room_visits = await _counts_by_user(db.live_room_joins, {
        "user_id": {"$in": user_ids},
        "room_key": {"$regex": "^oneday-"},
        "joined_at": {"$gte": start_iso, "$lte": end_iso},
    })
    assignment_imports = await _counts_by_user(db.commitments, {
        "user_id": {"$in": user_ids},
        "source": "oneday_assignment_import",
        "created_at": {"$gte": start_iso, "$lte": end_iso},
    })
    return [{
        **member,
        "sprints": sprints.get(member["user_id"], 0),
        "focus_minutes": focus_minutes.get(member["user_id"], 0),
        "commitments_completed": commitments.get(member["user_id"], 0),
        "room_visits": room_visits.get(member["user_id"], 0),
        "assignments_imported": assignment_imports.get(member["user_id"], 0),
    } for member in member_rows]


@router.get("/scoreboard")
async def community_scoreboard(request: Request, days: int = Query(7)):
    days = _validate_days(days)
    _, membership = await _viewer(request)
    members = await list_active_oneday_members()
    rows = await _usage_rows(members, days)
    students = [row for row in rows if row["role"] == "student"]
    return {
        "period_days": days,
        "viewer": {
            "role": membership["role"],
            "staff_role": membership.get("staff_role"),
            "is_admin": membership["is_admin"],
        },
        "community": {
            "members": len(rows),
            "students": len(students),
            "sprints": sum(row["sprints"] for row in rows),
            "focus_minutes": sum(row["focus_minutes"] for row in rows),
            "commitments_completed": sum(row["commitments_completed"] for row in rows),
            "room_visits": sum(row["room_visits"] for row in rows),
            "assignments_imported": sum(row["assignments_imported"] for row in rows),
        },
    }


@router.get("/admin/scoreboard")
async def admin_scoreboard(request: Request, days: int = Query(7)):
    days = _validate_days(days)
    await _viewer(request, require_admin=True)
    members = await list_active_oneday_members()
    students = [row for row in members if row["role"] == "student"]
    rows = await _usage_rows(students, days)
    user_ids = [row["user_id"] for row in rows]
    users = await db.users.find(
        {"user_id": {"$in": user_ids}},
        {"_id": 0, "user_id": 1, "name": 1},
    ).to_list(length=None)
    names = {row["user_id"]: (row.get("name") or "OneDay student") for row in users}
    ranking = [{
        "name": names.get(row["user_id"], "OneDay student"),
        "sprints": row["sprints"],
        "focus_minutes": row["focus_minutes"],
        "commitments_completed": row["commitments_completed"],
        "room_visits": row["room_visits"],
        "assignments_imported": row["assignments_imported"],
        "participation_score": (
            row["sprints"] * 3
            + row["commitments_completed"]
            + row["room_visits"] * 2
            + row["assignments_imported"]
        ),
    } for row in rows]
    ranking.sort(key=lambda row: (
        -row["participation_score"],
        -row["focus_minutes"],
        row["name"].casefold(),
    ))
    for index, row in enumerate(ranking, start=1):
        row["rank"] = index
    return {"period_days": days, "students": ranking}
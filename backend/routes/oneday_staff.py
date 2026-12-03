"""Least-privilege OneDay mentor and administrator workflows."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from db import db
from routes.account import (
    AdminDeleteBody,
    admin_delete_preview,
    delete_account_as_admin,
)
from services.oneday_membership import normalize_oneday_roles, resolve_oneday_membership

router = APIRouter(prefix="/api/oneday", tags=["oneday-staff"])
_get_user = None


def init_oneday_staff_router(get_user_from_request):
    global _get_user
    _get_user = get_user_from_request


class CohortBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)


class RosterBody(BaseModel):
    user_id: str = Field(min_length=1, max_length=160)
    role: Literal["student", "mentor"] = "student"


class AssignmentBody(BaseModel):
    cohort_id: str = Field(min_length=1, max_length=160)
    mentor_id: str = Field(min_length=1, max_length=160)
    student_id: str = Field(min_length=1, max_length=160)


class HelpRequestBody(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class HelpRequestUpdate(BaseModel):
    status: Literal["open", "in_progress", "closed"]
    response: str | None = Field(default=None, max_length=2000)


async def _viewer(request: Request) -> tuple[dict, dict]:
    if _get_user is None:
        raise HTTPException(503, "OneDay staff tools are unavailable")
    user = await _get_user(request)
    membership = await resolve_oneday_membership(user)
    if not membership:
        raise HTTPException(403, "This page is available to OneDay members only")
    return user, membership


def _admin(membership: dict) -> bool:
    return bool(membership.get("is_admin") and not membership.get("is_mentor"))


def _mentor(membership: dict) -> bool:
    return bool(membership.get("is_mentor") or _admin(membership))


async def _require_admin(request: Request):
    user, membership = await _viewer(request)
    if not _admin(membership):
        raise HTTPException(403, "OneDay administrator access is required")
    return user, membership


async def _require_staff(request: Request):
    user, membership = await _viewer(request)
    if not _mentor(membership):
        raise HTTPException(403, "OneDay mentor access is required")
    return user, membership


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean(row: dict | None) -> dict | None:
    if not row:
        return None
    row = {k: v for k, v in row.items() if k not in {"_id", "token_hash"}}
    return row


async def _assigned_student_ids(mentor_id: str) -> list[str]:
    rows = await db.oneday_mentor_assignments.find(
        {"mentor_id": mentor_id, "status": "active"}, {"_id": 0, "student_id": 1}
    ).to_list(length=500)
    return [r["student_id"] for r in rows if r.get("student_id")]


async def _active_roster_member(cohort_id: str, user_id: str, role: str) -> bool:
    return bool(await db.oneday_cohort_memberships.find_one(
        {"cohort_id": cohort_id, "user_id": user_id, "role": role, "status": "active"},
        {"_id": 1},
    ))


async def _can_view_student(viewer: dict, membership: dict, student_id: str) -> bool:
    if _admin(membership):
        return True
    return student_id in await _assigned_student_ids(viewer["user_id"])


async def _user_summaries(user_ids: list[str]) -> dict[str, dict]:
    if not user_ids:
        return {}
    rows = await db.users.find(
        {"user_id": {"$in": user_ids}},
        {"_id": 0, "user_id": 1, "name": 1, "is_test_account": 1},
    ).to_list(length=500)
    return {
        r["user_id"]: {
            "user_id": r["user_id"],
            "name": r.get("name") or "OneDay member",
            "is_test_account": bool(r.get("is_test_account")),
        }
        for r in rows
    }


@router.post("/help-requests")
async def create_help_request(body: HelpRequestBody, request: Request):
    user, membership = await _viewer(request)
    if membership.get("role") != "student":
        raise HTTPException(403, "Only students can create help requests")
    now = _now()
    row = {
        "request_id": f"oneday_help_{uuid.uuid4().hex}",
        "student_id": user["user_id"],
        "message": body.message,
        "status": "open",
        "created_at": now,
        "updated_at": now,
    }
    await db.oneday_help_requests.insert_one(row)
    return _clean(row)


@router.get("/help-requests")
async def list_help_requests(
    request: Request,
    status: Literal["open", "in_progress", "closed", "all"] = Query("open"),
    limit: int = Query(50, ge=1, le=100),
):
    user, membership = await _viewer(request)
    query: dict = {}
    if membership.get("role") == "student":
        query["student_id"] = user["user_id"]
    elif _mentor(membership):
        ids = await _assigned_student_ids(user["user_id"])
        if _admin(membership):
            query = {}
        else:
            query["student_id"] = {"$in": ids}
    else:
        raise HTTPException(403, "OneDay mentor access is required")
    if status != "all":
        query["status"] = status
    rows = await db.oneday_help_requests.find(query, {"_id": 0}).sort("updated_at", -1).to_list(length=limit)
    result = [_clean(r) for r in rows]
    if membership.get("role") != "student":
        names = await _user_summaries(list({r.get("student_id") for r in rows if r.get("student_id")}))
        for item in result:
            student_id = item.get("student_id")
            item["student"] = names.get(student_id, {"user_id": student_id, "name": "OneDay member"})
    return {"requests": result}


@router.patch("/help-requests/{request_id}")
async def update_help_request(request_id: str, body: HelpRequestUpdate, request: Request):
    user, membership = await _viewer(request)
    row = await db.oneday_help_requests.find_one({"request_id": request_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Help request not found")
    is_owner = row.get("student_id") == user["user_id"]
    if is_owner and membership.get("role") == "student":
        if body.status != "closed":
            raise HTTPException(403, "Students can only close their own help requests")
        allowed = True
    else:
        allowed = _mentor(membership) and await _can_view_student(user, membership, row.get("student_id", ""))
    if not allowed:
        raise HTTPException(403, "You cannot update this help request")
    now = _now()
    patch = {"status": body.status, "updated_at": now}
    if body.response is not None and _mentor(membership):
        patch["mentor_response"] = body.response
        patch["responded_by"] = user["user_id"]
    await db.oneday_help_requests.update_one({"request_id": request_id}, {"$set": patch})
    return _clean(await db.oneday_help_requests.find_one({"request_id": request_id}, {"_id": 0}))


@router.get("/mentor/home")
@router.get("/mentor/dashboard")
async def mentor_home(request: Request):
    user, membership = await _require_staff(request)
    ids = await _assigned_student_ids(user["user_id"])
    users = await _user_summaries(ids)
    open_count = await db.oneday_help_requests.count_documents({"student_id": {"$in": ids}, "status": {"$in": ["open", "in_progress"]}})
    return {"mentor": {"user_id": user["user_id"], "name": user.get("name")}, "students": [users[i] for i in ids if i in users], "open_help_requests": open_count}


@router.get("/students/{student_id}/progress")
async def student_progress(student_id: str, request: Request, limit: int = Query(20, ge=1, le=50)):
    user, membership = await _viewer(request)
    if not await _can_view_student(user, membership, student_id):
        raise HTTPException(403, "You can only view progress for assigned students")
    commitments = await db.commitments.find(
        {"user_id": student_id}, {"_id": 0, "title": 1, "description": 1, "completed": 1, "completed_at": 1, "created_at": 1}
    ).sort("created_at", -1).to_list(length=limit)
    sprints = await db.sprint_logs.find(
        {"user_id": student_id, "completed": True}, {"_id": 0, "completed_at": 1, "duration_minutes": 1}
    ).sort("completed_at", -1).to_list(length=limit)
    helps = await db.oneday_help_requests.find(
        {"student_id": student_id, "status": {"$in": ["open", "in_progress"]}}, {"_id": 0}
    ).sort("updated_at", -1).to_list(length=50)
    users = await _user_summaries([student_id])
    return {
        "student": users.get(student_id, {"user_id": student_id, "name": "OneDay member"}),
        "commitments": [_clean(r) for r in commitments],
        "completed_sprints": [_clean(r) for r in sprints],
        "open_help_requests": [_clean(r) for r in helps],
        "totals": {
            "commitments": await db.commitments.count_documents({"user_id": student_id}),
            "completed_commitments": await db.commitments.count_documents({"user_id": student_id, "completed": True}),
            "completed_sprints": await db.sprint_logs.count_documents({"user_id": student_id, "completed": True}),
        },
    }


@router.get("/members")
async def list_active_members(request: Request, limit: int = Query(100, ge=1, le=500)):
    await _require_admin(request)
    rows = await db.oneday_memberships.find(
        {"status": "active"}, {"_id": 0, "user_id": 1, "role": 1, "staff_role": 1}
    ).to_list(length=limit)
    users = await _user_summaries([r["user_id"] for r in rows])
    members = []
    for row in rows:
        role, staff_role = normalize_oneday_roles(
            row.get("role"), row.get("staff_role")
        )
        members.append({
            "user_id": row["user_id"],
            "name": users.get(row["user_id"], {}).get("name", "OneDay member"),
            "is_test_account": users.get(row["user_id"], {}).get("is_test_account", False),
            "role": role,
            "staff_role": staff_role,
        })
    return {"members": members}


@router.get("/members/{user_id}/delete-preview")
async def preview_oneday_member_deletion(user_id: str, request: Request):
    admin, _ = await _require_admin(request)
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(404, "Account not found")
    return await admin_delete_preview(target, admin)


@router.post("/members/{user_id}/delete")
async def delete_oneday_member(
    user_id: str,
    body: AdminDeleteBody,
    request: Request,
):
    admin, _ = await _require_admin(request)
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(404, "Account not found")
    return await delete_account_as_admin(target, admin, body, "oneday_admin")


@router.get("/cohorts")
async def list_cohorts(request: Request, limit: int = Query(50, ge=1, le=100)):
    await _require_admin(request)
    rows = await db.oneday_cohorts.find(
        {"status": {"$ne": "archived"}}, {"_id": 0}
    ).sort("created_at", -1).to_list(length=limit)
    result = []
    for row in rows:
        clean = _clean(row)
        clean["member_count"] = await db.oneday_cohort_memberships.count_documents({
            "cohort_id": row.get("cohort_id"),
            "status": "active",
        })
        result.append(clean)
    return {"cohorts": result}


@router.post("/cohorts")
async def create_cohort(body: CohortBody, request: Request):
    user, _ = await _require_admin(request)
    now = _now()
    row = {"cohort_id": f"oneday_cohort_{uuid.uuid4().hex}", "name": body.name.strip(), "description": body.description, "status": "active", "created_by": user["user_id"], "created_at": now, "updated_at": now}
    await db.oneday_cohorts.insert_one(row)
    return _clean(row)


@router.patch("/cohorts/{cohort_id}")
async def update_cohort(cohort_id: str, body: CohortBody, request: Request):
    await _require_admin(request)
    result = await db.oneday_cohorts.update_one({"cohort_id": cohort_id}, {"$set": {"name": body.name.strip(), "description": body.description, "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Cohort not found")
    return _clean(await db.oneday_cohorts.find_one({"cohort_id": cohort_id}, {"_id": 0}))


@router.delete("/cohorts/{cohort_id}")
async def archive_cohort(cohort_id: str, request: Request):
    await _require_admin(request)
    result = await db.oneday_cohorts.update_one({"cohort_id": cohort_id}, {"$set": {"status": "archived", "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Cohort not found")
    return {"ok": True}


@router.get("/cohorts/{cohort_id}/roster")
@router.get("/cohorts/{cohort_id}/members")
async def cohort_roster(cohort_id: str, request: Request):
    await _require_admin(request)
    rows = await db.oneday_cohort_memberships.find({"cohort_id": cohort_id, "status": "active"}, {"_id": 0}).to_list(length=500)
    users = await _user_summaries([r["user_id"] for r in rows])
    # Membership records are internal data; expose only the roster fields and
    # the deliberately public user summary, never accidental PII/secrets.
    return {"members": [
        {
            "cohort_id": r.get("cohort_id"),
            "user_id": r.get("user_id"),
            "role": r.get("role"),
            "status": r.get("status"),
            "joined_at": r.get("joined_at"),
            "updated_at": r.get("updated_at"),
            **users.get(r["user_id"], {}),
        }
        for r in rows
    ]}


@router.post("/cohorts/{cohort_id}/roster")
@router.post("/cohorts/{cohort_id}/members")
async def add_to_roster(cohort_id: str, body: RosterBody, request: Request):
    await _require_admin(request)
    if not await db.oneday_cohorts.find_one({"cohort_id": cohort_id, "status": "active"}):
        raise HTTPException(404, "Active cohort not found")
    member = await db.oneday_memberships.find_one(
        {"user_id": body.user_id, "status": "active"},
        {"_id": 0, "role": 1, "staff_role": 1},
    )
    is_student = bool(member and member.get("role") == "student")
    member_role, member_staff_role = normalize_oneday_roles(
        member.get("role") if member else None,
        member.get("staff_role") if member else None,
    )
    is_mentor = bool(member and member_role == "admin" and member_staff_role == "mentor")
    if (body.role == "student" and not is_student) or (
        body.role == "mentor" and not is_mentor
    ):
        raise HTTPException(422, "The roster role must match the active OneDay role")
    now = _now()
    await db.oneday_cohort_memberships.update_one(
        {"cohort_id": cohort_id, "user_id": body.user_id},
        {"$set": {"role": body.role, "status": "active", "updated_at": now}, "$setOnInsert": {"joined_at": now}},
        upsert=True,
    )
    return _clean(await db.oneday_cohort_memberships.find_one({"cohort_id": cohort_id, "user_id": body.user_id}, {"_id": 0}))


@router.delete("/cohorts/{cohort_id}/roster/{user_id}")
async def remove_from_roster(cohort_id: str, user_id: str, request: Request):
    await _require_admin(request)
    await db.oneday_cohort_memberships.update_one({"cohort_id": cohort_id, "user_id": user_id}, {"$set": {"status": "inactive", "updated_at": _now()}})
    return {"ok": True}


@router.post("/assignments")
async def assign_mentor(body: AssignmentBody, request: Request):
    await _require_admin(request)
    cohort = await db.oneday_cohorts.find_one(
        {"cohort_id": body.cohort_id, "status": "active"}, {"_id": 1}
    )
    mentor = await db.oneday_memberships.find_one({
        "user_id": body.mentor_id,
        "status": "active",
        "$or": [
            {"role": "admin", "staff_role": "mentor"},
            {"role": "mentor"},
        ],
    })
    student = await db.oneday_memberships.find_one({"user_id": body.student_id, "status": "active", "role": "student"})
    mentor_in_cohort = await _active_roster_member(body.cohort_id, body.mentor_id, "mentor")
    student_in_cohort = await _active_roster_member(body.cohort_id, body.student_id, "student")
    if not cohort or not mentor or not student or not mentor_in_cohort or not student_in_cohort:
        raise HTTPException(422, "Both users must be active mentor/student members of this cohort")
    now = _now()
    row = {"assignment_id": f"oneday_assignment_{uuid.uuid4().hex}", "cohort_id": body.cohort_id, "mentor_id": body.mentor_id, "student_id": body.student_id, "status": "active", "created_at": now, "updated_at": now}
    await db.oneday_mentor_assignments.update_one({"cohort_id": body.cohort_id, "mentor_id": body.mentor_id, "student_id": body.student_id}, {"$set": row}, upsert=True)
    return _clean(row)


@router.get("/assignments")
async def list_assignments(request: Request, mentor_id: str | None = None, student_id: str | None = None):
    await _require_admin(request)
    query = {"status": "active"}
    if mentor_id:
        query["mentor_id"] = mentor_id
    if student_id:
        query["student_id"] = student_id
    cohort_id = request.query_params.get("cohort_id")
    if cohort_id:
        query["cohort_id"] = cohort_id
    return {"assignments": [_clean(r) for r in await db.oneday_mentor_assignments.find(query, {"_id": 0}).to_list(length=500)]}


@router.delete("/assignments/{assignment_id}")
async def remove_assignment(assignment_id: str, request: Request):
    await _require_admin(request)
    await db.oneday_mentor_assignments.update_one({"assignment_id": assignment_id}, {"$set": {"status": "inactive", "updated_at": _now()}})
    return {"ok": True}
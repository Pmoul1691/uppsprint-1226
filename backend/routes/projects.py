"""Projects, a lightweight grouping layer for commitments.

A project is just a named bucket (name + color + status) owned by one user;
commitments carry an optional ``project_id``. Deleting a project never deletes
its commitments, they simply go back to "no project".
"""
import logging
import os
import uuid
import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from db import db
from services.project_generator import (
    MAX_ACTIONS,
    MAX_DESCRIPTION,
    MAX_MINUTES,
    MIN_MINUTES,
    ProjectGenerationError,
    generate_project,
    generate_project_proposal as build_project_proposal,
)
from services.rate_limit import check_rate_limit

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["projects"])

JWT_SECRET = os.environ["JWT_SECRET"]


# Auth (mirrors routes/coach.py::_get_user, server_legacy_routes is an
# exec-only fragment and CANNOT be imported normally).
async def get_user_from_request(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

MAX_PROJECTS = 30
ALLOWED_COLORS = {"amber", "clay", "moss", "slate", "plum", "sand"}
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    color: Optional[str] = None


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=60)
    color: Optional[str] = None
    status: Optional[str] = None  # active | archived

class ProjectGenerateRequest(BaseModel):
    description: str = Field(..., min_length=3, max_length=MAX_DESCRIPTION)


class ProjectProposalRequest(BaseModel):
    description: str = Field(..., min_length=3, max_length=2000)


class ProjectApplyAction(BaseModel):
    title: str = Field(..., min_length=1, max_length=180)
    description: Optional[str] = Field(None, max_length=500)
    estimated_minutes: int = Field(..., ge=MIN_MINUTES, le=MAX_MINUTES)
    target_date: Optional[str] = None
    timeframe: Optional[str] = Field(None, max_length=100)


class ProjectApplyRequest(BaseModel):
    apply_id: str = Field(
        ...,
        min_length=16,
        max_length=100,
        pattern=r"^[A-Za-z0-9._:-]+$",
    )
    name: str = Field(..., min_length=1, max_length=60)
    actions: List[ProjectApplyAction] = Field(..., min_length=1, max_length=MAX_ACTIONS)


def _clean_name(name: str) -> str:
    return " ".join((name or "").split()).strip()[:60]


def _name_key(name: str) -> str:
    return _clean_name(name).casefold()


async def _find_active_project_by_name(
    user_id: str,
    name_key: str,
    *,
    exclude_project_id: Optional[str] = None,
) -> Optional[dict]:
    query = {"user_id": user_id, "status": "active"}
    if exclude_project_id:
        query["project_id"] = {"$ne": exclude_project_id}
    exact = await db.projects.find_one({**query, "name_key": name_key}, {"_id": 0})
    if exact:
        return exact
    legacy = await db.projects.find(
        {**query, "name_key": {"$exists": False}},
        {"_id": 0},
    ).to_list(length=MAX_PROJECTS + 1)
    return next(
        (project for project in legacy if _name_key(project.get("name", "")) == name_key),
        None,
    )


async def _apply_constraints_ready() -> bool:
    """Fail closed unless both Mongo uniqueness guarantees are installed."""
    try:
        operation_indexes = await db.project_apply_operations.index_information()
        commitment_indexes = await db.commitments.index_information()
    except Exception:
        return False
    def has_unique_key(indexes: dict, expected: List[tuple]) -> bool:
        return any(
            index.get("unique") and list(index.get("key") or []) == expected
            for index in indexes.values()
        )

    return has_unique_key(
        operation_indexes,
        [("user_id", 1), ("apply_id", 1)],
    ) and has_unique_key(
        commitment_indexes,
        [("user_id", 1), ("project_apply_id", 1), ("project_action_index", 1)],
    )


def _public(doc: dict) -> dict:
    return {k: v for k, v in doc.items() if k != "_id"}


def _user_today(user: dict) -> date:
    # Dates are intentionally calendar dates.  The browser's proposed date is
    # revalidated against this server date before persistence.
    return datetime.now(timezone.utc).date()
@router.get("/projects")
async def list_projects(request: Request, include_archived: bool = False):
    user = await get_user_from_request(request)
    q = {"user_id": user["user_id"]}
    if not include_archived:
        q["status"] = "active"
    docs = await db.projects.find(q, {"_id": 0}).sort("created_at", 1).to_list(length=200)
    # Open-commitment counts per project (single aggregate, not N queries).
    counts = {}
    try:
        pipeline = [
            {"$match": {"user_id": user["user_id"], "completed": {"$ne": True},
                        "project_id": {"$in": [d["project_id"] for d in docs]}}},
            {"$group": {"_id": "$project_id", "n": {"$sum": 1}}},
        ]
        async for row in db.commitments.aggregate(pipeline):
            counts[row["_id"]] = row["n"]
    except Exception as e:  # noqa: BLE001, counts are decorative
        logger.info(f"project counts failed: {e}")
    for d in docs:
        d["open_count"] = counts.get(d["project_id"], 0)
    return {"projects": docs}


@router.post("/projects")
async def create_project(body: ProjectCreate, request: Request):
    user = await get_user_from_request(request)
    name = _clean_name(body.name)
    if not name:
        raise HTTPException(status_code=422, detail="Project needs a name.")
    n = await db.projects.count_documents({"user_id": user["user_id"], "status": "active"})
    if n >= MAX_PROJECTS:
        raise HTTPException(status_code=409, detail=f"You can have up to {MAX_PROJECTS} active projects.")
    name_key = _name_key(name)
    dup = await _find_active_project_by_name(user["user_id"], name_key)
    if dup:
        raise HTTPException(status_code=409, detail="You already have a project with that name.")
    color = body.color if body.color in ALLOWED_COLORS else "amber"
    doc = {
        "project_id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "name": name,
        "name_key": name_key,
        "color": color,
        "status": "active",
        "created_at": _now_iso(),
        "updated_at": _now_iso(),
    }
    try:
        await db.projects.insert_one(dict(doc))
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="You already have a project with that name.")
    return {"project": doc}


@router.put("/projects/{project_id}")
async def update_project(project_id: str, body: ProjectUpdate, request: Request):
    user = await get_user_from_request(request)
    current = await db.projects.find_one(
        {"project_id": project_id, "user_id": user["user_id"]},
        {"_id": 0},
    )
    if not current:
        raise HTTPException(status_code=404, detail="Not found")
    updates = {}
    if body.name is not None:
        name = _clean_name(body.name)
        if not name:
            raise HTTPException(status_code=422, detail="Project needs a name.")
        updates["name"] = name
        updates["name_key"] = _name_key(name)
    if body.color is not None:
        if body.color not in ALLOWED_COLORS:
            raise HTTPException(status_code=422, detail="Unknown color.")
        updates["color"] = body.color
    if body.status is not None:
        if body.status not in ("active", "archived"):
            raise HTTPException(status_code=422, detail="Status must be active or archived.")
        updates["status"] = body.status
    if not updates:
        raise HTTPException(status_code=422, detail="Nothing to update.")
    resulting_status = updates.get("status", current.get("status", "active"))
    resulting_name_key = updates.get(
        "name_key",
        current.get("name_key") or _name_key(current.get("name", "")),
    )
    if resulting_status == "active":
        duplicate = await _find_active_project_by_name(
            user["user_id"],
            resulting_name_key,
            exclude_project_id=project_id,
        )
        if duplicate:
            raise HTTPException(status_code=409, detail="You already have a project with that name.")
        updates["name_key"] = resulting_name_key
    updates["updated_at"] = _now_iso()
    try:
        res = await db.projects.find_one_and_update(
            {"project_id": project_id, "user_id": user["user_id"]},
            {"$set": updates},
            projection={"_id": 0},
            return_document=True,
        )
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="You already have a project with that name.")
    if not res:
        raise HTTPException(status_code=404, detail="Not found")
    return {"project": res}


@router.delete("/projects/{project_id}")
async def delete_project(project_id: str, request: Request):
    """Delete a project; its commitments survive and lose the grouping."""
    user = await get_user_from_request(request)
    res = await db.projects.delete_one({"project_id": project_id, "user_id": user["user_id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    await db.commitments.update_many(
        {"user_id": user["user_id"], "project_id": project_id},
        {"$unset": {"project_id": ""}},
    )
    return {"deleted": True}


@router.post("/projects/propose")
async def propose_project(body: ProjectProposalRequest, request: Request):
    """Compatibility proposal endpoint; generation remains review-only."""
    user = await get_user_from_request(request)
    await check_rate_limit(user["user_id"], "project-proposal-generate", 12, 3600)
    description = " ".join(body.description.split()).strip()
    try:
        proposal = await build_project_proposal(
            description=description,
            today=_user_today(user),
        )
    except ProjectGenerationError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    return {"proposal": proposal}


@router.post("/projects/generate")
async def generate_project_proposal(body: ProjectGenerateRequest, request: Request):
    """Generate a proposal only; nothing is persisted until the member applies it."""
    user = await get_user_from_request(request)
    await check_rate_limit(user["user_id"], "project-generate", 10, 3600)
    description = " ".join(body.description.split()).strip()
    try:
        proposal = await generate_project(description=description, today=_user_today(user))
    except ProjectGenerationError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    return {"proposal": proposal}

def _validate_target_date(value: Optional[str], today: date) -> Optional[str]:
    if not value:
        return None
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="Each target date must use YYYY-MM-DD.")
    if parsed < today or parsed > today + timedelta(days=366):
        raise HTTPException(status_code=422, detail="Project dates must be today through one year from now.")
    return value

@router.post("/projects/apply")
async def apply_project_proposal(body: ProjectApplyRequest, request: Request):
    """Apply a reviewed proposal as a resumable, idempotent operation.

    Every durable ID is derived from the owner + apply ID. If a process stops
    between writes, the same request safely resumes the missing steps.
    """
    user = await get_user_from_request(request)
    from services.freemium import ensure_pro_access
    await ensure_pro_access(user, db)
    uid = user["user_id"]
    if not await _apply_constraints_ready():
        raise HTTPException(
            status_code=503,
            detail="Project Apply is briefly unavailable while its safety checks initialize. Please retry in a moment.",
        )
    name = _clean_name(body.name)
    if not name:
        raise HTTPException(status_code=422, detail="Project needs a name.")
    today = _user_today(user)
    actions: List[Dict[str, Any]] = []
    for action in body.actions:
        target = _validate_target_date(action.target_date, today)
        title = " ".join(action.title.split()).strip()
        if not title:
            raise HTTPException(status_code=422, detail="Each selected action needs a title.")
        if not target and not (action.timeframe or "").strip():
            raise HTTPException(status_code=422, detail="Each action needs a target date or timeframe.")
        actions.append({
            "title": title,
            "description": " ".join((action.description or "").split()).strip(),
            "estimated_minutes": int(action.estimated_minutes),
            "target_date": target,
            "timeframe": " ".join((action.timeframe or "").split()).strip() or "By the project deadline",
        })

    fingerprint = hashlib.sha256(
        json.dumps(
            {"name": name, "actions": actions},
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()
    operation_filter = {"user_id": uid, "apply_id": body.apply_id}
    previous = await db.project_apply_operations.find_one(operation_filter, {"_id": 0})
    if previous:
        if previous.get("status") == "complete":
            if previous.get("payload_fingerprint") != fingerprint:
                raise HTTPException(status_code=409, detail="This apply request was already used for a different proposal.")
            return previous.get("response") or {"applied": True}
        if previous.get("payload_fingerprint") != fingerprint:
            raise HTTPException(status_code=409, detail="This apply request belongs to a different proposal.")
    try:
        if not previous:
            await db.project_apply_operations.insert_one({
                **operation_filter,
                "payload_fingerprint": fingerprint,
                "status": "pending",
                "created_at": _now_iso(),
                "updated_at": _now_iso(),
            })
    except DuplicateKeyError:
        previous = await db.project_apply_operations.find_one(operation_filter, {"_id": 0})
        if not previous or previous.get("payload_fingerprint") != fingerprint:
            raise HTTPException(status_code=409, detail="This apply request belongs to a different proposal.")
        if previous.get("status") == "complete":
            return previous.get("response") or {"applied": True}

    name_key = name.casefold()
    candidate_project_id = str(
        uuid.uuid5(uuid.NAMESPACE_URL, f"upsprint:project:{uid}:{body.apply_id}")
    )
    try:
        bound_project_id = previous.get("project_id") if previous else None
        if bound_project_id:
            project = await db.projects.find_one(
                {"user_id": uid, "project_id": bound_project_id},
                {"_id": 0},
            )
            if not project:
                raise HTTPException(
                    status_code=409,
                    detail="This Project was deleted before Apply finished. Start a new Apply to create it again.",
                )
            if project.get("status") != "active":
                raise HTTPException(
                    status_code=409,
                    detail="This Project was archived before Apply finished. Restore it or start a new Apply.",
                )
        else:
            project = await _find_active_project_by_name(uid, name_key)
        if not project:
            active_count = await db.projects.count_documents({"user_id": uid, "status": "active"})
            if active_count >= MAX_PROJECTS:
                await db.project_apply_operations.delete_one(operation_filter)
                raise HTTPException(status_code=409, detail=f"You can have up to {MAX_PROJECTS} active projects.")
            project = {
                "project_id": candidate_project_id, "user_id": uid, "name": name,
                "name_key": name_key,
                "color": "amber", "status": "active",
                "created_at": _now_iso(), "updated_at": _now_iso(),
            }
            try:
                await db.projects.insert_one(dict(project))
            except DuplicateKeyError:
                project = await _find_active_project_by_name(uid, name_key)
                if not project:
                    raise
        project_id = project["project_id"]
        await db.project_apply_operations.update_one(
            operation_filter,
            {"$set": {"project_id": project_id, "updated_at": _now_iso()}},
        )

        commitment_ids: List[str] = []
        for index, action in enumerate(actions):
            commitment_id = str(
                uuid.uuid5(
                    uuid.NAMESPACE_URL,
                    f"upsprint:project-action:{uid}:{body.apply_id}:{index}",
                )
            )
            commitment = {
                "id": commitment_id,
                "user_id": uid,
                "title": action["title"],
                "description": action["description"] or None,
                "priority": "Med",
                "category": "admin",
                "due": action["target_date"] or action["timeframe"],
                "completed": False,
                "cognitive_load": "moderate",
                "sprint_slot": 4,
                "estimated_minutes": action["estimated_minutes"],
                "scheduled_date": action["target_date"],
                "deadline": action["target_date"],
                "project_id": project_id,
                "project_apply_id": body.apply_id,
                "project_action_index": index,
                "created_at": _now_iso(),
                "updated_at": _now_iso(),
            }
            from services.commitment_allowance import create_commitment
            await create_commitment(user, commitment, db)
            commitment_ids.append(commitment_id)

        response = {
            "applied": True,
            "project": _public(project),
            "commitments": commitment_ids,
            "count": len(commitment_ids),
        }
        await db.project_apply_operations.update_one(
            operation_filter,
            {"$set": {
                "status": "complete",
                "response": response,
                "completed_at": _now_iso(),
                "updated_at": _now_iso(),
            }},
        )
        return response
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Project apply paused after a persistence error; the operation can be resumed")
        raise HTTPException(
            status_code=503,
            detail="We couldn't finish applying every Commitment. Please retry Apply; completed steps will not be duplicated.",
        ) from exc

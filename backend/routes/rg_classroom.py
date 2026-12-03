"""Link-only classroom for the explicitly enabled RG pilot.

Source permissions remain with the source provider. No copying, fetching,
embedding, or public delivery of course material happens here.
"""
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from routes import coaching_week as cw

router = APIRouter(prefix="/classroom")


class ClassroomItem(cw.StrictModel):
    kind: Literal["lesson", "live"]
    title: str = Field(min_length=1, max_length=250)
    material_kind: Literal["document", "presentation", "video"] = "document"
    position: int = Field(default=0, ge=0, le=10000)
    source_url: str = Field(min_length=1, max_length=2000)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    next_action: str = Field(default="", max_length=500)
    assigned_member_ids: list[str] = Field(min_length=1, max_length=500)
    status: Literal["published", "archived"] = "published"

    @field_validator("source_url")
    @classmethod
    def source_link(cls, value):
        parsed = urlsplit(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Use an existing HTTPS source or meeting link without credentials")
        return value

    @model_validator(mode="after")
    def live_dates(self):
        if self.kind == "live":
            if not self.starts_at or not self.ends_at:
                raise ValueError("Live classes need a start and end time")
            if self.starts_at.utcoffset() is None or self.ends_at.utcoffset() is None:
                raise ValueError("Include the timezone for live classes")
            if self.ends_at <= self.starts_at:
                raise ValueError("Class end must follow its start")
        return self


class Completion(cw.StrictModel):
    completed: bool


async def classroom_context(request):
    user, admin, org, member = await cw.access(request)
    if not cw.is_rg(org):
        raise HTTPException(404, "Classroom not found")
    ctx = await cw.context(request)
    return user, admin, org, member, ctx


def item_key(org_id, item_id):
    return cw.stable_id("rgi_", org_id, item_id)


def progress_key(row, user_id):
    return cw.stable_id("rgp_", row["_id"], user_id)


async def assigned_now(row, user_id):
    if user_id not in row["assigned_member_ids"]:
        return False
    if not await cw.membership(row["organization_id"], user_id):
        return False
    # Mentor-authored lessons follow the same active assignment as coaching.
    if row.get("author_is_platform"):
        return True
    coach = await cw.membership(row["organization_id"], row["coach_id"])
    return bool(coach and coach.get("role") == "mentor" and await cw._db.partner_assignments.find_one({
        "organization_id": row["organization_id"], "mentor_id": row["coach_id"],
        "member_id": user_id, "status": "active",
    }))


async def own_item(item_id, request, *, preview=False):
    user, admin, org, _, ctx = await classroom_context(request)
    row = await cw._db.rg_classroom_items.find_one({
        "_id": item_key(org["organization_id"], item_id), "status": "published",
    })
    author = bool(row and preview and ctx["role"] == "coach"
                  and (admin or row["coach_id"] == user["user_id"]))
    if not row or not (author or await assigned_now(row, user["user_id"])):
        raise HTTPException(404, "Assigned classroom item not found")
    return row, user


@router.get("")
async def classroom(request: Request):
    user, admin, org, member, ctx = await classroom_context(request)
    role = ctx["role"]
    manage = role == "coach"
    rows = await cw._db.rg_classroom_items.find({
        "organization_id": org["organization_id"],
    }).sort([("position", 1), ("item_id", 1)]).to_list(1000)
    items = []
    for row in rows:
        if manage and (admin or row["coach_id"] == user["user_id"]):
            items.append(cw.public(row))
        elif role != "leader" and row["status"] == "published" and await assigned_now(row, user["user_id"]):
            item = {k: row.get(k) for k in (
                "item_id", "kind", "title", "material_kind", "position",
                "starts_at", "ends_at", "next_action",
            )}
            progress = await cw._db.rg_classroom_progress.find_one({
                "_id": progress_key(row, user["user_id"]),
            })
            item["progress"] = {k: progress.get(k) for k in (
                "completed", "commitment_id", "acceptance", "status",
            )} if progress else None
            items.append(item)
    participation = []
    if role == "leader" or manage:
        for person in ctx["members"]:
            assigned = [r for r in rows if r["status"] == "published"
                        and await assigned_now(r, person["user_id"])
                        and (not manage or admin or r["coach_id"] == user["user_id"])]
            progress = await cw._db.rg_classroom_progress.find({
                "user_id": person["user_id"], "item_key": {"$in": [r["_id"] for r in assigned]},
            }).to_list(1000)
            participation.append({
                **person, "assigned": len(assigned),
                "completed": sum(bool(p.get("completed")) for p in progress
                                 if p["item_key"] in {r["_id"] for r in assigned if r["kind"] == "lesson"}),
                "joined": sum(bool(p.get("joined_at")) for p in progress
                              if p["item_key"] in {r["_id"] for r in assigned if r["kind"] == "live"}),
            })
    return {
        "items": items, "can_manage": manage, "role": role,
        "members": ctx["members"] if manage else [], "participation": participation,
    }


@router.put("/items/{item_id}")
async def save_item(item_id: str, body: ClassroomItem, request: Request):
    if len(item_id) > 100 or not item_id.replace("-", "").replace("_", "").isalnum():
        raise HTTPException(422, "Invalid classroom item ID")
    user, admin, org, _, ctx = await classroom_context(request)
    if ctx["role"] != "coach":
        raise HTTPException(403, "Assigned coach access is required")
    key = item_key(org["organization_id"], item_id)
    existing = await cw._db.rg_classroom_items.find_one({"_id": key})
    if existing and not admin and existing["coach_id"] != user["user_id"]:
        raise HTTPException(403, "Only the author can arrange this item")
    allowed = {p["user_id"] for p in ctx["members"]}
    archiving_existing = (existing and body.status == "archived"
                          and set(body.assigned_member_ids) == set(existing["assigned_member_ids"]))
    if not archiving_existing and not set(body.assigned_member_ids) <= allowed:
        raise HTTPException(403, "Choose only your active assigned members")
    data = body.model_dump(mode="json")
    try:
        await cw._db.rg_classroom_items.update_one(
            {"_id": key, **({} if admin else {"coach_id": user["user_id"]})},
            {"$set": {**data, "updated_at": cw.now()},
             "$setOnInsert": {
                 "item_id": item_id, "organization_id": org["organization_id"],
                 "coach_id": user["user_id"], "author_is_platform": admin, "created_at": cw.now(),
             }}, upsert=True,
        )
    except DuplicateKeyError:
        raise HTTPException(409, "This item belongs to another coach. Refresh to continue.")
    return {"item_id": item_id}


async def record_progress(row, user, fields):
    await cw._db.rg_classroom_progress.update_one(
        {"_id": progress_key(row, user["user_id"])},
        {"$set": fields, "$setOnInsert": {
            "organization_id": row["organization_id"], "user_id": user["user_id"],
            "item_key": row["_id"],
        }}, upsert=True,
    )


@router.post("/items/{item_id}/open")
async def open_item(item_id: str, request: Request):
    row, user = await own_item(item_id, request, preview=True)
    # Author previews must not be counted as member participation.
    if row["coach_id"] == user["user_id"] or await cw.platform_admin(request):
        return {"url": row["source_url"]}
    if row["kind"] == "live":
        current = datetime.now(timezone.utc)
        if not (datetime.fromisoformat(row["starts_at"]) - timedelta(minutes=15)
                <= current <= datetime.fromisoformat(row["ends_at"])):
            raise HTTPException(409, "Join opens 15 minutes before class and closes when it ends")
        await record_progress(row, user, {"joined_at": cw.now()})
    else:
        await record_progress(row, user, {"opened_at": cw.now()})
    return {"url": row["source_url"]}


@router.post("/items/{item_id}/complete")
async def complete_item(item_id: str, body: Completion, request: Request):
    row, user = await own_item(item_id, request)
    if row["kind"] != "lesson":
        raise HTTPException(422, "Only self-paced lessons can be marked complete")
    await record_progress(row, user, {"completed": body.completed})
    return {"ok": True}


@router.post("/items/{item_id}/accept")
async def accept_action(item_id: str, body: cw.AcceptAction, request: Request):
    row, user = await own_item(item_id, request)
    key = progress_key(row, user["user_id"])
    progress = await cw._db.rg_classroom_progress.find_one({"_id": key})
    if not row.get("next_action") and not (progress or {}).get("acceptance"):
        raise HTTPException(409, "This lesson has no proposed action")
    snapshot = body.model_dump(mode="json")
    await record_progress(row, user, {})
    await cw._db.rg_classroom_progress.update_one(
        {"_id": key, "status": {"$exists": False}},
        {"$set": {"status": "accepting", "acceptance": snapshot}},
    )
    progress = await cw._db.rg_classroom_progress.find_one({"_id": key})
    if progress.get("acceptance") != snapshot:
        raise HTTPException(409, "Acceptance already saved with different edits. Refresh to continue.")
    cid = cw.stable_id("rgc_", key)
    member = await cw._db.users.find_one({"user_id": user["user_id"]})
    from services.commitment_allowance import create_commitment
    inserted = await create_commitment(member, {
        "id": cid, "user_id": user["user_id"], "title": snapshot["title"],
        "due": snapshot["due"] or "This Week", "completed": False, "status": "pending",
        "priority": "Med", "category": "admin", "cognitive_load": "moderate", "sprint_slot": 4,
        "source": "rg_classroom", "classroom_organization_id": row["organization_id"],
        "classroom_item_id": row["item_id"], "created_at": cw.now(), "updated_at": cw.now(),
    }, cw._db)
    await record_progress(row, user, {"status": "accepted", "commitment_id": cid})
    if inserted:
        try:
            from services.google_tasks_sync import schedule_push_change
            schedule_push_change(user["user_id"], cid, "create")
        except Exception:
            pass
    return {"commitment_id": cid, "title": snapshot["title"]}

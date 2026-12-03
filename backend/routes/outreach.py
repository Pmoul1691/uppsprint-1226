"""Owner-preview outreach and private note reads. No background provider sends."""
import asyncio
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from math import ceil
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from pymongo import ReturnDocument, UpdateOne, UpdateMany
from pymongo.errors import DuplicateKeyError

from db import db
from routes.teams import _get_user
from services.feature_flags import enabled
from services.outreach_calendar import daily_schedule, distribute, working_dates
from services.private_notes import aggregate_notes

router = APIRouter(prefix="/api/outreach", tags=["outreach"])


async def _user(request, people=False):
    user = await _get_user(request)
    if not enabled(user, "outreach_notes"):
        raise HTTPException(403, "Preview not enabled")
    if people and not user.get("enable_people"):
        raise HTTPException(403, "People feature not enabled")
    return user


def _local_today(zone):
    try:
        return datetime.now(ZoneInfo(zone)).date()
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        raise HTTPException(422, "Choose a valid timezone")


@asynccontextmanager
async def _lock(uid):
    """Serialize dates and actions across workers; reclaim crashed holders."""
    token = uuid4().hex
    acquired = False
    for _ in range(20):
        now = datetime.now(timezone.utc)
        record = {"_id": uid, "user_id": uid, "token": token,
                  "expires_at": now + timedelta(seconds=30)}
        try:
            await db.outreach_locks.insert_one(record)
            acquired = True
        except DuplicateKeyError:
            acquired = bool(await db.outreach_locks.find_one_and_update(
                {"_id": uid, "expires_at": {"$lte": now}},
                {"$set": {k: v for k, v in record.items() if k != "_id"}},
                return_document=ReturnDocument.AFTER))
        if acquired:
            break
        await asyncio.sleep(.05)
    if not acquired:
        raise HTTPException(409, "Your plan is updating. Try again.")
    try:
        yield
    finally:
        await db.outreach_locks.delete_one({"_id": uid, "token": token})


async def _contacts(uid):
    rows = await db.contacts.find(
        {"user_id": uid, "archived_at": None}, {"_id": 0}).to_list(length=None)
    emails = {}
    async for row in db.contact_emails.find({"user_id": uid}, {"_id": 0}):
        emails.setdefault(row["contact_id"], row.get("email"))
    for row in rows:
        row["name"] = (row.get("name") or
                       f"{row.get('first_name') or ''} {row.get('last_name') or ''}".strip()
                       or row.get("email") or "Contact")
        row["email"] = row.get("email") or emails.get(row.get("id"))
        row["tags"] = row.get("tags") or []
    return rows


async def _state(user, zone=None):
    uid = user["user_id"]
    plan = await db.outreach_plans.find_one({"_id": uid})
    zone = (plan or {}).get("timezone") or zone or user.get("timezone") or "UTC"
    today = _local_today(zone).isoformat()
    contacts = await _contacts(uid)
    result = {"plan": None, "today": today,
              "working_dates": working_dates(date.fromisoformat(today)),
              "contacts": contacts, "today_contacts": [], "today_done": 0,
              "today_target": 0, "month_done": 0, "carried_over": 0, "summary": None}
    if not plan:
        return result
    clean = {key: value for key, value in plan.items() if key not in ("_id", "user_id")}
    result["plan"] = clean
    completed = await db.contact_activities.find({
        "user_id": uid, "outreach_month": plan["month"],
        "contact_id": {"$in": plan["contact_ids"]}, "outreach_done": True},
        {"_id": 0}).to_list(length=None)
    if today[:7] != plan["month"]:
        clean["status"] = "ended"
        result["month_done"] = len(completed)
        result["summary"] = f"{len(completed)} of {plan['goal']} contacts completed. This month's plan has ended."
        await db.outreach_plans.update_one({"_id": uid, "id": plan["id"]},
            {"$set": {"status": "ended", "last_rebalanced_date": today}})
        return result
    schedule = daily_schedule(plan, today, completed, plan.get("deferred", {}),
                              {row["id"] for row in contacts})
    by_id = {row["id"]: row for row in contacts}
    last_notes = {}
    async for row in db.contact_activities.find(
            {"user_id": uid, "body": {"$nin": ["", None]}}, {"_id": 0}).sort("created_at", -1):
        last_notes.setdefault(row.get("contact_id"), row.get("body", ""))
    result.update({"today_done": schedule["done_today"],
                   "today_target": schedule["target"], "month_done": schedule["month_done"],
                   "carried_over": schedule["carried_over"],
                   "today_contacts": [{**by_id[cid], "last_note": last_notes.get(cid, "")}
                                      for cid in schedule["ids"]]})
    # Lazy, local-calendar rebalance is also run before every action. There is
    # no autonomous job or Google call to expose while the preview is OFF.
    writes = [UpdateOne({"user_id": uid, "id": cid},
                        {"$set": {"next_touch_date": day, "outreach_plan_id": plan["id"]}})
              for cid, day in schedule["dates"].items()]
    unscheduled = [cid for cid in plan["contact_ids"]
                   if cid not in schedule["dates"] and cid not in {r["contact_id"] for r in completed}]
    if unscheduled:
        writes.append(UpdateMany(
            {"user_id": uid, "id": {"$in": unscheduled}, "outreach_plan_id": plan["id"]},
            {"$set": {"next_touch_date": None}}))
    if writes:
        await db.contacts.bulk_write(writes, ordered=False)
    await db.outreach_plans.update_one({"_id": uid, "id": plan["id"]},
        {"$set": {"last_rebalanced_date": today}})
    return result


@router.get("/contacts")
async def contacts(request: Request):
    user = await _user(request, people=True)
    return {"contacts": await _contacts(user["user_id"])}


@router.get("/state")
async def state(request: Request, timezone: str | None = None):
    user = await _user(request, people=True)
    async with _lock(user["user_id"]):
        return await _state(user, timezone)


class PlanInput(BaseModel):
    contact_ids: list[str] = Field(min_length=1, max_length=2000)
    goal: int = Field(ge=1, le=100000)
    timezone: str = "UTC"
    excluded_dates: list[str] = Field(default_factory=list, max_length=31)
    order: Literal["list", "oldest"] = "list"


@router.post("/plans")
async def start_plan(payload: PlanInput, request: Request):
    user = await _user(request, people=True)
    uid = user["user_id"]
    today = _local_today(payload.timezone)
    days = working_dates(today, payload.excluded_dates)
    if not days:
        raise HTTPException(422, "Choose at least one remaining working day this month")
    own = {row["id"]: row for row in await _contacts(uid)}
    ids = list(dict.fromkeys(payload.contact_ids))
    if any(cid not in own for cid in ids):
        raise HTTPException(404, "A selected contact is unavailable")
    if payload.order == "oldest":
        touched = {}
        async for row in db.contact_activities.find({"user_id": uid}, {"_id": 0}):
            cid = row.get("contact_id")
            touched[cid] = max(touched.get(cid, ""), str(row.get("occurred_at") or row.get("created_at") or ""))
        positions = {cid: index for index, cid in enumerate(ids)}
        ids.sort(key=lambda cid: (touched.get(cid, ""), positions[cid]))
    goal = min(payload.goal, len(ids))
    plan = {"_id": uid, "id": uuid4().hex, "user_id": uid, "month": today.isoformat()[:7],
            "timezone": payload.timezone, "status": "active", "goal": goal,
            "original_goal": payload.goal, "contact_ids": ids[:goal],
            "base_quota": ceil(goal / len(days)), "working_dates": days,
            "assignments": distribute(ids[:goal], days), "deferred": {}, "order": payload.order,
            "created_at": datetime.now(timezone.utc).isoformat()}
    async with _lock(uid):
        current = await db.outreach_plans.find_one({"_id": uid})
        if current and current["month"] == plan["month"]:
            raise HTTPException(409, "You already have a plan for this month")
        if current:
            await db.outreach_plan_history.update_one({"_id": current["id"]},
                {"$setOnInsert": {k: v for k, v in current.items() if k != "_id"}}, upsert=True)
        await db.outreach_plans.replace_one({"_id": uid}, plan, upsert=True)
        return await _state(user)


class ActionInput(BaseModel):
    action: Literal["done", "note", "skip"]
    kind: Literal["call", "email", "text", "meeting", "note"] = "call"
    body: str = Field(default="", max_length=10000)
    next_touch_date: str | None = None
    request_id: str | None = Field(default=None, max_length=100)


@router.post("/contacts/{contact_id}/action")
async def action(contact_id: str, payload: ActionInput, request: Request):
    user = await _user(request, people=True)
    uid = user["user_id"]
    if payload.next_touch_date:
        try:
            date.fromisoformat(payload.next_touch_date)
        except ValueError:
            raise HTTPException(422, "Choose a valid next-touch date")
    async with _lock(uid):
        plan = await db.outreach_plans.find_one({"_id": uid})
        if not plan or contact_id not in plan["contact_ids"]:
            raise HTTPException(404, "Contact is not in your plan")
        today = _local_today(plan["timezone"]).isoformat()
        if today[:7] != plan["month"]:
            raise HTTPException(409, "This plan has ended")
        if not await db.contacts.find_one({"user_id": uid, "id": contact_id}):
            raise HTTPException(404, "Contact not found")
        if payload.action == "skip":
            tomorrow = next((d for d in plan["working_dates"] if d > today), None)
            if not tomorrow:
                raise HTTPException(409, "No working days remain in this plan")
            await db.outreach_plans.update_one({"_id": uid},
                {"$set": {"deferred": {**plan.get("deferred", {}), contact_id: tomorrow}}})
        else:
            now = datetime.now(timezone.utc).isoformat()
            is_done = payload.action == "done"
            activity_id = (f"outreach:{uid}:{plan['month']}:{contact_id}" if is_done else
                           f"outreach-note:{uid}:{contact_id}:{payload.request_id or uuid4().hex}")
            activity = {"id": activity_id, "user_id": uid, "contact_id": contact_id,
                        "kind": payload.kind, "body": payload.body.strip(),
                        "source": "outreach", "created_at": now, "occurred_at": now,
                        "outreach_month": plan["month"], "outreach_done": is_done, "local_date": today}
            await db.contact_activities.update_one({"_id": activity_id},
                {"$setOnInsert": activity}, upsert=True)
            if is_done or payload.next_touch_date:
                await db.contacts.update_one({"id": contact_id, "user_id": uid},
                    {"$set": {"next_touch_date": payload.next_touch_date, "updated_at": now},
                     "$unset": {"outreach_plan_id": ""}})
        return await _state(user)


@router.get("/notes")
async def notes(request: Request, q: str = "", person_id: str = "", commitment_id: str = "",
                from_date: str = "", to_date: str = "", offset: int = Query(0, ge=0),
                limit: int = Query(50, ge=1, le=100)):
    user = await _user(request)
    rows = await aggregate_notes(db, user)
    counts = {"contacts": {}, "commitments": {}}
    for row in rows:
        for field, bucket in (("person_id", "contacts"), ("commitment_id", "commitments")):
            if row.get(field):
                key = row[field]
                counts[bucket][key] = counts[bucket].get(key, 0) + 1
    filtered = [row for row in rows if (not q or q.casefold() in (row["text"] + " " + row["title"]).casefold())
                and (not person_id or row.get("person_id") == person_id)
                and (not commitment_id or row.get("commitment_id") == commitment_id)
                and (not from_date or row["created_at"][:10] >= from_date)
                and (not to_date or row["created_at"][:10] <= to_date)]
    return {"notes": filtered[offset:offset + limit], "total": len(filtered), "counts": counts}


class NoteInput(BaseModel):
    text: str = Field(min_length=1, max_length=10000)
    person_id: str | None = None
    commitment_id: str | None = None
    room_id: str | None = None


@router.post("/notes")
async def add_note(payload: NoteInput, request: Request):
    user = await _user(request)
    uid = user["user_id"]
    if not payload.text.strip():
        raise HTTPException(422, "Write a note first")
    for field, collection in (("person_id", "contacts"), ("commitment_id", "commitments")):
        key = getattr(payload, field)
        if key and (collection == "contacts" and not user.get("enable_people")
                    or not await db[collection].find_one({"id": key, "user_id": uid})):
            raise HTTPException(404, "Item not found")
    if payload.room_id and not await db.scheduled_rooms.find_one(
            {"id": payload.room_id, "owner_user_id": uid}):
        raise HTTPException(404, "Room not found")
    doc = payload.model_dump()
    doc["contact_id"] = doc.pop("person_id")
    doc.update({"id": uuid4().hex, "user_id": uid,
                "text": payload.text.strip(), "created_at": datetime.now(timezone.utc).isoformat()})
    await db.private_notes.insert_one(doc)
    return {"status": "saved"}


@router.get("/note-items/{source}/{source_id}")
async def note_item(source: str, source_id: str, request: Request):
    user = await _user(request)
    sources = {"sprint": ("sprint_reflections", "reflection_id"),
               "sprint_log": ("sprint_logs", "id"), "room_note": ("room_session_notes", "id"),
               "private": ("private_notes", "id"), "commitment": ("commitments", "id"),
               "contact": ("contacts", "id"), "activity": ("contact_activities", "id")}
    if source not in sources or (source in ("contact", "activity") and not user.get("enable_people")):
        raise HTTPException(404, "Item not found")
    collection, key = sources[source]
    row = await db[collection].find_one({"user_id": user["user_id"], key: source_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Item not found")
    rows = [n for n in await aggregate_notes(db, user)
            if n["source"] == source and n["source_id"] == source_id]
    person_id = row.get("contact_id")
    if source in ("activity", "private") and person_id and user.get("enable_people"):
        contact = await db.contacts.find_one({"user_id": user["user_id"], "id": person_id}, {"_id": 0})
        if contact:
            rows = [n for n in await aggregate_notes(db, user) if n.get("person_id") == person_id]
            return {"item": {"id": person_id, "title": contact.get("name") or "Contact",
                             "text": contact.get("company") or contact.get("notes") or "", "notes": rows}}
    return {"item": {"id": source_id,
                     "title": row.get("title") or row.get("name") or row.get("task_title") or "Note",
                     "text": row.get("description") or row.get("text") or row.get("body") or "",
                     "notes": rows}}

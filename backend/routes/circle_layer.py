"""Small authenticated Circle API. Internal organization names never grant access."""
import os
from typing import Literal
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel, Field
from db import db
from routes.teams import _get_user
from routes.group_spaces import _is_platform
from services import circle_layer as service
import re

router = APIRouter(prefix="/api/circle-layer", tags=["circles"])


class Match(BaseModel):
    kind: Literal["circle", "partner"] = "circle"
    organization_id: str | None = Field(default=None, max_length=160)


class Invite(BaseModel):
    code: str = Field(min_length=5, max_length=200)


class Preferences(BaseModel):
    # Both optional so either toggle can be sent alone; existing clients keep
    # sending only recap_enabled. share_intentions is the D3 opt-in.
    recap_enabled: bool | None = None
    share_intentions: bool | None = None


class Cheer(BaseModel):
    session_id: str = Field(min_length=1, max_length=200)
    organization_id: str | None = Field(default=None, max_length=160)


class Read(BaseModel):
    ids: list[str] = Field(max_length=100)


class CardPreferences(BaseModel):
    states: dict[str, bool] = Field(max_length=100)


@router.get("/card-preferences")
async def card_preferences(request: Request):
    user = await _get_user(request)
    rows = await db.user_preferences.find(
        {"user_id": user["user_id"], "kind": "card_layout"},
        {"_id": 0, "key": 1, "collapsed": 1}).to_list(1000)
    return {"states": {row["key"]: row["collapsed"] for row in rows}}


@router.patch("/card-preferences")
async def save_card_preferences(body: CardPreferences, request: Request):
    user = await _get_user(request)
    if any(not re.fullmatch(r"(circle|group|card):[A-Za-z0-9_:\-]{1,180}", key)
           for key in body.states):
        raise HTTPException(422, "Invalid card identifier.")
    # Separate rows avoid lost updates when different devices change different cards.
    for key, collapsed in body.states.items():
        await db.user_preferences.update_one(
            {"_id": f"card_layout:{user['user_id']}:{key}"},
            {"$set": {"user_id": user["user_id"], "kind": "card_layout",
                      "key": key, "collapsed": collapsed}}, upsert=True)
    return {"states": body.states}


@router.get("/boards")
async def boards(request: Request, organization_id: str | None = None):
    user = await _get_user(request)
    # Keep the existing provisioning and organization authorization boundary.
    await service.current(user, organization_id=organization_id)
    return {"circles": await service.member_circles(user, organization_id)}


@router.get("/me")
async def me(request: Request, organization_id: str | None = None, circle_id: str | None = None):
    return await service.board(await _get_user(request), organization_id=organization_id, circle_id=circle_id)


@router.post("/match")
async def match(body: Match, request: Request):
    user = await _get_user(request)
    await service.match(user, body.kind, body.organization_id)
    return await service.board(user, organization_id=body.organization_id)


@router.post("/invite")
async def invite(request: Request):
    user = await _get_user(request)
    circle = await service.current(user)
    if not circle:
        raise HTTPException(409, "Join a Circle first.")
    return {"code": circle["invite_code"],
            "url": os.environ.get("PUBLIC_BACKEND_URL", "https://upsprint.io").rstrip("/") +
                   "/circles?invite=" + circle["invite_code"]}


@router.post("/join")
async def join(body: Invite, request: Request):
    user = await _get_user(request)
    async with service.mutation_lock():
        circle = await db.circles.find_one({
            "invite_code": body.code, "status": {"$nin": ["merged", "replaced"]}})
        if not circle:
            raise HTTPException(404, "This Circle invitation is no longer available.")
        oid = circle.get("organization_id")
        if oid and user["user_id"] not in await service.organization_ids(oid):
            raise HTTPException(403, "This Circle is for its organization's members.")
        if await db.circle_memberships.count_documents({
            "circle_id": circle["circle_id"], "status": "active"}) >= (2 if circle.get("kind") == "partner" else 8):
            raise HTTPException(409, "This Circle is full.")
        previous = await service.current(user, provision=False)
        if previous and previous["circle_id"] != circle["circle_id"]:
            if previous.get("organization_id") and previous.get("organization_id") != oid:
                raise HTTPException(409, "Choose a Circle within your organization.")
            await db.circle_memberships.update_one({
                "circle_id": previous["circle_id"], "user_id": user["user_id"]},
                {"$set": {"status": "moved"}})
        await service.enroll(circle["circle_id"], user["user_id"], restore=True)
    return await service.board(user)


@router.post("/preferences")
async def preferences(body: Preferences, request: Request):
    user = await _get_user(request)
    patch, result = {}, {}
    if body.recap_enabled is not None:
        patch["preferences.circle_recap_enabled"] = body.recap_enabled
        result["recap_enabled"] = body.recap_enabled
    if body.share_intentions is not None:
        patch[f"preferences.{service.INTENTION_SHARE_PREF}"] = body.share_intentions
        result["share_intentions"] = body.share_intentions
    if not patch:
        raise HTTPException(422, "Choose a Circle preference to update.")
    await db.users.update_one({"user_id": user["user_id"]}, {"$set": patch})
    return result


@router.post("/cheer")
async def cheer(body: Cheer, request: Request):
    return await service.cheer(await _get_user(request), body.session_id, body.organization_id)


@router.post("/notifications/read")
async def read(body: Read, request: Request):
    user = await _get_user(request)
    await db.circle_notifications.update_many(
        {"recipient_id": user["user_id"], "id": {"$in": body.ids}},
        {"$set": {"read": True}})
    return {"ok": True}


@router.get("/admin/metrics")
async def metrics(request: Request):
    if not await _is_platform(request):
        raise HTTPException(403, "Administrator access required.")
    from services.circle_metrics import metrics as calculate
    return await calculate()

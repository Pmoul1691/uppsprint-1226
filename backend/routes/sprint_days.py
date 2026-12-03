"""Authenticated daily plans, community schedules, and one-line Sprint rituals."""
import re
from datetime import datetime
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from db import db
from routes.teams import _get_user
from routes.group_spaces import _is_platform
from services import sprint_days as service

router = APIRouter(prefix="/api/sprint-days", tags=["sprint-days"])


class Attach(BaseModel):
    room_id: str = Field(min_length=1, max_length=200)
    intention: str = Field(min_length=1, max_length=500)
    commitment_id: Optional[str] = None
    source_session_id: Optional[str] = Field(default=None, max_length=200)

    @field_validator("intention")
    @classmethod
    def named(cls, value):
        if not value.strip():
            raise ValueError("Name what you will finish.")
        return value.strip()


class SoloState(BaseModel):
    phase: Literal["focus", "recovery", "ended"]
    paused: bool = False
    remaining_seconds: int = Field(ge=0, le=4500)


class RoomClock(BaseModel):
    room_id: str = Field(min_length=1, max_length=200)


@router.post("/room-clock")
async def room_clock(body: RoomClock, request: Request):
    from services.room_rituals import actor
    from services.personal_room_clock import start_or_restore
    return {"clock": await start_or_restore(await actor(request), body.room_id)}


@router.get("/active")
async def active(request: Request, room_id: Optional[str] = None):
    from services.room_rituals import actor, active as restore
    session = await restore(await actor(request), room_id)
    return {"session": service.public_session(session) if session else None}


@router.post("/attach")
async def attach(body: Attach, request: Request):
    from services.room_rituals import actor, attach as connect
    session = await connect(await actor(request), body.room_id, body.intention,
                            body.commitment_id, body.source_session_id)
    return {"session": service.public_session(session)}


class Plan(BaseModel):
    count: int = Field(ge=1, le=6, strict=True)


class PreviewSetting(BaseModel):
    enabled: bool


@router.put("/preview-settings")
async def preview_settings(body: PreviewSetting, request: Request):
    from services import preview_sprints
    if not preview_sprints.available():
        raise HTTPException(404, "Not found")
    if not await _is_platform(request):
        raise HTTPException(403, "Admin access required")
    await db.preview_settings.update_one({"_id": "short-sprints"},
        {"$set": {"enabled": body.enabled}}, upsert=True)
    return await preview_sprints.settings()


class Start(Plan):
    intention: str = Field(min_length=1, max_length=500)
    commitment_id: Optional[str] = Field(default=None, max_length=150)
    mode: Literal["community", "solo"] = "community"
    scope: str = Field(default="public", max_length=150)
    operation_id: str = Field(min_length=16, max_length=100)
    # Solo Sprint length chosen on Today. Community Sprints follow the Room.
    focus_minutes: Optional[Literal[30, 45, 60, 75]] = None

    @field_validator("intention")
    @classmethod
    def not_blank(cls, value):
        if not value.strip():
            raise ValueError("Name what you will finish")
        return value.strip()


class Result(BaseModel):
    result: Literal["done", "not_done"]


class Schedule(BaseModel):
    scope: str = Field(default="public", max_length=150)
    times: list[str] = Field(min_length=1, max_length=6)
    host_user_id: Optional[str] = None

    @field_validator("times")
    @classmethod
    def clocks(cls, times):
        if any(not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", t) for t in times):
            raise ValueError("Use 24-hour times such as 08:00")
        minutes = sorted(int(t[:2]) * 60 + int(t[3:]) for t in times)
        if len(set(times)) != len(times) or any(b - a < 90 for a, b in zip(minutes, minutes[1:])):
            raise ValueError("Sprints must be at least 90 minutes apart")
        return sorted(times)


@router.get("/today")
async def today(request: Request, scope: str = "public"):
    user = await _get_user(request)
    platform = await _is_platform(request)
    await service.scope_access(user, scope, platform=platform)
    from services.fulton_grace_rooms import restricted
    return await service.daily_state(user, scope, platform, include_room=not await restricted(db, user, request))


@router.put("/plan")
async def plan(body: Plan, request: Request):
    user = await _get_user(request)
    date = service.user_day(user)
    count = await db.sprint_day_sessions.count_documents({"user_id": user["user_id"], "date": date})
    if body.count < count:
        raise HTTPException(409, "Your plan cannot be shorter than the Sprints you have started")
    await db.daily_sprint_choices.update_one({"_id": f"{user['user_id']}:{date}"},
        {"$set": {"user_id": user["user_id"], "date": date, "count": body.count,
                  "updated_at": service.utcnow()}}, upsert=True)
    from services.fulton_grace_rooms import restricted
    return await service.daily_state(user, "public", await _is_platform(request),
                                     include_room=not await restricted(db, user, request))


@router.get("/schedule")
async def get_schedule(request: Request, scope: str = "public"):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        return {"slots": [], "is_admin": False}
    platform = await _is_platform(request)
    await service.scope_access(user, scope, platform=platform)
    config = await service.schedule(scope)
    try:
        await service.scope_access(user, scope, manage=True, platform=platform)
        manage = True
    except HTTPException:
        manage = False
    return {k: v for k, v in config.items() if k != "_id"} | {"is_admin": manage}


@router.put("/schedule")
async def put_schedule(body: Schedule, request: Request):
    user = await _get_user(request)
    platform = await _is_platform(request)
    await service.scope_access(user, body.scope, manage=True, platform=platform)
    host = None
    if body.host_user_id:
        host = await db.users.find_one({"user_id": body.host_user_id}, {"name": 1})
        if not host:
            raise HTTPException(404, "Host account not found")
        await service.scope_access({"user_id": body.host_user_id}, body.scope)
    config = await service.schedule(body.scope)
    config.update({"scope": body.scope, "times": body.times, "timezone": "America/Chicago"})
    if host:
        config.update({"host_user_id": body.host_user_id, "host_name": host.get("name") or "Host"})
    config.pop("_id", None)
    await db.community_sprint_schedules.update_one({"_id": body.scope}, {"$set": config}, upsert=True)
    # Old schedule links cannot remain an alternate way to create occurrences.
    room_ids = ["community_" + service.key(body.scope, clock) for clock in body.times]
    await db.scheduled_rooms.update_many({
        "community_scope": body.scope, "community_schedule": True, "id": {"$nin": room_ids},
    }, {"$set": {"status": "archived"}})
    return config | {"is_admin": True}


@router.post("/start")
async def start(body: Start, request: Request):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if body.mode == "community" and await restricted(db, user, request):
        raise HTTPException(403, "Join Fulton Grace Focus from Today.")
    await service.scope_access(user, body.scope, platform=await _is_platform(request))
    from services import room_pass
    pass_claim = None
    if body.mode == "community":
        # Pro, or the Free plan's one Room Sprint per week. Keyed on the
        # operation so a retried start is not charged twice.
        pass_claim = await room_pass.ensure_room_access(
            user, db, room_key=f"sprint:{body.operation_id}")
    try:
        # A new start closes earlier Sprints that nothing is still running, so
        # a lost timer or a skipped Done/Not done card never blocks Start.
        # An unanswered "How did that go?" is saved as skipped, never guessed.
        for stale in await service.unresolved_to_close(user, body.operation_id):
            await _apply_result(user, stale, "skipped", auto=True)
        session = await service.start_session(user, body)
    except Exception:
        await room_pass.release(pass_claim, db)
        raise
    await room_pass.attach_session(pass_claim, session.get("id"), db)
    from services.circle_layer import post_start
    await post_start(session)
    return {"session": session, "room": session.get("room")}


async def own_session(session_id, request):
    from services.room_rituals import actor
    user = await actor(request)
    session = await db.sprint_day_sessions.find_one({"id": session_id, "user_id": user["user_id"]})
    if not session:
        raise HTTPException(404, "Sprint not found")
    await service.scope_access(user, session["scope"], platform=await _is_platform(request))
    if user.get("is_guest") and session.get("room_id") != user.get("ritual_room_id"):
        raise HTTPException(403, "This Room session is not yours.")
    return user, session


@router.post("/{session_id}/solo-state")
async def solo_state(session_id: str, body: SoloState, request: Request):
    from datetime import timedelta
    _, session = await own_session(session_id, request)
    # A solo Sprint moved into a Room keeps its own timer, so it reports here too.
    if (session.get("mode") != "solo" and not session.get("solo_timer_owned")) or session.get("result"):
        raise HTTPException(409, "This solo Sprint is no longer running.")
    if session.get("focus_completed_at") and body.phase == "focus":
        return {"session": service.public_session(session)}
    values = {"solo_phase": body.phase, "solo_paused": body.paused,
              "solo_remaining_seconds": body.remaining_seconds,
              "solo_clock_updated_at": service.utcnow().isoformat()}
    if body.phase == "focus":
        values["focus_ends_at"] = (service.utcnow() + timedelta(seconds=body.remaining_seconds)).isoformat()
    elif not session.get("focus_completed_at"):
        values["focus_completed_at"] = service.utcnow().isoformat()
    await db.sprint_day_sessions.update_one({"_id": session["_id"], "result": None}, {"$set": values})
    return {"session": service.public_session(
        await db.sprint_day_sessions.find_one({"_id": session["_id"]}))}


@router.post("/{session_id}/result")
async def result(session_id: str, body: Result, request: Request):
    user, session = await own_session(session_id, request)
    if session.get("mode") == "solo" and not session.get("focus_completed_at"):
        raise HTTPException(409, "Finish your solo timer's focus block before recording your result.")
    timer_finished = session.get("solo_timer_owned") and session.get("focus_completed_at")
    if (session.get("mode") != "solo" and not timer_finished
            and service.utcnow() < datetime.fromisoformat(session["focus_ends_at"])):
        raise HTTPException(409, "Finish the focus block before recording your result")
    if session.get("result") and session["result"] != body.result:
        raise HTTPException(409, "This Sprint already has a recorded result")
    return {"session": service.public_session(await _apply_result(user, session, body.result))}


async def _apply_result(user, session, result, auto=False):
    """Record one Sprint result and its side effects. Shared by the closing
    card and by a new start closing an earlier, no-longer-running Sprint."""
    stamp = {"result": result, "status": "finished", "recorded_at": service.utcnow().isoformat()}
    if auto:
        stamp["auto_resolved"] = True
    # Compare-and-set means simultaneous conflicting results cannot overwrite.
    await db.sprint_day_sessions.update_one(
        {"_id": session["_id"], "result": None},
        {"$set": stamp})
    session = await db.sprint_day_sessions.find_one({"_id": session["_id"]})
    if session["result"] != result:
        if auto:
            return session
        raise HTTPException(409, "This Sprint already has a recorded result")
    # Not done never completes (or un-completes) an action.
    if result == "done" and session.get("commitment_id") and not auto:
        await db.commitments.update_one({"id": session["commitment_id"], "user_id": user["user_id"]},
            {"$set": {"completed": True, "completed_at": service.utcnow().isoformat()}})
        from services.google_tasks_sync import schedule_push_change
        schedule_push_change(user["user_id"], session["commitment_id"], "update", user=user)
    if (session.get("mode") in ("community", "room") and session.get("joined_at")
            and not session.get("is_guest") and not session.get("solo_timer_owned")):
        # Community Rooms do not run the solo timer's completion handler. Write
        # exactly one existing-format log so Progress/activation include them.
        # Waiting for a room without ever joining must never count as focus.
        focus_end = datetime.fromisoformat(session["focus_ends_at"])
        joined_at = datetime.fromisoformat(session["joined_at"])
        minutes = max(0, min(75, int((focus_end - joined_at).total_seconds() / 60)))
        await db.sprint_logs.update_one({"_id": "community_" + session["id"]},
            {"$setOnInsert": {"log_id": "community_" + session["id"],
                "user_id": user["user_id"], "sprint_number": session["ordinal"],
                "date": session["date"], "started_at": session["joined_at"],
                "completed": True, "completed_at": service.utcnow().isoformat(),
                "duration_minutes": minutes, "completion_event_id": session["id"],
                "sprint_day_session_id": session["id"], "result": session["result"]}},
            upsert=True)
    # One shared result ledger for future Circles. Existing timer logs remain
    # responsible for focus-duration metrics, avoiding duplicate time counting.
    if session["result"] == "done" and not user.get("is_guest"):
        # Best-effort Circle "Done" post: a Circle failure never fails the result.
        try:
            from services.circle_layer import post_done
            await post_done(session)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("Circle done post failed for %s", session["id"])
    return session


@router.get("/{session_id}/room")
async def room_ritual(session_id: str, request: Request):
    user, session = await own_session(session_id, request)
    if session.get("room_id"):
        from services.room_rituals import room_access
        await room_access(user, session["room_id"])
    query = ({"room_id": session["room_id"], "occurrence_start": session["occurrence_start"]}
             if session.get("room_id") else {"_id": session["_id"]})
    rows = await db.sprint_day_sessions.find(query, {
        "_id": 0, "id": 1, "user_id": 1, "name": 1, "intention": 1, "result": 1, "status": 1,
    }).to_list(500)
    return {"participants": [{k: v for k, v in r.items() if k != "id"} | {"session_id": r["id"]} for r in rows],
            "focus_ends_at": session["focus_ends_at"], "ends_at": session["ends_at"]}

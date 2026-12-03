"""
Sprint Rooms, virtual coworking surface backed by LiveKit Cloud.

Phase 1 MVP scope:
- ALL Team / Brokerage subscribers can join Sprint Rooms (gated by team membership)
- Mic LOCKED OFF during the focus phase (server-side mute via LiveKit RoomService)
- Mic UNLOCKED during the 15-minute recovery break
- Room auto-named `sprint-<team_id>-<sprint_slot>-<YYYY-MM-DD>`
- Rooms are not recorded by default. Enabled hosts can start an announced recap recording.
- Matching: a "Join Sprint Room" pill surfaces on Focus when at least one
  teammate has the same sprint_slot scheduled today and the slot is within
  the next 15 minutes (or already in progress).

The backend never sits in the media path. It only:
  1) mints short-lived JWT access tokens
  2) provisions/destroys LiveKit rooms via the server API
  3) enforces server-side mute on phase changes
  4) listens to LiveKit webhooks for room/participant lifecycle
"""

from __future__ import annotations

import os
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

# LiveKit is loaded lazily on the first request so the ~1 s of SDK + protobuf
# initialization is NOT paid during cold-start import. All endpoints call
# _ensure_livekit() (via _check_livekit_configured) before touching any
# livekit symbol; they raise 503 if the SDK is unavailable instead of crashing.
_LIVEKIT_AVAILABLE: Optional[bool] = None  # None = not yet tried
AccessToken = VideoGrants = LiveKitAPI = None
CreateRoomRequest = DeleteRoomRequest = MuteRoomTrackRequest = None
UpdateParticipantRequest = ListParticipantsRequest = ParticipantPermission = None


def _ensure_livekit() -> None:  # noqa: C901
    """Import the LiveKit SDK the first time it is needed (idempotent)."""
    global _LIVEKIT_AVAILABLE
    global AccessToken, VideoGrants, LiveKitAPI
    global CreateRoomRequest, DeleteRoomRequest, MuteRoomTrackRequest
    global UpdateParticipantRequest, ListParticipantsRequest, ParticipantPermission
    if _LIVEKIT_AVAILABLE is not None:
        return  # already tried
    try:
        from livekit.api import (
            AccessToken as _AT,
            VideoGrants as _VG,
            LiveKitAPI as _LK,
            CreateRoomRequest as _CR,
            DeleteRoomRequest as _DR,
            MuteRoomTrackRequest as _MR,
            UpdateParticipantRequest as _UR,
            ListParticipantsRequest as _LP,
            ParticipantPermission as _PP,
        )
        AccessToken = _AT
        VideoGrants = _VG
        LiveKitAPI = _LK
        CreateRoomRequest = _CR
        DeleteRoomRequest = _DR
        MuteRoomTrackRequest = _MR
        UpdateParticipantRequest = _UR
        ListParticipantsRequest = _LP
        ParticipantPermission = _PP
        _LIVEKIT_AVAILABLE = True
    except Exception as _e:  # pragma: no cover
        _LIVEKIT_AVAILABLE = False
        logging.getLogger(__name__).warning(
            "LiveKit SDK not available; Sprint Room endpoints will return 503. Error: %s",
            _e,
        )

logger = logging.getLogger(__name__)

router = APIRouter(tags=["sprint-rooms"])

# ---- env --------------------------------------------------------------------
JWT_SECRET = os.environ["JWT_SECRET"]
LIVEKIT_URL = os.environ.get("LIVEKIT_URL")  # wss://...
LIVEKIT_API_KEY = os.environ.get("LIVEKIT_API_KEY")
LIVEKIT_API_SECRET = os.environ.get("LIVEKIT_API_SECRET")

# Mongo
from db import db

# Sprint windows by slot (mirrors FocusPage.jsx SPRINT_SCHEDULE_ALPHA).
# The 6-slot schedule will be supported by simply expanding this dict.
from sprint_windows import SPRINT_WINDOWS
# Trailing seconds in the "match" window, 15 minutes before start.
MATCH_LEAD_MIN = 15
# Recovery break after sprint ends, during which mic is unlocked.
BREAK_MIN = 15


# ---- helpers ----------------------------------------------------------------
async def _get_user(request: Request) -> Dict[str, Any]:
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


# --- Free Sprint Rooms promo --------------------------------------------------
# Promotional window during which Sprint Rooms are free for everyone, no Team
# plan required. Once this date passes, the original Team paywall below resumes
# automatically with no further code changes. Set 2026-06-11 → 60 days.
PROMO_FREE_SPRINT_UNTIL = datetime(2026, 8, 11, tzinfo=timezone.utc)
_PUBLIC_PROMO_TEAM_ID = "public"


def _promo_free_active() -> bool:
    """True while the free Sprint Rooms promo is running."""
    return datetime.now(timezone.utc) < PROMO_FREE_SPRINT_UNTIL


def _public_promo_team() -> Dict[str, Any]:
    """Synthetic team for promo users who have no active team. The fixed
    `public` team_id means everyone joining the same slot on the same day lands
    in one shared sprint room, so they actually cowork together rather than
    sitting alone."""
    return {"team_id": _PUBLIC_PROMO_TEAM_ID, "status": "active", "member_user_ids": []}


async def _require_team(user: Dict[str, Any]) -> Dict[str, Any]:
    """Only users on an active team can use Sprint Rooms, except during the
    free promo window (PROMO_FREE_SPRINT_UNTIL), when any signed-in user may
    join via a shared public room."""
    team_id = user.get("team_id")
    if team_id:
        team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
        if team and team.get("status") in ("active", "trialing"):
            return team
        # Team exists but isn't active, fall through to promo / paywall.
        if _promo_free_active():
            return _public_promo_team()
        raise HTTPException(status_code=403, detail="Your team subscription is not active.")
    if _promo_free_active():
        return _public_promo_team()
    raise HTTPException(
        status_code=403,
        detail="Sprint Rooms are a Team feature. Upgrade your plan to invite teammates and focus together.",
    )


def _user_today(user: Dict[str, Any]) -> str:
    tz = user.get("timezone") or "UTC"
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz)).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _room_name(team_id: str, sprint_slot: int, date_str: str) -> str:
    return f"sprint-{team_id}-{sprint_slot}-{date_str}"


def _check_livekit_configured() -> None:
    _ensure_livekit()
    if not _LIVEKIT_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="Sprint Rooms are temporarily unavailable on this server. Please contact support.",
        )
    if not (LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET):
        raise HTTPException(status_code=500, detail="LiveKit is not configured on the server.")


def _sprint_phase_for_window(slot: int, now_local: datetime) -> str:
    """Return 'pre' | 'focus' | 'break' | 'closed' for a slot at the given local clock."""
    if slot not in SPRINT_WINDOWS:
        return "closed"
    start_s, end_s = SPRINT_WINDOWS[slot]
    sh, sm = (int(x) for x in start_s.split(":"))
    eh, em = (int(x) for x in end_s.split(":"))
    start_dt = now_local.replace(hour=sh, minute=sm, second=0, microsecond=0)
    end_dt = now_local.replace(hour=eh, minute=em, second=0, microsecond=0)
    break_end = end_dt + timedelta(minutes=BREAK_MIN)
    if now_local < start_dt - timedelta(minutes=MATCH_LEAD_MIN):
        return "closed"
    if now_local < start_dt:
        return "pre"
    if now_local < end_dt:
        return "focus"
    if now_local < break_end:
        return "break"
    return "closed"


# ---- request / response shapes ---------------------------------------------
class TodayRoomsResponse(BaseModel):
    rooms: List[Dict[str, Any]]


class JoinRequest(BaseModel):
    sprint_slot: int = Field(..., ge=1, le=6)
    commitments: List[str] = Field(default_factory=list)


class JoinResponse(BaseModel):
    server_url: str
    token: str
    room_name: str
    sprint_slot: int
    phase: str  # 'pre' | 'focus' | 'break'
    focus_ends_at: Optional[str] = None
    break_ends_at: Optional[str] = None


# ---- endpoints --------------------------------------------------------------
@router.get("/api/sprint-rooms/today", response_model=TodayRoomsResponse)
async def sprint_rooms_today(request: Request):
    """Return each sprint slot today where the user has 1+ teammate also
    scheduled, plus the current phase + count of teammates who said they would
    be in this slot. Used by the Focus page to render a "Join Sprint Room" pill.
    """
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        return {"rooms": []}
    team = await _require_team(user)
    today_str = _user_today(user)
    tz_str = user.get("timezone") or "UTC"
    try:
        now_local = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str))
    except Exception:
        now_local = datetime.now(timezone.utc)

    member_ids = [uid for uid in team.get("member_user_ids", []) if uid != user["user_id"]]
    if not member_ids:
        return {"rooms": []}

    # Pull today's commitments for the team's members, grouped by sprint_slot.
    today_start = f"{today_str}T00:00:00+00:00"
    today_end = f"{today_str}T23:59:59+00:00"
    pipeline = [
        {"$match": {
            "user_id": {"$in": member_ids},
            "$or": [
                {"due": "Today"},
                {"scheduled_date": today_str},
                {"created_at": {"$gte": today_start, "$lte": today_end}},
            ],
            "sprint_slot": {"$ne": None},
            "completed": {"$ne": True},
        }},
        {"$group": {"_id": {"slot": "$sprint_slot", "user": "$user_id"}}},
        {"$group": {"_id": "$_id.slot", "teammates": {"$sum": 1}}},
    ]
    rows = await db.commitments.aggregate(pipeline).to_list(length=None)
    by_slot = {r["_id"]: r["teammates"] for r in rows}

    out = []
    for slot in sorted(SPRINT_WINDOWS.keys()):
        teammates_count = by_slot.get(slot, 0)
        if teammates_count < 1:
            continue
        phase = _sprint_phase_for_window(slot, now_local)
        if phase == "closed":
            continue
        out.append({
            "sprint_slot": slot,
            "teammates_count": teammates_count,
            "phase": phase,
            "start": SPRINT_WINDOWS[slot][0],
            "end": SPRINT_WINDOWS[slot][1],
        })
    return {"rooms": out}


@router.post("/api/sprint-rooms/join", response_model=JoinResponse)
async def sprint_rooms_join(request: Request, payload: JoinRequest):
    """Mint a short-lived LiveKit access token for the user to join the
    sprint room corresponding to (team, sprint_slot, today). Also lazily
    provisions the room in LiveKit so we control max_participants + empty
    timeout, and records a `sprint_rooms` doc the first time."""
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if await restricted(db, user, request):
        raise HTTPException(404, "Room not found")
    _check_livekit_configured()
    from services.freemium import ensure_pro_access
    await ensure_pro_access(user, db)
    team = await _require_team(user)
    today_str = _user_today(user)
    tz_str = user.get("timezone") or "UTC"
    try:
        now_local = datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str))
    except Exception:
        now_local = datetime.now(timezone.utc)

    slot = payload.sprint_slot
    if slot not in SPRINT_WINDOWS:
        raise HTTPException(status_code=400, detail="Unknown sprint slot")

    phase = _sprint_phase_for_window(slot, now_local)
    if phase == "closed":
        raise HTTPException(status_code=409, detail="This sprint room is closed right now.")

    room_name = _room_name(team["team_id"], slot, today_str)

    # Lazy-provision the LiveKit room (idempotent, LiveKit returns existing).
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            await lk.room.create_room(CreateRoomRequest(
                name=room_name,
                # 1.5h sprint + 15min break + 10min slack
                empty_timeout=10 * 60,
                max_participants=20,
            ))
        finally:
            await lk.aclose()
    except Exception as e:
        # CreateRoom is idempotent-ish; existing-room errors are fine.
        logger.info(f"LiveKit create_room note for {room_name}: {e}")

    # Compute focus + break end timestamps (ISO, in user's local zone).
    sh, sm = (int(x) for x in SPRINT_WINDOWS[slot][0].split(":"))
    eh, em = (int(x) for x in SPRINT_WINDOWS[slot][1].split(":"))
    end_dt = now_local.replace(hour=eh, minute=em, second=0, microsecond=0)
    break_end = end_dt + timedelta(minutes=BREAK_MIN)

    # Build VideoGrants. During the FOCUS phase, the user cannot publish audio.
    # During PRE or BREAK they can publish audio + video freely.
    can_publish = True  # always allow video
    can_publish_data = True
    # We enforce mic state via server-side mute & participant permissions
    # (canPublishSources/canPublishMic). For Phase 1 simplicity we let the
    # client publish; the server will mute the audio track on join during
    # focus phase.

    grants = VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=can_publish,
        can_subscribe=True,
        can_publish_data=can_publish_data,
        can_update_own_metadata=True,
    )

    identity = user["user_id"]
    display_name = user.get("name") or (user.get("email") or "").split("@")[0]
    import json as _json
    # Up-to-3 commitments the user will execute on, surfaced to the whole room.
    commitments = [c.strip()[:140] for c in (payload.commitments or []) if isinstance(c, str) and c.strip()][:3]
    metadata = _json.dumps({
        "name": display_name,
        "picture": user.get("picture"),
        "commitments": commitments,
        "occupation": user.get("occupation"),
    })

    at = AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
    at = at.with_identity(identity).with_name(display_name).with_grants(grants)
    at = at.with_ttl(timedelta(minutes=15))
    if metadata:
        at = at.with_metadata(metadata)
    token = at.to_jwt()

    # Record the membership intent for analytics + reconciliation.
    await db.sprint_rooms.update_one(
        {"team_id": team["team_id"], "sprint_slot": slot, "date": today_str},
        {
            "$setOnInsert": {
                "team_id": team["team_id"],
                "sprint_slot": slot,
                "date": today_str,
                "livekit_room_name": room_name,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
            "$addToSet": {"joined_user_ids": user["user_id"]},
            "$set": {"phase": phase},
        },
        upsert=True,
    )

    return JoinResponse(
        server_url=LIVEKIT_URL,
        token=token,
        room_name=room_name,
        sprint_slot=slot,
        phase=phase,
        focus_ends_at=end_dt.isoformat(),
        break_ends_at=break_end.isoformat(),
    )


@router.post("/api/sprint-rooms/{room_name}/phase/{new_phase}")
async def update_phase(room_name: str, new_phase: str, request: Request):
    """Force a Sprint Room into a given phase. Admin-only escape hatch for
    Phase 1, the scheduler/client clock normally drives phase transitions.

    new_phase: 'focus' (mic locked) | 'break' (mic unlocked) | 'closed' (delete)
    """
    user = await _get_user(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin only")
    if new_phase not in ("focus", "break", "closed"):
        raise HTTPException(status_code=400, detail="Invalid phase")
    _check_livekit_configured()

    lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
    try:
        if new_phase == "closed":
            try:
                await lk.room.delete_room(DeleteRoomRequest(room=room_name))
            except Exception as e:
                logger.info(f"delete_room {room_name}: {e}")
        else:
            # Iterate participants and update permissions.
            participants = await lk.room.list_participants(ListParticipantsRequest(room=room_name))
            for p in participants.participants:
                # New policy: the microphone is ALWAYS publishable. Focus no
                # longer enforces silence at the server. Users start muted by
                # default (client-side) but can self-unmute at any time.
                can_pub_mic = True
                perm = ParticipantPermission(
                    can_subscribe=True,
                    can_publish=True,
                    can_publish_data=True,
                    # source-scoped publishing, block mic during focus
                    can_publish_sources=[
                        # SOURCE_CAMERA is always allowed; SOURCE_MICROPHONE only on break
                        # Using the proto int values to avoid importing source enum.
                        1,  # CAMERA
                        *([2] if can_pub_mic else []),  # MICROPHONE
                        3,  # SCREEN_SHARE (will be blocked at UI layer anyway)
                    ],
                )
                await lk.room.update_participant(UpdateParticipantRequest(
                    room=room_name,
                    identity=p.identity,
                    permission=perm,
                ))
                # Also force-mute any currently-published mic track during focus.
                if not can_pub_mic:
                    for tr in p.tracks:
                        if tr.source == 2:  # SOURCE_MICROPHONE
                            try:
                                await lk.room.mute_published_track(MuteRoomTrackRequest(
                                    room=room_name,
                                    identity=p.identity,
                                    track_sid=tr.sid,
                                    muted=True,
                                ))
                            except Exception as e:
                                logger.info(f"mute_published_track {p.identity}/{tr.sid}: {e}")
    finally:
        await lk.aclose()

    await db.sprint_rooms.update_one(
        {"livekit_room_name": room_name},
        {"$set": {"phase": new_phase, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True, "phase": new_phase}


@router.post("/api/sprint-rooms/webhook")
async def livekit_webhook(request: Request):
    """LiveKit webhook receiver. Signature verification is delegated to the
    LiveKit SDK (TokenVerifier). For Phase 1 we record the event for
    observability and update phase state when room_started / room_finished
    arrive. The endpoint accepts even unauthenticated calls but discards
    them with 401 if the signature fails.
    """
    body = await request.body()
    auth = request.headers.get("Authorization", "")
    if not auth or not LIVEKIT_API_SECRET:
        return {"ok": False}

    # SDK does not expose a clean verify-only helper publicly, so do a JWT
    # decode against our API secret to confirm the call came from LiveKit.
    # The token's `sha256` claim must match a hash of the raw body.
    import hashlib
    token_str = auth.split(" ", 1)[1].strip() if auth.lower().startswith("bearer ") else auth
    try:
        payload = jwt.decode(token_str, LIVEKIT_API_SECRET, algorithms=["HS256"], options={"verify_aud": False})
    except jwt.PyJWTError:
        logger.warning("LiveKit webhook signature failed")
        raise HTTPException(status_code=401, detail="Invalid webhook signature")
    expected = payload.get("sha256")
    actual = hashlib.sha256(body).hexdigest()
    # LiveKit uses base64 of sha256; some SDKs use hex. Be permissive.
    import base64
    b64 = base64.b64encode(hashlib.sha256(body).digest()).decode()
    if expected not in (actual, b64):
        logger.warning("LiveKit webhook payload-hash mismatch")
        raise HTTPException(status_code=401, detail="Webhook payload tampered")

    try:
        event = await request.json()
    except Exception:
        event = {}

    event_type = event.get("event")
    room = event.get("room") or {}
    room_name = room.get("name")
    if room_name:
        update: Dict[str, Any] = {"last_event": event_type, "updated_at": datetime.now(timezone.utc).isoformat()}
        if event_type == "room_finished":
            update["phase"] = "closed"
        elif event_type == "room_started":
            update.setdefault("phase", "focus")
        await db.sprint_rooms.update_one({"livekit_room_name": room_name}, {"$set": update})
    return {"ok": True}

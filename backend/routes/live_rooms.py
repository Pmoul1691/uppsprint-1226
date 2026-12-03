"""
Always-on Live Rooms, global, public virtual-coworking lounges that anyone
with an account can drop into at any time. Not team-gated, not tied to a
personal sprint window.

Two modes:
  - freeform  ("Open Focus"): always open, no enforced phases. A permanent
    body-double room.
  - rhythm    (themed rooms): always open, but continuously running the
    canonical 75-min focus / 15-min break Ultradian cycle on a GLOBAL clock
    (anchored to the Unix epoch) so everyone in the room is in the same phase.

Capacity + overflow: each room "key" can have many LiveKit instances
(live-<key>-1, live-<key>-2, ...). Each instance holds up to 25 people. On
join we route the user to the first instance with spare capacity, and spawn a
fresh instance automatically once the current ones fill up.

Commitments: at join time the user states up to 3 things they will execute on.
We embed them in the participant's LiveKit metadata so everyone else in the
room can see what each person is working on.
"""

from __future__ import annotations

import os
import time
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from models.schemas import is_verified_student

# LiveKit is loaded lazily on the first request so its ~1 s import cost is
# not paid during cold-start. All code paths call _ensure_livekit() before
# accessing any livekit symbol; if the SDK is unavailable they degrade
# gracefully (empty counts, 503 on join).
_LIVEKIT_AVAILABLE: Optional[bool] = None  # None = not yet tried
AccessToken = VideoGrants = LiveKitAPI = None
CreateRoomRequest = ListRoomsRequest = ListParticipantsRequest = None


def _ensure_livekit() -> None:
    """Import the LiveKit SDK the first time it is needed (idempotent)."""
    global _LIVEKIT_AVAILABLE
    global AccessToken, VideoGrants, LiveKitAPI
    global CreateRoomRequest, ListRoomsRequest, ListParticipantsRequest
    if _LIVEKIT_AVAILABLE is not None:
        return
    try:
        from livekit.api import (
            AccessToken as _AT,
            VideoGrants as _VG,
            LiveKitAPI as _LK,
            CreateRoomRequest as _CR,
            ListRoomsRequest as _LR,
            ListParticipantsRequest as _LP,
        )
        AccessToken = _AT
        VideoGrants = _VG
        LiveKitAPI = _LK
        CreateRoomRequest = _CR
        ListRoomsRequest = _LR
        ListParticipantsRequest = _LP
        _LIVEKIT_AVAILABLE = True
    except Exception as _e:  # pragma: no cover
        _LIVEKIT_AVAILABLE = False
        logging.getLogger(__name__).warning("LiveKit SDK not available for live rooms: %s", _e)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["live-rooms"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
LIVEKIT_URL = os.environ.get("LIVEKIT_URL")
LIVEKIT_API_KEY = os.environ.get("LIVEKIT_API_KEY")
LIVEKIT_API_SECRET = os.environ.get("LIVEKIT_API_SECRET")

ROOM_CAPACITY = 25
CYCLE_S = 90 * 60       # 90-minute Ultradian block
FOCUS_S = 75 * 60       # 75 minutes focus, then 15 minutes break

# Room "vibe" sets expectations before joining, so a first visit is less nerve-
# racking. "quiet": cameras optional, no talking during focus. "chatty": still
# heads-down during focus, but people talk during breaks.
VIBES: Dict[str, str] = {
    "quiet": "Cameras optional. No talking during focus.",
    "chatty": "Heads down during focus. Chat during breaks.",
}

# The always-on room catalogue. Hosted globally by Upsprint.
LIVE_ROOMS: List[Dict[str, str]] = [
    {"key": "open-focus", "name": "Open Focus",
     "description": "Always on. Drop in, mute up, get to work. No schedule, no waiting.",
     "mode": "freeform", "theme": "focus", "vibe": "quiet"},
    {"key": "body-doubling", "name": "Body Doubling",
     "description": "Always open, ADHD-friendly. Work quietly alongside others, having company on screen keeps you anchored to the task. Come and go whenever you need.",
     "mode": "freeform", "theme": "body", "vibe": "quiet"},
    {"key": "deep-work", "name": "Deep Work",
     "description": "Drop in any time for your hardest, deepest work. The 75/15 Ultradian timer keeps the room in rhythm.",
     "mode": "freeform", "theme": "deep", "vibe": "quiet"},
    {"key": "creative", "name": "Creative & Writing",
     "description": "Always open for writing, design and strategy. Drop in, lock in, get it done.",
     "mode": "freeform", "theme": "creative", "vibe": "chatty"},
    {"key": "admin", "name": "Admin & Email",
     "description": "Always open to clear the inbox and knock out admin. Drop in whenever it needs doing.",
     "mode": "freeform", "theme": "admin", "vibe": "chatty"},
    # Study Hall is temporarily open to everyone, the students-only gate (which
    # required SheerID student verification) is disabled for now. Re-add
    # "students_only": True below to restore the verified-students-only lock.
    {"key": "study-hall", "name": "Study Hall",
     "description": "Always open for coursework, readings and exam prep, study alongside others any time.",
     "mode": "freeform", "theme": "study", "vibe": "quiet"},
]
# Cohort rooms are intentionally kept out of the public catalogue and peek.
# The static key means every member shares the same always-available lounge.
COHORT_ROOMS: List[Dict[str, str]] = [
    {"key": "fulton-grace", "name": "Fulton Grace Focus",
     "description": "Open 24 hours for Fulton Grace agents. Join any time.",
     "mode": "freeform", "theme": "focus", "vibe": "quiet", "cohort_only": True,
     "visibility": "private", "organization_id": "partner_org_fulton_grace"},
    {"key": "sober-founders", "name": "Sober Founders",
     "description": "An always-open Room for Sober Founders members.",
     "mode": "freeform", "theme": "focus", "vibe": "chatty", "cohort_only": True,
     "visibility": "private", "organization_slug": "sober-productivity-group"},
    {"key": "oneday-lounge", "name": "OneDay Founders",
     "description": "An always-open Room for OneDay founders. Free with OneDay membership.",
     "mode": "freeform", "theme": "oneday", "vibe": "chatty", "cohort_only": True,
     "visibility": "private", "cohort_code": "ONEDAY"},
]
_ROOMS_BY_KEY = {r["key"]: r for r in [*LIVE_ROOMS, *COHORT_ROOMS]}


async def _is_oneday_member(user: Dict[str, Any]) -> bool:
    from services.oneday_membership import resolve_oneday_membership

    return bool(await resolve_oneday_membership(user))


async def _can_access_private_room(user, room):
    if room.get("organization_id") == "partner_org_fulton_grace":
        from services.fulton_grace_rooms import membership
        return bool(await membership(db, user))
    if room.get("organization_slug"):
        org = await db.partner_organizations.find_one({
            "slug": room["organization_slug"], "status": "active", "group_space_enabled": True,
        }, {"organization_id": 1})
        if not org:
            return False
        return bool(await db.partner_memberships.find_one({
            "organization_id": org["organization_id"],
            "user_id": user.get("user_id"), "status": "active",
        }, {"_id": 1}))
    return await _is_oneday_member(user)


# ---- helpers ----------------------------------------------------------------
def _first_name(name: Any) -> str:
    """First name only on room cards: lower stakes than a full name."""
    parts = str(name or "").split()
    return parts[0] if parts else "Member"


def _vibe(room: Dict[str, Any]) -> str:
    vibe = room.get("vibe")
    return vibe if vibe in VIBES else "quiet"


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


def _check_livekit_configured() -> None:
    _ensure_livekit()
    if not _LIVEKIT_AVAILABLE:
        raise HTTPException(status_code=503, detail="Live rooms are temporarily unavailable.")
    if not (LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET):
        raise HTTPException(status_code=500, detail="LiveKit is not configured on the server.")


def _rolling_phase(epoch: Optional[float] = None):
    """Global rolling Ultradian phase. Returns (phase, focus_ends_at, break_ends_at)."""
    e = time.time() if epoch is None else epoch
    pos = e % CYCLE_S
    cycle_start = e - pos
    phase = "focus" if pos < FOCUS_S else "break"
    focus_ends_at = datetime.fromtimestamp(cycle_start + FOCUS_S, tz=timezone.utc).isoformat()
    break_ends_at = datetime.fromtimestamp(cycle_start + CYCLE_S, tz=timezone.utc).isoformat()
    return phase, focus_ends_at, break_ends_at


def _phase_for_room(mode: str):
    if mode == "freeform":
        return "open", None, None
    return _rolling_phase()


async def _list_instance_counts(key: str) -> Dict[int, int]:
    """Return {instance_index: num_participants} for every live instance of a key."""
    counts: Dict[int, int] = {}
    _ensure_livekit()
    if not _LIVEKIT_AVAILABLE:
        return counts
    prefix = f"live-{key}-"
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            res = await lk.room.list_rooms(ListRoomsRequest())
        finally:
            await lk.aclose()
        for r in res.rooms:
            name = r.name or ""
            if not name.startswith(prefix):
                continue
            try:
                idx = int(name[len(prefix):])
            except ValueError:
                continue
            counts[idx] = int(getattr(r, "num_participants", 0) or 0)
    except Exception as e:
        logger.info(f"list_rooms for {key}: {e}")
    return counts


async def _all_live_counts() -> Dict[str, int]:
    """Single LiveKit pass → {key: total_participants} across all live instances."""
    totals: Dict[str, int] = {r["key"]: 0 for r in LIVE_ROOMS}
    _ensure_livekit()
    if not _LIVEKIT_AVAILABLE:
        return totals
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            res = await lk.room.list_rooms(ListRoomsRequest())
        finally:
            await lk.aclose()
        for r in res.rooms:
            name = r.name or ""
            if not name.startswith("live-"):
                continue
            for key in totals:
                if name.startswith(f"live-{key}-"):
                    totals[key] += int(getattr(r, "num_participants", 0) or 0)
                    break
    except Exception as e:
        logger.info(f"all_live_counts: {e}")
    return totals


# Short cache for the occupant roster shown on the authenticated rooms list,
# bounds LiveKit list_participants fan-out under 30s polling from many clients.
_OCCUPANT_CACHE: Dict[str, Any] = {"at": 0.0, "data": None}
_OCCUPANT_TTL = 15.0
MAX_FACES_SHOWN = 8


async def _all_room_occupants() -> Dict[str, List[Dict[str, Any]]]:
    """{room_key: [{user_id, name, picture}, ...]} across all live instances.

    AUTHENTICATED surface only, mirrors what members already see inside a
    room (LiveKit identity/name/metadata.picture). Never expose via the
    public /peek endpoint.
    """
    now = time.time()
    cached = _OCCUPANT_CACHE["data"]
    if cached is not None and (now - float(_OCCUPANT_CACHE["at"])) < _OCCUPANT_TTL:
        return cached
    out: Dict[str, List[Dict[str, Any]]] = {r["key"]: [] for r in LIVE_ROOMS}
    _ensure_livekit()
    if _LIVEKIT_AVAILABLE:
        try:
            lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
            try:
                res = await lk.room.list_rooms(ListRoomsRequest())
                for r in res.rooms:
                    name = r.name or ""
                    if not name.startswith("live-") or not int(getattr(r, "num_participants", 0) or 0):
                        continue
                    key = next((k for k in out if name.startswith(f"live-{k}-")), None)
                    if key is None:
                        continue
                    try:
                        parts = await lk.room.list_participants(ListParticipantsRequest(room=name))
                    except Exception as e:
                        logger.info(f"list_participants {name}: {e}")
                        continue
                    for p in parts.participants:
                        picture = None
                        try:
                            picture = json.loads(p.metadata or "{}").get("picture")
                        except Exception:
                            pass
                        out[key].append({
                            "user_id": p.identity,
                            "name": p.name or "Member",
                            "picture": picture,
                        })
            finally:
                await lk.aclose()
        except Exception as e:
            logger.info(f"all_room_occupants: {e}")
    _OCCUPANT_CACHE["at"] = now
    _OCCUPANT_CACHE["data"] = out
    return out


async def _current_slot_scheduled() -> Dict[str, List[Dict[str, Any]]]:
    """{room_key: [{user_id, name, picture, looking_for_partner}, ...]} of
    members BOOKED (via the cowork calendar) for the session running now."""
    cycle_start = (int(time.time()) // CYCLE_S) * CYCLE_S
    slot_naive = datetime.fromtimestamp(cycle_start, tz=timezone.utc).replace(tzinfo=None)
    out: Dict[str, List[Dict[str, Any]]] = {r["key"]: [] for r in LIVE_ROOMS}
    try:
        bookings = await db.cowork_bookings.find(
            {"slot_start": slot_naive}, {"_id": 0}
        ).to_list(length=500)
        if not bookings:
            return out
        uids = list({b["user_id"] for b in bookings})
        docs = await db.users.find(
            {"user_id": {"$in": uids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1},
        ).to_list(length=None)
        umap = {u["user_id"]: u for u in docs}
        for b in bookings:
            u = umap.get(b["user_id"], {})
            display = u.get("name") or (u.get("email") or "").split("@")[0] or "Member"
            key = b.get("room_key")
            if key in out:
                out[key].append({
                    "user_id": b["user_id"],
                    "name": display,
                    "picture": u.get("picture"),
                    "looking_for_partner": bool(b.get("looking_for_partner")),
                })
    except Exception as e:
        logger.info(f"current_slot_scheduled: {e}")
    return out


# ---- request / response shapes ---------------------------------------------
class LiveJoinRequest(BaseModel):
    media: str = Field(default="video")
    commitments: List[str] = Field(default_factory=list)


# ---- endpoints --------------------------------------------------------------
@router.get("/api/live-rooms/live-count")
async def live_rooms_count(request: Request = None):
    """PUBLIC, unauthenticated tiny social-proof count of how many people are in
    any Live Room right now (used on the /rooms hero to pull in cold traffic)."""
    if request is not None:
        from services.fulton_grace_rooms import restricted
        try:
            user = await _get_user(request)
        except HTTPException:
            user = None
        if await restricted(db, user, request):
            if not await _can_access_private_room(user or {}, _ROOMS_BY_KEY["fulton-grace"]):
                return {"count": 0, "by_room": {}}
            counts = await _list_instance_counts("fulton-grace")
            count = sum(counts.values())
            return {"count": count, "by_room": {"fulton-grace": count}}
    totals = await _all_live_counts()
    return {"count": sum(totals.values()), "by_room": totals}


# Short server-side cache for the public peek so anonymous homepage traffic
# doesn't trigger a LiveKit list_rooms call on every visit.
_PEEK_CACHE: Dict[str, Any] = {"at": 0.0, "data": None}
_PEEK_TTL = 12.0


@router.get("/api/live-rooms/peek")
async def live_rooms_peek(request: Request = None):
    """PUBLIC, unauthenticated sanitized snapshot of the always-on Live Rooms,
    powering the marketing "Watch a sprint" peek. Returns ONLY aggregate,
    non-identifying fields, room name/slug/theme/description, the current
    Ultradian phase and phase-end timestamps (real global clock, so the timer
    is honest even at zero occupancy), and an aggregate occupancy count.
    Never exposes video, LiveKit tokens/room names, user ids, names, photos,
    commitments, or any roster, nothing that identifies who is working or
    what they're working on."""
    if request is not None:
        from services.fulton_grace_rooms import restricted
        try:
            user = await _get_user(request)
        except HTTPException:
            user = None
        if await restricted(db, user, request):
            if not user:
                return {"total_live": 0, "rooms": []}
            data = await list_live_rooms(request)
            rooms = [{k: v for k, v in room.items() if k not in ("occupants", "scheduled")}
                     for room in data["rooms"]]
            return {"total_live": sum(room["occupancy"] for room in rooms), "rooms": rooms}
    now = time.time()
    cached = _PEEK_CACHE["data"]
    if cached is not None and (now - float(_PEEK_CACHE["at"])) < _PEEK_TTL:
        return cached
    totals = await _all_live_counts()
    rooms = []
    for room in LIVE_ROOMS:
        phase, focus_ends_at, break_ends_at = _phase_for_room(room["mode"])
        rooms.append({
            "key": room["key"],
            "name": room["name"],
            "description": room["description"],
            "theme": room["theme"],
            "mode": room["mode"],
            "vibe": _vibe(room),
            "vibe_description": VIBES[_vibe(room)],
            "phase": phase,                 # "open" | "focus" | "break"
            "focus_ends_at": focus_ends_at,
            "break_ends_at": break_ends_at,
            "occupancy": int(totals.get(room["key"], 0)),
            "capacity_per_room": ROOM_CAPACITY,
        })
    data = {"total_live": sum(int(v) for v in totals.values()), "rooms": rooms}
    _PEEK_CACHE["at"] = now
    _PEEK_CACHE["data"] = data
    return data


@router.get("/api/live-rooms")
async def list_live_rooms(request: Request):
    """List the always-on rooms with current occupancy + phase."""
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    fulton_only = await restricted(db, user, request)
    verified_student = is_verified_student(user)
    occupants_map = await _all_room_occupants()
    scheduled_map = await _current_slot_scheduled()
    out = []
    visible_rooms = [*LIVE_ROOMS]
    for private_room in reversed(COHORT_ROOMS):
        if await _can_access_private_room(user, private_room):
            visible_rooms.insert(0, private_room)
    for room in visible_rooms:
        if fulton_only and room["key"] != "fulton-grace":
            continue
        counts = await _list_instance_counts(room["key"])
        occupancy = sum(counts.values())
        occupants = occupants_map.get(room["key"], [])
        present_ids = {o.get("user_id") for o in occupants}
        scheduled = [s for s in scheduled_map.get(room["key"], [])
                     if s["user_id"] not in present_ids]
        instances = len(counts)
        phase, focus_ends_at, break_ends_at = _phase_for_room(room["mode"])
        students_only = bool(room.get("students_only"))
        out.append({
            **room,
            "vibe": _vibe(room),
            "vibe_description": VIBES[_vibe(room)],
            "students_only": students_only,
            "locked": students_only and not verified_student,
            "occupancy": occupancy,
            "instances": instances,
            "capacity_per_room": ROOM_CAPACITY,
            "phase": phase,
            "focus_ends_at": focus_ends_at,
            "break_ends_at": break_ends_at,
            # Authenticated-only faces (first name + picture, never full
            # names, emails or ids):
            "occupants": [{"name": _first_name(o.get("name")), "picture": o.get("picture")}
                          for o in occupants[:MAX_FACES_SHOWN]],
            "scheduled": [{"name": _first_name(s.get("name")), "picture": s.get("picture"),
                           "looking_for_partner": s["looking_for_partner"]}
                          for s in scheduled[:MAX_FACES_SHOWN]],
        })
    return {"rooms": out}


@router.post("/api/live-rooms/{key}/join")
async def join_live_room(key: str, payload: LiveJoinRequest, request: Request):
    """Route the user into the first non-full instance of a live room (spawning
    a fresh instance if all are full), minting a LiveKit token that carries
    their up-to-3 commitments in metadata so the room can see them."""
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    if key != "fulton-grace" and await restricted(db, user, request):
        raise HTTPException(404, "Room not found")
    room_cfg = _ROOMS_BY_KEY.get(key)
    if not room_cfg:
        raise HTTPException(status_code=404, detail="Unknown room")

    if room_cfg.get("cohort_only") and not await _can_access_private_room(user, room_cfg):
        # Check membership before any LiveKit operation. A forwarded URL cannot
        # mint a token for this room.
        raise HTTPException(status_code=403, detail=f"This Room is for {room_cfg['name']} members only.")

    _check_livekit_configured()

    # Students-only rooms (e.g. Study Hall) require a current student verification.
    if room_cfg.get("students_only") and not is_verified_student(user):
        raise HTTPException(status_code=403, detail="This room is for verified students only.")

    # Pro, or the Free plan's one Room per week. Checked after every other
    # rejection so a bad key or missing LiveKit never spends the week; the
    # same room can be re-entered within 3 hours without a second claim.
    from services import room_pass
    pass_claim = await room_pass.ensure_room_access(user, db, room_key=f"live:{key}")

    # Choose an instance with spare capacity, else spawn the next one.
    counts = await _list_instance_counts(key)
    chosen_idx = None
    for idx in sorted(counts.keys()):
        if counts[idx] < ROOM_CAPACITY:
            chosen_idx = idx
            break
    if chosen_idx is None:
        chosen_idx = (max(counts.keys()) + 1) if counts else 1
    room_name = f"live-{key}-{chosen_idx}"

    # Lazy-provision the instance (idempotent).
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        try:
            await lk.room.create_room(CreateRoomRequest(
                name=room_name,
                empty_timeout=4 * 60 * 60,   # keep the lounge alive 4h after it empties
                max_participants=ROOM_CAPACITY,
            ))
        finally:
            await lk.aclose()
    except Exception as e:
        logger.info(f"create_room note for {room_name}: {e}")

    phase, focus_ends_at, break_ends_at = _phase_for_room(room_cfg["mode"])

    # Sanitize commitments: trim, drop empties, cap at 3, clip length.
    commitments = [c.strip()[:140] for c in (payload.commitments or []) if isinstance(c, str) and c.strip()][:3]

    display_name = user.get("name") or (user.get("email") or "").split("@")[0]
    metadata = json.dumps({
        "name": display_name,
        "picture": user.get("picture"),
        "commitments": commitments,
        "occupation": user.get("occupation"),
    })

    try:
        grants = VideoGrants(
            room_join=True,
            room=room_name,
            can_publish=True,
            can_subscribe=True,
            can_publish_data=True,
            can_update_own_metadata=True,
        )
        at = AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        at = at.with_identity(user["user_id"]).with_name(display_name).with_grants(grants)
        at = at.with_ttl(timedelta(hours=4)).with_metadata(metadata)
        token = at.to_jwt()
    except Exception:
        await room_pass.release(pass_claim, db)
        raise

    # Best-effort analytics of room usage.
    try:
        await db.live_room_joins.insert_one({
            "user_id": user["user_id"],
            "room_key": key,
            "room_name": room_name,
            "commitments": commitments,
            "joined_at": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        pass

    return {
        "server_url": LIVEKIT_URL,
        "token": token,
        "room_name": room_name,
        "room_key": key,
        "name": room_cfg["name"],
        "mode": room_cfg["mode"],
        "vibe": _vibe(room_cfg),
        "phase": phase,
        "focus_ends_at": focus_ends_at,
        "break_ends_at": break_ends_at,
        "commitments": commitments,
    }

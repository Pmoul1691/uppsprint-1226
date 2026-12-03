"""
Cowork history + "cowork again" requests.

History: your live-room sessions from the last 30 days (from the
``live_room_joins`` ledger), grouped into 90-minute session windows on the
same global epoch-anchored clock the live rooms run on, with the people whose
joins overlapped yours in the same room + window.

Requests: a consent-first "request to cowork again" between two people who
actually shared a session. Co-presence is verified server-side (fail closed);
the recipient gets an email; on accept BOTH parties get an email linking back
to the room where they met. Declines are silent. No contact details are ever
shared, only the same name/occupation/commitments each person already showed
in the room.
"""

from __future__ import annotations

import asyncio
import html as html_mod
import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import jwt
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from db import db
from services.rate_limit import check_rate_limit

logger = logging.getLogger(__name__)

router = APIRouter(tags=["cowork-history"])

JWT_SECRET = os.environ["JWT_SECRET"]
PUBLIC_FRONTEND_URL = (
    os.environ.get("PUBLIC_FRONTEND_URL")
    or os.environ.get("PUBLIC_BACKEND_URL")
    or "https://upsprint.io"
)

CYCLE_S = 90 * 60          # Same 90-min global cycle as routes/live_rooms.py.
HISTORY_DAYS = 30
MAX_SESSIONS = 30
MAX_PENDING_TO_SAME_PERSON = 1  # one open request per pair, enforced in code


# ---- auth (same pattern as routes/live_rooms.py) -----------------------------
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


# ---- session bucketing --------------------------------------------------------
def _bucket_of_iso(iso: Any) -> Optional[int]:
    """Map an ISO joined_at timestamp to its 90-minute global-cycle bucket."""
    if not isinstance(iso, str) or not iso:
        return None
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() // CYCLE_S)
    except Exception:
        return None


def _bucket_start_iso(bucket: int) -> str:
    return datetime.fromtimestamp(bucket * CYCLE_S, tz=timezone.utc).isoformat()


def _bucket_range_iso(bucket: int) -> (str, str):
    start = datetime.fromtimestamp(bucket * CYCLE_S, tz=timezone.utc)
    end = datetime.fromtimestamp((bucket + 1) * CYCLE_S, tz=timezone.utc)
    return start.isoformat(), end.isoformat()


def _parse_session_id(session_id: str) -> (str, int):
    """Session ids look like '<room_key>:<bucket>'."""
    try:
        room_key, bucket_s = session_id.rsplit(":", 1)
        bucket = int(bucket_s)
        if not room_key:
            raise ValueError
        # Sanity-clamp: a bucket is epoch_seconds // 5400, so any real value is
        # far below 10^6 (~year 2141). Wild ints would make fromtimestamp raise.
        if bucket < 0 or bucket > 1_000_000:
            raise ValueError
        return room_key, bucket
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid Sprint reference.")


def _room_display_name(room_key: Optional[str], fallback: Optional[str] = None) -> str:
    """Human room name from the live-rooms catalogue.

    ``live_room_joins.room_name`` stores the LiveKit *instance* name (e.g.
    ``live-open-focus-2``), which is not what people should read in emails or
    cards, resolve the catalogue display name from the key instead.
    """
    try:
        from routes.live_rooms import LIVE_ROOMS
        for r in LIVE_ROOMS:
            if r.get("key") == room_key:
                return r.get("name") or room_key
    except Exception:
        pass
    fb = (fallback or "").strip()
    if fb and not fb.startswith("live-"):
        return fb
    return room_key or "coworking"


def _clean_commitments(raw: Any) -> List[str]:
    if not isinstance(raw, list):
        return []
    out = []
    for c in raw:
        if isinstance(c, str) and c.strip():
            out.append(c.strip()[:200])
        if len(out) >= 3:
            break
    return out


def _public_profile(u: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Only the fields a person already shows inside a live room."""
    if not u:
        return None
    name = (u.get("name") or "").strip() or (u.get("email") or "").split("@")[0] or "Member"
    return {
        "user_id": u.get("user_id"),
        "name": name,
        "picture": u.get("picture"),
        "occupation": u.get("occupation"),
    }


async def _copresent(user_id: str, other_id: str, room_key: str, bucket: int) -> bool:
    """Fail-closed check that BOTH users have a join in the same room+window."""
    lo, hi = _bucket_range_iso(bucket)
    for uid in (user_id, other_id):
        doc = await db.live_room_joins.find_one({
            "user_id": uid,
            "room_key": room_key,
            "joined_at": {"$gte": lo, "$lt": hi},
        })
        if not doc:
            return False
    return True


# ---- emails (best-effort; per-recipient individual sends, no shared To:) -----
def _email_shell(inner_html: str) -> str:
    return f"""
    <div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:32px 24px;color:#2C2410">
      {inner_html}
      <p style="font-size:12px;color:#7a6a44;margin:32px 0 0;border-top:1px solid #E8DFC7;padding-top:16px">
        <span style="color:#C15E5F">UpSprint.io</span> · You're getting this because of activity on your UpSprint.io account.
      </p>
    </div>
    """


def _send_request_email(recipient: Dict[str, Any], sender_name: str,
                        room_name: str, session_when: str) -> None:
    try:
        from emails.service import BrevoEmailService, EmailRecipient
        svc = BrevoEmailService()
        url = f"{PUBLIC_FRONTEND_URL}/coworking"
        first = (recipient.get("name") or "there").split(" ")[0] or "there"
        # User-controlled strings (names, room) must be escaped: this is HTML.
        sender_h = html_mod.escape(sender_name or "A member")
        first_h = html_mod.escape(first)
        room_h = html_mod.escape(room_name or "coworking")
        when_h = html_mod.escape(session_when or "a recent session")
        inner = f"""
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
        UpSprint.io · COWORK REQUEST
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:26px;line-height:1.25;margin:0 0 16px">
        {sender_h} wants to cowork with you again.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
        Hey {first_h}, you two shared the {room_h} room on {when_h}. If you're up for
        another session together, accept the request and you'll both get a link back to the room.
      </p>
      <p style="margin:24px 0">
        <a href="{url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          View the request →
        </a>
      </p>
        """
        result = svc.send_email(
            to=[EmailRecipient(email=recipient["email"], name=recipient.get("name") or "")],
            subject=f"{sender_name} wants to cowork with you again",
            html_content=_email_shell(inner),
            tags=["cowork-request"],
        )
        if result.get("status") != "sent":
            logger.warning("cowork request email not sent: status=%s", result.get("status"))
    except Exception:
        logger.exception("cowork request email failed")


def _send_match_email(recipient: Dict[str, Any], other_name: str,
                      room_key: str, room_name: str) -> None:
    try:
        from emails.service import BrevoEmailService, EmailRecipient
        svc = BrevoEmailService()
        url = f"{PUBLIC_FRONTEND_URL}/coworking?room={quote(room_key or '')}"
        first = (recipient.get("name") or "there").split(" ")[0] or "there"
        # User-controlled strings (names, room) must be escaped: this is HTML.
        other_h = html_mod.escape(other_name or "Your cowork partner")
        first_h = html_mod.escape(first)
        room_h = html_mod.escape(room_name or "coworking")
        inner = f"""
      <p style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#C5392F;font-weight:700;margin:0 0 12px">
        UpSprint.io · IT'S A MATCH
      </p>
      <h1 style="font-family:'Playfair Display',Georgia,serif;font-size:26px;line-height:1.25;margin:0 0 16px">
        You and {other_h} are both in.
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 24px">
        Hey {first_h}, {other_h} accepted. The {room_h} room is always open:
        drop in, say hi in the chat, and get to work side by side again.
      </p>
      <p style="margin:24px 0">
        <a href="{url}" style="display:inline-block;background:#C5392F;color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;text-decoration:none">
          Go to {room_h} →
        </a>
      </p>
        """
        result = svc.send_email(
            to=[EmailRecipient(email=recipient["email"], name=recipient.get("name") or "")],
            subject=f"You and {other_name} are coworking again, {room_name} is open",
            html_content=_email_shell(inner),
            tags=["cowork-match"],
        )
        if result.get("status") != "sent":
            logger.warning("cowork match email not sent: status=%s", result.get("status"))
    except Exception:
        logger.exception("cowork match email failed")


def _request_public(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Strip Mongo internals; never expose emails."""
    return {
        "request_id": doc.get("request_id"),
        "from_user_id": doc.get("from_user_id"),
        "to_user_id": doc.get("to_user_id"),
        "room_key": doc.get("room_key"),
        "room_name": doc.get("room_name"),
        "session_at": doc.get("session_at"),
        "status": doc.get("status"),
        "created_at": doc.get("created_at"),
        "responded_at": doc.get("responded_at"),
    }


# ==============================================================================
# GET /api/cowork/history, my sessions + who overlapped
# ==============================================================================
@router.get("/api/cowork/history")
async def cowork_history(request: Request):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    fulton_only = await restricted(db, user, request)
    uid = user["user_id"]
    since_iso = (datetime.now(timezone.utc) - timedelta(days=HISTORY_DAYS)).isoformat()

    my_joins = await db.live_room_joins.find(
        {"user_id": uid, "joined_at": {"$gte": since_iso}}, {"_id": 0}
    ).sort("joined_at", -1).to_list(1000)

    # Group my joins into (room_key, bucket) sessions.
    sessions: Dict[tuple, Dict[str, Any]] = {}
    for j in my_joins:
        room_key = j.get("room_key")
        if fulton_only and room_key != "fulton-grace":
            continue
        bucket = _bucket_of_iso(j.get("joined_at"))
        if not room_key or bucket is None:
            continue
        key = (room_key, bucket)
        s = sessions.get(key)
        if not s:
            sessions[key] = {
                "session_id": f"{room_key}:{bucket}",
                "room_key": room_key,
                "room_name": _room_display_name(room_key, j.get("room_name")),
                "started_at": _bucket_start_iso(bucket),
                "joined_at": j.get("joined_at"),
                "my_commitments": _clean_commitments(j.get("commitments")),
            }
        else:
            # Keep earliest join + merge commitments.
            if j.get("joined_at") and j["joined_at"] < (s.get("joined_at") or "~"):
                s["joined_at"] = j["joined_at"]
            for c in _clean_commitments(j.get("commitments")):
                if c not in s["my_commitments"] and len(s["my_commitments"]) < 3:
                    s["my_commitments"].append(c)

    ordered = sorted(sessions.values(), key=lambda s: s["started_at"], reverse=True)[:MAX_SESSIONS]
    if not ordered:
        return {"sessions": []}

    # One query for everyone else's joins across my session windows.
    room_keys = list({s["room_key"] for s in ordered})
    lo = min(s["started_at"] for s in ordered)
    others = await db.live_room_joins.find(
        {
            "room_key": {"$in": room_keys},
            "joined_at": {"$gte": lo},
            "user_id": {"$ne": uid},
        },
        {"_id": 0, "user_id": 1, "room_key": 1, "joined_at": 1, "commitments": 1},
    ).to_list(5000)

    wanted = {(s["room_key"], _bucket_of_iso(s["started_at"])) for s in ordered}
    by_session: Dict[tuple, Dict[str, List[str]]] = {}
    for j in others:
        try:
            bucket = _bucket_of_iso(j.get("joined_at"))
            key = (j.get("room_key"), bucket)
            if bucket is None or key not in wanted:
                continue
            ouid = j.get("user_id")
            if not ouid:
                continue
            people = by_session.setdefault(key, {})
            existing = people.setdefault(ouid, [])
            for c in _clean_commitments(j.get("commitments")):
                if c not in existing and len(existing) < 3:
                    existing.append(c)
        except Exception:
            continue  # one bad legacy row must never 500 the list

    # Profiles for everyone seen.
    all_ids = sorted({ouid for people in by_session.values() for ouid in people})
    profiles: Dict[str, Dict[str, Any]] = {}
    if all_ids:
        docs = await db.users.find(
            {"user_id": {"$in": all_ids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1, "occupation": 1},
        ).to_list(len(all_ids))
        for d in docs:
            p = _public_profile(d)
            if p and p.get("user_id"):
                profiles[p["user_id"]] = p

    # Request status between me and each person (latest doc per pair wins).
    req_by_pair: Dict[str, Dict[str, Any]] = {}
    if all_ids:
        reqs = await db.cowork_requests.find(
            {"$or": [
                {"from_user_id": uid, "to_user_id": {"$in": all_ids}},
                {"to_user_id": uid, "from_user_id": {"$in": all_ids}},
            ]},
            {"_id": 0},
        ).sort("created_at", 1).to_list(2000)
        for r in reqs:
            other = r["to_user_id"] if r.get("from_user_id") == uid else r.get("from_user_id")
            if not other:
                continue
            prev = req_by_pair.get(other)
            # Prefer accepted > pending > anything newer.
            if prev and prev.get("status") == "accepted" and r.get("status") != "accepted":
                continue
            if prev and prev.get("status") == "pending" and r.get("status") not in ("accepted", "pending"):
                continue
            req_by_pair[other] = r

    out_sessions = []
    for s in ordered:
        key = (s["room_key"], _bucket_of_iso(s["started_at"]))
        people = []
        for ouid, commitments in (by_session.get(key) or {}).items():
            profile = profiles.get(ouid)
            if not profile:
                continue  # deleted account, leave them out entirely
            r = req_by_pair.get(ouid)
            request_status = "none"
            request_id = None
            if r:
                request_id = r.get("request_id")
                if r.get("status") == "accepted":
                    request_status = "accepted"
                elif r.get("status") == "pending":
                    request_status = "outgoing_pending" if r.get("from_user_id") == uid else "incoming_pending"
            people.append({
                **profile,
                "commitments": commitments,
                "request_status": request_status,
                "request_id": request_id,
            })
        people.sort(key=lambda p: (p.get("name") or "").lower())
        out_sessions.append({**s, "people": people})

    return {"sessions": out_sessions}


# ==============================================================================
# Requests
# ==============================================================================
class CreateRequestBody(BaseModel):
    to_user_id: str
    session_id: str


@router.post("/api/cowork/requests")
async def create_cowork_request(body: CreateRequestBody, request: Request):
    user = await _get_user(request)
    uid = user["user_id"]
    to_id = (body.to_user_id or "").strip()
    if not to_id or to_id == uid:
        raise HTTPException(status_code=400, detail="Invalid recipient.")

    room_key, bucket = _parse_session_id(body.session_id)
    from services.fulton_grace_rooms import restricted, require_member
    if await restricted(db, user, request):
        if room_key != "fulton-grace":
            raise HTTPException(404, "Room not found")
        await require_member(db, await db.users.find_one({"user_id": to_id}))

    # Cost/abuse guard: at most 10 requests per day per user (raises 429).
    await check_rate_limit(uid, "cowork_request", 10, 86400)

    target = await db.users.find_one(
        {"user_id": to_id},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1, "occupation": 1},
    )
    if not target:
        raise HTTPException(status_code=404, detail="That member no longer has an account.")

    # Consent boundary: you can only request someone you actually shared
    # a session with. Fail closed.
    if not await _copresent(uid, to_id, room_key, bucket):
        raise HTTPException(status_code=403, detail="You can only send requests to people you've shared a Room with.")

    # Existing state between the pair (either direction).
    existing = await db.cowork_requests.find(
        {"$or": [
            {"from_user_id": uid, "to_user_id": to_id},
            {"from_user_id": to_id, "to_user_id": uid},
        ], "status": {"$in": ["pending", "accepted"]}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(20)

    for r in existing:
        if r.get("status") == "accepted":
            return {"request": _request_public(r), "note": "already_matched"}
    for r in existing:
        if r.get("status") == "pending" and r.get("from_user_id") == uid:
            return {"request": _request_public(r), "note": "already_requested"}

    # Mutual intent: if THEY already asked ME, this is an accept, not a new ask.
    for r in existing:
        if r.get("status") == "pending" and r.get("from_user_id") == to_id:
            now_iso = datetime.now(timezone.utc).isoformat()
            await db.cowork_requests.update_one(
                {"request_id": r["request_id"], "status": "pending"},
                {"$set": {"status": "accepted", "responded_at": now_iso}},
            )
            fresh = await db.cowork_requests.find_one({"request_id": r["request_id"]}, {"_id": 0})
            me_doc = {"email": user.get("email"), "name": user.get("name")}
            m_key = fresh.get("room_key") or room_key
            m_name = _room_display_name(m_key, fresh.get("room_name"))
            if target.get("email"):
                await asyncio.to_thread(
                    _send_match_email, target, _public_profile(user)["name"], m_key, m_name)
            if me_doc.get("email"):
                await asyncio.to_thread(
                    _send_match_email, me_doc, _public_profile(target)["name"], m_key, m_name)
            return {"request": _request_public(fresh), "note": "matched"}

    join = await db.live_room_joins.find_one(
        {"user_id": uid, "room_key": room_key}, {"_id": 0, "room_name": 1}
    )
    room_name = _room_display_name(room_key, (join or {}).get("room_name"))

    doc = {
        "request_id": str(uuid.uuid4()),
        "from_user_id": uid,
        "to_user_id": to_id,
        "room_key": room_key,
        "room_name": room_name,
        "session_at": _bucket_start_iso(bucket),
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "responded_at": None,
    }
    await db.cowork_requests.insert_one(dict(doc))

    if target.get("email"):
        try:
            when = datetime.fromisoformat(doc["session_at"]).strftime("%b %-d")
        except Exception:
            when = "a recent session"
        await asyncio.to_thread(
            _send_request_email, target, _public_profile(user)["name"], room_name, when)

    return {"request": _request_public(doc)}


class RespondBody(BaseModel):
    accept: bool


@router.post("/api/cowork/requests/{request_id}/respond")
async def respond_cowork_request(request_id: str, body: RespondBody, request: Request):
    user = await _get_user(request)
    uid = user["user_id"]

    req = await db.cowork_requests.find_one({"request_id": request_id}, {"_id": 0})
    if not req:
        raise HTTPException(status_code=404, detail="Request not found.")
    if req.get("to_user_id") != uid:
        raise HTTPException(status_code=403, detail="This request isn't addressed to you.")
    if req.get("status") != "pending":
        return {"request": _request_public(req), "note": "already_resolved"}

    new_status = "accepted" if body.accept else "declined"
    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.cowork_requests.update_one(
        {"request_id": request_id, "status": "pending"},
        {"$set": {"status": new_status, "responded_at": now_iso}},
    )
    if result.modified_count == 0:
        fresh = await db.cowork_requests.find_one({"request_id": request_id}, {"_id": 0})
        return {"request": _request_public(fresh or req), "note": "already_resolved"}
    req.update({"status": new_status, "responded_at": now_iso})

    if body.accept:
        sender = await db.users.find_one(
            {"user_id": req.get("from_user_id")},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1},
        )
        room_key = req.get("room_key") or ""
        room_name = _room_display_name(room_key, req.get("room_name"))
        my_name = _public_profile(user)["name"]
        if sender and sender.get("email"):
            await asyncio.to_thread(_send_match_email, sender, my_name, room_key, room_name)
        if user.get("email") and sender:
            await asyncio.to_thread(
                _send_match_email,
                {"email": user.get("email"), "name": user.get("name")},
                _public_profile(sender)["name"], room_key, room_name,
            )
    # Declines are silent by design, no email to the requester.

    return {"request": _request_public(req)}


@router.get("/api/cowork/requests")
async def list_cowork_requests(request: Request):
    user = await _get_user(request)
    from services.fulton_grace_rooms import restricted
    fulton_only = await restricted(db, user, request)
    uid = user["user_id"]
    since_iso = (datetime.now(timezone.utc) - timedelta(days=HISTORY_DAYS)).isoformat()

    docs = await db.cowork_requests.find(
        {"$or": [{"from_user_id": uid}, {"to_user_id": uid}],
         "created_at": {"$gte": since_iso}},
        {"_id": 0},
    ).sort("created_at", -1).to_list(500)
    if fulton_only:
        docs = [doc for doc in docs if doc.get("room_key") == "fulton-grace"]

    other_ids = sorted({
        d["to_user_id"] if d.get("from_user_id") == uid else d.get("from_user_id")
        for d in docs if d.get("from_user_id") and d.get("to_user_id")
    })
    profiles: Dict[str, Dict[str, Any]] = {}
    if other_ids:
        for d in await db.users.find(
            {"user_id": {"$in": other_ids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1, "occupation": 1},
        ).to_list(len(other_ids)):
            p = _public_profile(d)
            if p and p.get("user_id"):
                profiles[p["user_id"]] = p

    incoming, outgoing, matches = [], [], []
    for d in docs:
        try:
            other = d["to_user_id"] if d.get("from_user_id") == uid else d.get("from_user_id")
            profile = profiles.get(other)
            if not profile:
                continue  # counterpart deleted their account
            item = {**_request_public(d), "person": profile}
            if d.get("status") == "pending" and d.get("to_user_id") == uid:
                incoming.append(item)
            elif d.get("status") == "pending" and d.get("from_user_id") == uid:
                outgoing.append(item)
            elif d.get("status") == "accepted":
                matches.append(item)
        except Exception:
            continue

    return {"incoming": incoming, "outgoing": outgoing, "matches": matches}

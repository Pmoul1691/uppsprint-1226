"""
Sprint Sync, the prerequisite that makes Sprint Rooms actually fire.

Two modes:
  - broadcast: "I'm sprinting at Slot 2 today. Who's in?" Lightweight intent
                signal. Recipients can passively "+1", no commitment is
                auto-created on their side, but their +1 counts toward the
                Sprint Room match engine via a virtual commitment.
  - invite:    "Sprint with me at 1pm." Calendar-style RSVP. Accepting creates
                a real commitment with the matching `sprint_slot` so the
                existing /api/sprint-rooms/today engine surfaces the CTA pill.

Both shapes fan out via:
  - in-app polling endpoint /api/sprint-syncs/today
  - email via Brevo (one transactional message per recipient)
"""

from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional
from zoneinfo import ZoneInfo

import jwt
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
router = APIRouter(tags=["sprint-syncs"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
PUBLIC_BACKEND_URL = os.environ.get("PUBLIC_BACKEND_URL", "https://upsprint.io")

# Mirror of SPRINT_WINDOWS in sprint_rooms.py, kept in lockstep.
from sprint_windows import SPRINT_WINDOWS


# -------- helpers ----------------------------------------------------------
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


async def _require_team(user: Dict[str, Any]) -> Dict[str, Any]:
    team_id = user.get("team_id")
    if not team_id:
        raise HTTPException(
            status_code=403,
            detail="Sprint Sync is a Team feature. Invite teammates to start sprinting together.",
        )
    team = await db.teams.find_one({"team_id": team_id}, {"_id": 0})
    if not team or team.get("status") not in ("active", "trialing"):
        raise HTTPException(status_code=403, detail="Your team subscription is not active.")
    return team


def _today_in(tz_str: str) -> str:
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str)).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _slot_end_iso(date_str: str, slot: int, tz_str: str) -> str:
    """ISO timestamp at the end of a given sprint slot (for expiry)."""
    try:
        eh, em = (int(x) for x in SPRINT_WINDOWS[slot][1].split(":"))
        y, m, d = (int(x) for x in date_str.split("-"))
        local = datetime(y, m, d, eh, em, tzinfo=ZoneInfo(tz_str))
        return local.isoformat()
    except Exception:
        return (datetime.now(timezone.utc) + timedelta(hours=12)).isoformat()


# -------- request / response shapes ---------------------------------------
class CreateSyncBody(BaseModel):
    mode: Literal["broadcast", "invite"]
    sprint_slot: int = Field(..., ge=1, le=6)
    message: Optional[str] = Field(None, max_length=200)
    proposed_start: Optional[str] = None  # ISO; invite mode only, optional


class RespondBody(BaseModel):
    status: Literal["in", "out", "maybe"]


# -------- email helper ----------------------------------------------------
def _send_sync_emails(
    sync_doc: Dict[str, Any],
    proposer: Dict[str, Any],
    recipients: List[Dict[str, Any]],
) -> None:
    """Fire-and-forget email fanout. Called from a BackgroundTask so the API
    response is never blocked by Brevo latency."""
    if not recipients:
        return
    try:
        from emails.service import BrevoEmailService, EmailRecipient
        svc = BrevoEmailService()
        proposer_name = proposer.get("name") or (proposer.get("email") or "").split("@")[0]
        slot_label = f"Sprint {sync_doc['sprint_slot']}"
        slot_window = SPRINT_WINDOWS.get(sync_doc["sprint_slot"], ("", ""))
        time_line = f"{slot_window[0]} to {slot_window[1]}" if all(slot_window) else slot_label
        mode_label = "is broadcasting a sprint" if sync_doc["mode"] == "broadcast" else "is inviting you to a sprint"
        subject = f"{proposer_name} {mode_label} ({slot_label})"
        msg_line = f"<p style='color:#aaa;font-style:italic;'>&ldquo;{sync_doc.get('message') or ''}&rdquo;</p>" if sync_doc.get("message") else ""

        accept_url = f"{PUBLIC_BACKEND_URL}/app?sync={sync_doc['sync_id']}&action=in"
        decline_url = f"{PUBLIC_BACKEND_URL}/app?sync={sync_doc['sync_id']}&action=out"

        for r in recipients:
            r_name = r.get("name") or (r.get("email") or "").split("@")[0]
            html = f"""
<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#0F0F0F;color:#fff;font-family:Inter,Arial,sans-serif;">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;">
  <p style="color:#C5A059;letter-spacing:.2em;text-transform:uppercase;font-size:11px;margin:0 0 12px;">Sprint Sync</p>
  <h1 style="font-size:24px;margin:0 0 4px;">{proposer_name} {mode_label}.</h1>
  <p style="color:#aaa;margin:0 0 16px;">Hey {r_name}. {slot_label} runs from {time_line} today.</p>
  {msg_line}
  <div style="margin:24px 0;">
    <a href="{accept_url}" style="display:inline-block;background:#C5A059;color:#000;font-weight:700;padding:12px 22px;border-radius:999px;text-decoration:none;margin-right:8px;">I am in</a>
    <a href="{decline_url}" style="display:inline-block;color:#888;padding:12px 22px;text-decoration:none;">Not this one</a>
  </div>
  <p style="color:#666;font-size:11px;margin-top:32px;">Sprint together. Pete watches the room. No one talks.</p>
</div>
</body></html>
"""
            svc.send_email(
                to=[EmailRecipient(email=r["email"], name=r.get("name"))],
                subject=subject,
                html_content=html,
                tags=["sprint-sync", "ultradia"],
            )
    except Exception as e:
        logger.error(f"Sprint sync email fanout failed: {e}")


async def _create_virtual_commitment(
    user_id: str, sprint_slot: int, date_str: str, proposer_name: str, sync_id: str
) -> Optional[str]:
    """Create a lightweight commitment so the receiver shows up in the
    Sprint Room match engine without manual planning.

    Guard: if the user already has a non-sync commitment in this slot today,
    leave it alone, we never want to clobber a manually-planned task.
    """
    commit_id = f"sync_{sync_id}_{user_id}"
    # Skip if a non-sync commitment already exists for this user/slot/today.
    existing = await db.commitments.find_one(
        {
            "user_id": user_id,
            "sprint_slot": sprint_slot,
            "$or": [{"due": "Today"}, {"scheduled_date": date_str}],
            "source": {"$ne": "sprint_sync"},
            "completed": {"$ne": True},
        },
        {"_id": 0, "id": 1},
    )
    if existing:
        return existing.get("id")
    commitment = {
            "id": commit_id,
            "user_id": user_id,
            "title": f"Sprint with {proposer_name}",
            "description": "Auto-scheduled from a Sprint Sync invite.",
            "sprint_slot": sprint_slot,
            "priority": "medium",
            "due": "Today",
            "scheduled_date": date_str,
            "completed": False,
            "source": "sprint_sync",
            "sprint_sync_id": sync_id,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
    from services.commitment_allowance import create_commitment
    owner = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    await create_commitment(owner or {"user_id": user_id}, commitment, db)
    return commit_id


# -------- endpoints --------------------------------------------------------
@router.post("/api/sprint-syncs")
async def create_sprint_sync(body: CreateSyncBody, request: Request, background: BackgroundTasks):
    """Broadcast a sprint intent or send an RSVP invite to teammates."""
    user = await _get_user(request)
    team = await _require_team(user)
    tz_str = user.get("timezone") or "UTC"
    date_str = _today_in(tz_str)

    if body.sprint_slot not in SPRINT_WINDOWS:
        raise HTTPException(status_code=400, detail="Unknown sprint slot")

    member_ids = [uid for uid in team.get("member_user_ids", []) if uid != user["user_id"]]
    if not member_ids:
        raise HTTPException(status_code=400, detail="You have no teammates to sync with yet.")

    sync_id = uuid.uuid4().hex
    sync_doc = {
        "sync_id": sync_id,
        "team_id": team["team_id"],
        "proposer_user_id": user["user_id"],
        "proposer_name": user.get("name") or (user.get("email") or "").split("@")[0],
        "mode": body.mode,
        "sprint_slot": body.sprint_slot,
        "date": date_str,
        "proposed_start": body.proposed_start,
        "message": (body.message or "").strip() or None,
        "expires_at": _slot_end_iso(date_str, body.sprint_slot, tz_str),
        "status": "active",
        "responses": [],
        "recipient_user_ids": member_ids,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.sprint_syncs.insert_one(sync_doc)

    # Make sure the proposer also has a commitment for this slot today, so
    # the Sprint Room CTA can fire from the proposer's side too.
    await _create_virtual_commitment(
        user["user_id"], body.sprint_slot, date_str, sync_doc["proposer_name"], sync_id
    )

    # Pull recipient docs for email fanout
    recipients = await db.users.find(
        {"user_id": {"$in": member_ids}, "email": {"$ne": None}},
        {"_id": 0, "user_id": 1, "email": 1, "name": 1, "notifications": 1},
    ).to_list(length=None)
    # Honor a notifications.sprint_sync opt-out if the user has explicitly disabled it.
    recipients = [r for r in recipients if r.get("notifications", {}).get("sprint_sync") is not False]

    background.add_task(_send_sync_emails, sync_doc, user, recipients)

    sync_doc.pop("_id", None)
    return {"ok": True, "sync": sync_doc, "emailed_count": len(recipients)}


@router.get("/api/sprint-syncs/today")
async def list_today_sprint_syncs(request: Request):
    """List today's active sprint syncs visible to the current user
    (either as proposer or as recipient)."""
    user = await _get_user(request)
    team = await _require_team(user)
    date_str = _today_in(user.get("timezone") or "UTC")

    cursor = db.sprint_syncs.find(
        {
            "team_id": team["team_id"],
            "date": date_str,
            "status": "active",
            "$or": [
                {"proposer_user_id": user["user_id"]},
                {"recipient_user_ids": user["user_id"]},
            ],
        },
        {"_id": 0},
    ).sort("created_at", -1)
    docs = await cursor.to_list(length=200)

    # Decorate each doc with "my_response" so the FE can render the right CTA.
    for d in docs:
        my = next((r for r in d.get("responses", []) if r.get("user_id") == user["user_id"]), None)
        d["my_response"] = my.get("status") if my else None
        d["is_proposer"] = d["proposer_user_id"] == user["user_id"]
        # Counts roll up nicely on the FE widget
        d["in_count"] = sum(1 for r in d.get("responses", []) if r.get("status") == "in")
        d["out_count"] = sum(1 for r in d.get("responses", []) if r.get("status") == "out")
    return {"syncs": docs}


@router.post("/api/sprint-syncs/{sync_id}/respond")
async def respond_to_sprint_sync(sync_id: str, body: RespondBody, request: Request):
    """Accept / decline / maybe on a sprint sync. On 'in', auto-schedules a
    commitment for the receiver at the proposed sprint slot."""
    user = await _get_user(request)
    sync = await db.sprint_syncs.find_one({"sync_id": sync_id}, {"_id": 0})
    if not sync:
        raise HTTPException(status_code=404, detail="Sprint sync not found.")
    if sync["status"] != "active":
        raise HTTPException(status_code=409, detail="This sync is closed.")
    if user["user_id"] not in sync.get("recipient_user_ids", []) and user["user_id"] != sync["proposer_user_id"]:
        raise HTTPException(status_code=403, detail="Not a recipient of this sync.")

    # Upsert this user's response atomically using an aggregation pipeline
    # so a process crash mid-respond can't leave the user without a row.
    now_iso = datetime.now(timezone.utc).isoformat()
    response = {
        "user_id": user["user_id"],
        "name": user.get("name") or (user.get("email") or "").split("@")[0],
        "status": body.status,
        "responded_at": now_iso,
    }
    await db.sprint_syncs.update_one(
        {"sync_id": sync_id},
        [{
            "$set": {
                "responses": {
                    "$concatArrays": [
                        {"$filter": {
                            "input": {"$ifNull": ["$responses", []]},
                            "as": "r",
                            "cond": {"$ne": ["$$r.user_id", user["user_id"]]},
                        }},
                        [response],
                    ]
                }
            }
        }],
    )

    commitment_id = None
    if body.status == "in":
        commitment_id = await _create_virtual_commitment(
            user["user_id"], sync["sprint_slot"], sync["date"],
            sync.get("proposer_name", "your teammate"), sync_id,
        )
    elif body.status == "out":
        # Clean up any virtual commitment we may have created on a prior "in".
        await db.commitments.delete_one({
            "id": f"sync_{sync_id}_{user['user_id']}",
            "source": "sprint_sync",
        })

    return {"ok": True, "my_response": body.status, "commitment_id": commitment_id}


@router.post("/api/sprint-syncs/{sync_id}/close")
async def close_sprint_sync(sync_id: str, request: Request):
    """Proposer can close their own sync (admin can close any)."""
    user = await _get_user(request)
    sync = await db.sprint_syncs.find_one({"sync_id": sync_id}, {"_id": 0})
    if not sync:
        raise HTTPException(status_code=404, detail="Sprint sync not found.")
    if sync["proposer_user_id"] != user["user_id"] and not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Only the proposer can close this sync.")
    await db.sprint_syncs.update_one(
        {"sync_id": sync_id},
        {"$set": {"status": "closed", "closed_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True}

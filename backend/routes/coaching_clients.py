"""Member coaching requests and private admin coaching workbench."""
from __future__ import annotations

import os
import re
import tempfile
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Request, UploadFile, File
from fastapi.responses import Response
from pydantic import BaseModel

from services.coaching_summary import generate_summary, CoachingSummaryError, validate_summary
from services.transcript_extraction import (
    MAX_UPLOAD_BYTES,
    TranscriptExtractionError,
    extract_transcript,
)

router = APIRouter(prefix="/api", tags=["coaching"])
_db = None
_get_user = None
_verify_admin = None


def init_coaching_router(db_handle, get_user, verify_admin):
    global _db, _get_user, _verify_admin
    _db, _get_user, _verify_admin = db_handle, get_user, verify_admin


def _public(row):
    return {k: v for k, v in row.items() if k != "_id" and not k.startswith("transcript")}


class Action(BaseModel):
    action_item_id: Optional[str] = None
    title: str
    description: Optional[str] = None
    owner: str = "client"
    due: Optional[str] = None


class DraftEdits(BaseModel):
    content: dict


class ApproveItems(BaseModel):
    selected_action_numbers: list[int]


@router.get("/coaching/status")
async def coaching_status(request: Request):
    user = await _get_user(request)
    req = await _db.coaching_client_requests.find_one(
        {"user_id": user["user_id"]}, {"_id": 0}, sort=[("created_at", -1)]
    )
    active = bool(user.get("coaching_client_active") or user.get("coaching_status") == "active" or user.get("coach_id"))
    status = "active" if active else ("pending" if req and req.get("status") == "pending" else "none")
    return {"active": active, "status": status, "request": _public(req) if req else None}


@router.post("/coaching/status/request")
async def request_coaching(request: Request):
    user = await _get_user(request)
    if user.get("coaching_client_active") or user.get("coaching_status") == "active" or user.get("coach_id"):
        return {"status": "active", "request": None}
    now = datetime.now(timezone.utc)
    existing = await _db.coaching_client_requests.find_one(
        {"user_id": user["user_id"], "status": "pending"}, {"_id": 0}
    )
    if existing:
        return {"status": "pending", "request": _public(existing)}
    row = {"request_id": f"ccr_{uuid.uuid4().hex}", "user_id": user["user_id"],
           "email": user.get("email"), "name": user.get("name"), "status": "pending",
           "created_at": now, "updated_at": now}
    try:
        await _db.coaching_client_requests.insert_one(row)
    except Exception:
        # A partial unique index protects the one-pending-request invariant
        # across concurrent browser retries.
        existing = await _db.coaching_client_requests.find_one(
            {"user_id": user["user_id"], "status": "pending"}, {"_id": 0}
        )
        if existing:
            return {"status": "pending", "request": _public(existing)}
        raise
    try:
        from emails import schedule_admin_coaching_client_request
        schedule_admin_coaching_client_request(
            {"name": row.get("name"), "email": row.get("email")},
            row["request_id"],
        )
    except Exception:
        # Admin delivery is best-effort and must never block the member request.
        pass
    return {"status": "pending", "request": _public(row)}


@router.get("/admin/coaching-clients")
async def list_coaching_clients(request: Request):
    await _verify_admin(request)
    request_projection = {"_id": 0, "request_id": 1, "user_id": 1, "name": 1,
                          "email": 1, "status": 1, "created_at": 1, "updated_at": 1}
    pending = await _db.coaching_client_requests.find({"status": "pending"}, request_projection).to_list(200)
    projection = {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1,
                  "coaching_status": 1, "coaching_client_active": 1,
                  "coaching_started_at": 1, "coaching_access_end_date": 1,
                  "coach_id": 1, "coaching_entitlement": 1,
                  "subscription_tier": 1, "subscription_status": 1}
    active = await _db.users.find({"$or": [{"coaching_client_active": True}, {"coaching_status": "active"}]},
                                  projection).to_list(200)
    return {"pending_requests": pending, "active_clients": active}


@router.post("/admin/coaching-clients/requests/{request_id}/{decision}")
async def decide_coaching_client(request_id: str, decision: str, request: Request):
    admin = await _verify_admin(request)
    if decision not in {"approve", "decline"}:
        raise HTTPException(400, "Decision must be approve or decline")
    row = await _db.coaching_client_requests.find_one({"request_id": request_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Request not found")
    now = datetime.now(timezone.utc)
    status = "approved" if decision == "approve" else "declined"
    result = await _db.coaching_client_requests.update_one(
        {"request_id": request_id, "status": "pending"},
        {"$set": {"status": status, "reviewed_at": now, "reviewed_by": admin.get("user_id")}},
    )
    if not result.modified_count:
        current = await _db.coaching_client_requests.find_one({"request_id": request_id}, {"_id": 0})
        if not current:
            raise HTTPException(404, "Request not found")
        return {"ok": True, "status": current.get("status")}
    if decision == "approve":
        fields = {"coaching_client_active": True, "customer_designation": "coaching_client",
                  "coaching_status": "active", "coaching_started_at": now.isoformat(),
                  "coaching_request_id": request_id, "coaching_approved_by": admin.get("user_id")}
        user = await _db.users.find_one({"user_id": row["user_id"]}, {"_id": 0}) or {}
        # Complimentary entitlement is separate from billing and never overwrites paid.
        paid = bool(user.get("stripe_subscription_id")) or (
            user.get("subscription_status") == "active" and
            user.get("subscription_tier") not in {"free", "trial", None}
        )
        if not paid:
            fields.update({
                "coaching_entitlement": "complimentary",
                "subscription_tier": "coaching",
                "subscription_status": "active",
                "is_permanent_member": True,
                "trial_expires_at": None,
                "trial_ends_at": None,
            })
        await _db.users.update_one({"user_id": row["user_id"]}, {"$set": fields})
    return {"ok": True, "status": status}


def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", name or "transcript")[:80]


def _client_owned_action(item: dict, client_name: str) -> bool:
    owner = str(item.get("owner") or "").strip().lower()
    normalized_name = client_name.strip().lower()
    allowed_owners = {"client", "client-owned", normalized_name}
    if normalized_name:
        allowed_owners.add(normalized_name.split()[0])
    if owner not in allowed_owners:
        return False
    text = " ".join(
        str(item.get(field) or "").lower()
        for field in ("action", "owner", "due")
    )
    return not any(
        word in text
        for word in ("peter", "coach-owned", "billing", "invoice", "payment", "pay peter")
    )


def _validated_iso_date(value: str, *, required: bool) -> str:
    cleaned = (value or "").strip()
    if not cleaned and not required:
        return ""
    try:
        return datetime.strptime(cleaned, "%Y-%m-%d").date().isoformat()
    except ValueError as exc:
        raise HTTPException(400, "Dates must use YYYY-MM-DD") from exc


@router.post("/admin/coaching-clients/{user_id}/transcripts")
async def upload_transcript(user_id: str, request: Request, transcript: UploadFile = File(...),
                            brand: str = "ultradian", session_date: str = "",
                            next_session_date: str = ""):
    admin = await _verify_admin(request)
    from services.rate_limit import check_rate_limit
    await check_rate_limit(admin["user_id"], "coaching_summary", 10, 3600)
    client = await _db.users.find_one({"user_id": user_id, "$or": [
        {"coaching_client_active": True}, {"coaching_status": "active"}
    ]}, {"_id": 0})
    if not client:
        raise HTTPException(404, "Active coaching client not found")
    if brand not in {"ultradian", "fulton_grace"}:
        raise HTTPException(400, "Unknown coaching brand")
    filename = transcript.filename or "transcript.txt"
    session_date = _validated_iso_date(session_date, required=True)
    next_session_date = _validated_iso_date(next_session_date, required=False)
    try:
        raw = await transcript.read(MAX_UPLOAD_BYTES + 1)
        transcript_text = extract_transcript(filename, raw)
    except TranscriptExtractionError as exc:
        status = 413 if "too large" in str(exc).lower() or "safe processing limit" in str(exc).lower() else 422
        raise HTTPException(status, str(exc)) from exc
    finally:
        await transcript.close()
    transcript_id = f"tr_{uuid.uuid4().hex}"
    await _db.coaching_transcripts.insert_one({
        "transcript_id": transcript_id, "user_id": user_id, "filename": _safe_name(filename),
        "content": transcript_text, "retention_expires_at": datetime.now(timezone.utc) + timedelta(days=30),
        "created_at": datetime.now(timezone.utc),
    })
    try:
        content = await generate_summary(transcript=transcript_text, brand=brand,
                                         client_name=client.get("name", ""),
                                         session_date=session_date, next_session_date=next_session_date)
    except Exception as exc:
        await _db.coaching_transcripts.delete_one({"transcript_id": transcript_id})
        if isinstance(exc, CoachingSummaryError):
            raise HTTPException(422, str(exc))
        raise HTTPException(503, "The coaching summary service is unavailable")
    draft = {"draft_id": f"csd_{uuid.uuid4().hex}", "user_id": user_id, "transcript_id": transcript_id,
             "brand": brand, "content": content, "status": "review", "model": os.environ.get(
                 "COACHING_SUMMARY_MODEL", "claude-sonnet-5-5"),
             "prompt_version": "coaching-summary-v1", "created_at": datetime.now(timezone.utc)}
    await _db.coaching_summary_drafts.insert_one(draft)
    return _public(draft)


@router.get("/admin/coaching-clients/{user_id}/drafts")
async def list_drafts(user_id: str, request: Request):
    await _verify_admin(request)
    return {"drafts": await _db.coaching_summary_drafts.find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1).to_list(100)}


@router.get("/admin/coaching-clients/drafts/{draft_id}")
async def get_draft(draft_id: str, request: Request):
    await _verify_admin(request)
    row = await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})
    if not row: raise HTTPException(404, "Draft not found")
    return row


@router.put("/admin/coaching-clients/drafts/{draft_id}")
async def edit_draft(draft_id: str, body: DraftEdits, request: Request):
    admin = await _verify_admin(request)
    row = await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})
    if not row: raise HTTPException(404, "Draft not found")
    transcript_row = await _db.coaching_transcripts.find_one({"transcript_id": row.get("transcript_id")}, {"content": 1})
    validate_summary(body.content, (transcript_row or {}).get("content", ""))
    await _db.coaching_summary_drafts.update_one({"draft_id": draft_id}, {"$set": {"content": body.content, "edited_at": datetime.now(timezone.utc), "edited_by": admin.get("user_id")}})
    return await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})


@router.post("/admin/coaching-clients/drafts/{draft_id}/approve")
async def approve_items(draft_id: str, body: ApproveItems, request: Request):
    admin = await _verify_admin(request)
    row = await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})
    if not row: raise HTTPException(404, "Draft not found")
    # Pilot actions must pass through member acceptance, including when an old
    # workbench tab is still open. Legacy clients outside the pilot are unchanged.
    from routes.coaching_week import pilot, membership
    pilot_org = await pilot(require_enabled=False)
    if pilot_org and await membership(pilot_org["organization_id"], row["user_id"]):
        raise HTTPException(409, "Use Weekly coaching to propose actions. The member must accept them first.")
    transcript_row = await _db.coaching_transcripts.find_one({"transcript_id": row.get("transcript_id")}, {"content": 1})
    try:
        validate_summary(row.get("content") or {}, (transcript_row or {}).get("content", ""))
    except Exception as exc:
        raise HTTPException(422, "Draft content must be valid before approval") from exc
    items = {int(x.get("n")): x for x in (row.get("content") or {}).get("action_items", [])}
    client = await _db.users.find_one({"user_id": row["user_id"]}, {"_id": 0})
    client_name = (client or {}).get("name", "").strip().lower()
    previously = set(row.get("approved_action_numbers") or [])
    selected = set(body.selected_action_numbers)
    if not selected.issubset(set(items)):
        raise HTTPException(400, "Unknown action item selected")
    made = []
    from services.google_tasks_sync import schedule_push_change
    for key in sorted(selected):
        if key in previously:
            continue
        item = items[key]
        owner = str(item.get("owner") or "").strip().lower()
        if not _client_owned_action(item, client_name):
            raise HTTPException(422, "Only client-owned action items may be approved")
        cid = f"coach_{draft_id}_{key}"
        doc = {"id": cid, "user_id": row["user_id"], "title": item["action"], "description": f"Coaching commitment. Definition of done: {item['action']}", "owner": item.get("owner"), "due": item.get("due"), "status": "pending", "completed": False, "source": "coaching_summary", "coaching_provenance": {"draft_id": draft_id, "approved_by": admin.get("user_id")}, "created_at": datetime.now(timezone.utc).isoformat(), "updated_at": datetime.now(timezone.utc).isoformat()}
        from services.commitment_allowance import create_commitment
        inserted = await create_commitment(
            client or {"user_id": row["user_id"]}, doc, _db
        )
        made.append(cid)
        if inserted:
            try: schedule_push_change(row["user_id"], cid, "create")
            except Exception: pass
    approved = sorted(previously | selected)
    await _db.coaching_summary_drafts.update_one({"draft_id": draft_id}, {"$set": {"approved_action_numbers": approved}})
    updated = await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})
    updated["created_commitment_ids"] = made
    return updated


@router.get("/admin/coaching-clients/drafts/{draft_id}/document")
async def download_docx(draft_id: str, request: Request):
    await _verify_admin(request)
    row = await _db.coaching_summary_drafts.find_one({"draft_id": draft_id}, {"_id": 0})
    if not row:
        raise HTTPException(404, "Draft not found")
    brand = row.get("brand", "ultradian")
    logo_dir = Path(__file__).parent.parent / "coaching_summary_skill" / "assets"
    try:
        from coaching_summary_skill.scripts.generate_doc import (
            build_document,
            validate_brand_assets,
            validate_no_em_dash,
        )
        from docx import Document
        validate_brand_assets(brand, logo_dir)
        with tempfile.TemporaryDirectory(prefix="upsprint-coaching-") as tmp:
            path = Path(tmp) / f"{_safe_name((row.get('content') or {}).get('client_name'))}_Session.docx"
            build_document(row["content"], brand, str(logo_dir), str(path))
            validate_no_em_dash(str(path))
            # Opening the package validates the ZIP/docx structure before response.
            Document(str(path))
            payload = path.read_bytes()
            return Response(payload, headers={"Content-Disposition": f'attachment; filename="{path.name}"'},
                            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    except HTTPException:
        raise
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(424, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(422, "The coaching document could not be generated") from exc

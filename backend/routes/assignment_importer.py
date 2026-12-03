"""Authenticated, privacy-preserving OneDay transcript assignment importer."""
from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo.errors import DuplicateKeyError

from db import db
from services.assignment_importer import AssignmentRow, generate_assignments
from services.rate_limit import check_rate_limit
from services.transcript_extraction import TranscriptExtractionError, extract_transcript

router = APIRouter(prefix="/api/commitments/import/assignments", tags=["assignment-import"])
_get_user = None
MAX_UPLOAD = 180_000
SUPPORTED_SUFFIXES = {".txt", ".docx", ".pdf"}


def init_assignment_importer_router(get_user_from_request):
    global _get_user
    _get_user = get_user_from_request


async def _member(request: Request) -> dict:
    if _get_user is None:
        raise HTTPException(503, "Assignment importer is unavailable")
    user = await _get_user(request)
    uid = user["user_id"]
    # OneDay has existed in more than one membership migration; accept only an
    # explicit active OneDay record, never a generic circle membership.
    checks = ("oneday_memberships", "cohort_memberships", "cohort_members", "circle_memberships")
    for collection in checks:
        record = await getattr(db, collection).find_one({"user_id": uid}, {"_id": 0})
        if record:
            status = str(record.get("status", record.get("member_status", "active"))).lower()
            cohort = str(
                record.get("cohort") or record.get("cohort_name")
                or record.get("cohort_id") or record.get("name") or ""
            ).lower()
            if status in {"active", "member"} and cohort == "oneday":
                return user
    if (
        user.get("oneday_member") is True
        or user.get("oneday_cohort_member") is True
        or str(user.get("oneday_cohort", "")).lower() == "oneday"
        or str(user.get("cohort", "")).lower() == "oneday"
    ):
        return user
    raise HTTPException(403, "This importer is available to OneDay members only")


def _fingerprint(user_id: str, row: dict[str, Any]) -> str:
    title = re.sub(r"\s+", " ", str(row.get("title") or "").strip().lower())
    due = re.sub(
        r"\s+", " ", str(row.get("deadline") or row.get("due") or "").strip().lower()
    )
    normalized = f"{title}\x1f{due}"
    return hashlib.sha256(f"{user_id}\x1e{normalized}".encode()).hexdigest()


async def _existing_fingerprints(user_id: str) -> set[str]:
    cursor = db.commitments.find(
        {"user_id": user_id},
        {"_id": 0, "title": 1, "description": 1, "due": 1, "deadline": 1},
    ).batch_size(500)
    fingerprints: set[str] = set()
    async for doc in cursor:
        fingerprints.add(_fingerprint(user_id, doc))
    return fingerprints


def _validate_suffix(filename: str) -> None:
    if Path(filename or "").suffix.lower() not in SUPPORTED_SUFFIXES:
        raise HTTPException(400, "Choose a TXT, DOCX, or PDF file")


class ApplyRow(AssignmentRow):
    model_config = ConfigDict(extra="ignore")
    row_id: str = Field(min_length=1, max_length=80)
    title: str | None = None
    description: str | None = None
    due: str | None = None
    deadline: str | None = None
    confidence: float | None = None
    source_excerpt: str | None = None


class ApplyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    draft_id: str = Field(min_length=8, max_length=100)
    idempotency_key: str = Field(min_length=8, max_length=120)
    rows: list[ApplyRow] = Field(max_length=50)


@router.post("/preview")
async def preview(request: Request, file: UploadFile = File(...)):
    user = await _member(request)
    _validate_suffix(file.filename or "")
    await check_rate_limit(user["user_id"], "assignment_importer", 10, 3600)
    raw = await file.read(MAX_UPLOAD + 1)
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(413, "Transcript file is too large")
    try:
        transcript = extract_transcript(file.filename or "", raw)
        rows = await generate_assignments(transcript)
    except TranscriptExtractionError as exc:
        raise HTTPException(400, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(502, str(exc)) from exc
    # Only rows and short excerpts are retained; raw upload/transcript never is.
    existing_fingerprints = await _existing_fingerprints(user["user_id"])
    seen_fingerprints: set[str] = set()
    for row in rows:
        row["row_id"] = f"row_{uuid.uuid4().hex}"
        fingerprint = _fingerprint(user["user_id"], row)
        row["duplicate_warning"] = fingerprint in existing_fingerprints or fingerprint in seen_fingerprints
        row["import_fingerprint"] = fingerprint
        seen_fingerprints.add(fingerprint)
    draft_id = f"assignment_draft_{uuid.uuid4().hex}"
    await db.assignment_import_drafts.insert_one({
        "draft_id": draft_id, "user_id": user["user_id"], "rows": rows,
        "status": "preview", "expires_at": datetime.now(timezone.utc) + timedelta(hours=2),
        "created_at": datetime.now(timezone.utc),
    })
    return {"draft_id": draft_id, "rows": rows, "expires_at": (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()}


@router.post("/apply")
async def apply(request: Request, payload: ApplyRequest):
    user = await _member(request)
    draft = await db.assignment_import_drafts.find_one(
        {"draft_id": payload.draft_id, "user_id": user["user_id"]}, {"_id": 0},
    )
    if not draft or draft.get("expires_at") <= datetime.now(timezone.utc):
        raise HTTPException(404, "Assignment draft not found or expired")
    if draft.get("idempotency_key") == payload.idempotency_key and draft.get("apply_result"):
        return draft["apply_result"]
    if draft.get("status") == "applying":
        raise HTTPException(409, "This assignment import is already being applied; retry with the same idempotency key")
    draft_rows = {row.get("row_id"): row for row in draft.get("rows", [])}
    selected = []
    for row in payload.rows:
        if row.row_id not in draft_rows:
            raise HTTPException(400, "Rows must come from this draft")
        edited = draft_rows[row.row_id].copy()
        edited.update({key: value for key, value in row.model_dump(exclude={"row_id"}).items() if value is not None})
        # Source evidence and confidence belong to the AI preview and cannot be
        # forged by editing the commitment fields.
        edited["source_excerpt"] = draft_rows[row.row_id]["source_excerpt"]
        edited["confidence"] = draft_rows[row.row_id]["confidence"]
        edited = {
            key: edited.get(key)
            for key in ("title", "description", "due", "deadline", "confidence", "source_excerpt")
        }
        try:
            edited = AssignmentRow.model_validate(edited).model_dump()
        except Exception as exc:
            raise HTTPException(422, "Edited assignment row is invalid") from exc
        fp = _fingerprint(user["user_id"], edited)
        selected.append((edited, fp))
    if len({row.row_id for row in payload.rows}) != len(payload.rows):
        raise HTTPException(400, "Rows must come from this draft")
    docs = []
    selected_fingerprints: set[str] = set()
    for row, fp in selected:
        if fp in selected_fingerprints:
            continue
        selected_fingerprints.add(fp)
        docs.append({
            "id": f"commit_{fp[:32]}", "user_id": user["user_id"], "title": row["title"],
            "description": row["description"], "due": row["due"], "deadline": row["deadline"],
            "priority": "Med", "category": "admin", "completed": False,
            "import_fingerprint": fp, "source": "oneday_assignment_import",
            "source_metadata": {"provider": "OneDay", "draft_id": payload.draft_id},
            "created_at": datetime.now(timezone.utc).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })
    claim = await db.assignment_import_drafts.update_one(
        {"draft_id": payload.draft_id, "user_id": user["user_id"], "status": "preview"},
        {"$set": {"status": "applying", "idempotency_key": payload.idempotency_key}},
    )
    if claim.modified_count != 1:
        existing = await db.assignment_import_drafts.find_one(
            {"draft_id": payload.draft_id, "user_id": user["user_id"],
             "idempotency_key": payload.idempotency_key, "status": "applied"}, {"_id": 0}
        )
        if existing and existing.get("apply_result"):
            return existing["apply_result"]
        raise HTTPException(409, "This assignment import is already being applied")
    imported = 0
    imported_ids = []
    try:
        existing_fingerprints = await _existing_fingerprints(user["user_id"])
        for doc in docs:
            if doc["import_fingerprint"] in existing_fingerprints:
                continue
            try:
                from services.commitment_allowance import create_commitment
                await create_commitment(user, doc, db)
                imported += 1
                imported_ids.append(doc["id"])
                existing_fingerprints.add(doc["import_fingerprint"])
            except DuplicateKeyError:
                continue
        result = {"imported_count": imported, "skipped_count": len(selected) - imported, "imported_ids": imported_ids}
        await db.assignment_import_drafts.update_one(
            {"draft_id": payload.draft_id, "user_id": user["user_id"], "status": "applying",
             "idempotency_key": payload.idempotency_key},
            {"$set": {"status": "applied", "apply_result": result, "applied_at": datetime.now(timezone.utc)}},
        )
        return result
    except Exception:
        # Inserts are deterministic and therefore safe to retry after releasing
        # the claim on standalone Mongo.
        await db.assignment_import_drafts.update_one(
            {"draft_id": payload.draft_id, "user_id": user["user_id"], "status": "applying",
             "idempotency_key": payload.idempotency_key}, {"$set": {"status": "preview"}}
        )
        raise
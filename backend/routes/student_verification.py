"""
Student verification (SheerID), third-party gating for the $10/mo Student tier
and the students-only "Study Hall" live room.

Flow:
  1. Frontend launches the SheerID hosted verification (JS library / iframe) using
     the public `program_id` returned by GET /status.
  2. When SheerID reports success, the frontend POSTs the `verification_id` to
     POST /confirm.
  3. The server independently re-fetches that verification from SheerID's REST API
     (GET /rest/v2/verification/{id}, Bearer auth) and trusts ONLY that response,
     never client-supplied status. If `currentStep == "success"`, the user is
     marked verified for STUDENT_VERIFICATION_DAYS.

PII: we persist only the verification_id + status/timestamps. SheerID holds the
underlying documents and personal data.

503-safe: when SHEERID_ACCESS_TOKEN / SHEERID_PROGRAM_ID are absent (e.g. dev),
GET /status returns `configured: false` (200) and POST /confirm returns 503, so
the rest of the app keeps working without credentials.
"""

from __future__ import annotations

import os
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt
import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from models.schemas import is_verified_student

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/student-verification", tags=["student-verification"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]

SHEERID_ACCESS_TOKEN = os.environ.get("SHEERID_ACCESS_TOKEN")
SHEERID_PROGRAM_ID = os.environ.get("SHEERID_PROGRAM_ID")
SHEERID_BASE_URL = os.environ.get("SHEERID_BASE_URL", "https://services.sheerid.com").rstrip("/")

# How long a successful student verification is honored before re-verification.
STUDENT_VERIFICATION_DAYS = 365


# ---- helpers ----------------------------------------------------------------
def _is_configured() -> bool:
    return bool(SHEERID_ACCESS_TOKEN and SHEERID_PROGRAM_ID)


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


def _public_verification(user: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Sanitized view of the user's stored verification (no third-party PII)."""
    v = user.get("student_verification")
    if not isinstance(v, dict):
        return None
    return {
        "provider": v.get("provider"),
        "verified_at": v.get("verified_at"),
        "expires_at": v.get("expires_at"),
    }


async def _fetch_sheerid_verification(verification_id: str) -> Dict[str, Any]:
    """
    Server-side fetch of a SheerID verification by id. The returned JSON is the
    ONLY source of truth for whether the user is a verified student.
    """
    url = f"{SHEERID_BASE_URL}/rest/v2/verification/{verification_id}"
    headers = {
        "Authorization": f"Bearer {SHEERID_ACCESS_TOKEN}",
        "Accept": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, headers=headers)
    except httpx.HTTPError as e:
        logger.warning("SheerID request failed: %s", e)
        raise HTTPException(status_code=502, detail="Could not reach the verification provider. Try again.")

    if resp.status_code == 404:
        raise HTTPException(status_code=404, detail="Verification not found.")
    if resp.status_code in (401, 403):
        logger.error("SheerID auth rejected (status %s)", resp.status_code)
        raise HTTPException(status_code=502, detail="Verification provider rejected the request.")
    if resp.status_code >= 400:
        logger.warning("SheerID unexpected status %s: %s", resp.status_code, resp.text[:300])
        raise HTTPException(status_code=502, detail="Verification provider error. Try again.")

    try:
        return resp.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="Verification provider returned an unreadable response.")


# ---- models -----------------------------------------------------------------
class ConfirmRequest(BaseModel):
    verification_id: str = Field(..., min_length=1, max_length=128)


# ---- routes -----------------------------------------------------------------
@router.get("/status")
async def get_status(request: Request):
    """
    Current verification config + this user's effective verification state.
    Always 200 (even when unconfigured) so the frontend can render a graceful
    "coming soon" state in dev.
    """
    user = await _get_user(request)
    return {
        "configured": _is_configured(),
        "program_id": SHEERID_PROGRAM_ID if _is_configured() else None,
        "verified": is_verified_student(user),
        "verification": _public_verification(user),
    }


@router.post("/confirm")
async def confirm(request: Request, body: ConfirmRequest):
    """
    Confirm a completed SheerID verification and mark the user verified.
    Trusts only SheerID's own API response, never the client.
    """
    if not _is_configured():
        raise HTTPException(status_code=503, detail="Student verification is not configured yet.")

    user = await _get_user(request)
    verification_id = body.verification_id.strip()
    if not verification_id:
        raise HTTPException(status_code=400, detail="A verification id is required.")

    # Anti-replay: a verification id may only ever belong to one account.
    existing = await db.users.find_one(
        {"student_verification.verification_id": verification_id, "user_id": {"$ne": user["user_id"]}},
        {"_id": 0, "user_id": 1},
    )
    if existing:
        raise HTTPException(status_code=409, detail="This verification has already been used by another account.")

    result = await _fetch_sheerid_verification(verification_id)
    current_step = (result.get("currentStep") or "").lower()
    if current_step != "success":
        raise HTTPException(
            status_code=400,
            detail="Verification is not complete yet. Finish the steps with our verification partner and try again.",
        )

    # Ensure the verification belongs to OUR student program, guards against a
    # SheerID account that also hosts other programs (teacher/military/etc.).
    program_id_in_result = result.get("programId")
    if program_id_in_result and program_id_in_result != SHEERID_PROGRAM_ID:
        logger.warning(
            "Rejecting verification %s: program %s != configured %s",
            verification_id, program_id_in_result, SHEERID_PROGRAM_ID,
        )
        raise HTTPException(status_code=403, detail="This verification is not valid for the student program.")

    now = datetime.now(timezone.utc)
    verification = {
        "provider": "sheerid",
        "verification_id": verification_id,
        "verified_at": now.isoformat(),
        "expires_at": (now + timedelta(days=STUDENT_VERIFICATION_DAYS)).isoformat(),
    }
    try:
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"student_verified": True, "student_verification": verification}},
        )
    except DuplicateKeyError:
        # Race: another account claimed this verification_id between our check and
        # the write. The partial unique index is the source of truth.
        raise HTTPException(status_code=409, detail="This verification has already been used by another account.")

    return {
        "verified": True,
        "verification": {
            "provider": verification["provider"],
            "verified_at": verification["verified_at"],
            "expires_at": verification["expires_at"],
        },
    }

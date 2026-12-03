"""
Meeting Reports API: private, role-scoped endpoints.

ENDPOINTS
=========
  GET  /api/meeting-reports
       Returns report summaries the current user is authorized to see.
       Never exposes authorized_user_ids, transcript text, or email addresses.

  GET  /api/meeting-reports/{report_id}
       Returns full report detail.  Transcript text is included ONLY when:
         - A non-expired `meeting_transcripts` doc exists for this report's
           recording, AND
         - current user is in that transcript's authorized_user_ids.

  GET  /api/meeting-reports/digest-settings
       Returns the calling team's digest cadence (daily|weekly|monthly).
       Any authenticated team member may read.

  PUT  /api/meeting-reports/digest-settings
       Update cadence.  Only organization leaders or group facilitators may
       PUT (403 for others).

  GET/PUT /api/meeting-reports/brand-profile
       Read or save one approved organization/group report brand profile.
       Only paid organization leaders and facilitators of that group may manage.

No public/share routes are provided.  All projections are privacy-safe
(no email addresses, no authorized_user_ids, no raw transcript unless the
user is explicitly in the transcript authorized list).
"""

from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import jwt
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

from db import db
from services.report_brand_assets import (
    ReportBrandAssetError,
    ReportBrandAssetStorageError,
    delete_brand_logo,
    load_brand_logo,
    normalize_uploaded_logo,
    store_brand_logo,
    valid_asset_id,
)
from services.meeting_reports import (
    resolve_reporting_context,
    get_digest_settings,
    set_digest_settings,
    _safe_report_summary,
    _safe_report_detail,
    current_user_can_access_report,
    editable_report_brand_targets,
    normalize_report_logo_url,
    resolve_report_brand_profile,
    validate_report_brand_profile,
    _stored_report_brand_profile,
    DIGEST_CADENCES,
    DEFAULT_CADENCE,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/meeting-reports", tags=["meeting_reports"])

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
REPORT_BRAND_ASSET_BASE_URL = os.environ.get(
    "REPORT_BRAND_ASSET_BASE_URL",
    "https://ultradians.com",
).rstrip("/")


# ---------------------------------------------------------------------------
# Auth helpers (mirrors teams.py pattern)
# ---------------------------------------------------------------------------

async def _get_user(request: Request) -> Dict[str, Any]:
    """Decode JWT from Authorization header or cookies.  Raises 401 on failure."""
    auth = request.headers.get("Authorization", "")
    bearer: Optional[str] = None
    if auth.startswith("Bearer "):
        candidate = auth.split(" ", 1)[1].strip()
        if candidate and candidate.lower() not in ("null", "undefined"):
            bearer = candidate

    if bearer:
        try:
            payload = jwt.decode(bearer, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = payload.get("user_id")
            if uid:
                user = await db.users.find_one({"user_id": uid}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass

    auth_token = request.cookies.get("auth_token")
    if auth_token:
        try:
            payload = jwt.decode(auth_token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            uid = payload.get("user_id")
            if uid:
                user = await db.users.find_one({"user_id": uid}, {"_id": 0})
                if user:
                    return user
        except jwt.PyJWTError:
            pass

    raise HTTPException(status_code=401, detail="Authentication required")


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------

class DigestSettingsUpdate(BaseModel):
    cadence: str  # daily | weekly | monthly


class ReportBrandProfileUpdate(BaseModel):
    enabled: bool = True
    display_name: str = Field(..., min_length=1, max_length=80)
    logo_url: Optional[str] = Field(default=None, max_length=1024)
    visual_treatment: str = "warm"

    @field_validator("logo_url")
    @classmethod
    def validate_logo_url(cls, value: Optional[str]) -> Optional[str]:
        try:
            return normalize_report_logo_url(value)
        except ValueError as exc:
            raise ValueError(str(exc)) from exc

    @field_validator("visual_treatment")
    @classmethod
    def validate_treatment(cls, value: str) -> str:
        treatment = (value or "").strip().lower()
        if treatment not in {"warm", "forest", "slate"}:
            raise ValueError("Visual treatment must be warm, forest, or slate")
        return treatment


def _brand_target(
    context: Dict[str, Any],
    user_id: str,
    scope: str,
    group_id: Optional[str],
) -> Dict[str, Any]:
    requested_scope = (scope or "").strip().lower()
    for target in editable_report_brand_targets(context, user_id):
        if target["scope"] != requested_scope:
            continue
        if requested_scope == "organization" or (
            target.get("group_id") == group_id
        ):
            return target
    raise HTTPException(
        status_code=403,
        detail="You cannot manage branding for this report group",
    )


def _brand_logo_url(asset_id: str) -> str:
    return (
        f"{REPORT_BRAND_ASSET_BASE_URL}/api/meeting-reports/"
        f"brand-logos/{asset_id}.webp"
    )


# ---------------------------------------------------------------------------
# Routes: fixed paths MUST be declared before /{report_id}
# ---------------------------------------------------------------------------

@router.post("/brand-logos")
async def upload_brand_logo_endpoint(
    request: Request,
    file: UploadFile = File(...),
    scope: str = "organization",
    group_id: Optional[str] = None,
):
    """Upload a safe raster logo for a report-brand target the caller manages."""
    user = await _get_user(request)
    context = await resolve_reporting_context(
        user,
        requested_group_id=group_id if scope == "group" else None,
    )
    team = context.get("team") or {}
    if not team:
        raise HTTPException(status_code=403, detail="You are not a member of a team")
    target = _brand_target(context, user["user_id"], scope, group_id)

    try:
        raw = await file.read()
        normalized, content_type = normalize_uploaded_logo(raw, file.content_type)
    except ReportBrandAssetError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        await file.close()

    try:
        asset_id, object_name = await store_brand_logo(
            team_id=team["team_id"],
            image_bytes=normalized,
        )
    except ReportBrandAssetStorageError as exc:
        logger.warning(
            "Report brand logo upload failed: %s",
            type(exc.__cause__).__name__,
        )
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    asset = {
        "asset_id": asset_id,
        "object_name": object_name,
        "team_id": team["team_id"],
        "scope": target["scope"],
        "group_id": target.get("group_id"),
        "content_type": content_type,
        "byte_size": len(normalized),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by_user_id": user["user_id"],
    }
    try:
        await db.report_brand_assets.insert_one(asset)
    except Exception as exc:
        await delete_brand_logo(object_name)
        logger.warning("Report brand logo metadata save failed: %s", type(exc).__name__)
        raise HTTPException(
            status_code=503,
            detail="Logo upload is unavailable right now",
        ) from exc

    return {
        "logo_url": _brand_logo_url(asset_id),
        "asset_id": asset_id,
        "content_type": content_type,
    }


@router.get("/brand-logos/{asset_id}.webp", include_in_schema=False)
async def get_brand_logo_endpoint(asset_id: str):
    """Serve an opaque, public logo URL for archive previews and email clients."""
    if not valid_asset_id(asset_id):
        raise HTTPException(status_code=404, detail="Logo not found")
    asset = await db.report_brand_assets.find_one(
        {"asset_id": asset_id},
        {"_id": 0, "object_name": 1, "content_type": 1},
    )
    if not asset or not asset.get("object_name"):
        raise HTTPException(status_code=404, detail="Logo not found")
    try:
        data = await load_brand_logo(asset["object_name"])
    except ReportBrandAssetStorageError:
        raise HTTPException(status_code=404, detail="Logo not found")
    return Response(
        content=data,
        media_type=asset.get("content_type") or "image/webp",
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/digest-settings")
async def get_digest_settings_endpoint(request: Request):
    """Return the digest cadence for the current user's team.
    Any authenticated team member may read.
    """
    user = await _get_user(request)
    team_id = user.get("team_id")
    if not team_id:
        return {
            "cadence": DEFAULT_CADENCE,
            "team_id": None,
            "can_manage": False,
        }
    context = await resolve_reporting_context(user)
    can_manage = bool(context.get("is_facilitator") or context.get("is_leader"))
    settings = await get_digest_settings(user["user_id"], team_id)
    # Never expose internal fields; return only public-safe fields.
    return {
        "cadence": settings.get("cadence") or DEFAULT_CADENCE,
        "team_id": team_id,
        "can_manage": can_manage,
    }


@router.put("/digest-settings")
async def update_digest_settings_endpoint(request: Request, payload: DigestSettingsUpdate):
    """Update the digest cadence.  Only organization leaders or facilitators may PUT."""
    user = await _get_user(request)
    cadence = (payload.cadence or "").strip().lower()
    if cadence not in DIGEST_CADENCES:
        raise HTTPException(
            status_code=400,
            detail=f"cadence must be one of: {', '.join(DIGEST_CADENCES)}",
        )

    team_id = user.get("team_id")
    if not team_id:
        raise HTTPException(status_code=403, detail="You are not a member of a team")

    # Validate role: only leaders or facilitators may change digest settings.
    context = await resolve_reporting_context(user)
    if not context.get("is_facilitator") and not context.get("is_leader"):
        raise HTTPException(
            status_code=403,
            detail="Only organization leaders or facilitators may update digest settings",
        )

    result = await set_digest_settings(user["user_id"], team_id, cadence)
    return {"cadence": result.get("cadence"), "team_id": team_id}


@router.get("/brand-profile")
async def get_brand_profile_endpoint(
    request: Request,
    scope: str = "organization",
    group_id: Optional[str] = None,
):
    """Return one editable profile and its effective preview for an authorized target."""
    user = await _get_user(request)
    context = await resolve_reporting_context(
        user,
        requested_group_id=group_id if scope == "group" else None,
    )
    team = context.get("team") or {}
    if not team:
        raise HTTPException(status_code=403, detail="You are not a member of a team")
    target = _brand_target(context, user["user_id"], scope, group_id)
    stored = _stored_report_brand_profile(
        team,
        target["scope"],
        target.get("group_id"),
    )
    effective = resolve_report_brand_profile(
        team,
        target.get("group_id") if target["scope"] == "group" else None,
    )
    editable = {
        "enabled": bool(stored and stored.get("enabled") is not False),
        "display_name": (
            (stored or {}).get("display_name")
            or effective.get("display_name")
            or target["label"]
        ),
        "logo_url": (
            (stored or {}).get("logo_url")
            if stored
            else effective.get("logo_url")
        ),
        "visual_treatment": (
            (stored or {}).get("visual_treatment")
            or effective.get("visual_treatment")
            or "warm"
        ),
        "configured": stored is not None,
    }
    return {
        "target": target,
        "profile": editable,
        "effective_profile": effective,
    }


@router.put("/brand-profile")
async def update_brand_profile_endpoint(
    request: Request,
    payload: ReportBrandProfileUpdate,
    scope: str = "organization",
    group_id: Optional[str] = None,
):
    """Persist approved report branding for one organization or facilitated group."""
    user = await _get_user(request)
    context = await resolve_reporting_context(
        user,
        requested_group_id=group_id if scope == "group" else None,
    )
    team = context.get("team") or {}
    if not team:
        raise HTTPException(status_code=403, detail="You are not a member of a team")
    target = _brand_target(context, user["user_id"], scope, group_id)
    try:
        clean = validate_report_brand_profile(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    stored = {
        **clean,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "updated_by_user_id": user["user_id"],
    }
    if target["scope"] == "organization":
        await db.teams.update_one(
            {"team_id": team["team_id"]},
            {"$set": {
                "report_branding.organization": stored,
                "updated_at": stored["updated_at"],
            }},
        )
        updated_team = {
            **team,
            "report_branding": {
                **(team.get("report_branding") or {}),
                "organization": stored,
            },
        }
    else:
        group_entry = {
            **stored,
            "group_id": target["group_id"],
        }
        # A pipeline replaces the selected group profile atomically without
        # allowing client-provided group IDs to become Mongo dotted paths.
        await db.teams.update_one(
            {"team_id": team["team_id"]},
            [{
                "$set": {
                    "report_branding.groups": {
                        "$concatArrays": [
                            {
                                "$filter": {
                                    "input": {
                                        "$ifNull": [
                                            "$report_branding.groups",
                                            [],
                                        ]
                                    },
                                    "as": "profile",
                                    "cond": {
                                        "$ne": [
                                            "$$profile.group_id",
                                            target["group_id"],
                                        ]
                                    },
                                }
                            },
                            [group_entry],
                        ]
                    },
                    "updated_at": stored["updated_at"],
                }
            }],
        )
        branding = team.get("report_branding") or {}
        updated_team = {
            **team,
            "report_branding": {
                **branding,
                "groups": [
                    item
                    for item in (branding.get("groups") or [])
                    if item.get("group_id") != target["group_id"]
                ] + [group_entry],
            },
        }
    effective = resolve_report_brand_profile(
        updated_team,
        target.get("group_id") if target["scope"] == "group" else None,
    )
    return {
        "target": target,
        "profile": {
            **clean,
            "configured": True,
        },
        "effective_profile": effective,
    }


@router.get("")
async def list_reports(request: Request, group_id: Optional[str] = None):
    """Return report summaries the current user is authorized to see.

    Query parameter:
      group_id (optional): filter to a specific group (validated server-side).
    """
    user = await _get_user(request)
    uid = user.get("user_id") or ""
    context = await resolve_reporting_context(user, requested_group_id=group_id)
    team = context.get("team") or {}
    team_id = team.get("team_id")
    if not team_id or not context.get("hierarchy_enabled"):
        return {"reports": []}

    query: Dict[str, Any] = {
        "authorized_user_ids": uid,
        "team_id": team_id,
    }
    if group_id:
        # Server-validates: only return reports for groups the user belongs to.
        active_group = context.get("active_group")
        if active_group and active_group.get("group_id") == group_id:
            query["group_id"] = group_id
        else:
    # User not in this group (or group doesn't exist): return empty
            return {"reports": []}

    cursor = db.meeting_reports.find(query, {"_id": 0}).sort("created_at", -1).limit(100)
    docs = await cursor.to_list(length=100)
    docs = [
        report
        for report in docs
        if await current_user_can_access_report(report, user, context=context)
    ]

    # Privacy-safe projection: never include authorized_user_ids or transcript
    return {
        "reports": [_safe_report_summary(d) for d in docs],
        "brand_targets": editable_report_brand_targets(context, uid),
    }


@router.get("/{report_id}")
async def get_report_detail(report_id: str, request: Request):
    """Return full report detail for authorized users.

    Transcript text is included only when:
      - The meeting_transcripts document exists, is unexpired, AND
      - The current user is in its authorized_user_ids.
    """
    user = await _get_user(request)
    uid = user.get("user_id") or ""
    context = await resolve_reporting_context(user)
    team_id = ((context.get("team") or {}).get("team_id"))
    if not team_id or not context.get("hierarchy_enabled"):
        raise HTTPException(status_code=404, detail="Report not found")

    # Meeting-time authorization is necessary but not sufficient: current
    # organization membership and scope entitlement are checked immediately
    # below as well.
    report = await db.meeting_reports.find_one(
        {
            "report_id": report_id,
            "authorized_user_ids": uid,
            "team_id": team_id,
        },
        {"_id": 0},
    )
    if not report or not await current_user_can_access_report(
        report,
        user,
        context=context,
    ):
        raise HTTPException(status_code=404, detail="Report not found")

    # Check transcript access
    include_transcript = False
    transcript_text: Optional[str] = None
    recording_id = report.get("recording_id")
    if recording_id:
        from datetime import timezone as _tz
        from datetime import datetime as _dt
        transcript_doc = await db.meeting_transcripts.find_one(
            {
                "recording_id": recording_id,
                "authorized_user_ids": uid,
                "expires_at": {"$gt": _dt.now(_tz.utc)},
                "transcript_text": {"$exists": True},
            },
            {"_id": 0, "transcript_text": 1, "expires_at": 1},
        )
        if transcript_doc and transcript_doc.get("transcript_text"):
            include_transcript = True
            transcript_text = transcript_doc["transcript_text"]

    detail = _safe_report_detail(report, include_transcript=False)
    detail["transcript_available"] = include_transcript
    if include_transcript and transcript_text:
        detail["transcript_text"] = transcript_text
        detail["transcript_expires_at"] = transcript_doc.get("expires_at")

    return {"report": detail}

"""
Meeting Report Service: private, role-scoped reports produced from a finalized
recording.

PRIVACY CONTRACT
================
- Transcript text is stored transiently in `meeting_transcripts` with a 90-day
  TTL (expires_at BSON datetime) and an authorized_user_ids whitelist.  No
  transcript is ever returned unless the requesting user is in that list AND the
  document has not expired.
- Durable report documents live in `meeting_reports` and contain only the
  structured summary (no raw transcript).
- Delivery documents live in `meeting_report_deliveries`.  They reference
  user_ids; the recipient email address is NEVER stored in a delivery row.
- Digest reservation rows live in `meeting_report_digest_log`.
- Nothing in this module logs transcript or report content or any email address.

REPORTING HIERARCHY
===================
Teams carry an optional `reporting_hierarchy` field:
    {
      "enabled": true,
      "organization_leader_user_ids": ["uid1"],
      "groups": [
        {
          "group_id": "grp_abc",
          "name": "Alpha Group",
          "facilitator_user_ids": ["uid2"],
          "member_user_ids": ["uid3", "uid4"]
        }
      ]
    }
When absent, a safe legacy default is derived from the team document
(lead → leader+facilitator, member_user_ids → members). An explicitly disabled
hierarchy stays disabled.
"""

from __future__ import annotations

import hashlib
import ipaddress
import logging
import os
from collections import Counter
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from db import db
from pymongo.errors import DuplicateKeyError

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
TRANSCRIPT_TTL_DAYS = 90

DIGEST_CADENCES = ("daily", "weekly", "monthly")
DEFAULT_CADENCE = "weekly"
# Weekly digest: Friday 16:00 local
DIGEST_WEEKDAY_WEEKLY = 4   # Friday (Mon=0)
DIGEST_HOUR_WEEKLY = 16

REPORT_VISUAL_TREATMENTS: Dict[str, Dict[str, str]] = {
    "warm": {
        "accent": "#B86F35",
        "accent_dark": "#87502A",
        "header": "#2B211B",
        "tint": "#FBF4E8",
    },
    "forest": {
        "accent": "#3F6B59",
        "accent_dark": "#315346",
        "header": "#20372F",
        "tint": "#EFF5F2",
    },
    "slate": {
        "accent": "#52667A",
        "accent_dark": "#3E4E5E",
        "header": "#263746",
        "tint": "#F0F4F7",
    },
}
STANDARD_REPORT_BRAND_PROFILE: Dict[str, Any] = {
    "display_name": "UpSprint.io",
    "logo_url": None,
    "visual_treatment": "warm",
    "is_standard": True,
    "source": "standard",
}
_RESERVED_REPORT_BRAND_NAMES = {
    "ultradia",
    "upsprint.io",
    "1691",
    "1691 inc",
    "1691 inc.",
}
_REPORT_LOGO_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")


def legacy_reporting_group_id(team_id: Any) -> str:
    """Return the canonical group id used for pre-hierarchy teams."""
    return f"group_{str(team_id or '').strip()}"


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now_utc().isoformat()


def _deterministic_id(*parts: str) -> str:
    """Stable hex ID derived from the concatenation of *parts*."""
    raw = "|".join(str(p) for p in parts)
    return hashlib.sha256(raw.encode()).hexdigest()[:24]


def _display_name(user: Dict[str, Any]) -> str:
    return (
        (user.get("name") or "").strip()
        or (user.get("full_name") or "").strip()
        or "Member"
    )


def _standard_report_brand_profile() -> Dict[str, Any]:
    return dict(STANDARD_REPORT_BRAND_PROFILE)


def _clean_report_brand_name(
    value: Any,
    *,
    allow_reserved: bool = False,
) -> str:
    name = " ".join(str(value or "").split())
    if not name:
        raise ValueError("Display name is required")
    if len(name) > 80:
        raise ValueError("Display name must be 80 characters or fewer")
    if any(ord(char) < 32 for char in name) or "<" in name or ">" in name:
        raise ValueError("Display name contains unsupported characters")
    if not allow_reserved and name.casefold() in _RESERVED_REPORT_BRAND_NAMES:
        raise ValueError("That display name is reserved")
    return name


def normalize_report_logo_url(value: Any) -> Optional[str]:
    """Validate a remote report logo without fetching it server-side.

    Only static HTTPS raster images are accepted. SVG/data URLs and local/private
    network hosts are rejected so report branding cannot become an HTML/script or
    internal-network injection surface.
    """
    if value is None or not str(value).strip():
        return None
    raw = str(value).strip()
    if len(raw) > 1024:
        raise ValueError("Logo URL must be 1024 characters or fewer")
    parsed = urlparse(raw)
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Logo must use a public HTTPS URL") from exc
    if (
        parsed.scheme.lower() != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.fragment
        or port not in (None, 443)
    ):
        raise ValueError("Logo must use a public HTTPS URL")
    host = parsed.hostname.casefold()
    if host == "localhost" or host.endswith(".localhost") or host.endswith(".local"):
        raise ValueError("Logo must use a public HTTPS URL")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ValueError("Logo must use a public HTTPS URL")
    except ValueError as exc:
        if "public HTTPS URL" in str(exc):
            raise
        # A normal DNS hostname is expected here.
        pass
    if not parsed.path.casefold().endswith(_REPORT_LOGO_EXTENSIONS):
        raise ValueError("Logo must be a PNG, JPG, JPEG, or WEBP image")
    return raw


def validate_report_brand_profile(profile: Dict[str, Any]) -> Dict[str, Any]:
    """Return the only custom profile shape that may be persisted."""
    treatment = str(profile.get("visual_treatment") or "warm").strip().lower()
    if treatment not in REPORT_VISUAL_TREATMENTS:
        raise ValueError("Visual treatment must be warm, forest, or slate")
    enabled = bool(profile.get("enabled", True))
    return {
        "enabled": enabled,
        "display_name": _clean_report_brand_name(
            profile.get("display_name"),
            allow_reserved=not enabled,
        ),
        "logo_url": normalize_report_logo_url(profile.get("logo_url")),
        "visual_treatment": treatment,
    }


def _stored_report_brand_profile(
    team: Dict[str, Any],
    scope: str,
    group_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    branding = team.get("report_branding") or {}
    if scope == "organization":
        profile = branding.get("organization")
        return profile if isinstance(profile, dict) else None
    for item in branding.get("groups") or []:
        if (
            isinstance(item, dict)
            and str(item.get("group_id") or "") == str(group_id or "")
        ):
            return item
    return None


def _public_report_brand_profile(profile: Any) -> Dict[str, Any]:
    """Project a stored/snapshotted profile into safe render-only fields."""
    if not isinstance(profile, dict) or profile.get("is_standard"):
        return _standard_report_brand_profile()
    try:
        clean = validate_report_brand_profile({
            **profile,
            "enabled": True,
        })
    except ValueError:
        return _standard_report_brand_profile()
    if profile.get("enabled") is False:
        return _standard_report_brand_profile()
    return {
        "display_name": clean["display_name"],
        "logo_url": clean["logo_url"],
        "visual_treatment": clean["visual_treatment"],
        "is_standard": False,
        "source": (
            "group"
            if profile.get("source") == "group"
            else "organization"
        ),
    }


def resolve_report_brand_profile(
    team: Optional[Dict[str, Any]],
    group_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Resolve group override → organization default → standard Upsprint.

    A stored disabled group entry is an explicit standard-Upsprint override. A
    missing group entry inherits the organization profile.
    """
    if not team:
        return _standard_report_brand_profile()
    if group_id:
        group_profile = _stored_report_brand_profile(team, "group", group_id)
        if group_profile is not None:
            if group_profile.get("enabled") is False:
                return _standard_report_brand_profile()
            return _public_report_brand_profile({
                **group_profile,
                "source": "group",
            })
    organization = _stored_report_brand_profile(team, "organization")
    if organization and organization.get("enabled") is not False:
        return _public_report_brand_profile({
            **organization,
            "source": "organization",
        })
    return _standard_report_brand_profile()


def resolve_digest_brand_profile(
    reports: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Resolve a deterministic digest identity from immutable report snapshots.

    A digest with one brand uses that report brand. A mixed-brand digest uses
    Upsprint as the neutral container while every row retains its own snapshot.
    The current team profile is intentionally never consulted at delivery time.
    """
    profiles = [
        _public_report_brand_profile(report.get("brand_profile"))
        for report in reports
    ]
    if not profiles:
        return _standard_report_brand_profile()
    identities = {
        (
            profile["display_name"],
            profile.get("logo_url"),
            profile["visual_treatment"],
            profile["is_standard"],
            profile["source"],
        )
        for profile in profiles
    }
    return profiles[0] if len(identities) == 1 else _standard_report_brand_profile()


def editable_report_brand_targets(
    context: Dict[str, Any],
    user_id: str,
) -> List[Dict[str, Any]]:
    """Return only report-brand targets the current leader/facilitator may edit."""
    targets: List[Dict[str, Any]] = []
    team = context.get("team") or {}
    if team.get("status") and team.get("status") != "active":
        return targets
    if context.get("is_leader"):
        targets.append({
            "scope": "organization",
            "group_id": None,
            "label": team.get("team_name") or "Organization",
        })
    for group in context.get("groups") or []:
        if context.get("is_leader") or user_id in (
            group.get("facilitator_user_ids") or []
        ):
            targets.append({
                "scope": "group",
                "group_id": group.get("group_id"),
                "label": group.get("name") or "Reporting group",
            })
    return targets


# ---------------------------------------------------------------------------
# Hierarchy resolution
# ---------------------------------------------------------------------------

async def resolve_reporting_context(
    user: Dict[str, Any],
    requested_group_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Return the validated reporting context for *user*.

    The returned dict has shape:
        {
          "team":              <team doc | None>,
          "hierarchy_enabled": bool,
          "leader_ids":        [uid, ...],
          "groups":            [{group_id, name, facilitator_user_ids, member_user_ids}, ...],
          "active_group":      <group dict | None>,   # the group the user belongs to (or requested)
          "is_leader":         bool,
          "is_facilitator":    bool,                  # True if leader OR group facilitator
          "is_member":         bool,
        }

    Group and team IDs are validated server-side; a spoofed requested_group_id
    is silently ignored (treated as None) rather than raising so callers get a
    safe degraded context.
    """
    uid = user.get("user_id", "")
    team_id = user.get("team_id")
    team: Optional[Dict[str, Any]] = None
    if team_id:
        team = await db.teams.find_one(
            {
                "team_id": team_id,
                "status": {"$in": ["active", "trialing"]},
            },
            {"_id": 0},
        )

    # Build hierarchy, falling back to a safe legacy default.
    hierarchy_enabled = False
    leader_ids: List[str] = []
    groups: List[Dict[str, Any]] = []

    if team:
        allowed_ids = set(team.get("member_user_ids") or [])
        if team.get("team_lead_user_id"):
            allowed_ids.add(team["team_lead_user_id"])
        has_explicit_hierarchy = "reporting_hierarchy" in team
        rh = team.get("reporting_hierarchy") or {}
        if has_explicit_hierarchy and rh.get("enabled"):
            hierarchy_enabled = True
            leader_ids = [
                str(i)
                for i in (rh.get("organization_leader_user_ids") or [])
                if i and str(i) in allowed_ids
            ]
            raw_groups = rh.get("groups") or []
            for g in raw_groups:
                if not isinstance(g, dict):
                    continue
                gid = str(g.get("group_id") or "").strip()
                if not gid:
                    continue
                groups.append({
                    "group_id": gid,
                    "name": str(g.get("name") or "").strip(),
                    "facilitator_user_ids": [
                        str(i)
                        for i in (g.get("facilitator_user_ids") or [])
                        if i and str(i) in allowed_ids
                    ],
                    "member_user_ids": [
                        str(i)
                        for i in (g.get("member_user_ids") or [])
                        if i and str(i) in allowed_ids
                    ],
                })
        elif not has_explicit_hierarchy:
            # Legacy default: team lead is the sole leader+facilitator; all
            # member_user_ids are group members in a single unnamed group.
            lead_id = team.get("team_lead_user_id") or ""
            if lead_id:
                leader_ids = [lead_id]
            member_ids = [str(i) for i in (team.get("member_user_ids") or []) if i]
            groups = [{
                "group_id": legacy_reporting_group_id(team_id),
                "name": team.get("team_name") or "Team",
                "facilitator_user_ids": [lead_id] if lead_id else [],
                "member_user_ids": member_ids,
            }]
            hierarchy_enabled = bool(lead_id or member_ids)

    is_leader = uid in leader_ids

    # Find the active group. A supplied id must match exactly; never silently
    # redirect a spoofed/unauthorized id to the user's first group.
    active_group: Optional[Dict[str, Any]] = None
    if requested_group_id:
        for g in groups:
            all_in_group = set(g["facilitator_user_ids"]) | set(g["member_user_ids"])
            if g["group_id"] == requested_group_id and (is_leader or uid in all_in_group):
                active_group = g
                break
    else:
        for g in groups:
            all_in_group = set(g["facilitator_user_ids"]) | set(g["member_user_ids"])
            if is_leader or uid in all_in_group:
                active_group = g
                break

    # Determine facilitator status: leader OR facilitator in any group
    is_facilitator = is_leader
    if not is_facilitator and active_group:
        is_facilitator = uid in active_group.get("facilitator_user_ids", [])
    if not is_facilitator:
        for g in groups:
            if uid in g.get("facilitator_user_ids", []):
                is_facilitator = True
                break

    is_member = False
    if active_group:
        is_member = uid in active_group.get("member_user_ids", [])
    if not is_member and not is_leader and not is_facilitator:
        for g in groups:
            if uid in g.get("member_user_ids", []):
                is_member = True
                break

    return {
        "team": team,
        "hierarchy_enabled": hierarchy_enabled,
        "leader_ids": leader_ids,
        "groups": groups,
        "active_group": active_group,
        "is_leader": is_leader,
        "is_facilitator": is_facilitator,
        "is_member": is_member or is_leader or is_facilitator,
    }


async def resolve_verified_reporting_attendees(
    context: Dict[str, Any],
    participant_ids: List[str],
    host_user_id: str,
) -> List[Dict[str, Any]]:
    """Return user docs for participants whose identity is verified against the
    hierarchy.  Only organisation members (leader / facilitator / group member)
    are kept.  The host is always included first.

    Returns a list of lightweight user dicts: {user_id, name, role}.
    role is one of "leader" | "facilitator" | "member" | "host".
    """
    team = context.get("team")
    if not team:
    # No hierarchy: return only the host
        host = await db.users.find_one({"user_id": host_user_id}, {"_id": 0, "user_id": 1, "name": 1, "email": 1})
        if host:
            return [{"user_id": host["user_id"], "name": _display_name(host), "role": "host"}]
        return []

    leader_ids = set(context.get("leader_ids") or [])
    active_group = context.get("active_group") or (
        (context.get("groups") or [{}])[0]
        if len(context.get("groups") or []) == 1
        else {}
    )
    all_facilitator_ids = set(active_group.get("facilitator_user_ids") or [])
    all_member_ids = set(active_group.get("member_user_ids") or [])
    all_org_ids = leader_ids | all_facilitator_ids | all_member_ids

    # Filter participant_ids to only org members; cap at 50 (mirrors recordings pattern).
    verified_ids = [i for i in (_sanitize_ids(participant_ids)) if i in all_org_ids]
    if host_user_id and host_user_id not in verified_ids:
        verified_ids = [host_user_id] + verified_ids
    verified_ids = verified_ids[:50]

    if not verified_ids:
        return []

    users = await db.users.find(
        {
            "user_id": {"$in": verified_ids},
            **(
                {"team_id": team.get("team_id")}
                if team.get("team_id")
                else {}
            ),
        },
        {"_id": 0, "user_id": 1, "name": 1, "email": 1, "full_name": 1},
    ).to_list(length=None)
    by_id: Dict[str, Any] = {u["user_id"]: u for u in users}

    result: List[Dict[str, Any]] = []
    seen: set = set()
    for uid in verified_ids:
        if uid in seen:
            continue
        seen.add(uid)
        u = by_id.get(uid)
        if not u:
            continue
        role = "host" if uid == host_user_id else (
            "leader" if uid in leader_ids else (
                "facilitator" if uid in all_facilitator_ids else "member"
            )
        )
        result.append({"user_id": uid, "name": _display_name(u), "role": role})

    return result


def _sanitize_ids(raw: Optional[List[str]]) -> List[str]:
    out: List[str] = []
    for v in (raw or []):
        s = str(v or "").strip()[:64]
        if s and not s.startswith("guest_") and s not in out:
            out.append(s)
        if len(out) >= 50:
            break
    return out


# ---------------------------------------------------------------------------
# Authorization helpers for reports and transcripts
# ---------------------------------------------------------------------------

def _individual_report_authorized_ids(
    subject_user_id: str,
    context: Dict[str, Any],
) -> List[str]:
    """Individual report: visible to the subject member + all org leaders."""
    ids = [subject_user_id] + list(context.get("leader_ids") or [])
    return list(dict.fromkeys(ids))  # dedupe, preserve order


def _group_report_authorized_ids(
    group: Dict[str, Any],
    context: Dict[str, Any],
) -> List[str]:
    """Group report: visible to active group members, facilitators, and leaders."""
    ids: List[str] = []
    ids.extend(group.get("member_user_ids") or [])
    ids.extend(group.get("facilitator_user_ids") or [])
    ids.extend(context.get("leader_ids") or [])
    return list(dict.fromkeys(ids))


def _organization_report_authorized_ids(context: Dict[str, Any]) -> List[str]:
    """Org-level report: visible to organization leaders only."""
    return list(context.get("leader_ids") or [])


def can_facilitate_active_group(
    context: Dict[str, Any],
    user_id: str,
) -> bool:
    active_group = context.get("active_group") or {}
    return bool(
        active_group
        and (
            context.get("is_leader")
            or user_id in (active_group.get("facilitator_user_ids") or [])
        )
    )


async def current_user_can_access_report(
    report: Dict[str, Any],
    user: Dict[str, Any],
    context: Optional[Dict[str, Any]] = None,
) -> bool:
    """Intersect the meeting-time authorization snapshot with current access.

    The snapshot prevents a later role change from granting access to an old
    report. This current check prevents departed or demoted members from keeping
    access to private reports and transcripts they are no longer entitled to.
    """
    uid = str(user.get("user_id") or "")
    team_id = str(report.get("team_id") or "")
    if (
        not uid
        or uid not in (report.get("authorized_user_ids") or [])
        or not team_id
        or str(user.get("team_id") or "") != team_id
    ):
        return False

    if context is None:
        requested_group_id = (
            str(report.get("group_id") or "") or None
            if report.get("scope") in {"individual", "group"}
            else None
        )
        context = await resolve_reporting_context(
            user,
            requested_group_id=requested_group_id,
        )

    team = context.get("team") or {}
    if (
        str(team.get("team_id") or "") != team_id
        or not context.get("hierarchy_enabled")
        or not context.get("is_member")
    ):
        return False

    scope = report.get("scope")
    if scope == "individual":
        if context.get("is_leader"):
            return True
        if report.get("subject_user_id") != uid:
            return False
        group_id = str(report.get("group_id") or "")
        if not group_id:
            return False
        for group in context.get("groups") or []:
            if str(group.get("group_id") or "") != group_id:
                continue
            current_ids = set(group.get("member_user_ids") or [])
            current_ids.update(group.get("facilitator_user_ids") or [])
            return uid in current_ids
        return False
    if scope == "organization":
        return bool(context.get("is_leader"))
    if scope == "group":
        if context.get("is_leader"):
            return True
        group_id = str(report.get("group_id") or "")
        for group in context.get("groups") or []:
            if str(group.get("group_id") or "") != group_id:
                continue
            current_ids = set(group.get("member_user_ids") or [])
            current_ids.update(group.get("facilitator_user_ids") or [])
            return uid in current_ids
    return False


# ---------------------------------------------------------------------------
# Core archive creation
# ---------------------------------------------------------------------------

async def create_layered_report_archive(
    recording_doc: Dict[str, Any],
    transcript: str,
    generation: Dict[str, Any],
    attendees: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Store transcript + create durable report documents for all applicable
    scopes (individual / group / organization).

    Returns {"transcript_id", "report_ids": [...], "delivery_ids": [...]}.
    Upserts are idempotent: re-running for the same recording_id is a no-op.
    """
    recording_id = recording_doc.get("recording_id") or ""
    host_user_id = recording_doc.get("host_user_id") or ""
    summary = recording_doc.get("summary") or generation.get("summary") or {}
    room_label = recording_doc.get("room_label") or ""
    created_at = recording_doc.get("created_at") or _now_iso()

    # Use the immutable, validated hierarchy snapshot captured when recording
    # started. Re-resolving here could move a meeting to another group if an
    # administrator edited membership while the room was running.
    context = recording_doc.get("reporting_context") or {}
    team = context.get("team")
    team_id = (
        context.get("organization_id")
        or (team or {}).get("team_id")
        or ""
    )
    group_brand_profile = resolve_report_brand_profile(
        team,
        (context.get("active_group") or {}).get("group_id"),
    )
    organization_brand_profile = resolve_report_brand_profile(team)

    # Only leaders and facilitators may create reportable meetings.
    active_group = context.get("active_group") or {}
    host_can_facilitate_group = can_facilitate_active_group(context, host_user_id)
    if not host_can_facilitate_group:
        logger.warning(
            "create_layered_report_archive: host %s is not a leader/facilitator; skipping",
            host_user_id,
        )
        return {"transcript_id": None, "report_ids": [], "delivery_ids": []}

    # ------------------------------------------------------------------ #
    # 2. Store transcript (transient, 90-day TTL)
    # ------------------------------------------------------------------ #
    transcript_authorized_ids = _group_report_authorized_ids(active_group, context)
    if host_user_id and host_user_id not in transcript_authorized_ids:
        transcript_authorized_ids.insert(0, host_user_id)
    for attendee in attendees:
        uid = attendee.get("user_id")
        if uid and uid not in transcript_authorized_ids:
            transcript_authorized_ids.append(uid)

    transcript_id = _deterministic_id("transcript", recording_id)
    expires_at = _now_utc() + timedelta(days=TRANSCRIPT_TTL_DAYS)

    await db.meeting_transcripts.update_one(
        {"transcript_id": transcript_id},
        {"$setOnInsert": {
            "transcript_id": transcript_id,
            "recording_id": recording_id,
            "team_id": team_id,
            "authorized_user_ids": transcript_authorized_ids,
            "expires_at": expires_at,
            "created_at": _now_utc(),
    # NOTE: transcript text is stored here; never logged or returned
            # unless the requesting user is in authorized_user_ids AND unexpired.
            "transcript_text": transcript,
        }},
        upsert=True,
    )

    # ------------------------------------------------------------------ #
    # 3. Create durable report documents per scope
    # ------------------------------------------------------------------ #
    report_ids: List[str] = []
    delivery_ids: List[str] = []

    generated_individuals = generation.get("individual_reports") or []
    generated_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for item in generated_individuals:
        if not isinstance(item, dict):
            continue
        name_key = str(item.get("participant_name") or "").strip().casefold()
        if name_key:
            generated_by_name.setdefault(name_key, []).append(item)
    attendee_name_counts = Counter(
        str(attendee.get("name") or "").strip().casefold()
        for attendee in attendees
        if attendee.get("name")
    )

    # ---- 3a. Individual reports (one per attendee) ----
    for attendee in attendees:
        uid = attendee.get("user_id") or ""
        if not uid:
            continue
        auth_ids = _individual_report_authorized_ids(uid, context)
        name_key = str(attendee.get("name") or "").strip().casefold()
        generated_matches = generated_by_name.get(name_key) or []
        # Never guess when roster or model-output names collide. Falling back to
        # the shared overview is less specific but cannot cross individual data.
        individual = (
            generated_matches[0]
            if attendee_name_counts.get(name_key) == 1
            and len(generated_matches) == 1
            else {}
        )
        individual_summary = {
            "title": summary.get("title") or "Progress report",
            "overview": individual.get("overview") or summary.get("overview") or "",
            "contributions": individual.get("contributions") or [],
            "action_items": individual.get("action_items") or [],
        }
        report_id = _deterministic_id("report", "individual", recording_id, uid)
        await db.meeting_reports.update_one(
            {"report_id": report_id},
            {"$setOnInsert": {
                "report_id": report_id,
                "recording_id": recording_id,
                "transcript_id": transcript_id,
                "team_id": team_id,
                "scope": "individual",
                "subject_user_id": uid,
                "group_id": active_group.get("group_id"),
                "group_name": active_group.get("name"),
                "brand_profile": group_brand_profile,
                "authorized_user_ids": auth_ids,
                "summary": individual_summary,
                "generation": generation.get("generation") or {},
                "room_label": room_label,
                "attendee_count": len(attendees),
                "transcript_expires_at": expires_at,
                "created_at": _now_iso(),
            }},
            upsert=True,
        )
        report_ids.append(report_id)

        # Deliveries for individual report recipients
        for recipient_uid in auth_ids:
            d_ids = await _upsert_delivery(report_id, recipient_uid, recording_id)
            delivery_ids.extend(d_ids)

    # ---- 3b. Group reports ----
    if active_group:
        group_id = active_group["group_id"]
        group_auth_ids = _group_report_authorized_ids(active_group, context)
        report_id = _deterministic_id("report", "group", recording_id, group_id)
        await db.meeting_reports.update_one(
            {"report_id": report_id},
            {"$setOnInsert": {
                "report_id": report_id,
                "recording_id": recording_id,
                "transcript_id": transcript_id,
                "team_id": team_id,
                "scope": "group",
                "group_id": group_id,
                "group_name": active_group.get("name") or "",
                "brand_profile": group_brand_profile,
                "authorized_user_ids": group_auth_ids,
                "summary": summary,
                "generation": generation.get("generation") or {},
                "room_label": room_label,
                "attendee_count": len(attendees),
                "transcript_expires_at": expires_at,
                "created_at": _now_iso(),
            }},
            upsert=True,
        )
        report_ids.append(report_id)

        for recipient_uid in group_auth_ids:
            d_ids = await _upsert_delivery(report_id, recipient_uid, recording_id)
            delivery_ids.extend(d_ids)

    # ---- 3c. Organization report ----
    if team_id:
        org_auth_ids = _organization_report_authorized_ids(context)
        if org_auth_ids:
            organization = generation.get("organization_report") or {}
            organization_summary = {
                "title": summary.get("title") or "Organization Progress report",
                "overview": organization.get("overview") or summary.get("overview") or "",
                "themes": organization.get("themes") or [],
                "decisions": organization.get("decisions") or [],
                "risks": organization.get("risks") or [],
                "action_items": organization.get("action_items") or [],
                "individual_summaries": organization.get("individual_summaries") or [],
            }
            report_id = _deterministic_id("report", "organization", recording_id, team_id)
            await db.meeting_reports.update_one(
                {"report_id": report_id},
                {"$setOnInsert": {
                    "report_id": report_id,
                    "recording_id": recording_id,
                    "transcript_id": transcript_id,
                    "team_id": team_id,
                    "scope": "organization",
                    "brand_profile": organization_brand_profile,
                    "authorized_user_ids": org_auth_ids,
                    "summary": organization_summary,
                    "generation": generation.get("generation") or {},
                    "room_label": room_label,
                    "attendee_count": len(attendees),
                    "transcript_expires_at": expires_at,
                    "created_at": _now_iso(),
                }},
                upsert=True,
            )
            report_ids.append(report_id)

            for recipient_uid in org_auth_ids:
                d_ids = await _upsert_delivery(report_id, recipient_uid, recording_id)
                delivery_ids.extend(d_ids)

    return {
        "transcript_id": transcript_id,
        "report_ids": report_ids,
        "delivery_ids": delivery_ids,
    }


async def _upsert_delivery(
    report_id: str,
    recipient_user_id: str,
    recording_id: str,
) -> List[str]:
    """Create one delivery row per (report, recipient) pair.  Idempotent."""
    delivery_key = _deterministic_id("delivery", report_id, recipient_user_id)
    await db.meeting_report_deliveries.update_one(
        {"delivery_key": delivery_key},
        {"$setOnInsert": {
            "delivery_key": delivery_key,
            "report_id": report_id,
            "recording_id": recording_id,
            "recipient_user_id": recipient_user_id,  # user_id only, never email
            "status": "pending",
            "lease_until": None,
            "attempts": 0,
            "created_at": _now_iso(),
        }},
        upsert=True,
    )
    return [delivery_key]


# ---------------------------------------------------------------------------
# Delivery processing
# ---------------------------------------------------------------------------

async def process_pending_report_deliveries(
    recording_id: Optional[str] = None,
    limit: int = 100,
) -> Dict[str, Any]:
    """Process pending or failed delivery rows: send one email per recipient.

    Uses a lease/claim pattern so concurrent invocations don't double-send.
    Delivery recipient is resolved at send time (never stored).
    Returns {"processed": int, "sent": int, "failed": int, "suppressed": int}.
    """
    from emails.service import BrevoEmailService, EmailRecipient

    now = _now_utc()
    lease_duration = timedelta(minutes=10)
    lease_until = now + lease_duration

    query: Dict[str, Any] = {
        "status": {"$in": ["pending", "failed", "sending"]},
        "$or": [
            {"lease_until": None},
            {"lease_until": {"$exists": False}},
            {"lease_until": {"$lt": now}},
        ],
    }
    if recording_id:
        query["recording_id"] = recording_id

    # Claim rows atomically one at a time (simple approach; at low volume this
    # is sufficient; high-volume would use findAndModify in a tight loop).
    cursor = db.meeting_report_deliveries.find(query, {"_id": 0}).limit(limit)
    rows = await cursor.to_list(length=limit)

    processed = sent = failed = suppressed = 0
    service = BrevoEmailService()

    for row in rows:
        delivery_key = row.get("delivery_key")
        if not delivery_key:
            continue

        # Claim the row
        claim = await db.meeting_report_deliveries.update_one(
            {
                "delivery_key": delivery_key,
                "status": {"$in": ["pending", "failed", "sending"]},
                "$or": [
                    {"lease_until": None},
                    {"lease_until": {"$exists": False}},
                    {"lease_until": {"$lt": now}},
                ],
            },
            {"$set": {"lease_until": lease_until, "status": "sending"}},
        )
        if claim.modified_count == 0:
            continue  # Another worker claimed it

        processed += 1
        report_id = row.get("report_id")
        recipient_uid = row.get("recipient_user_id")

        try:
            # Resolve user at send time
            if not recipient_uid:
                raise ValueError("No recipient_user_id")
            user = await db.users.find_one(
                {"user_id": recipient_uid},
                {
                    "_id": 0,
                    "user_id": 1,
                    "team_id": 1,
                    "email": 1,
                    "name": 1,
                    "full_name": 1,
                    "notifications": 1,
                },
            )
            report = await db.meeting_reports.find_one(
                {"report_id": report_id},
                {"_id": 0},
            )
            suppression_reason: Optional[str] = None
            if not user or not user.get("email"):
                suppression_reason = "recipient_unavailable"
            elif not report:
                suppression_reason = "report_unavailable"
            elif (user.get("notifications") or {}).get(
                "meeting_report_emails",
                True,
            ) is False:
                suppression_reason = "recipient_opted_out"
            elif not await current_user_can_access_report(report, user):
                suppression_reason = "current_access_revoked"

            if suppression_reason:
                await db.meeting_report_deliveries.update_one(
                    {"delivery_key": delivery_key},
                    {"$set": {
                        "status": "suppressed",
                        "suppressed_at": _now_iso(),
                        "suppression_reason": suppression_reason,
                        "lease_until": None,
                        "attempts": row.get("attempts", 0) + 1,
                    }},
                )
                suppressed += 1
                continue

            summary = report.get("summary") or {}
            brand = _public_report_brand_profile(report.get("brand_profile"))
            subject = (
                f"{brand['display_name']} Progress report: "
                f"{summary.get('title') or report.get('room_label') or 'Sprint'}"
            )
            html_content = _render_report_html(report)
            text_content = _render_report_text(report)

            result = await _thread_send(
                service,
                to=[EmailRecipient(user["email"], _display_name(user))],
                subject=subject,
                html_content=html_content,
                text_content=text_content,
                tags=["meeting_report"],
                idempotency_key=delivery_key,
            )
            status = (result or {}).get("status", "error")
            if status == "sent":
                await db.meeting_report_deliveries.update_one(
                    {"delivery_key": delivery_key},
                    {"$set": {
                        "status": "sent",
                        "sent_at": _now_iso(),
                        "lease_until": None,
                        "attempts": row.get("attempts", 0) + 1,
                    }},
                )
                sent += 1
            else:
                raise ValueError(f"Email service returned status={status}")

        except Exception as e:
            logger.warning(
                "meeting report delivery failed (key=%s): %s",
                delivery_key, type(e).__name__,
            )
            await db.meeting_report_deliveries.update_one(
                {"delivery_key": delivery_key},
                {"$set": {
                    "status": "failed",
                    "lease_until": None,
                    "attempts": row.get("attempts", 0) + 1,
                    "last_error": type(e).__name__,
                }},
            )
            failed += 1

    return {
        "processed": processed,
        "sent": sent,
        "failed": failed,
        "suppressed": suppressed,
    }


async def _thread_send(service, **kwargs) -> Dict[str, Any]:
    import asyncio
    return await asyncio.to_thread(service.send_email, **kwargs)


# ---------------------------------------------------------------------------
# Transcript expiry
# ---------------------------------------------------------------------------

async def expire_transcripts() -> Dict[str, Any]:
    """Delete transcript text from documents past their expires_at.

    Called from the scheduler.  Returns {"expired": int}.
    """
    now = _now_utc()
    result = await db.meeting_transcripts.update_many(
        {
            "expires_at": {"$lt": now},
            "transcript_text": {"$exists": True},
        },
        {"$unset": {"transcript_text": ""}},
    )
    return {"expired": result.modified_count}


# ---------------------------------------------------------------------------
# Digest settings helpers
# ---------------------------------------------------------------------------

async def get_digest_settings(user_id: str, team_id: Optional[str] = None) -> Dict[str, Any]:
    doc = await db.meeting_report_digest_settings.find_one(
        {"user_id": user_id}, {"_id": 0}
    )
    if not doc:
        return {
            "user_id": user_id,
            "team_id": team_id,
            "cadence": DEFAULT_CADENCE,
        }
    return {
        "user_id": user_id,
        "team_id": doc.get("team_id") or team_id,
        "cadence": doc.get("cadence") or DEFAULT_CADENCE,
    }


async def set_digest_settings(
    user_id: str,
    team_id: str,
    cadence: str,
) -> Dict[str, Any]:
    if cadence not in DIGEST_CADENCES:
        raise ValueError(f"cadence must be one of {DIGEST_CADENCES}")
    await db.meeting_report_digest_settings.update_one(
        {"user_id": user_id},
        {"$set": {
            "user_id": user_id,
            "team_id": team_id,
            "cadence": cadence,
            "updated_at": _now_iso(),
        }},
        upsert=True,
    )
    return {"user_id": user_id, "team_id": team_id, "cadence": cadence}


# ---------------------------------------------------------------------------
# Digest scheduler round
# ---------------------------------------------------------------------------

async def run_report_digest_round(now: Optional[datetime] = None) -> Dict[str, Any]:
    """Send due, private digests to facilitators and organization leaders.

    Cadence and local-time evaluation are per recipient. Each recipient/window
    gets its own durable reservation, so one failed address can retry without
    resending successful recipients from the same organization.
    """
    from emails.service import BrevoEmailService, EmailRecipient

    if now is None:
        now = _now_utc()

    processed = sent = skipped = 0
    service = BrevoEmailService()

    teams = await db.teams.find(
        {"status": {"$in": ["active", "trialing"]}},
        {
            "_id": 0,
            "team_id": 1,
            "team_lead_user_id": 1,
            "team_name": 1,
            "reporting_hierarchy": 1,
            "report_branding": 1,
        },
    ).to_list(length=1000)

    for team in teams:
        team_id = team.get("team_id")
        if not team_id:
            continue

        recipient_ids = _eligible_digest_user_ids(team)
        for recipient_uid in recipient_ids:
            user = await db.users.find_one(
                {"user_id": recipient_uid, "team_id": team_id},
                {
                    "_id": 0,
                    "user_id": 1,
                    "team_id": 1,
                    "email": 1,
                    "name": 1,
                    "full_name": 1,
                    "timezone": 1,
                    "notifications": 1,
                },
            )
            if not user or not user.get("email"):
                continue
            notifications = user.get("notifications") or {}
            if notifications.get(
                "meeting_report_emails",
                notifications.get("meeting_report_digest", True),
            ) is False:
                skipped += 1
                continue

            settings = await get_digest_settings(recipient_uid, team_id)
            cadence = settings.get("cadence") or DEFAULT_CADENCE
            try:
                local_now = now.astimezone(
                    ZoneInfo(user.get("timezone") or "America/New_York")
                )
            except Exception:
                local_now = now.astimezone(ZoneInfo("America/New_York"))
            if not _is_digest_window(cadence, local_now):
                continue

            window_start = _digest_window_start(cadence, local_now, now)
            created_at_window: Dict[str, str] = {
                "$gte": window_start.isoformat(),
            }
            window_end = _digest_window_end(cadence, local_now)
            if window_end:
                created_at_window["$lt"] = window_end.isoformat()
            reports = await db.meeting_reports.find(
                {
                    "team_id": team_id,
                    "authorized_user_ids": recipient_uid,
                    "created_at": created_at_window,
                },
                {"_id": 0},
            ).to_list(length=500)
            context = await resolve_reporting_context(user)
            reports = [
                report
                for report in reports
                if await current_user_can_access_report(
                    report,
                    user,
                    context=context,
                )
            ]
            if not reports:
                skipped += 1
                continue

            window_key = _digest_window_key(cadence, local_now, team_id)
            digest_key = _deterministic_id(
                "meeting_report_digest",
                window_key,
                recipient_uid,
            )
            try:
                digest_lease_until = now + timedelta(minutes=10)
                await db.meeting_report_digest_log.insert_one({
                    "digest_key": digest_key,
                    "user_id": recipient_uid,
                    "team_id": team_id,
                    "cadence": cadence,
                    "window_key": window_key,
                    "status": "sending",
                    "lease_until": digest_lease_until,
                    "created_at": _now_utc(),
                })
            except DuplicateKeyError:
                claim = await db.meeting_report_digest_log.update_one(
                    {
                        "digest_key": digest_key,
                        "status": "sending",
                        "lease_until": {"$lt": now},
                    },
                    {"$set": {"lease_until": now + timedelta(minutes=10)}},
                )
                if claim.modified_count == 0:
                    skipped += 1
                    continue

            processed += 1
            digest_brand = resolve_digest_brand_profile(reports)
            subject = (
                f"{digest_brand['display_name']} Progress digest: "
                f"{team.get('team_name') or 'Your team'}"
            )
            html_content = _render_digest_html(
                reports,
                team,
                local_now,
                digest_brand,
            )
            text_content = _render_digest_text(
                reports,
                team,
                local_now,
                digest_brand,
            )
            try:
                result = await _thread_send(
                    service,
                    to=[EmailRecipient(user["email"], _display_name(user))],
                    subject=subject,
                    html_content=html_content,
                    text_content=text_content,
                    tags=["meeting_report_digest"],
                    idempotency_key=digest_key,
                )
                if (result or {}).get("status") != "sent":
                    raise RuntimeError("meeting report digest send was not accepted")
                await db.meeting_report_digest_log.update_one(
                    {"digest_key": digest_key},
                    {"$set": {
                        "status": "sent",
                        "sent_at": _now_utc(),
                        "lease_until": None,
                    }},
                )
                sent += 1
            except Exception as e:
                logger.warning(
                    "meeting report digest failed (team=%s user=%s): %s",
                    team_id,
                    recipient_uid,
                    type(e).__name__,
                )
                # A failed send must not consume the period. Resend receives the
                # same idempotency key on retry.
                await db.meeting_report_digest_log.delete_one(
                    {"digest_key": digest_key}
                )

    return {"processed": processed, "sent": sent, "skipped": skipped}


def _eligible_digest_user_ids(team: Dict[str, Any]) -> List[str]:
    """Leaders and facilitators only; members do not receive dashboard digests."""
    if "reporting_hierarchy" not in team:
        lead = team.get("team_lead_user_id")
        return [lead] if lead else []
    hierarchy = team.get("reporting_hierarchy") or {}
    if not hierarchy.get("enabled"):
        return []
    ids = list(hierarchy.get("organization_leader_user_ids") or [])
    for group in hierarchy.get("groups") or []:
        ids.extend((group or {}).get("facilitator_user_ids") or [])
    return list(dict.fromkeys(uid for uid in ids if uid))


def _is_digest_window(cadence: str, local_now: datetime) -> bool:
    """Return True if the current local time is in the send window."""
    if cadence == "weekly":
        return local_now.weekday() == DIGEST_WEEKDAY_WEEKLY and local_now.hour == DIGEST_HOUR_WEEKLY
    elif cadence == "daily":
        return local_now.hour == DIGEST_HOUR_WEEKLY
    elif cadence == "monthly":
        return local_now.day == 1 and local_now.hour == DIGEST_HOUR_WEEKLY
    return False


def _digest_window_key(cadence: str, local_now: datetime, team_id: str) -> str:
    """Produce a string that is unique per (team, cadence, send-window)."""
    if cadence == "weekly":
        # ISO week number + year
        iso = local_now.isocalendar()
        return f"{team_id}:weekly:{iso.year}w{iso.week}"
    elif cadence == "daily":
        return f"{team_id}:daily:{local_now.strftime('%Y-%m-%d')}"
    elif cadence == "monthly":
        return f"{team_id}:monthly:{local_now.strftime('%Y-%m')}"
    return f"{team_id}:{cadence}:{local_now.isoformat()}"


def _digest_window_start(cadence: str, local_now: datetime, utc_now: datetime) -> datetime:
    """Return the UTC start of the current digest window."""
    if cadence == "weekly":
        # Start of the current ISO week (Monday 00:00 local)
        days_since_monday = local_now.weekday()
        start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days_since_monday)
        return start_local.astimezone(timezone.utc)
    elif cadence == "daily":
        start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
        return start_local.astimezone(timezone.utc)
    elif cadence == "monthly":
        this_month = local_now.replace(
            day=1,
            hour=0,
            minute=0,
            second=0,
            microsecond=0,
        )
        previous_month_last_day = this_month - timedelta(days=1)
        start_local = previous_month_last_day.replace(day=1)
        return start_local.astimezone(timezone.utc)
    return utc_now - timedelta(days=7)


def _digest_window_end(
    cadence: str,
    local_now: datetime,
) -> Optional[datetime]:
    """Monthly digests describe the previous complete calendar month."""
    if cadence != "monthly":
        return None
    this_month_local = local_now.replace(
        day=1,
        hour=0,
        minute=0,
        second=0,
        microsecond=0,
    )
    return this_month_local.astimezone(timezone.utc)


# ---------------------------------------------------------------------------
# Privacy-safe report projection helpers
# ---------------------------------------------------------------------------

def _safe_report_summary(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Return a privacy-safe projection of a report document.
    Never includes authorized_user_ids, transcript text, or email addresses.
    """
    summary = doc.get("summary") or {}
    return {
        "report_id": doc.get("report_id"),
        "recording_id": doc.get("recording_id"),
        "scope": doc.get("scope"),
        "group_id": doc.get("group_id"),
        "group_name": doc.get("group_name"),
        "room_label": doc.get("room_label"),
        "attendee_count": doc.get("attendee_count"),
        "title": summary.get("title"),
        "overview": summary.get("overview"),
        "action_item_count": len(summary.get("action_items") or []),
        "transcript_available": _transcript_expiry_is_future(
            doc.get("transcript_expires_at")
        ),
        "transcript_expires_at": doc.get("transcript_expires_at"),
        "brand_profile": _public_report_brand_profile(doc.get("brand_profile")),
        "created_at": doc.get("created_at"),
    }


def _safe_report_detail(doc: Dict[str, Any], include_transcript: bool = False) -> Dict[str, Any]:
    """Full report detail projection: never exposes authorized_user_ids or emails.
    Includes transcript_text only when include_transcript is explicitly True.
    """
    summary = doc.get("summary") or {}
    result: Dict[str, Any] = {
        "report_id": doc.get("report_id"),
        "recording_id": doc.get("recording_id"),
        "scope": doc.get("scope"),
        "group_id": doc.get("group_id"),
        "group_name": doc.get("group_name"),
        "room_label": doc.get("room_label"),
        "attendee_count": doc.get("attendee_count"),
        "summary": {
            "title": summary.get("title"),
            "overview": summary.get("overview"),
            "key_points": summary.get("key_points") or [],
            "contributions": summary.get("contributions") or [],
            "themes": summary.get("themes") or [],
            "decisions": summary.get("decisions") or [],
            "risks": summary.get("risks") or [],
            "action_items": summary.get("action_items") or [],
            "highlights": summary.get("highlights") or [],
            "individual_summaries": summary.get("individual_summaries") or [],
        },
        "transcript_available": bool(doc.get("transcript_available")),
        "transcript_expires_at": doc.get("transcript_expires_at"),
        "brand_profile": _public_report_brand_profile(doc.get("brand_profile")),
        "created_at": doc.get("created_at"),
    }
    if include_transcript:
        result["transcript_text"] = doc.get("transcript_text")
    return result


def _transcript_expiry_is_future(value: Any) -> bool:
    if isinstance(value, datetime):
        expiry = value
    elif isinstance(value, str):
        try:
            expiry = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return False
    else:
        return False
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    return expiry > _now_utc()


# ---------------------------------------------------------------------------
# Email rendering (privacy-safe: no recipient info embedded)
# ---------------------------------------------------------------------------

def _esc(s: Any) -> str:
    return (
        str(s or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _render_report_html(report: Dict[str, Any]) -> str:
    summary = report.get("summary") or {}
    title = summary.get("title") or report.get("room_label") or "Progress Report"
    overview = summary.get("overview") or ""
    key_points = summary.get("key_points") or []
    decisions = summary.get("decisions") or []
    action_items = summary.get("action_items") or []
    date = (report.get("created_at") or "")[:10]
    scope = report.get("scope") or ""
    group_name = report.get("group_name") or ""
    brand = _public_report_brand_profile(report.get("brand_profile"))
    palette = REPORT_VISUAL_TREATMENTS[brand["visual_treatment"]]
    logo_html = (
        f'<img src="{_esc(brand["logo_url"])}" alt="{_esc(brand["display_name"])} logo" '
        'width="120" style="display:block;max-width:120px;max-height:52px;'
        'object-fit:contain;margin:0 0 14px 0;" />'
        if brand.get("logo_url")
        else ""
    )

    kp_html = "".join(f'<li>{_esc(p)}</li>' for p in key_points)
    dec_html = "".join(f'<li>{_esc(d)}</li>' for d in decisions)
    ai_rows = "".join(
        f'<tr><td>{_esc(a.get("action"))}</td><td>{_esc(a.get("owner"))}</td>'
        f'<td>{_esc(a.get("timeline"))}</td></tr>'
        for a in action_items
    )

    return f"""<!DOCTYPE html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#F5F2EE;color:#2B211B;margin:0;padding:24px;">
<div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E5DED7;border-radius:18px;overflow:hidden;">
<div style="background:{palette['header']};padding:30px;color:#FFFFFF;">
{logo_html}<p style="color:{palette['accent']};font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin:0 0 8px;">{_esc(brand['display_name'])}</p>
<h1 style="font-size:28px;line-height:1.2;margin:0;">{_esc(title)}</h1>
<p style="color:#D6D0CA;font-size:13px;margin:10px 0 0;">{_esc(date)}{(' &middot; ' + _esc(group_name)) if group_name else ''}</p>
</div>
<div style="padding:30px;">
{('<p style="font-size:15px;line-height:1.7;">' + _esc(overview) + '</p>') if overview else ''}
{('<h3 style="color:' + palette['accent_dark'] + ';">Key Points</h3><ul style="line-height:1.7;">' + kp_html + '</ul>') if kp_html else ''}
{('<h3 style="color:' + palette['accent_dark'] + ';">Decisions</h3><ul style="line-height:1.7;">' + dec_html + '</ul>') if dec_html else ''}
{('<h3 style="color:' + palette['accent_dark'] + ';">Commitments</h3><table style="width:100%;border-collapse:collapse;" border="1" cellpadding="8"><tr style="background:' + palette['tint'] + ';"><th>Commitment</th><th>Owner</th><th>When</th></tr>' + ai_rows + '</table>') if ai_rows else ''}
</div>
<div style="border-top:1px solid #E5DED7;padding:18px 30px;color:#6E675F;font-size:12px;line-height:1.6;">
Private Progress report delivered through <a href="https://upsprint.io/app" style="color:#C15E5F;">UpSprint.io</a>.
Access remains controlled by your UpSprint.io account. <a href="https://upsprint.io/privacy" style="color:{palette['accent_dark']};">Privacy information</a>.
</div>
</div></body></html>"""


def _render_report_text(report: Dict[str, Any]) -> str:
    summary = report.get("summary") or {}
    title = summary.get("title") or report.get("room_label") or "Progress Report"
    brand = _public_report_brand_profile(report.get("brand_profile"))
    lines = [
        brand["display_name"],
        title,
        (report.get("created_at") or "")[:10],
        "",
    ]
    if summary.get("overview"):
        lines += ["OVERVIEW", summary["overview"], ""]
    if summary.get("key_points"):
        lines += ["KEY POINTS"] + [f"- {p}" for p in summary["key_points"]] + [""]
    if summary.get("decisions"):
        lines += ["DECISIONS"] + [f"- {d}" for d in summary["decisions"]] + [""]
    if summary.get("action_items"):
        lines += ["COMMITMENTS"]
        for a in summary["action_items"]:
            lines.append(f"- {a.get('action')} ({a.get('owner')})")
        lines.append("")
    lines += [
        "PRIVATE PROGRESS REPORT",
        "Delivered through UpSprint.io. Access remains controlled by your UpSprint.io account.",
        "Privacy: https://upsprint.io/privacy",
    ]
    return "\n".join(lines).strip()


def _render_digest_html(
    reports: List[Dict[str, Any]],
    team: Dict[str, Any],
    local_now: datetime,
    brand_profile: Optional[Dict[str, Any]] = None,
) -> str:
    team_name = team.get("team_name") or "Your Team"
    date_str = local_now.strftime("%B %d, %Y")
    brand = _public_report_brand_profile(
        brand_profile or resolve_digest_brand_profile(reports)
    )
    palette = REPORT_VISUAL_TREATMENTS[brand["visual_treatment"]]
    header_logo_html = (
        f'<img src="{_esc(brand["logo_url"])}" alt="{_esc(brand["display_name"])} logo" '
        'width="120" style="display:block;max-width:120px;max-height:48px;'
        'object-fit:contain;margin:0 0 12px 0;" />'
        if brand.get("logo_url")
        else ""
    )
    rows_html = ""
    for r in reports:
        summary = r.get("summary") or {}
        title = summary.get("title") or r.get("room_label") or "Sprint"
        ai_count = len(summary.get("action_items") or [])
        scope = r.get("scope") or ""
        group_name = r.get("group_name") or ""
        label = group_name or scope.capitalize()
        report_brand = _public_report_brand_profile(r.get("brand_profile"))
        report_palette = REPORT_VISUAL_TREATMENTS[
            report_brand["visual_treatment"]
        ]
        report_logo_html = (
            f'<img src="{_esc(report_brand["logo_url"])}" '
            f'alt="{_esc(report_brand["display_name"])} logo" width="72" '
            'style="display:block;max-width:72px;max-height:28px;'
            'object-fit:contain;margin:0 0 7px 0;" />'
            if report_brand.get("logo_url")
            else ""
        )
        rows_html += (
            f'<div style="border:1px solid #ddd;border-left:4px solid {report_palette["accent"]};border-radius:6px;padding:12px;margin-bottom:12px;">'
            f'{report_logo_html}'
            f'<span style="color:{report_palette["accent_dark"]};font-size:11px;font-weight:700;">{_esc(report_brand["display_name"])}</span><br/>'
            f'<strong>{_esc(title)}</strong>'
            f'<span style="color:#555;font-size:13px;"> &middot; {_esc(label)}</span>'
            f'<br/><span style="font-size:12px;color:#777;">{r.get("created_at","")[:10]}'
            f' &middot; {ai_count} Commitment{"s" if ai_count != 1 else ""}</span>'
            f'</div>'
        )
    return f"""<!DOCTYPE html>
<html><body style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:24px;">
{header_logo_html}
<p style="color:{palette['accent_dark']};font-weight:700;">{_esc(brand['display_name'])}</p>
<h1 style="color:{palette['header']};">Progress Digest</h1>
<p style="color:#555;">{_esc(team_name)} &middot; {_esc(date_str)}</p>
{rows_html}
<hr/><p style="color:#777;font-size:12px;">Private digest delivered through <a href="https://upsprint.io/app" style="color:#C15E5F;">UpSprint.io</a>. Access remains controlled by your UpSprint.io account. <a href="https://upsprint.io/privacy">Privacy information</a>.</p>
</body></html>"""


def _render_digest_text(
    reports: List[Dict[str, Any]],
    team: Dict[str, Any],
    local_now: datetime,
    brand_profile: Optional[Dict[str, Any]] = None,
) -> str:
    brand = _public_report_brand_profile(
        brand_profile or resolve_digest_brand_profile(reports)
    )
    lines = [
        brand["display_name"],
        f"PROGRESS DIGEST: {team.get('team_name') or 'Your Team'}",
        local_now.strftime("%B %d, %Y"),
        "",
    ]
    for r in reports:
        summary = r.get("summary") or {}
        title = summary.get("title") or r.get("room_label") or "Sprint"
        lines.append(f"- {title} ({r.get('created_at', '')[:10]})")
    lines += [
        "",
        "Private digest delivered through UpSprint.io.",
        "Privacy: https://upsprint.io/privacy",
    ]
    return "\n".join(lines).strip()

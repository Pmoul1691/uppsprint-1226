"""
Meeting Recordings, host-initiated recording of a live Sprint/Live room that is
captured CLIENT-SIDE (mixed WebAudio of every audible participant), uploaded here
in short audio chunks, transcribed per-chunk via OpenAI, then turned into ONE
structured Claude summary that is emailed to every signed-in attendee.

Why client-side + chunked: there is no object storage (S3) in this deployment and
OpenAI rejects audio files >25MB, so the browser records the mixed room audio,
rotates the MediaRecorder every few minutes, and POSTs each segment here. Each
chunk is transcribed synchronously on arrival; when the host stops, a single
idempotent finalizer concatenates the ordered transcripts, summarizes once, emails
every signed-in attendee individually, and then DELETES the stored transcript text.

PRIVACY:
  - Chunk audio bytes are transcribed in-memory and never written to disk.
  - Per-chunk transcript TEXT is stored only transiently (to survive across the
    chunked, multi-worker request lifecycle) and is $unset the moment the summary
    is produced. The raw transcript is never returned to clients and never logged.
  - Only the host (host_user_id) can read/stop/delete their recording.

Gating (feature-flag + cohort, roll out to a test cohort first):
  - RECORDINGS_ENABLED = "1"|"true" turns the feature on
  - RECORDINGS_COHORT  = comma-separated emails (when set, only these)
  - admins (is_admin via ADMIN_EMAILS) always have access
Every endpoint ALSO filters by host_user_id, the 404-hide is rollout gating,
NOT authorization.

Storage is MongoDB (collections: recordings, recording_events).
"""

from __future__ import annotations

import os
import uuid
import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

import jwt
from fastapi import APIRouter, HTTPException, Request, UploadFile, File, Form
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

# LiveKit is loaded lazily on the first /stop call so its ~1 s import cost is
# not paid during cold-start. _ensure_livekit() is called inside
# _verify_attendee_ids; if unavailable the function returns [] (fail-closed
# to host-only recap), matching the old defensive behaviour.
_LIVEKIT_AVAILABLE: Optional[bool] = None  # None = not yet tried
LiveKitAPI = ListParticipantsRequest = None


def _ensure_livekit() -> None:
    """Import the LiveKit SDK the first time it is needed (idempotent)."""
    global _LIVEKIT_AVAILABLE, LiveKitAPI, ListParticipantsRequest
    if _LIVEKIT_AVAILABLE is not None:
        return
    try:
        from livekit.api import LiveKitAPI as _LK, ListParticipantsRequest as _LP
        LiveKitAPI = _LK
        ListParticipantsRequest = _LP
        _LIVEKIT_AVAILABLE = True
    except Exception:  # pragma: no cover
        _LIVEKIT_AVAILABLE = False

from db import db
from services.rate_limit import check_rate_limit
from services.transcription import (
    transcribe_chunk,
    is_configured as transcription_configured,
    TranscriptionError,
    MAX_AUDIO_BYTES,
)
from services.meeting_summary_generator import (
    generate_summary,
    MeetingSummaryError,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/recordings", tags=["recordings"])

JWT_SECRET = os.environ["JWT_SECRET"]

LIVEKIT_URL = os.environ.get("LIVEKIT_URL", "")
LIVEKIT_API_KEY = os.environ.get("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.environ.get("LIVEKIT_API_SECRET", "")

SCHEMA_VERSION = 2
MAX_CHUNKS = 240                       # ~20h at 5-min segments; a hard sanity ceiling
SEGMENT_TARGET_MS = 5 * 60 * 1000      # advisory value handed to the client
# Reclaim a finalize that never completed. Must comfortably exceed a real finalize
# (Claude summary + one email = seconds), so a second finalizer is only ever spawned
# for a genuinely crashed/hung one, never racing a healthy in-flight finalize.
STALE_FINALIZE_MINUTES = 10
# After the host stops, a chunk can still be permanently lost (a failed client
# upload). Rather than wedge the recording in "processing" forever, and keep its
# transient transcript text stored indefinitely, finalize with whatever chunks DID
# arrive (marked partial) once no new chunk has landed for this grace period.
STOPPED_GRACE_MINUTES = 3
# How often the leader-gated recovery sweeper looks for stopped recordings that no
# request ever woke up (host closed the tab after a chunk was lost). See
# run_recordings_sweeper_loop.
RECORDINGS_SWEEP_INTERVAL_SECONDS = 60
# A session must capture at least this much conversation to be worth transcribing
# into a Claude summary + recap email. Shorter sessions (accidental clicks, quick
# tests, someone who joins and leaves) are discarded with a friendly message and no
# summary/email. Measured server-side from start (created_at) to stop (stopped_at),
# so it is enforced regardless of what the client does.
MIN_CONVERSATION_SECONDS = 180

# Keep references to fire-and-forget finalize tasks so they aren't GC'd mid-flight.
_FINALIZE_TASKS: set = set()


# --------------------------------------------------------------------------- #
# Gating + auth
# --------------------------------------------------------------------------- #
def _admin_emails() -> set:
    raw = os.environ.get("ADMIN_EMAILS", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _flag_enabled() -> bool:
    return (os.environ.get("RECORDINGS_ENABLED", "") or "").strip().lower() in (
        "1", "true", "yes", "on",
    )


def _cohort() -> set:
    raw = os.environ.get("RECORDINGS_COHORT", "") or ""
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def _enabled_for(user: Dict[str, Any]) -> bool:
    if user.get("is_admin"):
        return True
    if not _flag_enabled():
        return False
    cohort = _cohort()
    if not cohort:
        return True
    return (user.get("email") or "").strip().lower() in cohort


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
    # Admin status is driven by ADMIN_EMAILS, not a stored field (legacy pattern).
    user["is_admin"] = bool(user.get("is_admin")) or (
        (user.get("email") or "").strip().lower() in _admin_emails()
    )
    return user


async def _require_access(request: Request) -> Dict[str, Any]:
    """Authenticated AND in the recordings cohort. 404 (not 403) for users outside
    the cohort so the feature stays invisible during rollout."""
    user = await _get_user(request)
    if not _enabled_for(user):
        raise HTTPException(status_code=404, detail="Not found")
    return user


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_iso(ts: Optional[str]) -> Optional[datetime]:
    try:
        return datetime.fromisoformat(ts) if ts else None
    except (TypeError, ValueError):
        return None


def _recording_seconds(doc: Dict[str, Any]) -> Optional[float]:
    """Wall-clock seconds the host actually recorded (start → stop). Returns None when
    it can't be determined (legacy docs, or a recording that never received a /stop),
    so the minimum-conversation gate fails OPEN rather than discarding a real session."""
    start = _parse_iso(doc.get("created_at"))
    stop = _parse_iso(doc.get("stopped_at"))
    if not start or not stop:
        return None
    return max(0.0, (stop - start).total_seconds())


def _host_display_name(user: Dict[str, Any]) -> str:
    return (
        (user.get("name") or "").strip()
        or (user.get("full_name") or "").strip()
        or (user.get("email") or "").split("@")[0]
        or "Host"
    )


def _sanitize_user_ids(raw: Optional[List[str]]) -> List[str]:
    """Attendee LiveKit identities captured client-side at stop. These are UNTRUSTED
    hints, capped (≤50, ≤64 chars each) and stripped of blanks/guests. They are only
    ever used to look up REAL accounts (and thus emails) server-side at finalize via
    db.users; a spoofed value can't inject an email, it just fails to resolve."""
    out: List[str] = []
    for v in (raw or []):
        s = str(v or "").strip()[:64]
        if s and not s.startswith("guest_") and s not in out:
            out.append(s)
        if len(out) >= 50:
            break
    return out


async def _verify_attendee_ids(room_name: str, candidate_ids: List[str]) -> List[str]:
    """Keep only the client-claimed attendee identities that LiveKit confirms were
    actually in the room. The /stop body is attacker-controllable and user_ids are
    harvestable (e.g. /api/presence/available), so without this a recorder could spoof
    participant_user_ids to email the recap to people who were never in the session.
    LiveKit's room roster is the authoritative source of truth.

    Fails CLOSED: if LiveKit is unconfigured/unavailable or the lookup errors, returns
    [] so the recap goes to the host ONLY, never to unverified ids. Called at stop,
    while the room is still populated (finalize runs later, when it may be empty)."""
    if not candidate_ids:
        return []
    room = (room_name or "").strip()
    _ensure_livekit()
    if not (room and _LIVEKIT_AVAILABLE and LIVEKIT_URL and LIVEKIT_API_KEY and LIVEKIT_API_SECRET):
        return []
    lk = None
    try:
        lk = LiveKitAPI(url=LIVEKIT_URL, api_key=LIVEKIT_API_KEY, api_secret=LIVEKIT_API_SECRET)
        res = await lk.room.list_participants(ListParticipantsRequest(room=room))
        present = {str(p.identity) for p in (getattr(res, "participants", None) or [])}
        return [i for i in candidate_ids if i in present]
    except Exception as e:  # pragma: no cover, never block stop on a roster lookup
        logger.warning("LiveKit roster verify failed (%s): %s", room, type(e).__name__)
        return []
    finally:
        if lk is not None:
            try:
                await lk.aclose()
            except Exception:
                pass


async def _resolve_recap_recipients(doc: Dict[str, Any]) -> List[Dict[str, str]]:
    """Everyone who should receive the recap: the recorder (host) PLUS every signed-in
    attendee whose captured identity maps to a real Upsprint account. Guests (no account)
    are excluded by design. Emails are deduped case-insensitively and the host is always
    included first, even if roster capture missed them, so a bad client can never drop
    the recorder from their own recap. Returns [{email, name}]; SERVER-SIDE ONLY, the
    raw recipient list is never exposed to clients (see _public)."""
    recipients: List[Dict[str, str]] = []
    seen: set = set()

    def _add(email: str, name: str) -> None:
        e = (email or "").strip()
        key = e.lower()
        if e and key not in seen:
            seen.add(key)
            recipients.append({"email": e, "name": (name or "").strip() or e.split("@")[0]})

    _add(doc.get("host_email") or "", doc.get("host_name") or "")

    host_user_id = doc.get("host_user_id")
    ids = [i for i in (doc.get("participant_user_ids") or []) if i and i != host_user_id]
    if ids:
        try:
            cursor = db.users.find(
                {"user_id": {"$in": ids[:50]}},
                {"_id": 0, "email": 1, "name": 1, "full_name": 1},
            )
            async for u in cursor:
                _add(u.get("email") or "", (u.get("name") or u.get("full_name") or ""))
        except Exception as e:  # pragma: no cover, never block the recap on a lookup error
            logger.warning(
                "Recap recipient lookup failed (%s): %s",
                doc.get("recording_id"), type(e).__name__,
            )

    return recipients


def _public(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Client-safe projection: status + summary, NEVER chunk transcript text, and NEVER
    attendee identities or email addresses. email_sends is reduced to per-send status/timing
    (the `recipient` address is stripped) plus a count of how many people the recap reached."""
    s = doc.get("summary") or None
    sends = doc.get("email_sends") or []
    return {
        "recording_id": doc.get("recording_id"),
        "status": doc.get("status"),
        "room_label": doc.get("room_label"),
        "expected_chunks": doc.get("expected_chunks"),
        "received_chunks": doc.get("received_chunks", 0),
        "summary": s,
        "error": doc.get("error"),
        "partial": doc.get("partial"),
        "reportable": bool(doc.get("reporting_context")),
        "email_sends": [{"status": e.get("status"), "sent_at": e.get("sent_at")} for e in sends],
        "recap_recipient_count": len([e for e in sends if e.get("status") == "sent"]),
        "created_at": doc.get("created_at"),
        "finished_at": doc.get("finished_at"),
    }


def _list_item(doc: Dict[str, Any]) -> Dict[str, Any]:
    summary = doc.get("summary") or {}
    return {
        "recording_id": doc.get("recording_id"),
        "status": doc.get("status"),
        "room_label": doc.get("room_label"),
        "title": summary.get("title"),
        "action_item_count": len(summary.get("action_items") or []),
        "partial": doc.get("partial"),
        "created_at": doc.get("created_at"),
        "finished_at": doc.get("finished_at"),
    }


async def log_event(user_id: str, recording_id: Optional[str], event: str, props: Optional[dict] = None) -> None:
    """Fire-and-forget instrumentation. Stores only counts/metadata, never any
    transcript or summary content."""
    try:
        await db.recording_events.insert_one({
            "event_id": uuid.uuid4().hex,
            "user_id": user_id,
            "recording_id": recording_id,
            "event": event,
            "props": props or {},
            "created_at": _now_iso(),
        })
    except Exception as e:  # pragma: no cover
        logger.debug("recording_events insert failed (%s): %s", event, e)


def _esc(s: Any) -> str:
    return (
        str(s or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _render_summary_html(doc: Dict[str, Any]) -> str:
    s = doc.get("summary") or {}
    title = s.get("title") or "Sprint"
    room = doc.get("room_label") or "UpSprint.io room"
    date = (doc.get("created_at") or "")[:10]

    def section(heading: str, body: str) -> str:
        if not body:
            return ""
        return (
            f'<h3 style="margin:28px 0 8px;font-size:13px;letter-spacing:.08em;'
            f'text-transform:uppercase;color:#5f6368;">{_esc(heading)}</h3>{body}'
        )

    def bullets(items: List[str]) -> str:
        if not items:
            return ""
        lis = "".join(f'<li style="margin:4px 0;">{_esc(i)}</li>' for i in items)
        return f'<ul style="margin:0;padding-left:20px;color:#202124;">{lis}</ul>'

    def quotes(items: List[str]) -> str:
        if not items:
            return ""
        return "".join(
            f'<blockquote style="margin:10px 0;padding:10px 16px;border-left:3px solid '
            f'#1a73e8;background:#f8f9fa;color:#202124;font-style:italic;">{_esc(q)}</blockquote>'
            for q in items
        )

    ai = s.get("action_items") or []
    if ai:
        rows = "".join(
            f'<tr>'
            f'<td style="padding:8px;border:1px solid #dadce0;color:#202124;">{_esc(a.get("action"))}</td>'
            f'<td style="padding:8px;border:1px solid #dadce0;color:#202124;white-space:nowrap;">{_esc(a.get("owner"))}</td>'
            f'<td style="padding:8px;border:1px solid #dadce0;color:#202124;white-space:nowrap;">{_esc(a.get("timeline"))}</td>'
            f'</tr>'
            for a in ai
        )
        action_html = (
            '<table style="border-collapse:collapse;width:100%;font-size:14px;">'
            '<thead><tr>'
            '<th style="padding:8px;border:1px solid #dadce0;background:#f1f3f4;text-align:left;">Action</th>'
            '<th style="padding:8px;border:1px solid #dadce0;background:#f1f3f4;text-align:left;">Owner</th>'
            '<th style="padding:8px;border:1px solid #dadce0;background:#f1f3f4;text-align:left;">When</th>'
            f'</tr></thead><tbody>{rows}</tbody></table>'
        )
    else:
        action_html = ""

    overview = (
        f'<p style="margin:0;color:#202124;line-height:1.6;">{_esc(s.get("overview"))}</p>'
        if s.get("overview") else ""
    )

    partial_banner = (
        '<p style="margin:0 0 20px;padding:10px 14px;background:#fef7e0;'
        'border:1px solid #fde293;border-radius:6px;color:#7a5b00;font-size:13px;'
        'line-height:1.5;">Heads up, part of the room audio was lost during this '
        'session, so this recap may be incomplete.</p>'
    ) if doc.get("partial") else ""

    return f"""<!DOCTYPE html>
<html><body style="margin:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="max-width:640px;margin:0 auto;padding:32px 24px;">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5f6368;">Sprint Recap</p>
    <h1 style="margin:0;font-size:24px;color:#202124;">{_esc(title)}</h1>
    <p style="margin:6px 0 0;color:#5f6368;font-size:14px;">{_esc(room)} &middot; {_esc(date)}</p>
    <hr style="border:none;border-top:1px solid #dadce0;margin:24px 0;" />
    {partial_banner}
    {section("Overview", overview)}
    {section("Key Points", bullets(s.get("key_points") or []))}
    {section("Decisions", bullets(s.get("decisions") or []))}
    {section("Commitments", action_html)}
    {section("Highlights", quotes(s.get("highlights") or []))}
    <hr style="border:none;border-top:1px solid #dadce0;margin:28px 0 12px;" />
    <p style="margin:0;color:#C15E5F;font-size:12px;">Recorded with an in-room notice &middot; via UpSprint.io</p>
  </div>
</body></html>"""


def _render_summary_text(doc: Dict[str, Any]) -> str:
    s = doc.get("summary") or {}
    title = s.get("title") or "Sprint"
    lines = [f"SPRINT RECAP, {title}", (doc.get("room_label") or ""), ""]
    if doc.get("partial"):
        lines += ["Heads up: part of the Room audio was lost during this Sprint, so this recap may be incomplete.", ""]
    if s.get("overview"):
        lines += ["OVERVIEW", s["overview"], ""]
    if s.get("key_points"):
        lines += ["KEY POINTS"] + [f"- {b}" for b in s["key_points"]] + [""]
    if s.get("decisions"):
        lines += ["DECISIONS"] + [f"- {b}" for b in s["decisions"]] + [""]
    if s.get("action_items"):
        lines += ["COMMITMENTS"]
        for a in s["action_items"]:
            when = f", {a.get('timeline')}" if a.get("timeline") else ""
            lines.append(f"- {a.get('action')} ({a.get('owner')}{when})")
        lines.append("")
    return "\n".join(lines).strip()


# --------------------------------------------------------------------------- #
# Finalization state machine
# --------------------------------------------------------------------------- #
def _schedule_finalize(recording_id: str, claim_token: str) -> None:
    task = asyncio.create_task(_run_finalize(recording_id, claim_token))
    _FINALIZE_TASKS.add(task)
    task.add_done_callback(_FINALIZE_TASKS.discard)


async def _maybe_finalize(recording_id: str) -> None:
    """If the recording is stopped and every expected chunk has arrived, atomically
    claim it and schedule the one-shot finalizer. Safe to call from any worker /
    request: the claim filter guarantees exactly one finalizer runs (with a stale
    reclaim so a crashed finalizer can be retried).

    The claim writes a unique token into ``finalize_claimed_at``; that token is handed
    to the finalizer, which re-asserts ownership before emailing and guards every
    terminal write with it. So even if a stale reclaim races a slow-but-alive
    finalizer, only the current owner can email the host or write the result."""
    doc = await db.recordings.find_one(
        {"recording_id": recording_id},
        {"_id": 0, "status": 1, "expected_chunks": 1, "received_chunks": 1,
         "finalize_claimed_at": 1, "finalize_retry_after": 1, "updated_at": 1},
    )
    if not doc or doc.get("status") != "processing":
        return
    expected = doc.get("expected_chunks")
    if expected is None:
        return  # host hasn't stopped yet, nothing to finalize
    retry_after = doc.get("finalize_retry_after")
    if retry_after and retry_after > _now_iso():
        return
    if doc.get("received_chunks", 0) < expected:
        # A chunk can be permanently lost. Don't block forever: once no new chunk has
        # arrived for the grace period (updated_at only advances on stop / chunk write
        # / claim), finalize with whatever DID arrive, the result is marked partial.
        grace_cutoff = (
            datetime.now(timezone.utc) - timedelta(minutes=STOPPED_GRACE_MINUTES)
        ).isoformat()
        last_activity = doc.get("updated_at") or ""
        if not (last_activity and last_activity < grace_cutoff):
            return

    stale_cutoff = (datetime.now(timezone.utc) - timedelta(minutes=STALE_FINALIZE_MINUTES)).isoformat()
    claim_token = f"{_now_iso()}:{uuid.uuid4().hex[:12]}"
    claim = await db.recordings.update_one(
        {
            "recording_id": recording_id,
            "status": "processing",
            "$or": [
                {"finalize_claimed_at": None},
                {"finalize_claimed_at": {"$exists": False}},
                {"finalize_claimed_at": {"$lt": stale_cutoff}},
            ],
        },
        {
            "$set": {"finalize_claimed_at": claim_token, "updated_at": _now_iso()},
            "$unset": {"finalize_retry_after": ""},
        },
    )
    if claim.modified_count == 0:
        return  # another worker owns the finalize
    _schedule_finalize(recording_id, claim_token)


async def _run_finalize(recording_id: str, claim_token: str) -> None:
    """Concatenate ordered transcripts → ONE Claude summary → email host → persist
    the summary and DELETE the stored transcript text. Resets to failed on error.

    Every terminal write is guarded by ``claim_token`` (the value this finalizer wrote
    into ``finalize_claimed_at`` when it claimed the job) and ownership is re-asserted
    immediately before the host email, so a stale-reclaimed duplicate finalizer can
    never double-send the recap or clobber the live one's result."""
    partial = None  # set once chunk accounting is known; surfaced on every terminal write
    doc: Optional[Dict[str, Any]] = None
    try:
        doc = await db.recordings.find_one({"recording_id": recording_id}, {"_id": 0})
        if not doc:
            return

        texts: Dict[str, Any] = doc.get("chunk_texts") or {}
        ordered_keys = sorted(texts.keys(), key=lambda k: int(k))
        transcript = "\n".join(
            str(texts[k]).strip() for k in ordered_keys if str(texts[k] or "").strip()
        ).strip()

        # A recording is "partial" when an expected chunk never arrived or a chunk
        # failed transcription. The host must be told the recap may be incomplete,
        # never mark a lossy recording "ready" silently.
        expected_total = doc.get("expected_chunks") or 0
        received_total = doc.get("received_chunks", 0)
        failed_chunks = sum(
            1 for m in (doc.get("chunk_meta") or []) if (m or {}).get("status") == "failed"
        )
        missing_chunks = max(0, expected_total - received_total)
        partial = (
            {"missing_chunks": missing_chunks, "failed_chunks": failed_chunks}
            if (missing_chunks or failed_chunks) else None
        )

        # Minimum-conversation rule: a session must capture at least
        # MIN_CONVERSATION_SECONDS of audio to be worth summarizing. Measured
        # server-side (start → stop) so the client can't bypass it. Discard shorter
        # sessions WITHOUT a Claude summary or recap email. Fails open when duration
        # is unknown (legacy docs) so a real session is never silently dropped.
        duration = _recording_seconds(doc)
        if duration is not None and duration < MIN_CONVERSATION_SECONDS:
            mins = max(1, MIN_CONVERSATION_SECONDS // 60)
            res = await db.recordings.update_one(
                {"recording_id": recording_id, "finalize_claimed_at": claim_token},
                {"$set": {
                    "status": "failed",
                    "error": (
                        f"This Sprint was too short to summarize, recordings need at "
                        f"least {mins} minutes of conversation."
                    ),
                    "partial": partial,
                    "finished_at": _now_iso(),
                    "updated_at": _now_iso(),
                }, "$unset": {"chunk_texts": "", "active_room_name": ""}},
            )
            # Only log when we actually won the claim (avoids misleading events on a
            # stale-claim race where another worker already finalized this recording).
            if res.modified_count:
                await log_event(doc.get("host_user_id"), recording_id, "recording_too_short",
                                {"duration_seconds": int(duration)})
            return

        if not transcript:
            err = (
                "No usable speech was captured, some of the audio was lost."
                if partial else "No speech was captured to summarize."
            )
            await db.recordings.update_one(
                {"recording_id": recording_id, "finalize_claimed_at": claim_token},
                {"$set": {
                    "status": "failed",
                    "error": err,
                    "partial": partial,
                    "finished_at": _now_iso(),
                    "updated_at": _now_iso(),
                }, "$unset": {"chunk_texts": "", "active_room_name": ""}},
            )
            await log_event(doc.get("host_user_id"), recording_id, "recording_finalize_empty",
                            {"missing_chunks": missing_chunks, "failed_chunks": failed_chunks})
            return

        report_attendees: List[Dict[str, Any]] = []
        participant_names = doc.get("participant_names") or []
        if doc.get("reporting_context"):
            # For organization reporting, names and identities come only from
            # server-side team membership intersected with the LiveKit-verified
            # roster. Client-supplied display names never enter the hierarchy.
            from services.meeting_reports import resolve_verified_reporting_attendees
            report_attendees = await resolve_verified_reporting_attendees(
                doc["reporting_context"],
                doc.get("participant_user_ids") or [],
                doc.get("host_user_id"),
            )
            participant_names = [
                a.get("name") for a in report_attendees if a.get("name")
            ]

        gen = await generate_summary(
            transcript=transcript,
            room_label=doc.get("room_label"),
            session_date=(doc.get("created_at") or "")[:10],
            participant_names=participant_names,
        )

        # Re-assert ownership right before the irreversible host email. If a stale
        # reclaim handed the job to a second finalizer while we were summarizing, bail
        # out here so the recap is emailed exactly once.
        still_owner = await db.recordings.find_one(
            {"recording_id": recording_id, "finalize_claimed_at": claim_token, "status": "processing"},
            {"_id": 0, "recording_id": 1},
        )
        if not still_owner:
            return

        # Reportable organization meetings write a durable role-scoped archive
        # and outbox. Ordinary recordings retain the existing recap flow.
        if doc.get("reporting_context"):
            from services.meeting_reports import create_layered_report_archive
            await create_layered_report_archive(
                doc,
                transcript,
                gen,
                report_attendees,
            )

        # Email the recap to EVERY signed-in attendee, the recorder (host) plus every
        # participant whose captured identity maps to a real account. Claim the email
        # batch atomically ONCE (guarded by our claim_token) so a stale reclaim can never
        # re-send: whichever finalizer wins this write is the only sender. Accepted
        # tradeoff, a crash partway through the batch may drop the remaining recipients,
        # but no one is ever double-sent (we never re-enter this block once claimed).
        email_sends: List[Dict[str, Any]] = []
        recipients = (
            []
            if doc.get("reporting_context")
            else await _resolve_recap_recipients(doc)
        )
        email_claimed = bool(recipients) and (await db.recordings.update_one(
            {"recording_id": recording_id, "finalize_claimed_at": claim_token,
             "$or": [{"email_claimed": None}, {"email_claimed": {"$exists": False}}]},
            {"$set": {"email_claimed": claim_token, "updated_at": _now_iso()}},
        )).modified_count == 1
        if recipients and email_claimed:
            from emails.service import BrevoEmailService, EmailRecipient
            service = BrevoEmailService()
            merged = dict(doc)
            merged["summary"] = gen["summary"]
            merged["partial"] = partial
            title = gen["summary"].get("title") or "your Sprint"
            html_content = _render_summary_html(merged)
            text_content = _render_summary_text(merged)
            # One email PER recipient, never a shared To:/CC, which would expose every
            # attendee's address to all the others.
            for r in recipients:
                addr = r["email"]
                try:
                    result = await asyncio.to_thread(
                        service.send_email,
                        to=[EmailRecipient(addr, r.get("name"))],
                        subject=f"Your Sprint recap, {title}",
                        html_content=html_content,
                        text_content=text_content,
                        tags=["meeting_recap"],
                    )
                    email_sends.append({
                        "recipient": addr,
                        "status": (result or {}).get("status") if isinstance(result, dict) else "error",
                        "message_id": (result or {}).get("messageId") if isinstance(result, dict) else None,
                        "sent_at": _now_iso(),
                    })
                except Exception as e:
                    logger.warning("Recording recap email failed (%s): %s", recording_id, type(e).__name__)
                    email_sends.append({"recipient": addr, "status": "error", "message_id": None, "sent_at": _now_iso()})

        update: Dict[str, Any] = {
            "$set": {
                "status": "ready",
                "summary": gen["summary"],
                "generation": gen["generation"],
                "error": None,
                "partial": partial,
                "finished_at": _now_iso(),
                "updated_at": _now_iso(),
            },
            # Delete the transient transcript text the moment the summary exists.
            "$unset": {"chunk_texts": "", "active_room_name": ""},
        }
        if email_sends:
            update["$push"] = {"email_sends": {"$each": email_sends}}
        await db.recordings.update_one(
            {"recording_id": recording_id, "finalize_claimed_at": claim_token}, update
        )
        if doc.get("reporting_context"):
            # Archive creation is part of finalization; delivery is an outbox
            # concern and must never make a successfully generated report fail.
            # Provider-level idempotency keys plus durable per-recipient rows
            # make this safe to retry from the sweeper.
            try:
                from services.meeting_reports import process_pending_report_deliveries
                await process_pending_report_deliveries(recording_id=recording_id)
            except Exception as e:
                logger.warning(
                    "Meeting report delivery pass failed (%s): %s",
                    recording_id,
                    type(e).__name__,
                )
        await log_event(doc.get("host_user_id"), recording_id, "recording_ready", {
            "action_items": len(gen["summary"].get("action_items") or []),
            "transcript_chars": gen["generation"].get("transcript_chars"),
            "recap_recipients": len(recipients),
            "recap_sent": len([e for e in email_sends if e.get("status") == "sent"]),
            "partial": bool(partial),
        })
    except MeetingSummaryError as e:
        if doc and doc.get("reporting_context"):
            await _retry_or_fail_reportable_finalize(
                recording_id,
                claim_token,
                doc,
                partial,
                str(e)[:300],
            )
        else:
            await db.recordings.update_one(
                {"recording_id": recording_id, "finalize_claimed_at": claim_token},
                {"$set": {"status": "failed", "error": str(e)[:300], "partial": partial,
                          "finished_at": _now_iso(), "updated_at": _now_iso()},
                 "$unset": {"chunk_texts": "", "active_room_name": ""}},
            )
            await log_event(None, recording_id, "recording_failed", {"reason": str(e)[:200]})
    except Exception as e:
        logger.warning("Recording finalize crashed (%s): %s", recording_id, type(e).__name__)
        if doc and doc.get("reporting_context"):
            await _retry_or_fail_reportable_finalize(
                recording_id,
                claim_token,
                doc,
                partial,
                "Processing failed. Please try again.",
            )
        else:
            await db.recordings.update_one(
                {"recording_id": recording_id, "finalize_claimed_at": claim_token},
                {"$set": {"status": "failed", "error": "Processing failed. Please try again.",
                          "partial": partial, "finished_at": _now_iso(), "updated_at": _now_iso()},
                 "$unset": {"chunk_texts": "", "active_room_name": ""}},
            )


async def _retry_or_fail_reportable_finalize(
    recording_id: str,
    claim_token: str,
    doc: Dict[str, Any],
    partial: Optional[Dict[str, Any]],
    terminal_error: str,
) -> None:
    """Keep transcript chunks for bounded automatic retries of reportable meetings."""
    attempts = int(doc.get("finalize_failures") or 0) + 1
    if attempts < 3:
        retry_at = (
            datetime.now(timezone.utc) + timedelta(minutes=5)
        ).isoformat()
        await db.recordings.update_one(
            {"recording_id": recording_id, "finalize_claimed_at": claim_token},
            {
                "$set": {
                    "status": "processing",
                    "error": "Report generation was delayed and will retry automatically.",
                    "partial": partial,
                    "finalize_failures": attempts,
                    "finalize_retry_after": retry_at,
                    "updated_at": _now_iso(),
                },
                "$unset": {"finalize_claimed_at": ""},
            },
        )
        return
    await db.recordings.update_one(
        {"recording_id": recording_id, "finalize_claimed_at": claim_token},
        {
            "$set": {
                "status": "failed",
                "error": terminal_error,
                "partial": partial,
                "finalize_failures": attempts,
                "finished_at": _now_iso(),
                "updated_at": _now_iso(),
            },
            "$unset": {
                "chunk_texts": "",
                "active_room_name": "",
                "finalize_retry_after": "",
            },
        },
    )
    await log_event(
        doc.get("host_user_id"),
        recording_id,
        "recording_failed",
        {"reason": "report_generation_retries_exhausted"},
    )


async def run_recordings_sweeper_loop() -> None:
    """Leader-gated recovery for stopped recordings that no request ever woke up.

    ``_maybe_finalize`` is normally driven by the stop / chunk / detail-GET requests.
    But if the host's browser closes (or the network drops) right after stop and a
    chunk was permanently lost, nothing further wakes the recording, it would sit in
    ``processing`` forever, keeping its transient transcript text stored. This loop
    periodically finds those stuck recordings (stopped, past the grace window) and
    calls ``_maybe_finalize`` so they finalize (partial) and the transcript text is
    ``$unset``. ``_maybe_finalize`` re-validates and atomically claims, so this is
    safe to run alongside request-driven finalizes (it runs on exactly one worker)."""
    while True:
        try:
            await asyncio.sleep(RECORDINGS_SWEEP_INTERVAL_SECONDS)
            grace_cutoff = (
                datetime.now(timezone.utc) - timedelta(minutes=STOPPED_GRACE_MINUTES)
            ).isoformat()
            cursor = db.recordings.find(
                {
                    "status": "processing",
                    "expected_chunks": {"$ne": None},
                    "updated_at": {"$lt": grace_cutoff},
                },
                {"_id": 0, "recording_id": 1},
            ).limit(100)
            stuck = [d["recording_id"] async for d in cursor if d.get("recording_id")]
            for rid in stuck:
                await _maybe_finalize(rid)
            # The same elected worker also maintains the private report archive:
            # retry role-scoped outbox deliveries, explicitly purge expired
            # transcript text (the Mongo TTL index is a second backstop), and
            # run due local-time dashboard digests.
            from services.meeting_reports import (
                process_pending_report_deliveries,
                expire_transcripts,
                run_report_digest_round,
            )
            await process_pending_report_deliveries(limit=100)
            await expire_transcripts()
            await run_report_digest_round()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # pragma: no cover - defensive; keep the loop alive
            logger.warning("Recordings sweeper iteration failed: %s", type(e).__name__)


# --------------------------------------------------------------------------- #
# Request models
# --------------------------------------------------------------------------- #
class StartRequest(BaseModel):
    room_name: str = Field(..., min_length=1, max_length=200)
    room_label: Optional[str] = Field(None, max_length=200)
    consent_ack: bool = Field(False, description="Host must acknowledge the recording consent notice")
    reporting_requested: bool = Field(
        False,
        description="Explicitly create private organization/group/individual reports",
    )
    report_group_id: Optional[str] = Field(None, max_length=120)

    @field_validator("room_name")
    @classmethod
    def _trim(cls, v: str) -> str:
        return (v or "").strip()


class StopRequest(BaseModel):
    expected_chunks: int = Field(..., ge=0, le=MAX_CHUNKS)
    participant_names: Optional[List[str]] = Field(None)
    # LiveKit identities of everyone in the room at stop. For signed-in users this is
    # their Upsprint user_id; guests are guest_<uuid> (dropped). UNTRUSTED, resolved to
    # real accounts/emails server-side at finalize (see _resolve_recap_recipients).
    participant_user_ids: Optional[List[str]] = Field(None)


# --------------------------------------------------------------------------- #
# Endpoints, fixed paths (/config) declared BEFORE /{recording_id}
# --------------------------------------------------------------------------- #
@router.get("/config")
async def recordings_config(request: Request):
    """Flag check the frontend uses to show/hide the Record control."""
    user = await _get_user(request)
    reporting = None
    try:
        from services.meeting_reports import resolve_reporting_context
        reporting = await resolve_reporting_context(user)
    except Exception as e:
        logger.warning("Meeting reporting config lookup failed: %s", type(e).__name__)
    available_reporting_groups = [
        {
            "group_id": group.get("group_id"),
            "name": group.get("name"),
        }
        for group in (reporting.get("groups") or [])
        if (
            reporting.get("is_leader")
            or user.get("user_id") in (group.get("facilitator_user_ids") or [])
        )
    ] if reporting else []
    default_reporting_group = (
        available_reporting_groups[0]
        if available_reporting_groups
        else {}
    )
    return {
        "enabled": _enabled_for(user),
        "transcription_configured": transcription_configured(),
        "segment_target_ms": SEGMENT_TARGET_MS,
        "max_chunk_bytes": MAX_AUDIO_BYTES,
        "max_chunks": MAX_CHUNKS,
        "min_conversation_seconds": MIN_CONVERSATION_SECONDS,
        "reporting": {
            "eligible": bool(
                reporting
                and reporting.get("hierarchy_enabled")
                and available_reporting_groups
            ),
            "group_id": default_reporting_group.get("group_id"),
            "group_name": default_reporting_group.get("name"),
            "organization_name": ((reporting.get("team") or {}).get("team_name")) if reporting else None,
            "groups": available_reporting_groups,
            "transcript_retention_days": 90,
            "access_notice": (
                "Signed-in attendees receive private individual reports; the group "
                "receives a shared report; organization leaders receive the complete "
                "report package. Authorized report recipients can read the transcript "
                "for 90 days."
            ) if reporting else None,
        },
    }


@router.post("/start")
async def start_recording(request: Request, payload: StartRequest):
    user = await _require_access(request)
    await check_rate_limit(user["user_id"], "recording-start", 10, 86400)
    if not payload.consent_ack:
        raise HTTPException(status_code=400, detail="Recording requires consent acknowledgement.")
    if not transcription_configured():
        raise HTTPException(status_code=503, detail="Recording is not configured on this server.")

    reporting_context = None
    if payload.reporting_requested:
        from services.meeting_reports import (
            can_facilitate_active_group,
            resolve_reporting_context,
        )
        resolved_context = await resolve_reporting_context(
            user,
            requested_group_id=(payload.report_group_id or "").strip() or None,
        )
        active_group = resolved_context.get("active_group") or {}
        authorized_for_group = can_facilitate_active_group(
            resolved_context,
            user.get("user_id") or "",
        )
        if not (
            resolved_context.get("hierarchy_enabled")
            and active_group
            and authorized_for_group
        ):
            raise HTTPException(
                status_code=403,
                detail="You are not authorized to create reports for this organization group.",
            )
        team = resolved_context.get("team") or {}
        # Store only the reporting relationship needed later, never the team's
        # billing fields, invites, or member emails.
        reporting_context = {
            "organization_id": team.get("team_id"),
            "organization_name": team.get("team_name"),
            "team": {
                "team_id": team.get("team_id"),
                "team_name": team.get("team_name"),
            },
            "hierarchy_enabled": True,
            "leader_ids": list(resolved_context.get("leader_ids") or []),
            "groups": [dict(active_group)],
            "active_group": dict(active_group),
            "is_leader": bool(resolved_context.get("is_leader")),
            "is_facilitator": bool(authorized_for_group),
        }

    # One active recording per room. The recap now reaches EVERY attendee, so two people
    # recording the same session would blast everyone duplicate recaps. `active_room_name`
    # + a unique+sparse index make this an ATOMIC reservation (see the insert below): even
    # if two /start calls race past this friendly pre-check, only one insert can win, the
    # loser gets a 409. The pre-check just avoids creating a throwaway doc in the common case.
    active = await db.recordings.find_one(
        {"room_name": payload.room_name, "status": {"$in": ["recording", "processing"]}},
        {"_id": 0, "recording_id": 1},
    )
    if active:
        raise HTTPException(status_code=409, detail="Someone is already recording this room.")

    now = _now_iso()
    recording_id = uuid.uuid4().hex[:16]
    doc = {
        "schema_version": SCHEMA_VERSION,
        "recording_id": recording_id,
        "host_user_id": user["user_id"],
        "host_email": (user.get("email") or "").strip(),
        "host_name": _host_display_name(user),
        "room_name": payload.room_name,
        # Reservation key for the unique+sparse one-active-per-room index. Set only while
        # active; $unset on every terminal finalize write so the room frees up again.
        "active_room_name": payload.room_name,
        "room_label": (payload.room_label or "").strip() or None,
        "status": "recording",
        "expected_chunks": None,
        "received_chunks": 0,
        "chunk_indices": [],
        "chunk_texts": {},
        "chunk_meta": [],
        "participant_names": [],
        "participant_user_ids": [],
        "finalize_claimed_at": None,
        "summary": None,
        "generation": None,
        "error": None,
        "partial": None,
        "email_claimed": None,
        "email_sends": [],
        "reporting_context": reporting_context,
        "consent": {
            "host_ack": True,
            "reporting_requested": bool(reporting_context),
            "notice_version": "organization-reporting-v1" if reporting_context else "recording-v1",
            "transcript_retention_days": 90 if reporting_context else 0,
            "started_at": now,
        },
        "created_at": now,
        "updated_at": now,
    }
    try:
        await db.recordings.insert_one(doc)
    except DuplicateKeyError:
        # Lost the atomic one-active-per-room reservation race (unique+sparse index on
        # active_room_name). Someone else started recording this room a moment earlier.
        raise HTTPException(status_code=409, detail="Someone is already recording this room.")
    await log_event(user["user_id"], recording_id, "recording_started", {"room_name": payload.room_name})
    return {
        "recording_id": recording_id,
        "status": "recording",
        "reportable": bool(reporting_context),
    }


@router.post("/{recording_id}/chunk")
async def upload_chunk(
    request: Request,
    recording_id: str,
    index: int = Form(...),
    file: UploadFile = File(...),
):
    """Receive one audio segment, transcribe it synchronously, store the text, and
    (if this completes a stopped recording) trigger finalize. Idempotent per index."""
    user = await _require_access(request)
    # Segments arrive every ~5 minutes, so a legitimate recording produces ~12
    # chunks/hour; 30/hour leaves headroom without allowing rapid-fire abuse.
    await check_rate_limit(user["user_id"], "recording-chunk", 30, 3600)
    if index < 0 or index >= MAX_CHUNKS:
        raise HTTPException(status_code=400, detail="Chunk index out of range.")

    doc = await db.recordings.find_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"]},
        {"_id": 0, "status": 1, "chunk_indices": 1, "created_at": 1, "stopped_at": 1},
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if doc.get("status") not in ("recording", "processing"):
        raise HTTPException(status_code=409, detail="Recording is no longer accepting chunks.")
    if index in (doc.get("chunk_indices") or []):
        return {"ok": True, "duplicate": True, "index": index}

    audio = await file.read()
    if len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Audio chunk is too large.")

    # Mark activity the moment we ACCEPT this chunk, before the (bounded) transcription
    #, so the stopped-grace timeout finalizer can't fire while this chunk is still
    # being transcribed. Guarded by status so a terminal recording is never touched.
    await db.recordings.update_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"],
         "status": {"$in": ["recording", "processing"]}},
        {"$set": {"updated_at": _now_iso()}},
    )

    # Minimum-conversation rule (authoritative): never send sub-threshold audio to the
    # transcriber at all. A chunk that arrives before the recording is old enough can
    # only be the sole/final segment of a too-short session, rotated chunks never occur
    # below SEGMENT_TARGET_MS, which is far above the minimum, so skipping transcription
    # here cannot drop a legitimate segment. The recording is failed as too-short at
    # finalize. created_at is the same anchor the duration gate uses, so the boundary is
    # consistent across both checks.
    if doc.get("stopped_at"):
        # Already stopped: use the FROZEN start→stop duration so a client can't /stop
        # early (locking in a <min duration) then delay this upload until created_at age
        # passes the threshold. Same anchor as the finalize duration gate.
        measured_seconds = _recording_seconds(doc)
    else:
        # Still recording: fall back to live age since stopped_at isn't set yet.
        started = _parse_iso(doc.get("created_at"))
        measured_seconds = (datetime.now(timezone.utc) - started).total_seconds() if started else None
    too_short = measured_seconds is not None and measured_seconds < MIN_CONVERSATION_SECONDS

    text = ""
    chunk_status = "transcribed"
    if too_short:
        chunk_status = "skipped_too_short"
    elif audio:
        try:
            text = await transcribe_chunk(audio, filename=f"chunk-{index}.webm")
        except TranscriptionError:
            chunk_status = "failed"
            text = ""
    # Drop the bytes reference promptly; never persist or log audio.
    audio = None

    res = await db.recordings.update_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"],
         "status": {"$in": ["recording", "processing"]},
         "chunk_indices": {"$ne": index}},
        {
            "$addToSet": {"chunk_indices": index},
            "$inc": {"received_chunks": 1},
            "$set": {f"chunk_texts.{index}": text, "updated_at": _now_iso()},
            "$push": {"chunk_meta": {"index": index, "status": chunk_status, "chars": len(text or "")}},
        },
    )
    if res.modified_count == 0:
        # Either we lost the idempotency race with a concurrent identical chunk, or the
        # recording already reached a terminal state (e.g. a stopped-grace timeout
        # finalize fired while we were transcribing). Either way, discard this chunk's
        # text, never write transcript back onto a finalized recording.
        return {"ok": True, "duplicate": True, "index": index}

    await _maybe_finalize(recording_id)
    return {"ok": True, "index": index, "status": chunk_status}


@router.post("/{recording_id}/stop")
async def stop_recording(request: Request, recording_id: str, payload: StopRequest):
    """Mark the recording stopped, record how many chunks to expect, capture the
    final roster, and attempt finalize (it runs once every chunk has arrived)."""
    user = await _require_access(request)
    await check_rate_limit(user["user_id"], "recording-stop", 10, 86400)
    names = [str(n).strip()[:80] for n in (payload.participant_names or []) if str(n).strip()][:50]
    claimed_ids = _sanitize_user_ids(payload.participant_user_ids)

    # Verify the client-claimed roster against LiveKit's authoritative participant list
    # BEFORE persisting it, the /stop body is attacker-controllable, so we only keep ids
    # LiveKit confirms were in this room (fails closed to host-only). Done here, at stop,
    # while the room is still populated; finalize runs later when it may be empty.
    rec = await db.recordings.find_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"]},
        {"_id": 0, "room_name": 1},
    )
    user_ids = await _verify_attendee_ids((rec or {}).get("room_name") or "", claimed_ids)

    res = await db.recordings.update_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"], "status": "recording"},
        {"$set": {
            "status": "processing",
            "expected_chunks": payload.expected_chunks,
            "participant_names": names,
            "participant_user_ids": user_ids,
            # Freeze the stop time so recording duration (start → stop) is measured at
            # the moment the host stopped, not whenever finalize happens to run, which
            # can be minutes later via the stopped-grace timeout.
            "stopped_at": _now_iso(),
            "updated_at": _now_iso(),
        }},
    )
    if res.matched_count == 0:
        # Either it doesn't exist/owned, or it's already stopped, surface state.
        doc = await db.recordings.find_one(
            {"recording_id": recording_id, "host_user_id": user["user_id"]}, {"_id": 0}
        )
        if not doc:
            raise HTTPException(status_code=404, detail="Not found")
        await _maybe_finalize(recording_id)
        return {"ok": True, "status": doc.get("status")}

    await log_event(user["user_id"], recording_id, "recording_stopped", {"expected_chunks": payload.expected_chunks})
    await _maybe_finalize(recording_id)
    return {"ok": True, "status": "processing"}


@router.get("/{recording_id}")
async def get_recording(request: Request, recording_id: str):
    """Poll status / fetch the finished summary. Also drives stale-finalize
    recovery so a crashed finalizer eventually completes on its own."""
    user = await _require_access(request)
    doc = await db.recordings.find_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"]}, {"_id": 0}
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    if doc.get("status") == "processing":
        await _maybe_finalize(recording_id)
    return {"recording": _public(doc)}


@router.get("")
async def list_recordings(request: Request):
    user = await _require_access(request)
    docs = await (
        db.recordings.find({"host_user_id": user["user_id"]}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(length=100)
    )
    return {"recordings": [_list_item(d) for d in docs]}


@router.delete("/{recording_id}")
async def delete_recording(request: Request, recording_id: str):
    user = await _require_access(request)
    res = await db.recordings.delete_one(
        {"recording_id": recording_id, "host_user_id": user["user_id"]}
    )
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    await log_event(user["user_id"], recording_id, "recording_deleted", {})
    return {"ok": True}

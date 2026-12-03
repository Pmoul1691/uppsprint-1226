"""
Meeting Summary generation, ONE server-side Claude call turns a raw recorded
coworking/sprint-room transcript into a structured, useful summary: an overview,
key discussion points, decisions, and an action-items list (action / owner /
timeline).

Uses the LlmChat shim (Anthropic via EMERGENT_LLM_KEY in prod OR the
Replit-managed integration in dev). The model returns strict JSON; we strip any
markdown fences, parse, then validate + normalize before the caller persists it.
We raise MeetingSummaryError on any failure so the route can surface an honest
error instead of saving a broken summary.

PRIVACY: this module never persists the raw transcript. The recording pipeline may
retain it for the product's disclosed retention period, but no transcript text or
transcript-derived model output is ever logged here.
"""

from __future__ import annotations

import os
import json
import uuid
import logging
import re
from datetime import datetime
from typing import Any, Dict, List, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

# Keep the default model id DATED, the Replit-managed Anthropic gateway path in
# the shim strips a trailing -YYYYMMDD itself (dev), while the real Anthropic API
# accepts the dated snapshot (prod). Swappable via env without a code change.
MODEL = os.environ.get("MEETING_SUMMARY_MODEL", "claude-sonnet-5-5")
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")

GEN_MAX_TOKENS = 7500
MIN_TRANSCRIPT_CHARS = 120
MAX_TRANSCRIPT_CHARS = 90000

MAX_BULLETS = 14
MAX_ACTION_ITEMS = 20


class MeetingSummaryError(Exception):
    """Raised when the model call fails or returns an unusable summary."""


# The prompt embeds a LITERAL JSON schema with { } braces. It is used verbatim,
# never run str.format() / .format() on it (that parses the braces as fields).
SYSTEM_PROMPT = """You are an expert Progress-report writer for upsprint.io, a shared Room and \
Sprint product. You are given the raw transcript of a recorded Sprint in a shared Room, \
several people working together, sharing what they're focused on, checking in, and wrapping up. You turn \
the transcript into a clear, useful, structured summary the host can send to everyone who was in the room.

Return ONLY a single valid JSON object in EXACTLY this schema. No prose, no markdown, no text outside the JSON:

{
  "title": "string, a short, specific title for this Sprint's Progress (max ~8 words; use Sprint, never session, meeting, or coworking)",
  "overview": "2-4 plain sentences describing what the Sprint was about and the overall vibe/progress",
  "key_points": ["short bullet strings, the main things discussed, shared, or worked on"],
  "decisions": ["short bullet strings, concrete decisions or conclusions reached, if any"],
  "action_items": [
    { "action": "specific next step", "owner": "who owns it (a name, or 'Unassigned')", "timeline": "when, e.g. 'Today', 'This week', or '' if unspecified" }
  ],
  "highlights": ["1-4 short, notable quotes or moments in the participants' own words, lightly cleaned"],
  "individual_reports": [
    {
      "participant_name": "exact name from Participants present",
      "overview": "private 1-3 sentence account of this person's participation and progress",
      "contributions": ["specific contribution or update grounded in the transcript"],
      "action_items": [
        { "action": "this person's specific next step", "owner": "participant name", "timeline": "when or empty string" }
      ]
    }
  ],
  "organization_report": {
    "overview": "2-4 sentence leadership-level view of the Sprint",
    "themes": ["cross-person themes grounded in the transcript"],
    "decisions": ["organization-relevant decisions grounded in the transcript"],
    "risks": ["explicit blockers or risks; empty when none were stated"],
    "action_items": [
      { "action": "specific next step", "owner": "who owns it", "timeline": "when or empty string" }
    ],
    "individual_summaries": [
      { "participant_name": "exact roster name", "summary": "brief factual summary", "action_items": ["their grounded next steps"] }
    ]
  }
}

RULES:
- Ground EVERYTHING strictly in the transcript. Do NOT invent facts, names, numbers, or commitments the transcript does not support.
- In generated narrative, call this recorded focus period a Sprint, never a session, meeting, or coworking event. Preserve those words only when they clearly describe a separate real-world event mentioned in the transcript.
- Use participants' real first names where the transcript makes them clear; otherwise say "a participant".
- Each "action_item" needs a concrete action and an owner. If no owner is clear, use "Unassigned". Leave timeline as "" if none is stated.
- "highlights" must reflect actual words from the transcript. If nothing stands out, return an empty array, never fabricate.
- The transcript comes from automatic speech-to-text and may be noisy, fragmentary, or have mis-heard words. Do your best, infer reasonably, and do not call out transcription quality in the summary.
- Be specific and concise. No filler, no platitudes.
- Return one individual report for every named person in "Participants present". Never
  infer sensitive traits, performance ratings, health information, or hidden intent.
- The organization report is an operational summary, not employee surveillance:
  include only work explicitly shared in the Sprint and never speculate.
- If the transcript is too thin to fill a section, return whatever is supported and use empty arrays / short strings where nothing applies.
- Output ONLY the JSON object."""


# The roster uses server-generated aliases rather than user IDs. The caller maps
# aliases back to the verified LiveKit attendee snapshot after generation.
LAYERED_REPORT_SYSTEM_PROMPT = """You write private Progress reports for upsprint.io.
You receive one speech-to-text transcript plus a server-verified roster of signed-in
attendees. Produce a shared group report, an organization/facilitator report, and one
private report per attendee.

Speaker diarization is NOT available. Never guess who said something. Attribute an
action, decision, concern, or contribution to a named attendee only when the transcript
explicitly and unambiguously supports it. Otherwise use "Group" or "Not attributed in
the recording". An individual report may still explain what the attendee should take
    away from the shared Sprint without pretending that they personally said it.

Return ONLY one valid JSON object in exactly this schema:
{
  "group_report": {
    "title": "short specific title",
    "overview": "2-4 sentence shared recap",
    "key_points": ["supported shared point"],
    "decisions": ["supported decision"],
    "action_items": [
      {"action": "specific next step", "owner": "Name, Group, or Not attributed in the recording", "timeline": "when or empty string"}
    ],
    "highlights": ["supported highlight"]
  },
  "organization_report": {
    "title": "short organization-facing title",
    "overview": "executive-level read on progress, needs, and risk",
    "key_points": ["supported pattern, opportunity, support need, or risk"],
    "decisions": ["supported decision"],
    "action_items": [
      {"action": "specific follow-up", "owner": "Name, Group, or Not attributed in the recording", "timeline": "when or empty string"}
    ],
    "highlights": ["supported progress or momentum"]
  },
  "individual_reports": [
    {
      "participant_key": "exact key from the roster",
      "title": "private Progress report",
      "overview": "personally relevant takeaway without unsupported attribution",
      "key_points": ["personally relevant point"],
      "decisions": ["decision relevant to this attendee"],
      "action_items": [
        {"action": "personally relevant next step", "owner": "Name, Group, or Not attributed in the recording", "timeline": "when or empty string"}
      ],
      "highlights": ["useful private highlight"]
    }
  ]
}

Include exactly one individual_reports entry for every participant key in the roster.
Ground everything strictly in the transcript. Do not invent facts, quotes, decisions,
owners, deadlines, or private characteristics. Use empty arrays for unsupported sections.
No prose, markdown, or commentary outside the JSON object."""


def _strip_fences(s: str) -> str:
    t = (s or "").strip()
    if t.startswith("```json"):
        t = t[7:]
    elif t.startswith("```"):
        t = t[3:]
    if t.endswith("```"):
        t = t[:-3]
    return t.strip()


def _clean_str(v: Any, limit: int = 600) -> str:
    return str(v or "").strip()[:limit]


def _canonical_progress_title(value: Any) -> str:
    """Keep model-controlled report titles inside the member vocabulary."""
    title = _canonical_progress_copy(value, 120) or "Sprint Progress"
    if title == "Sprint" or re.fullmatch(r"(?:coworking\s+|focus\s+)?(?:session|meeting)", title, re.IGNORECASE):
        title = "Sprint Progress"
    return _clean_str(title, 120) or "Sprint Progress"


def _canonical_progress_copy(value: Any, limit: int = 600) -> str:
    """Normalize model narrative that refers to the recorded product context."""
    text = _clean_str(value, limit)
    text = re.sub(r"\bmeeting reports\b", "Progress reports", text, flags=re.IGNORECASE)
    text = re.sub(r"\bmeeting report\b", "Progress report", text, flags=re.IGNORECASE)
    replacements = (
        (r"\bcoworking sessions\b", "Sprints"),
        (r"\bcoworking session\b", "Sprint"),
        (r"\bfocus sessions\b", "Sprints"),
        (r"\bfocus session\b", "Sprint"),
    )
    for pattern, replacement in replacements:
        text = re.sub(pattern, replacement, text, flags=re.IGNORECASE)
    return _clean_str(text, limit)


def _canonical_str_list(v: Any, max_items: int, item_limit: int) -> List[str]:
    return [
        _canonical_progress_copy(item, item_limit)
        for item in _str_list(v, max_items, item_limit)
    ]


def _str_list(v: Any, max_items: int, item_limit: int) -> List[str]:
    out: List[str] = []
    if isinstance(v, list):
        for item in v:
            s = _clean_str(item, item_limit)
            if s:
                out.append(s)
            if len(out) >= max_items:
                break
    return out


def _normalize_action_items(raw: Any) -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    if not isinstance(raw, list):
        return items
    for a in raw:
        if not isinstance(a, dict):
            continue
        action = _clean_str(a.get("action"), 400)
        if not action:
            continue
        owner = _clean_str(a.get("owner"), 120) or "Unassigned"
        timeline = _clean_str(a.get("timeline"), 120)
        items.append({
            "action_item_id": uuid.uuid4().hex[:12],
            "action": action,
            "owner": owner,
            "timeline": timeline,
        })
        if len(items) >= MAX_ACTION_ITEMS:
            break
    return items


def _validate_and_normalize(data: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise MeetingSummaryError("AI response was not a JSON object")

    overview = _canonical_progress_copy(data.get("overview"), 1500)
    key_points = _canonical_str_list(data.get("key_points"), MAX_BULLETS, 500)
    action_items = _normalize_action_items(data.get("action_items"))

    # A usable summary needs at least an overview or some content; a fully empty
    # response means the model failed to engage with the transcript.
    if not overview and not key_points and not action_items:
        raise MeetingSummaryError("AI returned an empty summary.")

    summary = {
        "title": _canonical_progress_title(data.get("title")),
        "overview": overview,
        "key_points": key_points,
        "decisions": _canonical_str_list(data.get("decisions"), MAX_BULLETS, 500),
        "action_items": action_items,
        "highlights": _str_list(data.get("highlights"), 6, 400),
    }
    individual_reports: List[Dict[str, Any]] = []
    for raw in data.get("individual_reports") or []:
        if not isinstance(raw, dict):
            continue
        participant_name = _clean_str(raw.get("participant_name"), 120)
        if not participant_name:
            continue
        individual_reports.append({
            "participant_name": participant_name,
            "overview": _canonical_progress_copy(raw.get("overview"), 1200),
            "contributions": _canonical_str_list(raw.get("contributions"), MAX_BULLETS, 500),
            "action_items": _normalize_action_items(raw.get("action_items")),
        })
        if len(individual_reports) >= 50:
            break

    raw_org = data.get("organization_report") or {}
    organization_report = {
        "overview": _canonical_progress_copy(raw_org.get("overview"), 1800) if isinstance(raw_org, dict) else "",
        "themes": _canonical_str_list(raw_org.get("themes"), MAX_BULLETS, 500) if isinstance(raw_org, dict) else [],
        "decisions": _canonical_str_list(raw_org.get("decisions"), MAX_BULLETS, 500) if isinstance(raw_org, dict) else [],
        "risks": _canonical_str_list(raw_org.get("risks"), MAX_BULLETS, 500) if isinstance(raw_org, dict) else [],
        "action_items": _normalize_action_items(raw_org.get("action_items")) if isinstance(raw_org, dict) else [],
        "individual_summaries": [],
    }
    for raw in (raw_org.get("individual_summaries") or []) if isinstance(raw_org, dict) else []:
        if not isinstance(raw, dict):
            continue
        name = _clean_str(raw.get("participant_name"), 120)
        text = _canonical_progress_copy(raw.get("summary"), 800)
        if name and text:
            organization_report["individual_summaries"].append({
                "participant_name": name,
                "summary": text,
                "action_items": _str_list(raw.get("action_items"), 12, 400),
            })
        if len(organization_report["individual_summaries"]) >= 50:
            break

    summary["_layered_reports"] = {
        "individual_reports": individual_reports,
        "organization_report": organization_report,
    }
    return summary


async def generate_summary(
    *,
    transcript: str,
    room_label: Optional[str] = None,
    session_date: Optional[str] = None,
    participant_names: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Make the single Claude call and return a validated, normalized summary.

    Returns {"summary": {...}, "generation": {model, transcript_chars, ...}}.
    Raises MeetingSummaryError on any failure. Never persists/logs the transcript.
    """
    # Either the production Anthropic key (EMERGENT_LLM_KEY) OR the Replit-managed
    # Anthropic integration (its base URL env) is enough for the shim to work.
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise MeetingSummaryError("AI is not configured.")

    transcript = (transcript or "").strip()
    if len(transcript) < MIN_TRANSCRIPT_CHARS:
        raise MeetingSummaryError("Transcript is too short to summarize.")
    if len(transcript) > MAX_TRANSCRIPT_CHARS:
        transcript = transcript[:MAX_TRANSCRIPT_CHARS]

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"meeting-summary-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)

    roster = ", ".join([n for n in (participant_names or []) if n][:25])
    meta_lines = ""
    if room_label:
        meta_lines += f"Room: {room_label}\n"
    if session_date:
        meta_lines += f"Session date: {session_date}\n"
    if roster:
        meta_lines += f"Participants present: {roster}\n"

    user_text = (
        f"{meta_lines}\n"
        "Below is the raw speech-to-text transcript from the recorded Sprint. "
        "Summarize it as a single JSON object per the schema and rules.\n\n"
        "=== TRANSCRIPT START ===\n"
        f"{transcript}\n"
        "=== TRANSCRIPT END ==="
    )

    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        # Log only the exception type, never the message, provider errors can echo
        # back request content (transcript-derived) or internal details.
        logger.warning("Meeting summary generation call failed: %s", type(e).__name__)
        raise MeetingSummaryError("The summarizer is unavailable right now. Please try again.")

    text = _strip_fences(raw)
    try:
        data = json.loads(text)
    except Exception as e:
        # Never log the raw model output, it is derived from the transcript.
        logger.warning(
            "Meeting summary JSON parse failed: %s (response length=%d)",
            type(e).__name__, len(text),
        )
        raise MeetingSummaryError("AI returned a response we couldn't read. Please try again.")

    summary = _validate_and_normalize(data)
    layered_reports = summary.pop("_layered_reports", {})
    return {
        "summary": summary,
        "individual_reports": layered_reports.get("individual_reports") or [],
        "organization_report": layered_reports.get("organization_report") or {},
        "generation": {
            "model": MODEL,
            "transcript_chars": len(transcript),
            "generated_at": datetime.utcnow().isoformat() + "Z",
        },
    }


def _normalize_report_package(
    data: Dict[str, Any],
    participants: List[Dict[str, str]],
) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise MeetingSummaryError("AI response was not a JSON object")

    group_report = _validate_and_normalize(data.get("group_report") or {})
    organization_report = _validate_and_normalize(data.get("organization_report") or {})

    raw_individual = data.get("individual_reports")
    if not isinstance(raw_individual, list):
        raw_individual = []
    valid_keys = {str(p.get("participant_key") or "") for p in participants}
    by_key: Dict[str, Dict[str, Any]] = {}
    for item in raw_individual:
        if not isinstance(item, dict):
            continue
        participant_key = _clean_str(item.get("participant_key"), 80)
        if not participant_key or participant_key not in valid_keys or participant_key in by_key:
            continue
        try:
            normalized = _validate_and_normalize(item)
        except MeetingSummaryError:
            continue
        normalized["participant_key"] = participant_key
        by_key[participant_key] = normalized

    individual_reports: List[Dict[str, Any]] = []
    for participant in participants:
        participant_key = str(participant.get("participant_key") or "")
        report = by_key.get(participant_key)
        if report is None:
            # Missing output must not erase this attendee's archive. Reuse the
            # shared facts without introducing unsupported personal attribution.
            report = {
                **group_report,
                "title": "Your private Progress report",
                "participant_key": participant_key,
            }
        individual_reports.append(report)

    return {
        "group_report": group_report,
        "organization_report": organization_report,
        "individual_reports": individual_reports,
    }


async def generate_report_package(
    *,
    transcript: str,
    room_label: Optional[str],
    session_date: Optional[str],
    participants: List[Dict[str, str]],
) -> Dict[str, Any]:
    """Generate every report layer from the existing trusted transcript once."""
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise MeetingSummaryError("AI is not configured.")

    transcript = (transcript or "").strip()
    if len(transcript) < MIN_TRANSCRIPT_CHARS:
        raise MeetingSummaryError("Transcript is too short to summarize.")
    if len(transcript) > MAX_TRANSCRIPT_CHARS:
        transcript = transcript[:MAX_TRANSCRIPT_CHARS]
    if not participants:
        raise MeetingSummaryError("The verified attendee roster is empty.")

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"meeting-reports-{uuid.uuid4()}",
        system_message=LAYERED_REPORT_SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)

    roster = "\n".join(
        f"- {p['participant_key']}: {p.get('display_name') or 'Attendee'}"
        for p in participants
    )
    user_text = (
        f"Room: {room_label or 'UpSprint.io Sprint'}\n"
        f"Sprint date: {session_date or ''}\n"
        f"Verified attendee roster:\n{roster}\n\n"
        "Create the layered private report package from this transcript.\n\n"
        "=== TRANSCRIPT START ===\n"
        f"{transcript}\n"
        "=== TRANSCRIPT END ==="
    )
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning("Meeting report generation call failed: %s", type(e).__name__)
        raise MeetingSummaryError("The report writer is unavailable right now. Please try again.")

    text = _strip_fences(raw)
    try:
        data = json.loads(text)
    except Exception as e:
        logger.warning(
            "Meeting report JSON parse failed: %s (response length=%d)",
            type(e).__name__, len(text),
        )
        raise MeetingSummaryError("AI returned a response we couldn't read. Please try again.")

    return {
        "reports": _normalize_report_package(data, participants),
        "generation": {
            "model": MODEL,
            "transcript_chars": len(transcript),
            "generated_at": datetime.utcnow().isoformat() + "Z",
        },
    }

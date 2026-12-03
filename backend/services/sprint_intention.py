"""Sprint intention assistant, ONE Claude call that picks the best next
commitment for this moment and sharpens it into a concrete sprint intention.

v1 scope: open commitments only (Google Tasks / task chunking deferred). The
model receives the user's open list, their detected rhythm (services/
rhythm_stats.py), and the local time, and returns strict JSON:

    {"commitment_id": "<id or null>", "intention": "...", "reason": "..."}

IntentionError on any failure, the route surfaces an honest 503 instead of a
fabricated suggestion.
"""

from __future__ import annotations

import json
import os
import uuid
import logging
from typing import Any, Dict, List, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
MODEL = os.environ.get("SPRINT_INTENTION_MODEL", "claude-sonnet-5-5")

MAX_COMMITMENTS = 30
MAX_INTENTION_CHARS = 120
MAX_REASON_CHARS = 200
MAX_FIRST_STEP_CHARS = 160
GEN_MAX_TOKENS = 500

SYSTEM_PROMPT = """You are the coach behind upsprint.io, a focus app built on 90-minute ultradian work \
cycles. The user is about to start a {duration}-minute focus sprint and asked what to work on.

You get their open commitments, their detected focus rhythm, and the current local time. Pick the ONE \
commitment that most deserves this sprint, sharpen it into a concrete intention, what "done" looks \
like after {duration} focused minutes on it, and name the literal first physical action to begin.

Return ONLY a single valid JSON object, no prose, no markdown:

{"commitment_id": "the id of the chosen commitment", "intention": "concrete, checkable goal for THIS sprint, max 110 characters", "reason": "one short sentence on why this one, right now, max 180 characters", "first_step": "the very first concrete physical action to start right now, max 150 characters"}

RULES:
- commitment_id MUST be copied exactly from the provided list. Never invent one.
- Weigh: hard deadlines first, then priority, then fit with their current energy (their rhythm and the time of day).
- The intention must be finishable in {duration} minutes. If the commitment is bigger, the intention is the first concrete slice of it.
- The reason speaks to the user as "you", grounded ONLY in the provided facts. Never invent numbers or times.
- first_step is the single physical action to take in the first 60 seconds (e.g. "Open the doc and write the section heading", "Pull up the CRM and filter leads untouched 30+ days"). Concrete and startable, never vague like "begin working".
- No filler, no hype, no emoji."""


class IntentionError(Exception):
    """Raised when a usable suggestion cannot be produced."""


def _configured() -> bool:
    return bool(EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL"))


def _strip_fences(s: str) -> str:
    t = (s or "").strip()
    if t.startswith("```json"):
        t = t[7:]
    elif t.startswith("```"):
        t = t[3:]
    if t.endswith("```"):
        t = t[:-3]
    return t.strip()


def normalize_commitment(doc: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Flatten the two live commitment shapes (legacy High/Med/Low + fuzzy due
    vs Focus-shaped lowercase priority + ISO deadline) into one prompt row."""
    cid = doc.get("id")
    title = (doc.get("title") or "").strip()
    if not cid or not title:
        return None
    deadline = doc.get("deadline") or doc.get("scheduled_date")
    due = doc.get("due")
    return {
        "id": str(cid),
        "title": title[:200],
        "priority": str(doc.get("priority") or "Med"),
        "category": str(doc.get("category") or ""),
        # deadline (ISO) is authoritative when present; "due" is fuzzy legacy text
        "deadline": str(deadline) if deadline else None,
        "due": str(due) if due and not deadline else None,
        "estimated_minutes": doc.get("estimated_minutes") or doc.get("duration_minutes"),
    }


def parse_and_validate(raw: str, open_ids: List[str]) -> Dict[str, Any]:
    """Parse the model output; enforce the id-must-exist contract and caps.
    Pure function (unit-tested directly)."""
    try:
        data = json.loads(_strip_fences(raw))
    except Exception:
        raise IntentionError("AI response was not valid JSON")
    if not isinstance(data, dict):
        raise IntentionError("AI response was not a JSON object")

    cid = data.get("commitment_id")
    cid = str(cid).strip() if cid not in (None, "", "null") else None
    if cid is not None and cid not in open_ids:
        raise IntentionError("AI chose a commitment that does not exist")
    if cid is None:
        raise IntentionError("AI did not choose a commitment")

    intention = " ".join(str(data.get("intention") or "").split()).strip()
    reason = " ".join(str(data.get("reason") or "").split()).strip()
    if not intention:
        raise IntentionError("AI returned an empty intention")
    # first_step is an enhancement: never raise over it. Missing/garbage -> None,
    # so the intention still returns and the UI just hides the step line.
    first_step = " ".join(str(data.get("first_step") or "").split()).strip()
    return {
        "commitment_id": cid,
        "intention": intention[:MAX_INTENTION_CHARS],
        "reason": reason[:MAX_REASON_CHARS],
        "first_step": first_step[:MAX_FIRST_STEP_CHARS] or None,
    }


def _fmt_rhythm(rhythm: Dict[str, Any]) -> str:
    if not rhythm or not rhythm.get("sufficient_data"):
        return "Focus rhythm: not enough history yet for a reliable pattern."
    parts = []
    best = rhythm.get("best_window")
    if best:
        parts.append(
            f"Their best focus window is {best['label']} local time "
            f"({round(best['completion_rate'] * 100)}% sprint completion there)."
        )
    worst = rhythm.get("worst_window")
    if worst:
        parts.append(
            f"Their weakest window is {worst['label']} "
            f"({round(worst['completion_rate'] * 100)}% completion)."
        )
    return "Focus rhythm: " + " ".join(parts) if parts else "Focus rhythm: no clear window yet."


# Slot capacity band words the sequencing engine reads (capacity_model.slot_bands_for).
# High-capacity slots want the hardest work; low ones want lighter/admin work.
_HIGH_SLOT_LEVELS = {"Peak", "High"}
_LOW_SLOT_LEVELS = {"Low", "Lowest"}


def _fmt_slot(slot_context: Optional[Dict[str, Any]]) -> str:
    """One grounded line biasing the pick toward the current slot's capacity band.

    This is the in-product expression of the core discipline: schedule the most
    demanding sprint into the real peak, lighter work into the low slots. Absent
    or gap time -> no bias line (the model uses rhythm + deadlines only).

    Honesty guardrail (spec Part 5): when the user's own measured focus in this
    window is strong, never bias them toward lighter work in a population-low
    slot. Measured data overrides the declared curve; we defer to it.
    """
    if not slot_context:
        return ""
    slot = slot_context.get("slot")
    level = str(slot_context.get("band_level") or "").strip()
    if not slot or not level:
        return ""

    low_confidence = slot_context.get("low_confidence", True)
    strength = slot_context.get("measured_strength")
    measured_strong = (not low_confidence) and strength == "strong"

    # Never sequence a user into a decline their data contradicts: if the slot is
    # population-low but they measurably focus well here, defer to their data.
    if level in _LOW_SLOT_LEVELS and measured_strong:
        return (
            f"Current sprint slot: Slot {slot} of 6. The population curve rates this a {level} window, "
            f"but the user's own measured focus here is strong, so trust their data over the clock and "
            f"pick the work that matters most right now."
        )

    base = f"Current sprint slot: Slot {slot} of 6, a {level}-capacity window for this user."
    if level in _HIGH_SLOT_LEVELS:
        bias = " Prefer the hardest, highest-value commitment; this window can take demanding work."
    elif level in _LOW_SLOT_LEVELS:
        bias = " Prefer lighter, administrative, or recovery-friendly work; save demanding work for a higher window."
    else:
        bias = " A moderate window; a focused, mid-load commitment fits well."
    return base + bias


async def generate_sprint_intention(
    *,
    commitments: List[Dict[str, Any]],
    rhythm: Dict[str, Any],
    local_now_str: str,
    duration_minutes: int,
    slot_context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Make the single model call. Raises IntentionError on any failure."""
    if not _configured():
        raise IntentionError("AI is not configured")

    rows = []
    for doc in commitments[:MAX_COMMITMENTS]:
        row = normalize_commitment(doc)
        if row:
            rows.append(row)
    if not rows:
        raise IntentionError("No open commitments")

    system = SYSTEM_PROMPT.replace("{duration}", str(duration_minutes))
    slot_line = _fmt_slot(slot_context)
    user_text = (
        f"Current local time: {local_now_str}\n"
        f"{_fmt_rhythm(rhythm)}\n"
        + (f"{slot_line}\n" if slot_line else "")
        + f"\nOpen commitments (JSON):\n{json.dumps(rows, ensure_ascii=False)}\n\n"
        f"Choose one and return the JSON now."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"sprint-intention-{uuid.uuid4()}",
        system_message=system,
    ).with_model("anthropic", MODEL)
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning(f"Sprint intention model call failed: {e}")
        raise IntentionError("AI call failed")
    return parse_and_validate(raw, [r["id"] for r in rows])

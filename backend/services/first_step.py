"""Standalone First Step Generator (A3).

Given a chosen commitment (or a free-text intention) + sprint duration, return
the literal first physical action to begin, the one thing to do in the first 60
seconds. FAIL-SOFT: returns None on any error (missing key, model down, garbage
output), because a missing first step must never block starting a sprint.

The AI-suggested-intention flow already returns first_step inline from
services/sprint_intention.py; this module serves the MANUAL path (user picks
their own commitment) via POST /api/focus/first-step.
"""

from __future__ import annotations

import os
import uuid
import logging
from typing import Any, Dict, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage
from services.sprint_intention import normalize_commitment

logger = logging.getLogger(__name__)

MODEL = os.environ.get("SPRINT_INTENTION_MODEL", "claude-sonnet-5-5")
MAX_FIRST_STEP_CHARS = 160
GEN_MAX_TOKENS = 120

SYSTEM_PROMPT = """You are the coach behind upsprint.io, a focus app built on 90-minute ultradian work \
cycles. The user has chosen what to work on for a {duration}-minute focus sprint and just needs the \
push to start.

Name the single literal first physical action to begin right now. Return ONLY that action as one plain \
sentence, max 150 characters. No quotes, no markdown, no preamble, no emoji.

It must be concrete and startable in the first 60 seconds (e.g. "Open the doc and write the section \
heading", "Pull up the CRM and filter leads untouched 30+ days"). Never vague like "begin working" or \
"get started". Ground it only in the provided task; never invent facts, numbers, or names."""


def _configured() -> bool:
    return bool(
        os.environ.get("EMERGENT_LLM_KEY")
        or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")
    )


def _clean(raw: str) -> Optional[str]:
    step = " ".join((raw or "").split()).strip()
    if step.startswith("```"):
        step = step.strip("`").strip()
    step = step.strip('"').strip("'").strip()
    return step[:MAX_FIRST_STEP_CHARS] or None


async def generate_first_step(
    *,
    intention: str = "",
    commitment: Optional[Dict[str, Any]] = None,
    duration_minutes: int = 75,
) -> Optional[str]:
    """One bounded Claude call → first physical action, or None on any failure."""
    if not _configured():
        return None

    intention = (intention or "").strip()
    context_bits = []
    if commitment:
        row = normalize_commitment(commitment)
        if row:
            context_bits.append(f"Task: {row['title']}")
            if row.get("category"):
                context_bits.append(f"Category: {row['category']}")
            if row.get("deadline"):
                context_bits.append(f"Deadline: {row['deadline']}")
    if intention:
        context_bits.append(f"Intention for this sprint: {intention}")
    if not context_bits:
        return None

    system = SYSTEM_PROMPT.replace("{duration}", str(duration_minutes))
    user_text = "\n".join(context_bits) + "\n\nName the first physical action now."
    chat = LlmChat(
        api_key=os.environ.get("EMERGENT_LLM_KEY") or "managed",
        session_id=f"first-step-{uuid.uuid4()}",
        system_message=system,
    ).with_model("anthropic", MODEL)
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning(f"First step generation failed: {e}")
        return None
    return _clean(raw)

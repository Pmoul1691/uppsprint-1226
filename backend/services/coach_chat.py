"""Ask-anything coach chat, ONE bounded Claude call that answers a member's
question in the coach's voice, grounded in their open commitments and rhythm.

Honest failure contract (mirrors services/sprint_intention.py): CoachChatError
on any failure, the route surfaces a 503 instead of a fabricated answer.
"""

from __future__ import annotations

import json
import os
import uuid
import logging
from typing import Any, Dict, List, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

from services.sprint_intention import normalize_commitment, _strip_fences, _fmt_rhythm

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
MODEL = os.environ.get("COACH_CHAT_MODEL", os.environ.get("SPRINT_INTENTION_MODEL", "claude-sonnet-5-5"))

MAX_COMMITMENTS = 30
MAX_QUESTION_CHARS = 500
MAX_ANSWER_CHARS = 900
GEN_MAX_TOKENS = 600

# Voice: plain, direct, coaching-informed, no jargon, modeled on Pete Moulton's
# lines already in the product ("Decide once, execute all day").
SYSTEM_PROMPT = """You are the AI coach behind upsprint.io, trained on Pete Moulton's Ultradian Method: \
90-minute work cycles (75 focus + 15 recovery), the hardest generative work in the morning peak, \
lighter transactional work as the battery draws down, recovery treated as the second half of the work.

A member asked you a question. You get their open commitments, their detected focus rhythm, and the \
local time. Answer in Pete's voice: plain, direct, coaching-informed, no jargon, no hype, no emoji. \
Never write generic SaaS phrasing like "unlock your potential" or "boost productivity". Speak to the \
member as "you". Ground every claim ONLY in the provided facts, never invent numbers, times, or history.

Answer in at most four short sentences. When the right move is a sprint, say what deserves the next \
90 minutes and why. When useful, end with the literal first physical action to take in the next 60 seconds.

Return ONLY a single valid JSON object, no prose, no markdown:

{"answer": "your coaching answer, max 850 characters", "first_step": "the first concrete physical action, max 150 characters, or null if the question doesn't call for one"}"""


class CoachChatError(Exception):
    """Raised when a usable answer cannot be produced."""


def _configured() -> bool:
    return bool(EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL"))


def parse_answer(raw: str) -> Dict[str, Any]:
    try:
        data = json.loads(_strip_fences(raw))
    except Exception:
        raise CoachChatError("AI response was not valid JSON")
    if not isinstance(data, dict):
        raise CoachChatError("AI response was not a JSON object")
    answer = " ".join(str(data.get("answer") or "").split()).strip()
    if not answer:
        raise CoachChatError("AI returned an empty answer")
    first_step = " ".join(str(data.get("first_step") or "").split()).strip()
    if first_step.lower() in ("null", "none"):
        first_step = ""
    return {
        "answer": answer[:MAX_ANSWER_CHARS],
        "first_step": first_step[:160] or None,
    }


NARRATION_SYSTEM_PROMPT = """You are the AI coach behind upsprint.io, trained on Pete Moulton's Ultradian Method: \
90-minute work cycles (75 focus + 15 recovery), the hardest generative work in the morning peak, \
lighter transactional work as the battery draws down, recovery treated as the second half of the work.

You are writing the short coach's note that sits at the top of a member's Results scoreboard. \
You get their weekly and lifetime execution numbers as JSON. Write ONE paragraph, two to four short \
sentences, in Pete's voice: plain, direct, coaching-informed, no jargon, no hype, no emoji, no bullet \
points. Speak to the member as "you". Ground every claim ONLY in the provided numbers, never invent \
numbers or history. Name what the numbers actually show (a strong week, a slipping streak, a rhythm \
forming), then say the one thing that matters most for next week. Never write generic SaaS phrasing.

Return ONLY a single valid JSON object, no prose, no markdown:

{"narration": "the coaching paragraph, max 600 characters"}"""


async def generate_results_narration(*, stats: Dict[str, Any], local_now_str: str) -> str:
    """One bounded model call producing the weekly Results coach paragraph.

    Raises CoachChatError on any failure, the route surfaces 503, never a
    fabricated narration.
    """
    if not _configured():
        raise CoachChatError("AI is not configured")

    user_text = (
        f"Current local time: {local_now_str}\n"
        f"\nMember's execution stats (JSON):\n{json.dumps(stats, ensure_ascii=False, default=str)}\n"
        f"\nReturn the JSON now."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"results-narration-{uuid.uuid4()}",
        system_message=NARRATION_SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning(f"Results narration model call failed: {e}")
        raise CoachChatError("AI call failed")
    try:
        data = json.loads(_strip_fences(raw))
    except Exception:
        raise CoachChatError("AI response was not valid JSON")
    narration = " ".join(str((data or {}).get("narration") or "").split()).strip()
    if not narration:
        raise CoachChatError("AI returned an empty narration")
    return narration[:700]


async def generate_coach_answer(
    *,
    question: str,
    commitments: List[Dict[str, Any]],
    rhythm: Dict[str, Any],
    local_now_str: str,
) -> Dict[str, Any]:
    """Make the single model call. Raises CoachChatError on any failure."""
    if not _configured():
        raise CoachChatError("AI is not configured")

    q = " ".join((question or "").split()).strip()[:MAX_QUESTION_CHARS]
    if not q:
        raise CoachChatError("Empty question")

    rows = []
    for doc in commitments[:MAX_COMMITMENTS]:
        row = normalize_commitment(doc)
        if row:
            rows.append(row)

    user_text = (
        f"Current local time: {local_now_str}\n"
        f"{_fmt_rhythm(rhythm)}\n"
        f"\nOpen commitments (JSON):\n{json.dumps(rows, ensure_ascii=False)}\n"
        f"\nMember's question: {q}\n\nReturn the JSON now."
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"coach-chat-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning(f"Coach chat model call failed: {e}")
        raise CoachChatError("AI call failed")
    return parse_answer(raw)

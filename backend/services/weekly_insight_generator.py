"""AI weekly insight for the Friday Results email.

ONE small Claude call that turns the user's week stats + detected ultradian
rhythm (services/rhythm_stats.py) into a 1-2 sentence personal observation.

Fail-open by contract: generate_weekly_insight returns None on ANY failure
(no key, model error, empty/garbage output), the Results email must always
send with or without the insight. Callers must treat None as "omit the block".

Mirrors services/sprint_plan_generator.py conventions: LlmChat shim (works with
EMERGENT_LLM_KEY or the Replit-managed Anthropic integration), env-swappable
model, .replace (not .format) for prompt substitution.
"""

from __future__ import annotations

import os
import uuid
import logging
from typing import Any, Dict, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
MODEL = os.environ.get("WEEKLY_INSIGHT_MODEL", "claude-sonnet-5-5")

MAX_INSIGHT_CHARS = 320
GEN_MAX_TOKENS = 300

SYSTEM_PROMPT = """You are the coach behind upsprint.io, a focus app built on 90-minute ultradian work \
cycles. Every Friday users get a "week in review" email with their numbers. You add ONE short personal \
observation about their focus rhythm.

RULES:
- Output PLAIN TEXT only: one or two sentences, maximum {max_chars} characters total. No markdown, no \
quotes around the text, no emoji, no greeting, no sign-off.
- Ground every claim in the numbers you are given. NEVER invent numbers, times, or patterns.
- If a best focus window is provided, make that the centerpiece: tell them when they do their best work \
and encourage protecting that window next week.
- If rhythm data is insufficient, say something specific and encouraging about this week's numbers instead.
- Warm, direct, zero fluff. Write to the person as "you". Do not mention "data", "stats", or that you are an AI."""


def _configured() -> bool:
    return bool(EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL"))


def _fmt_rhythm(rhythm: Dict[str, Any]) -> str:
    if not rhythm or not rhythm.get("sufficient_data"):
        return "Rhythm data: not enough history yet to detect a reliable pattern."
    lines = []
    best = rhythm.get("best_window")
    if best:
        lines.append(
            f"Best focus window (local time): {best['label']}, "
            f"{best['completed']} sprints completed there in the last {rhythm.get('weeks_analyzed', 8)} weeks "
            f"({round(best['completion_rate'] * 100)}% completion)."
        )
    worst = rhythm.get("worst_window")
    if worst:
        lines.append(
            f"Weakest window: {worst['label']}, only {round(worst['completion_rate'] * 100)}% of "
            f"{worst['started']} sprints started there were finished."
        )
    parts = rhythm.get("day_parts") or {}
    dp = ", ".join(
        f"{name}: {v.get('completed', 0)} done of {v.get('started', 0)} started"
        for name, v in parts.items() if v.get("started")
    )
    if dp:
        lines.append(f"By day part: {dp}.")
    return "\n".join(lines) if lines else "Rhythm data: no clear window yet."


def _clean(text: str) -> Optional[str]:
    t = (text or "").strip()
    for fence in ("```", "\"", "'", "\u201c", "\u201d"):
        t = t.strip(fence).strip()
    t = " ".join(t.split())
    if not t:
        return None
    if len(t) > MAX_INSIGHT_CHARS:
        # Cut at the last sentence end that fits; drop entirely if none does.
        cut = t[:MAX_INSIGHT_CHARS]
        for sep in (". ", "! ", "? "):
            idx = cut.rfind(sep)
            if idx > 40:
                return cut[: idx + 1].strip()
        if cut.endswith((".", "!", "?")):
            return cut
        return None
    return t


async def generate_weekly_insight(
    *,
    stats: Dict[str, Any],
    rhythm: Dict[str, Any],
    first_name: str = "",
) -> Optional[str]:
    """Return a short plain-text insight, or None (fail-open) on any failure."""
    if not _configured():
        return None
    try:
        system = SYSTEM_PROMPT.replace("{max_chars}", str(MAX_INSIGHT_CHARS))
        daily = stats.get("daily_breakdown") or []
        daily_str = ", ".join(f"{d.get('day')}: {d.get('sprints', 0)}" for d in daily)
        user_text = (
            f"Name: {first_name or 'there'}\n"
            f"This week: {stats.get('sprints_run', 0)} sprints completed, "
            f"{stats.get('tasks_executed', 0)} tasks closed, "
            f"{stats.get('focus_hours', 0)} hours of deep focus, "
            f"current streak {stats.get('current_streak', 0)} day(s), "
            f"{stats.get('total_sprints_all_time', 0)} sprints all-time.\n"
            f"Sprints per day this week: {daily_str}\n"
            f"{_fmt_rhythm(rhythm)}\n\n"
            f"Write the observation now."
        )
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY or "managed",
            session_id=f"weekly-insight-{uuid.uuid4()}",
            system_message=system,
        ).with_model("anthropic", MODEL)
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
        return _clean(raw)
    except Exception as e:
        logger.warning(f"Weekly insight generation failed (fail-open): {e}")
        return None

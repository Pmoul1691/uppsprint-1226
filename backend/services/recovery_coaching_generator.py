"""
Post-sprint recovery coaching, ONE short, fail-soft Claude call that turns the
user's REAL post-sprint numbers into a single grounded recovery insight for the
"Sprint Complete!" popup.

Design intent (from the product owner): the AI must be "informed about what it
says rather than performative", every sentence is grounded in the numbers we
pass in, never fabricated motivation. So:

  * Input is ONLY the deterministic facts already shown in the popup (sprints
    today, focus minutes today, break debt, local hour + body-clock band, this
    sprint's length). No transcript, no personal data.
  * Output is 1-2 short sentences. No hype, no platitudes, no invented claims.
    A single sprint is NEVER framed as "depletion".
  * It is OPTIONAL and best-effort. It raises RecoveryCoachingError on any
    problem (not configured, timeout, empty) and the caller falls back to the
    deterministic grounded tip, the popup is never blocked or broken by AI.

Uses the same LlmChat shim (Anthropic via EMERGENT_LLM_KEY in prod OR the
Replit-managed integration in dev) and the same "log the exception TYPE only,
never the model output" discipline.
"""

from __future__ import annotations

import os
import uuid
import logging
from typing import Any, Dict, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
# Dated model id, the Replit-managed Anthropic gateway path in the shim strips a
# trailing -YYYYMMDD itself (dev); the real Anthropic API accepts the dated
# snapshot (prod). Swappable via env without a code change.
MODEL = os.environ.get("RECOVERY_COACHING_MODEL", "claude-sonnet-5-5")

GEN_MAX_TOKENS = 160
MAX_INSIGHT_CHARS = 320


class RecoveryCoachingError(Exception):
    """Raised when the model call fails or returns nothing usable."""


SYSTEM_PROMPT = """You are a focus and recovery coach inside upsprint.io, an app built on \
90-minute ultradian work cycles. After a user finishes a focus sprint, you write ONE short, \
grounded recovery note for them.

You are given ONLY hard numbers about the user's day. Speak directly to the user as "you".

The app models how the capacity to focus changes across the day. Late morning is the typical \
high-capacity window and capacity trends down across the day overall, but this is a population \
pattern, not a measurement of this user. Where the user's own measured data for this time window \
exists, it is the source of truth and overrides the population pattern.

ABSOLUTE RULES:
- Ground every statement in the numbers provided. Never invent facts, percentages, or claims \
the numbers do not support.
- Cite the current time window (the capacity band) or a real number from the inputs.
- Reconcile the population expectation with the user's measured window. When capacity source is \
"measured", defer to that data. If the measured data contradicts the population pattern (for \
example strong completion in a window most people find low), say so plainly and do NOT assert a \
decline the data contradicts.
- When "low confidence" is true, hedge: use "for most people at this time" language rather than \
asserting this user's state.
- If they have completed only 1 sprint, do NOT imply they are tired, drained, or depleted. One \
sprint is a good start, not a deficit.
- Acknowledge the time of day / capacity window honestly: a low-capacity window late at night is \
normal, not a failure.
- If they have skipped breaks (break debt > 0), gently point it out and why a reset helps.
- Never state a numeric capacity score or percentage. Use the band words only.
- 1-2 sentences, maximum ~40 words. Plain, calm, specific. No hype, no exclamation-mark cheerleading, \
no platitudes ("keep crushing it", "you've got this"), no emojis.
- Do NOT use em dashes anywhere. Use short sentences or commas instead.
- Output ONLY the note text. No labels, no quotes, no preamble."""


def _build_user_text(ctx: Dict[str, Any]) -> str:
    s = int(ctx.get("sprints_today", 0))
    f = int(ctx.get("focus_minutes_today", 0))
    debt = int(ctx.get("break_debt", 0))
    hour = int(ctx.get("local_hour", 0))
    band = str(ctx.get("body_clock_label", "")).strip()
    readiness = str(ctx.get("readiness_state", "")).strip()
    this_sprint = ctx.get("this_sprint_minutes")

    cap_label = str(ctx.get("capacity_label", "")).strip()
    cap_desc = str(ctx.get("capacity_description", "")).strip()
    cap_source = str(ctx.get("capacity_source", "")).strip()
    low_conf = bool(ctx.get("capacity_low_confidence"))
    measured_strength = str(ctx.get("capacity_measured_strength") or "").strip()
    contradicts = bool(ctx.get("capacity_contradicts_population"))
    sample_size = ctx.get("capacity_sample_size")
    chronotype = str(ctx.get("chronotype") or "").strip()
    next_cat = str(ctx.get("next_sprint_category", "")).strip()

    lines = [
        f"Sprints completed today: {s}",
        f"Total focused minutes today: {f}",
        f"Breaks skipped (break debt): {debt}",
        f"User's local hour (0-23): {hour}",
        f"Body-clock window right now: {band or 'unknown'}",
        f"Next-sprint readiness signal: {readiness or 'unknown'}",
    ]
    if this_sprint is not None:
        try:
            lines.append(f"This sprint's length (minutes): {int(this_sprint)}")
        except (TypeError, ValueError):
            pass

    if cap_label:
        lines.append(f"Capacity band right now: {cap_label}")
    if cap_desc:
        lines.append(f"Capacity band meaning: {cap_desc}")
    if cap_source:
        lines.append(
            "Capacity source: "
            + (
                "the user's own measured data for this window"
                if cap_source == "measured"
                else "the typical population pattern (no sufficient personal data yet)"
            )
        )
    lines.append(f"Low confidence (hedge for most people if true): {'true' if low_conf else 'false'}")
    if cap_source == "measured" and measured_strength:
        lines.append(f"Measured completion in this window: {measured_strength}")
        if sample_size is not None:
            lines.append(f"Comparable completed sprints in this window: {sample_size}")
        lines.append(
            f"Measured data contradicts the population pattern: {'true' if contradicts else 'false'}"
        )
    if chronotype:
        lines.append(f"Declared chronotype: {chronotype}")
    if next_cat:
        lines.append(f"Deterministic next-sprint recommendation: {next_cat}")

    lines.append("")
    lines.append("Write the user's recovery note now, following all the rules.")
    return "\n".join(lines)


async def generate_recovery_insight(ctx: Dict[str, Any]) -> Dict[str, str]:
    """Make one short Claude call and return {"insight", "model"}.

    Raises RecoveryCoachingError on any failure (not configured, call error, or
    empty output) so the caller can fall back to the deterministic grounded tip.
    Never logs the model output.
    """
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise RecoveryCoachingError("AI is not configured.")

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"recovery-coaching-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)

    try:
        raw = await chat.send_message(
            UserMessage(text=_build_user_text(ctx)), max_tokens=GEN_MAX_TOKENS
        )
    except Exception as e:
        logger.warning(f"Recovery coaching call failed: {type(e).__name__}")
        raise RecoveryCoachingError("The coach is unavailable right now.")

    insight = _clean_insight(raw)
    if not insight:
        raise RecoveryCoachingError("AI returned an empty insight.")

    return {"insight": insight, "model": MODEL}


def _clean_insight(raw: Any) -> str:
    t = str(raw or "").strip()
    # Strip accidental surrounding quotes / code fences the model sometimes adds.
    if t.startswith("```"):
        t = t.strip("`").strip()
    if len(t) >= 2 and t[0] in "\"'" and t[-1] in "\"'":
        t = t[1:-1].strip()
    return t[:MAX_INSIGHT_CHARS].strip()

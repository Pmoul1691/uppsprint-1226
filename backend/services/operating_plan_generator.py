"""
"My Plan" model generation, ONE server-side Claude call scaffolds an
industry/role-appropriate KPI MODEL: a conversion funnel from a daily activity
down to a closed revenue outcome, with realistic DEFAULT ratios the user can then
edit. Claude does NOT do the arithmetic, services/operating_plan_math.py owns
the deterministic rollups. This keeps the numbers exact and lets edits recompute
without another model call.

Mirrors services/sprint_plan_generator.py for the LlmChat shim, fence-stripping,
JSON parse, and validate-before-persist discipline. Raises
OperatingPlanGenerationError on any failure so the route surfaces an honest error
instead of persisting a broken model. Raw model output is never logged.
"""
from __future__ import annotations

import os
import json
import uuid
import logging
from typing import Any, Dict

from emergentintegrations.llm.chat import LlmChat, UserMessage

from services.operating_plan_math import validate_model, ModelValidationError

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
# Spec asks for the newest Sonnet; 4-5 is the live model. Swappable via env.
MODEL = os.environ.get("OPERATING_PLANS_MODEL", "claude-sonnet-5-5")
GEN_MAX_TOKENS = 2000


class OperatingPlanGenerationError(Exception):
    """Raised when the model call fails or returns an unusable model."""


SYSTEM_PROMPT = """You are a revenue-operations strategist for upsprint.io. You reverse-engineer a person's \
ANNUAL INCOME GOAL into a simple daily activity model: "if you want to earn this much, here is the one thing to \
do for about an hour a day." You design the MODEL and realistic DEFAULT numbers; you do NOT do the final arithmetic.

Given the person's INDUSTRY and ROLE, return ONLY a single valid JSON object in EXACTLY this schema. No prose, \
no markdown, no text outside the JSON:

{
  "currency": "USD",
  "outcome": {
    "label": "string, singular noun for ONE closed, paid result in this field (e.g. 'closed transaction', 'new client', 'enterprise deal', 'booked project')",
    "value": number, the NET income THIS PERSON personally earns from ONE such outcome, after the typical splits/costs for their role
  },
  "funnel": [
    { "stage": "string, the DAILY ACTIVITY stage, plural (e.g. 'Outreach conversations')", "converts_to_next_rate": number > 0 and <= 1 },
    { "stage": "string, an intermediate stage, plural", "converts_to_next_rate": number > 0 and <= 1 },
    { "stage": "string, the CLOSED OUTCOME, plural", "converts_to_next_rate": null }
  ],
  "daily_activity": {
    "label": "string, the concrete ~hour-a-day action, imperative (e.g. 'Have outreach conversations')",
    "stage": "string, MUST exactly equal the FIRST funnel stage's name",
    "minutes_per_unit": number, realistic minutes to do ONE unit of the daily activity (e.g. one conversation),
    "category": "one of: revenue | relationship | creative | admin | personal"
  },
  "assumptions_note": "one or two plain sentences explaining the model and where the default numbers come from",
  "cadence": [
    { "activity": "string, a supporting habit beyond the daily core action", "cadence": "daily | weekly | monthly | quarterly", "note": "short why" }
  ]
}

RULES:
- The funnel is ordered from the DAILY ACTIVITY (most frequent, first) DOWN to the CLOSED OUTCOME (least frequent, last). Use 3 to 5 stages. The LAST stage is the closed outcome itself.
- converts_to_next_rate is the fraction of THIS stage that advances to the NEXT stage. It must be > 0 and <= 1. Only the final (closed-outcome) stage has null.
- Use realistic, defensible industry benchmarks for the rates and the outcome value. The person can edit them, so give sensible STARTING numbers, not aspirational ones.
- The first funnel stage MUST be a daily prospecting/creation activity the person can do for roughly 45-90 minutes a day. daily_activity.stage MUST equal it exactly.
- "value" is what THIS role actually keeps (e.g. an agent's net commission after the brokerage split), not gross contract value.
- Keep 3-5 funnel stages and 3-5 cadence items. Be concrete and specific to the given industry and role.
- Output ONLY the JSON object."""


def _strip_fences(s: str) -> str:
    t = (s or "").strip()
    if t.startswith("```json"):
        t = t[7:]
    elif t.startswith("```"):
        t = t[3:]
    if t.endswith("```"):
        t = t[:-3]
    return t.strip()


async def generate_model(*, industry: str, role: str) -> Dict[str, Any]:
    """Make the single Claude call and return a validated, normalized KPI model.
    Raises OperatingPlanGenerationError on any failure."""
    # Either the production Anthropic key OR the Replit-managed Anthropic
    # integration (its base URL env) is enough for the shim to work.
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise OperatingPlanGenerationError("AI is not configured.")

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"operating-plan-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", MODEL)

    user_text = (
        f"Industry: {industry or 'general / unspecified'}\n"
        f"Role: {role or 'general / unspecified'}\n\n"
        "Design the model now as a single JSON object per the schema and rules."
    )

    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning(f"Operating plan generation call failed: {e}")
        raise OperatingPlanGenerationError(f"AI request failed: {e}")

    text = _strip_fences(raw)
    try:
        data = json.loads(text)
    except Exception as e:
        logger.warning(f"Operating plan JSON parse failed: {e}")
        raise OperatingPlanGenerationError(
            "AI returned a response we couldn't read. Please try again."
        )

    try:
        model = validate_model(data)
    except ModelValidationError as e:
        logger.warning(f"Operating plan model invalid: {e}")
        raise OperatingPlanGenerationError(
            "AI returned an inconsistent model. Please try again."
        )
    return model

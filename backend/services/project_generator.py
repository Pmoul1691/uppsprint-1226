"""AI-assisted Project proposals.

A Project proposal is deliberately ephemeral: Claude suggests a project name and
granular actions, but nothing is persisted until the member reviews and applies
the proposal through routes/projects.py. Raw model output is never logged.
"""
from __future__ import annotations

import json
import logging
import os
import re
import uuid
from datetime import date, datetime, timedelta
from typing import Any, Dict, List

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
MODEL = os.environ.get("PROJECTS_MODEL", "claude-sonnet-5-5")
GEN_MAX_TOKENS = 4500
MAX_ACTIONS = 30
MAX_DESCRIPTION = 1000
MIN_MINUTES = 5
MAX_MINUTES = 180


class ProjectGenerationError(Exception):
    """Raised when Claude cannot produce a usable Project proposal."""


SYSTEM_PROMPT = """You are a practical project coach for upsprint.io. Turn a member's description of a finite outcome into a small, concrete Project they can execute through focused Commitments.

Return ONLY one valid JSON object in exactly this schema. No markdown and no prose outside JSON:
{
  "project_name": "short outcome-oriented name",
  "outcome_summary": "one plain sentence describing what finished looks like",
  "actions": [
    {
      "title": "verb-led concrete action",
      "description": "short definition of done",
      "estimated_minutes": 45,
      "timeframe": "plain suggested timeframe such as Today, This week, or Week 2",
      "target_date": "YYYY-MM-DD",
      "priority": "high | medium | low"
    }
  ]
}

RULES:
- This is a finite Project, not a recurring operating plan.
- Produce 3 to 12 actions, in dependency order. Never exceed 20.
- Every title starts with a strong verb and is independently finishable.
- Split work larger than 180 minutes into multiple actions.
- estimated_minutes must be between 10 and 180.
- Every action needs both a human-friendly timeframe and a target_date.
- target_date must be between today's date and one year from today.
- Use the member's wording when useful, but do not repeat the same action.
- Keep descriptions concrete and checkable.
- Do not invent purchases, professional services, or safety-sensitive steps unless the member's description requires them."""


def _strip_fences(value: str) -> str:
    text = (value or "").strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    return text.strip()


def _clean(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split()).strip()[:limit]

def _valid_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%d")
        return True
    except (TypeError, ValueError):
        return False


def _model_name() -> str:
    # Replit's managed Anthropic gateway accepts the stable model alias while
    # direct Anthropic calls may use the dated model id.
    if os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL"):
        return re.sub(r"-\d{8}$", "", MODEL)
    return MODEL


def validate_project_proposal(data: Dict[str, Any], today: date) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise ProjectGenerationError("AI response was not a JSON object.")

    project_name = _clean(data.get("project_name"), 60)
    outcome_summary = _clean(data.get("outcome_summary"), 300)
    if len(project_name) < 2 or not outcome_summary:
        raise ProjectGenerationError("AI response did not include a usable Project.")

    latest = today + timedelta(days=365)
    raw_actions = data.get("actions")
    if not isinstance(raw_actions, list) or not 3 <= len(raw_actions) <= 12:
        raise ProjectGenerationError("AI response must include 3 to 12 actions.")

    actions: List[Dict[str, Any]] = []
    seen_titles = set()
    for index, raw in enumerate(raw_actions):
        if not isinstance(raw, dict):
            raise ProjectGenerationError("AI returned an invalid action.")
        title = _clean(raw.get("title"), 200)
        description = _clean(raw.get("description"), 600)
        timeframe = _clean(raw.get("timeframe"), 80)
        title_key = title.casefold()
        if not title or not description or not timeframe:
            raise ProjectGenerationError("AI returned an incomplete action.")
        if title_key in seen_titles:
            raise ProjectGenerationError("AI returned duplicate actions.")
        try:
            target = datetime.strptime(str(raw.get("target_date") or ""), "%Y-%m-%d").date()
        except (TypeError, ValueError):
            raise ProjectGenerationError("AI returned an invalid action date.")
        if target < today or target > latest:
            raise ProjectGenerationError("AI returned an action date outside the Project window.")
        try:
            minutes = int(raw.get("estimated_minutes"))
        except (TypeError, ValueError):
            raise ProjectGenerationError("AI returned an invalid action duration.")
        minutes = max(10, min(minutes, 180))
        priority = str(raw.get("priority") or "medium").strip().lower()
        if priority not in {"high", "medium", "low"}:
            priority = "medium"
        seen_titles.add(title_key)
        actions.append({
            "action_id": f"action-{index + 1}",
            "title": title,
            "description": description,
            "estimated_minutes": minutes,
            "timeframe": timeframe,
            "target_date": target.isoformat(),
            "priority": priority,
        })
    return {
        "project_name": project_name,
        "outcome_summary": outcome_summary,
        "actions": actions,
    }


async def generate_project_proposal(*, description: str, today: date) -> Dict[str, Any]:
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise ProjectGenerationError("AI is not configured.")

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"project-proposal-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", _model_name())
    user_text = (
        f"Today's date: {today.isoformat()}\n"
        f"Project description: {description}\n\n"
        "Create the Project proposal now."
    )
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
        parsed = json.loads(_strip_fences(raw))
        return validate_project_proposal(parsed, today)
    except ProjectGenerationError:
        raise
    except json.JSONDecodeError:
        logger.warning("Project proposal JSON parse failed")
        raise ProjectGenerationError("AI returned a response we couldn't read. Please try again.")
    except Exception as exc:
        logger.warning("Project proposal generation failed: %s", type(exc).__name__)
        raise ProjectGenerationError("The Project proposal could not be generated. Please try again.")

def validate_and_normalize(
    data: Any,
    description: str,
    today: date,
) -> Dict[str, Any]:
    """Validate model JSON and return data safe for the apply route."""
    if not isinstance(data, dict):
        raise ProjectGenerationError("The project proposal was not readable.")

    name = _clean(data.get("project_name"), 60)
    if not name:
        # The member's own description is a safe, honest fallback—not model data.
        name = _clean(description.split(".")[0], 60)
    if not name:
        raise ProjectGenerationError("The project proposal needs a name.")

    actions: List[Dict[str, Any]] = []
    for raw in data.get("actions") or []:
        if not isinstance(raw, dict):
            continue
        title = _clean(raw.get("title"), 180)
        detail = _clean(raw.get("description"), 500)
        timeframe = _clean(raw.get("timeframe"), 100)
        target_date = raw.get("target_date")
        if target_date in ("", "null"):
            target_date = None
        if target_date is not None:
            if not _valid_date(target_date):
                target_date = None
            else:
                parsed = datetime.strptime(target_date, "%Y-%m-%d").date()
                if parsed < today or parsed > today + timedelta(days=365):
                    target_date = None
        if not title or (not target_date and not timeframe):
            continue
        try:
            minutes = int(raw.get("estimated_minutes") or 45)
        except (TypeError, ValueError):
            minutes = 45
        minutes = max(MIN_MINUTES, min(MAX_MINUTES, minutes))
        actions.append({
            # Deliberately create ids locally. Model ids are never accepted.
            "action_id": uuid.uuid4().hex[:12],
            "title": title,
            "description": detail,
            "estimated_minutes": minutes,
            "target_date": target_date,
            "timeframe": timeframe or "By the project deadline",
        })
        if len(actions) >= MAX_ACTIONS:
            break

    if not actions:
        raise ProjectGenerationError("The proposal did not include usable actions. Try adding a little more detail.")
    return {
        "project_name": name,
        "summary": _clean(data.get("summary"), 500) or f"Finish {name}.",
        "actions": actions,
    }

async def generate_project(*, description: str, today: date) -> Dict[str, Any]:
    if not (
        os.environ.get("EMERGENT_LLM_KEY")
        or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")
    ):
        raise ProjectGenerationError("AI planning is not configured right now.")

    chat = LlmChat(
        api_key=os.environ.get("EMERGENT_LLM_KEY") or "managed",
        session_id=f"project-plan-{uuid.uuid4()}",
        system_message=SYSTEM_PROMPT,
    ).with_model("anthropic", _model_name())
    user_text = (
        f"Desired finite result: {description}\n"
        f"Today's date: {today.isoformat()}\n"
        "Build the reviewable proposal now."
    )
    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=5000)
        data = json.loads(_strip_fences(raw))
    except Exception as exc:
        # Do not include member-authored text or model output in logs/errors.
        raise ProjectGenerationError("AI could not build this project right now. Please try again.") from exc
    return validate_and_normalize(data, description, today)

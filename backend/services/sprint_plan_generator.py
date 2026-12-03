"""
Sprint Plan generation, ONE server-side Claude call turns a goal + target date
+ days/week into a structured plan (feasibility verdict, phases, weekly
milestones, and one concrete objective per chosen sprint day).

Reuses the existing LlmChat shim (EMERGENT_LLM_KEY, Anthropic). The model returns
strict JSON; we strip any markdown fences, parse, then validate + normalize
before the caller persists it. We raise PlanGenerationError on any failure so the
route can surface an honest error instead of saving a broken plan.

Why a cap on objectives: the model has a bounded output budget, and a multi-month
goal at 5+ days/week would be hundreds of objectives, too many to generate
reliably in one call. We detail up to MAX_DAILY_OBJECTIVES sprint days; phases +
weekly milestones still span the whole timeline. (v1 scope.)
"""

from __future__ import annotations

import os
import json
import uuid
import logging
from datetime import datetime, date
from typing import Any, Dict, List, Optional

from emergentintegrations.llm.chat import LlmChat, UserMessage

logger = logging.getLogger(__name__)

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")
# Spec asks for claude-sonnet-4-6 (does not exist yet); 4-5 is the live model.
# Swappable via env without a code change.
MODEL = os.environ.get("SPRINT_PLANS_MODEL", "claude-sonnet-5-5")

MAX_DAILY_OBJECTIVES = 45
GEN_MAX_TOKENS = 8000
VALID_VERDICTS = ("realistic", "ambitious", "unrealistic")
VALID_URGENCIES = ("High", "Medium", "Low")


class PlanGenerationError(Exception):
    """Raised when the model call fails or returns an unusable plan."""


SYSTEM_PROMPT = """You are a world-class productivity coach for upsprint.io. People do focused work in \
"Sprint Rooms", a single {duration}-minute focus block. You turn a person's goal and deadline into a \
concrete, day-by-day sprint plan.

Return ONLY a single valid JSON object in EXACTLY this schema. No prose, no markdown, no text outside the JSON:

{
  "goal": "string (echo the user's goal, in their own words)",
  "target_date": "YYYY-MM-DD",
  "feasibility": {
    "verdict": "realistic | ambitious | unrealistic",
    "note": "one or two plain sentences a normal person understands",
    "suggested_adjustment": "string, or null if none needed"
  },
  "phases": [
    { "name": "string", "start_date": "YYYY-MM-DD", "end_date": "YYYY-MM-DD", "aim": "string", "urgency": "High | Medium | Low" }
  ],
  "weekly_milestones": [
    { "week_start": "YYYY-MM-DD", "milestone": "string", "target_metric": "string", "urgency": "High | Medium | Low" }
  ],
  "daily_objectives": [
    { "date": "YYYY-MM-DD", "objective": "string", "definition_of_done": "string", "why_today": "string", "est_minutes": {duration}, "urgency": "High | Medium | Low" }
  ]
}

RULES:
- Output ONE daily objective per chosen sprint day, starting from the next available day up to and including the target date.
- The user sprints {days_per_week} day(s) per week, spread the daily objectives across the week accordingly (do not schedule every calendar day unless days_per_week is 7).
- Each objective MUST be finishable in a single {duration}-minute focus block. If a task is bigger, split it across days.
- If goal_type is "financial", use measurable money/revenue milestones and concrete actions that plausibly produce the result.
- If goal_type is "educational", sequence curriculum, practice, review, and completion milestones without inventing financial targets.
- Each "definition_of_done" must be a concrete, checkable outcome, NOT a vague intention.
- "why_today" is one short sentence on why this objective belongs on this day.
- Objectives must build on each other and ladder up to the weekly milestones and the overall goal.
- Urgency means TIME SENSITIVITY, not importance: use High only for blocking work
  or work whose deadline is imminent; use Medium for sequenced near-term work;
  use Low for flexible, non-blocking work. Every phase, weekly milestone, and
  daily objective must use exactly one of High, Medium, or Low.
- Be specific and concrete. Use the user's own words for the goal. No filler, no platitudes.
- Judge feasibility HONESTLY. If the goal does not realistically fit the timeline at the stated cadence, set verdict to "unrealistic", explain plainly in "note", and propose a realistic change in "suggested_adjustment" (e.g., extend the date, raise days/week, or narrow the goal).
- Phases and weekly_milestones should span the whole goal timeline even if you only detail the soonest objectives.
- Produce AT MOST {max_objectives} daily objectives. If the span needs more, detail the soonest {max_objectives} sprint days and let phases/milestones cover the rest.
- All dates must be valid YYYY-MM-DD and fall between today and the target date (inclusive)."""


def _strip_fences(s: str) -> str:
    t = (s or "").strip()
    if t.startswith("```json"):
        t = t[7:]
    elif t.startswith("```"):
        t = t[3:]
    if t.endswith("```"):
        t = t[:-3]
    return t.strip()


def _is_ymd(s: Any) -> bool:
    if not isinstance(s, str):
        return False
    try:
        datetime.strptime(s, "%Y-%m-%d")
        return True
    except Exception:
        return False


def _clean_str(v: Any, limit: int = 600) -> str:
    return str(v or "").strip()[:limit]


def _model_urgency(value: Any, field: str) -> str:
    """Validate the model's closed urgency vocabulary before persisting it."""
    if value not in VALID_URGENCIES:
        raise PlanGenerationError(
            f"AI response has invalid {field} urgency; expected High, Medium, or Low"
        )
    return value


def _validate_and_normalize(
    data: Dict[str, Any],
    goal: str,
    today: date,
    target: date,
    est_minutes: int,
) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise PlanGenerationError("AI response was not a JSON object")

    feas = data.get("feasibility")
    if not isinstance(feas, dict):
        raise PlanGenerationError("AI response missing 'feasibility'")
    verdict = str(feas.get("verdict", "")).strip().lower()
    if verdict not in VALID_VERDICTS:
        # Be lenient: default to 'ambitious' rather than fail the whole plan.
        verdict = "ambitious"
    feasibility = {
        "verdict": verdict,
        "note": _clean_str(feas.get("note"), 600),
        "suggested_adjustment": (
            _clean_str(feas.get("suggested_adjustment"), 600)
            if feas.get("suggested_adjustment") not in (None, "", "null")
            else None
        ),
    }

    phases: List[Dict[str, Any]] = []
    for p in (data.get("phases") or []):
        if not isinstance(p, dict):
            continue
        phases.append({
            "name": _clean_str(p.get("name"), 200),
            "start_date": p.get("start_date") if _is_ymd(p.get("start_date")) else None,
            "end_date": p.get("end_date") if _is_ymd(p.get("end_date")) else None,
            "aim": _clean_str(p.get("aim"), 400),
            "urgency": _model_urgency(p.get("urgency"), "phase"),
        })

    milestones: List[Dict[str, Any]] = []
    for m in (data.get("weekly_milestones") or []):
        if not isinstance(m, dict):
            continue
        milestones.append({
            "week_start": m.get("week_start") if _is_ymd(m.get("week_start")) else None,
            "milestone": _clean_str(m.get("milestone"), 400),
            "target_metric": _clean_str(m.get("target_metric"), 200),
            "urgency": _model_urgency(m.get("urgency"), "weekly milestone"),
        })

    objectives: List[Dict[str, Any]] = []
    seen_dates = set()
    for o in (data.get("daily_objectives") or []):
        if not isinstance(o, dict):
            continue
        d = o.get("date")
        if not _is_ymd(d):
            continue
        dd = datetime.strptime(d, "%Y-%m-%d").date()
        if dd < today or dd > target:
            continue
        if d in seen_dates:
            continue
        objective = _clean_str(o.get("objective"), 400)
        dod = _clean_str(o.get("definition_of_done"), 600)
        if not objective or not dod:
            continue
        try:
            em = int(o.get("est_minutes") or est_minutes)
        except Exception:
            em = est_minutes
        if em <= 0 or em > 8 * 60:
            em = est_minutes
        seen_dates.add(d)
        objectives.append({
            "date": d,
            "objective": objective,
            "definition_of_done": dod,
            "why_today": _clean_str(o.get("why_today"), 300),
            "est_minutes": em,
            "urgency": _model_urgency(o.get("urgency"), "daily objective"),
        })

    objectives.sort(key=lambda x: x["date"])
    if len(objectives) > MAX_DAILY_OBJECTIVES:
        objectives = objectives[:MAX_DAILY_OBJECTIVES]

    # An impossible goal legitimately may come back with few/no objectives; for a
    # feasible verdict we require at least one concrete objective.
    if verdict != "unrealistic" and not objectives:
        raise PlanGenerationError("AI returned no usable daily objectives")

    return {
        "goal": goal,
        "feasibility": feasibility,
        "phases": phases,
        "weekly_milestones": milestones,
        "daily_objectives": objectives,
    }


async def generate_plan(
    *,
    goal: str,
    goal_type: str = "financial",
    target_date: str,
    today: date,
    days_per_week: int,
    est_minutes: int = 75,
    timezone_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Make the single Claude call and return a validated, normalized plan dict.
    Raises PlanGenerationError on any failure."""
    # Either the production Anthropic key (EMERGENT_LLM_KEY) OR the Replit-managed
    # Anthropic integration (its base URL env) is enough for the shim to work.
    if not (EMERGENT_LLM_KEY or os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")):
        raise PlanGenerationError("AI is not configured.")

    target = datetime.strptime(target_date, "%Y-%m-%d").date()

    # NOTE: use .replace (not .format), the prompt embeds a literal JSON schema
    # whose { } braces would otherwise be parsed as format fields.
    system = (
        SYSTEM_PROMPT
        .replace("{duration}", str(est_minutes))
        .replace("{days_per_week}", str(days_per_week))
        .replace("{max_objectives}", str(MAX_DAILY_OBJECTIVES))
    )
    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY or "managed",
        session_id=f"sprint-plan-{uuid.uuid4()}",
        system_message=system,
    ).with_model("anthropic", MODEL)

    user_text = (
        f"Goal type: {goal_type}\n"
        f"Goal: {goal}\n"
        f"Today's date: {today.isoformat()} ({today.strftime('%A')})\n"
        f"Target date: {target_date}\n"
        f"Sprint days per week: {days_per_week}\n"
        f"Focus block length: {est_minutes} minutes\n"
        f"Timezone: {timezone_name or 'UTC'}\n\n"
        "Generate the plan now as a single JSON object per the schema and rules."
    )

    try:
        raw = await chat.send_message(UserMessage(text=user_text), max_tokens=GEN_MAX_TOKENS)
    except Exception as e:
        logger.warning("Sprint plan generation call failed: %s", type(e).__name__)
        raise PlanGenerationError(
            "AI planning is temporarily unavailable. Your goal is safe; please try again."
        )

    text = _strip_fences(raw)
    try:
        data = json.loads(text)
    except Exception as e:
        logger.warning("Sprint plan JSON parse failed: %s", type(e).__name__)
        raise PlanGenerationError("AI returned a response we couldn't read. Please try again.")

    return _validate_and_normalize(data, goal, today, target, est_minutes)

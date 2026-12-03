"""Transcript -> editable Commitment rows for the OneDay assignment importer."""
from __future__ import annotations

import json
import os
import uuid
from datetime import date

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

MODEL = os.environ.get("ASSIGNMENT_IMPORT_MODEL", "claude-sonnet-5-5")
MAX_ROWS = 50
MAX_TEXT_BYTES = 180_000


class AssignmentRow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    due: str = Field(default="This Week", max_length=100)
    deadline: str | None = Field(default=None, max_length=80)
    confidence: float = Field(ge=0, le=1)
    source_excerpt: str = Field(min_length=1, max_length=500)

    @field_validator("title", "description", "due", "source_excerpt")
    @classmethod
    def trim(cls, value: str) -> str:
        return value.strip()

    @field_validator("deadline")
    @classmethod
    def valid_deadline(cls, value: str | None) -> str | None:
        if value in (None, ""):
            return None
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("deadline must be an ISO date") from exc
        return value


class AssignmentResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: list[AssignmentRow] = Field(max_length=MAX_ROWS)


def _json_only(raw: str) -> dict:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("AI output must be an object")
    return value


async def generate_assignments(transcript: str) -> list[dict]:
    if len(transcript.encode("utf-8")) > MAX_TEXT_BYTES:
        raise ValueError("Transcript is too large")
    prompt = (
        "Extract actionable assignments from a weekly assignment document. Return ONLY JSON: "
        '{"rows":[{"title":"...","description":"...","due":"...","deadline":"YYYY-MM-DD or null",'
        '"confidence":0.0,"source_excerpt":"exact short quote"}]}. '
        "Do not invent assignments, dates, or numbers. Use This Week when no due date is stated. "
        "Include at most 50 rows; omit discussion, completed work, and vague intentions.\n\n"
        f"Weekly assignment document:\n{transcript}"
    )
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    chat = LlmChat(
        api_key=os.environ.get("EMERGENT_LLM_KEY", "managed"),
        session_id=f"assignment-import-{uuid.uuid4().hex}",
        system_message="You are a strict information extraction service.",
    ).with_model("anthropic", MODEL)
    last = None
    for _ in range(2):
        try:
            parsed = _json_only(await chat.send_message(UserMessage(text=prompt), max_tokens=6000))
            result = AssignmentResponse.model_validate(parsed)
            rows = [row.model_dump() for row in result.rows]
            transcript_folded = transcript.casefold()
            if any(row["source_excerpt"].casefold() not in transcript_folded for row in rows):
                raise ValueError("AI output contains a source excerpt not present in the transcript")
            return rows
        except (ValidationError, ValueError, json.JSONDecodeError) as exc:
            last = exc
    raise ValueError("The assignment importer returned invalid data") from last
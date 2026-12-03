"""Private transcript-to-coaching-summary pipeline."""
from __future__ import annotations

import json
import os
import re
import sys
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).parent.parent / "coaching_summary_skill"

MODEL = os.environ.get("COACHING_SUMMARY_MODEL", "claude-sonnet-5-5")
PROMPT_VERSION = "coaching-summary-v1"
MAX_BYTES = 180_000


class CoachingSummaryError(ValueError):
    pass


def _numbers(text):
    return {x.lstrip("$").replace(",", "").lower() for x in re.findall(r"\$?\d[\d,]*(?:\.\d+)?[kKmM]?", text or "")}


def _string_values(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for child in value.values():
            yield from _string_values(child)
    elif isinstance(value, list):
        for child in value:
            yield from _string_values(child)


def validate_summary(data: dict, transcript: str) -> None:
    try:
        import jsonschema
        schema = json.loads((ROOT / "schema.json").read_text())
        jsonschema.validate(data, schema)
    except Exception as exc:
        raise CoachingSummaryError("Model output did not match the coaching schema") from exc
    try:
        if str(ROOT / "scripts") not in sys.path:
            sys.path.insert(0, str(ROOT / "scripts"))
        from validate_output import check_payload, ValidationError
        check_payload(data, transcript)
    except ValidationError as exc:
        raise CoachingSummaryError("Model output needs human review before it can be saved") from exc
    # Explicitly protect numbers in all client-facing sections, including fields
    # the supplied validator intentionally only checks in selected sections.
    source_numbers = _numbers(transcript)
    for field in ("key_wins", "strategies", "action_items", "open_items", "key_insights", "pipeline"):
        written_content = " ".join(_string_values(data.get(field)))
        if any(n not in source_numbers for n in _numbers(written_content)):
            raise CoachingSummaryError("Model output contains an unsupported number")


async def generate_summary(*, transcript: str, brand: str, client_name: str,
                           session_date: str = "", next_session_date: str = "") -> dict:
    if len(transcript.encode("utf-8")) > MAX_BYTES:
        raise CoachingSummaryError("Transcript is too large")
    prompt = (ROOT / "PROMPT.md").read_text(encoding="utf-8")
    user = (f"Brand: {brand}\nClient name: {client_name}\nSession date: {session_date}\n"
            f"Next session date: {next_session_date}\n\nTranscript:\n{transcript}")
    from emergentintegrations.llm.chat import LlmChat, UserMessage
    chat = LlmChat(api_key=os.environ.get("EMERGENT_LLM_KEY", "managed"),
                   session_id=f"coaching-summary-{uuid.uuid4().hex}",
                   system_message=prompt).with_model("anthropic", MODEL)
    last_error = None
    for attempt in range(2):
        try:
            raw = await chat.send_message(UserMessage(text=user), max_tokens=8000)
            text = (raw or "").strip()
            if text.startswith("```"):
                text = text.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
            data = json.loads(text)
            validate_summary(data, transcript)
            return data
        except Exception as exc:
            last_error = exc
            if attempt == 0:
                continue
    if isinstance(last_error, CoachingSummaryError):
        raise last_error
    raise CoachingSummaryError("The coaching summary service is unavailable")


def retention_expiry(days: int = 30) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
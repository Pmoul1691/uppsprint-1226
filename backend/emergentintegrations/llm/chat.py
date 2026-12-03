"""Minimal async LLM chat client compatible with the Emergent `LlmChat` API.

Usage in this codebase:

    chat = LlmChat(
        api_key=KEY,
        session_id="...",
        system_message="...",
    ).with_model("anthropic", "claude-sonnet-5-5")
    response_text = await chat.send_message(UserMessage(text="..."))

This shim routes requests through the official provider SDKs when they are
available. The Emergent universal key normally proxies to a hosted gateway; that
gateway is not reachable here, so callers must supply a real provider key via the
EMERGENT_LLM_KEY environment variable for these calls to succeed.

Every call is also logged (best-effort) to the ``ai_call_logs`` collection with a
per-feature tag, latency and token usage, so we can see cost/latency per AI
feature (C16). The feature tag is derived from the ``session_id`` prefix
(callers use ``session_id=f"<feature>-{uuid4()}"`` by convention), so no
call-site signature changes are needed. Logging can NEVER fail a real call: it
is wrapped in try/except and swallows every error.
"""

import re
import time
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

logger = logging.getLogger(__name__)


@dataclass
class UserMessage:
    text: str


# --- Per-feature cost/latency logging (C16) ---------------------------------

# Price per 1,000,000 tokens (USD), by normalized (undated) model id. Used to
# turn raw token counts into an estimated cost. Unknown models log tokens with a
# null cost rather than guessing. Keep this table in sync with provider pricing.
_MODEL_PRICES_PER_MTOK = {
    # Anthropic
    "claude-sonnet-4-5": {"input": 3.0, "output": 15.0},
    "claude-sonnet-4": {"input": 3.0, "output": 15.0},
    "claude-3-5-sonnet": {"input": 3.0, "output": 15.0},
    "claude-3-5-haiku": {"input": 0.8, "output": 4.0},
    "claude-3-haiku": {"input": 0.25, "output": 1.25},
    "claude-3-opus": {"input": 15.0, "output": 75.0},
    # OpenAI
    "gpt-4o": {"input": 2.5, "output": 10.0},
    "gpt-4o-mini": {"input": 0.15, "output": 0.6},
    "gpt-4.1": {"input": 2.0, "output": 8.0},
    "gpt-4.1-mini": {"input": 0.4, "output": 1.6},
}

_UUID_RE = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)


def _feature_from_session(session_id: str) -> str:
    """Derive a stable, low-cardinality feature tag from the session id.

    Callers name sessions ``f"<feature>-{uuid4()}"`` (e.g. ``sprint-intention-<uuid>``,
    ``weekly-insight-<uuid>``). Strip the trailing uuid / timestamp / long id
    segments so calls of the same feature collapse to one tag.
    """
    s = session_id or ""
    m = _UUID_RE.search(s)
    if m:
        s = s[: m.start()]
    parts = [p for p in re.split(r"[-_]", s) if p]
    while parts and (parts[-1].isdigit() or len(parts[-1]) >= 16):
        parts.pop()
    feature = "-".join(parts).strip("-_")
    return (feature[:60] or "unknown")


def _normalize_model(model: str) -> str:
    """Drop a trailing -YYYYMMDD snapshot suffix so pricing lookups match."""
    return re.sub(r"-\d{8}$", "", model or "")


def _cost_usd(model: str, input_tokens: int, output_tokens: int) -> Optional[float]:
    price = _MODEL_PRICES_PER_MTOK.get(_normalize_model(model))
    if not price:
        return None
    cost = (input_tokens / 1_000_000.0) * price["input"] + (
        output_tokens / 1_000_000.0
    ) * price["output"]
    return round(cost, 6)


def _logged_error(session_id: str, exc: Exception) -> str:
    # Private assignment source text must never be echoed into persistent logs.
    if (session_id or "").startswith("assignment-import-"):
        return type(exc).__name__
    return str(exc)[:300]


async def _log_ai_call(
    *,
    session_id: str,
    provider: str,
    model: str,
    latency_ms: int,
    input_tokens: int,
    output_tokens: int,
    ok: bool,
    error: Optional[str] = None,
) -> None:
    """Best-effort insert into ``ai_call_logs``. Never raises."""
    try:
        from db import db  # lazy: avoids import cycles + works when db is absent

        feature = _feature_from_session(session_id)
        await db.ai_call_logs.insert_one(
            {
                "feature": feature,
                "provider": provider,
                "model": model,
                "latency_ms": latency_ms,
                "input_tokens": int(input_tokens or 0),
                "output_tokens": int(output_tokens or 0),
                "total_tokens": int((input_tokens or 0) + (output_tokens or 0)),
                "cost_usd": _cost_usd(model, input_tokens or 0, output_tokens or 0),
                "ok": bool(ok),
                "error": (error or None),
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
        )
    except Exception as e:  # pragma: no cover - logging must never break a call
        logger.debug(f"ai_call_logs write skipped: {e}")


class LlmChat:
    def __init__(self, api_key: str, session_id: str = "", system_message: str = ""):
        self.api_key = api_key
        self.session_id = session_id
        self.system_message = system_message
        self.provider = "openai"
        self.model = "gpt-4o"

    def with_model(self, provider: str, model: str) -> "LlmChat":
        self.provider = (provider or "").lower()
        # Central compatibility boundary: migrate callers and old environment
        # overrides together, including dated Sonnet 4.5 snapshot identifiers.
        self.model = (
            "claude-sonnet-5-5"
            if self.provider == "anthropic" and re.fullmatch(r"claude-sonnet-4-5(?:-\d{8})?", model or "")
            else model
        )
        return self

    async def send_message(self, message: UserMessage, max_tokens: int = 4096) -> str:
        text = message.text if isinstance(message, UserMessage) else str(message)

        if self.provider == "anthropic":
            return await self._send_anthropic(text, max_tokens=max_tokens)
        # Default to an OpenAI-compatible call.
        return await self._send_openai(text, max_tokens=max_tokens)

    async def _send_openai(self, text: str, max_tokens: int = 4096) -> str:
        try:
            from openai import AsyncOpenAI
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("openai package is required for LLM calls") from exc

        client = AsyncOpenAI(api_key=self.api_key)
        messages = []
        if self.system_message:
            messages.append({"role": "system", "content": self.system_message})
        messages.append({"role": "user", "content": text})

        started = time.monotonic()
        try:
            resp = await client.chat.completions.create(
                model=self.model,
                messages=messages,
                max_tokens=max_tokens,
            )
        except Exception as e:
            await _log_ai_call(
                session_id=self.session_id,
                provider="openai",
                model=self.model,
                latency_ms=int((time.monotonic() - started) * 1000),
                input_tokens=0,
                output_tokens=0,
                ok=False,
                error=_logged_error(self.session_id, e),
            )
            raise
        latency_ms = int((time.monotonic() - started) * 1000)
        usage = getattr(resp, "usage", None)
        await _log_ai_call(
            session_id=self.session_id,
            provider="openai",
            model=self.model,
            latency_ms=latency_ms,
            input_tokens=getattr(usage, "prompt_tokens", 0) or 0,
            output_tokens=getattr(usage, "completion_tokens", 0) or 0,
            ok=True,
        )
        return resp.choices[0].message.content or ""

    async def _send_anthropic(self, text: str, max_tokens: int = 4096) -> str:
        try:
            from anthropic import AsyncAnthropic
        except ImportError as exc:
            raise RuntimeError(
                "The Anthropic provider requires the 'anthropic' package and a "
                "valid Anthropic API key in EMERGENT_LLM_KEY. The Emergent LLM "
                "gateway is not available in this environment."
            ) from exc

        import os

        # Prefer Replit AI Integrations (a managed, Anthropic-compatible endpoint)
        # when provisioned: no real provider key needed, billed to Replit credits.
        # Falls back to the EMERGENT_LLM_KEY path (real Anthropic API) otherwise —
        # e.g. in production where that key is set.
        base_url = os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")
        model = self.model
        if base_url:
            client = AsyncAnthropic(
                api_key=os.environ.get("AI_INTEGRATIONS_ANTHROPIC_API_KEY") or "managed",
                base_url=base_url,
            )
            # The managed gateway exposes undated model ids (e.g. claude-sonnet-5-5);
            # drop a trailing -YYYYMMDD snapshot suffix if the caller supplied one.
            model = re.sub(r"-\d{8}$", "", model)
        else:
            client = AsyncAnthropic(api_key=self.api_key)

        started = time.monotonic()
        try:
            resp = await client.messages.create(
                model=model,
                max_tokens=max_tokens,
                system=self.system_message or None,
                messages=[{"role": "user", "content": text}],
            )
        except Exception as e:
            await _log_ai_call(
                session_id=self.session_id,
                provider="anthropic",
                model=model,
                latency_ms=int((time.monotonic() - started) * 1000),
                input_tokens=0,
                output_tokens=0,
                ok=False,
                error=_logged_error(self.session_id, e),
            )
            raise
        latency_ms = int((time.monotonic() - started) * 1000)
        usage = getattr(resp, "usage", None)
        await _log_ai_call(
            session_id=self.session_id,
            provider="anthropic",
            model=model,
            latency_ms=latency_ms,
            input_tokens=getattr(usage, "input_tokens", 0) or 0,
            output_tokens=getattr(usage, "output_tokens", 0) or 0,
            ok=True,
        )
        parts = [block.text for block in resp.content if getattr(block, "type", "") == "text"]
        return "".join(parts)

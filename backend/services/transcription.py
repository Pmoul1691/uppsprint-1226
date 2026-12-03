"""
Audio transcription, turns a single recorded meeting audio chunk (webm/opus)
into text via OpenAI speech-to-text.

Uses the Replit-managed OpenAI AI Integration (no user OpenAI key required; billed
to Replit credits). It exposes an OpenAI-compatible endpoint via
AI_INTEGRATIONS_OPENAI_BASE_URL + AI_INTEGRATIONS_OPENAI_API_KEY, which are set
automatically when the `python_openai_ai_integrations` blueprint is installed.
A real OPENAI_API_KEY is honored as a fallback (e.g. production without the managed
integration).

PRIVACY: this module receives raw audio bytes for ONE in-memory model call and
returns text. It never writes audio to disk, never persists anything, and never
logs audio bytes or transcript text, only exception TYPES.
"""

from __future__ import annotations

import os
import asyncio
import logging
from typing import Optional

logger = logging.getLogger(__name__)

# gpt-4o-mini-transcribe: speech-to-text (audio input, text output). The OpenAI
# AI Integrations transcription API only supports response_format="json".
TRANSCRIBE_MODEL = os.environ.get("RECORDING_TRANSCRIBE_MODEL", "gpt-4o-mini-transcribe")

# OpenAI hard-rejects audio files larger than 25MB. We keep our own ceiling below
# that so a too-large chunk fails fast at the route layer, never at the provider.
MAX_AUDIO_BYTES = 24 * 1024 * 1024

# Bound a single chunk's transcription so a hung provider call can't outlive the
# recording's stopped-grace window (routes.recordings.STOPPED_GRACE_MINUTES). On
# timeout the chunk is reported as failed, which surfaces as a "partial" recap
# rather than wedging finalize. Must stay well under that grace period.
CHUNK_TIMEOUT_SECONDS = int(os.environ.get("RECORDING_CHUNK_TIMEOUT_SECONDS", "120") or "120")


class TranscriptionError(Exception):
    """Raised when transcription is unconfigured or the provider call fails."""


def is_configured() -> bool:
    """True when either the managed OpenAI integration or a real key is present."""
    return bool(
        os.environ.get("AI_INTEGRATIONS_OPENAI_BASE_URL")
        or os.environ.get("OPENAI_API_KEY")
    )


def _client():
    """Build an OpenAI client. Prefers the Replit-managed integration; falls back
    to a real OPENAI_API_KEY. Never cache, kept per-call so rotated creds apply."""
    try:
        from openai import OpenAI
    except Exception as exc:  # pragma: no cover - openai is a hard dep elsewhere
        raise TranscriptionError("openai package is not available") from exc

    base_url = os.environ.get("AI_INTEGRATIONS_OPENAI_BASE_URL")
    if base_url:
        # Replit AI Integrations: OpenAI-compatible, no real key required. The
        # api key value is a dummy placeholder to satisfy the SDK.
        return OpenAI(
            api_key=os.environ.get("AI_INTEGRATIONS_OPENAI_API_KEY") or "managed",
            base_url=base_url,
        )
    api_key = os.environ.get("OPENAI_API_KEY")
    if api_key:
        return OpenAI(api_key=api_key)
    raise TranscriptionError("Transcription is not configured on this server.")


def _transcribe_sync(audio_bytes: bytes, filename: str) -> str:
    client = _client()
    # The SDK accepts a (filename, bytes, content_type) tuple as a file input,
    # no temp file on disk.
    file_tuple = (filename, audio_bytes, "audio/webm")
    resp = client.audio.transcriptions.create(
        model=TRANSCRIBE_MODEL,
        file=file_tuple,
        response_format="json",
    )
    text = getattr(resp, "text", None)
    if text is None and isinstance(resp, dict):
        text = resp.get("text")
    return (text or "").strip()


async def transcribe_chunk(audio_bytes: bytes, *, filename: str = "chunk.webm") -> str:
    """Transcribe one audio chunk and return its text. Raises TranscriptionError
    on failure. Runs the synchronous OpenAI SDK call off the event loop."""
    if not is_configured():
        raise TranscriptionError("Transcription is not configured on this server.")
    if not audio_bytes:
        return ""
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise TranscriptionError("Audio chunk is too large to transcribe.")
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(_transcribe_sync, audio_bytes, filename),
            timeout=CHUNK_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        logger.warning("Audio transcription timed out after %ss", CHUNK_TIMEOUT_SECONDS)
        raise TranscriptionError("Transcription timed out for an audio chunk.")
    except TranscriptionError:
        raise
    except Exception as e:
        # Never log audio bytes or any provider message (it can echo content).
        logger.warning("Audio transcription call failed: %s", type(e).__name__)
        raise TranscriptionError("Transcription failed for an audio chunk.")

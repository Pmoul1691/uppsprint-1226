"""Resource-limited worker for private PDF transcript extraction."""
from __future__ import annotations

import resource
import sys

from services.transcript_extraction import (
    MAX_EXTRACTED_BYTES,
    MAX_UPLOAD_BYTES,
    TranscriptExtractionError,
    _extract_pdf_in_process,
)

MAX_ADDRESS_SPACE_BYTES = 256 * 1024 * 1024
MAX_CPU_SECONDS = 8


def main() -> int:
    resource.setrlimit(resource.RLIMIT_AS, (MAX_ADDRESS_SPACE_BYTES, MAX_ADDRESS_SPACE_BYTES))
    resource.setrlimit(resource.RLIMIT_CPU, (MAX_CPU_SECONDS, MAX_CPU_SECONDS))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_EXTRACTED_BYTES, MAX_EXTRACTED_BYTES))
    raw = sys.stdin.buffer.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        sys.stderr.write("Transcript file is too large")
        return 2
    try:
        text = _extract_pdf_in_process(raw)
    except TranscriptExtractionError as exc:
        sys.stderr.write(str(exc))
        return 2
    sys.stdout.buffer.write(text.encode("utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
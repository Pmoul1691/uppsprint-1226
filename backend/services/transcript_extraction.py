"""Bounded, local-only extraction for private coaching transcripts."""
from __future__ import annotations

import io
import re
import subprocess
import sys
import zipfile
from pathlib import Path

MAX_UPLOAD_BYTES = 180_000
MAX_EXTRACTED_BYTES = 180_000
MAX_DOCX_UNCOMPRESSED_BYTES = 5_000_000
MAX_DOCX_ENTRIES = 1_000
MAX_PDF_PAGES = 500
MAX_PDF_STREAM_BYTES = 2_000_000
MAX_PDF_TOTAL_STREAM_BYTES = 5_000_000
MAX_PDF_PROCESS_SECONDS = 12
SUPPORTED_SUFFIXES = {".txt", ".md", ".docx", ".pdf", ".vtt", ".srt"}
_VTT_TIME = re.compile(
    r"^(?:\d{2}:)?\d{2}:\d{2}\.\d{3}\s+-->\s+(?:\d{2}:)?\d{2}:\d{2}\.\d{3}(?:\s+.*)?$"
)
_SRT_TIME = re.compile(
    r"^\d{2}:\d{2}:\d{2},\d{3}\s+-->\s+\d{2}:\d{2}:\d{2},\d{3}(?:\s+.*)?$"
)


class TranscriptExtractionError(ValueError):
    """A safe, user-facing transcript extraction failure."""


def _decode_utf8(raw: bytes, label: str) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise TranscriptExtractionError(f"{label} must be UTF-8 encoded") from exc


def _validate_text(text: str) -> str:
    cleaned = text.replace("\x00", "").strip()
    if not cleaned:
        raise TranscriptExtractionError(
            "No transcript text was found. If this is a scanned PDF, export it with OCR or upload a text transcript."
        )
    if len(cleaned.encode("utf-8")) > MAX_EXTRACTED_BYTES:
        raise TranscriptExtractionError("Extracted transcript text is too large")
    return cleaned


def _extract_captions(raw: bytes, suffix: str) -> str:
    text = _decode_utf8(raw, suffix[1:].upper())
    if suffix == ".vtt":
        if not text.lstrip("\ufeff").startswith("WEBVTT"):
            raise TranscriptExtractionError("This VTT file is malformed. Export it again as WebVTT.")
        body = text.lstrip("\ufeff").split("\n", 1)[1] if "\n" in text else ""
        timing_pattern = _VTT_TIME
    else:
        body = text
        timing_pattern = _SRT_TIME

    blocks = re.split(r"\n\s*\n", body.replace("\r\n", "\n").replace("\r", "\n"))
    content = []
    valid_cues = 0
    for block in blocks:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if not lines:
            continue
        if suffix == ".vtt" and lines[0].startswith(("NOTE", "STYLE", "REGION")):
            continue
        timing_index = 0 if timing_pattern.fullmatch(lines[0]) else 1
        if timing_index >= len(lines) or not timing_pattern.fullmatch(lines[timing_index]):
            continue
        cue_text = lines[timing_index + 1:]
        if not cue_text:
            continue
        valid_cues += 1
        content.extend(re.sub(r"<[^>]+>", "", line) for line in cue_text)
    if not valid_cues:
        label = "WebVTT" if suffix == ".vtt" else "SubRip (SRT)"
        raise TranscriptExtractionError(
            f"This {suffix[1:].upper()} file is malformed. Export it again as {label}."
        )
    return "\n".join(content)


def _extract_docx(raw: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            entries = archive.infolist()
            total_size = sum(entry.file_size for entry in entries)
            if len(entries) > MAX_DOCX_ENTRIES or total_size > MAX_DOCX_UNCOMPRESSED_BYTES:
                raise TranscriptExtractionError(
                    "This DOCX expands beyond the safe processing limit. Remove images or export it as TXT."
                )
            for entry in entries:
                if entry.compress_size == 0 and entry.file_size:
                    raise TranscriptExtractionError("This DOCX could not be safely decompressed")
                if entry.compress_size and entry.file_size / entry.compress_size > 100:
                    raise TranscriptExtractionError("This DOCX could not be safely decompressed")
    except TranscriptExtractionError:
        raise
    except (zipfile.BadZipFile, OSError) as exc:
        raise TranscriptExtractionError("This DOCX is malformed. Export it again or upload TXT.") from exc

    try:
        from docx import Document

        document = Document(io.BytesIO(raw))
        parts = [paragraph.text for paragraph in document.paragraphs if paragraph.text.strip()]
        for table in document.tables:
            for row in table.rows:
                parts.extend(cell.text for cell in row.cells if cell.text.strip())
        return "\n".join(parts)
    except Exception as exc:
        raise TranscriptExtractionError("This DOCX is malformed. Export it again or upload TXT.") from exc


def _extract_pdf_in_process(raw: bytes) -> str:
    try:
        from pypdf import PdfReader
        from pypdf._configuration import apply_configuration

        with apply_configuration(
            maximum_declared_stream_length=MAX_PDF_STREAM_BYTES,
            array_based_stream_maximum_output_length=MAX_PDF_STREAM_BYTES,
            jbig2_maximum_output_length=MAX_PDF_STREAM_BYTES,
            lzw_maximum_output_length=MAX_PDF_STREAM_BYTES,
            run_length_maximum_output_length=MAX_PDF_STREAM_BYTES,
            zlib_maximum_output_length=MAX_PDF_STREAM_BYTES,
            zlib_maximum_recovery_input_length=MAX_UPLOAD_BYTES,
            image_maximum_buffer_size=MAX_PDF_STREAM_BYTES,
            xmp_maximum_input_length=MAX_PDF_STREAM_BYTES,
            page_tree_maximum_entries=MAX_PDF_PAGES,
            xform_maximum_invocations_per_extraction=100,
        ):
            reader = PdfReader(io.BytesIO(raw), strict=False, root_object_recovery_limit=1_000)
            if reader.is_encrypted:
                raise TranscriptExtractionError("Password-protected PDFs are not supported. Export an unlocked copy.")
            if len(reader.pages) > MAX_PDF_PAGES:
                raise TranscriptExtractionError("This PDF has too many pages to process safely")
            parts = []
            extracted_size = 0
            decoded_stream_size = 0
            for page in reader.pages:
                contents = page.get_contents()
                if contents is not None:
                    decoded_stream_size += len(contents.get_data())
                    if decoded_stream_size > MAX_PDF_TOTAL_STREAM_BYTES:
                        raise TranscriptExtractionError(
                            "This PDF expands beyond the safe processing limit. Export it as TXT."
                        )
                text = page.extract_text() or ""
                extracted_size += len(text.encode("utf-8"))
                if extracted_size > MAX_EXTRACTED_BYTES:
                    raise TranscriptExtractionError("Extracted transcript text is too large")
                if text.strip():
                    parts.append(text)
            return "\n".join(parts)
    except TranscriptExtractionError:
        raise
    except Exception as exc:
        raise TranscriptExtractionError(
            "This PDF is malformed or cannot be read. Export a text-based PDF or upload TXT."
        ) from exc


def _extract_pdf(raw: bytes) -> str:
    """Parse PDFs out of process so library internals cannot escape resource limits."""
    try:
        result = subprocess.run(
            [sys.executable, "-m", "services.transcript_pdf_worker"],
            input=raw,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
            timeout=MAX_PDF_PROCESS_SECONDS,
        )
    except subprocess.TimeoutExpired as exc:
        raise TranscriptExtractionError(
            "This PDF took too long to process. Export it as TXT and try again."
        ) from exc
    if result.returncode:
        detail = result.stderr.decode("utf-8", errors="replace").strip()
        if result.returncode == 2 and detail:
            raise TranscriptExtractionError(detail)
        raise TranscriptExtractionError(
            "This PDF exceeds the safe processing limit. Export it as TXT and try again."
        )
    if len(result.stdout) > MAX_EXTRACTED_BYTES:
        raise TranscriptExtractionError("Extracted transcript text is too large")
    return _decode_utf8(result.stdout, "Extracted PDF text")


def extract_transcript(filename: str, raw: bytes) -> str:
    """Extract text without network calls, disk persistence, or content logging."""
    suffix = Path(filename or "").suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise TranscriptExtractionError("Upload a TXT, MD, DOCX, text-based PDF, VTT, or SRT transcript")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise TranscriptExtractionError("Transcript file is too large")
    if suffix in {".txt", ".md"}:
        text = _decode_utf8(raw, suffix[1:].upper())
    elif suffix in {".vtt", ".srt"}:
        text = _extract_captions(raw, suffix)
    elif suffix == ".docx":
        text = _extract_docx(raw)
    else:
        text = _extract_pdf(raw)
    return _validate_text(text)
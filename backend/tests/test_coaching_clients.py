"""Focused safety tests for the coaching workbench (no network/model calls)."""
import sys
import io
import zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parents[1]))
import pytest

from routes.coaching_clients import _client_owned_action, _safe_name
from services.transcript_extraction import (
    MAX_UPLOAD_BYTES,
    TranscriptExtractionError,
    extract_transcript,
)
from unittest.mock import AsyncMock, Mock
import routes.coaching_clients as coaching_clients
from emails import admin_alerts
from PIL import Image
from zipfile import ZipFile


def test_owner_allowlist_rejects_coach_and_billing_items():
    assert _client_owned_action({"owner": "client"}, "Alex")
    assert _client_owned_action({"owner": "Alex"}, "Alex")
    assert _client_owned_action({"owner": "Alex"}, "Alex Morgan")
    assert not _client_owned_action({"owner": "Peter"}, "Alex")
    assert not _client_owned_action({"owner": "billing"}, "Alex")
    assert not _client_owned_action(
        {"owner": "Alex", "action": "Pay Peter for coaching"},
        "Alex",
    )
    assert not _client_owned_action({"owner": "unclear"}, "Alex")


def test_filenames_are_safe():
    assert "/" not in _safe_name("../../secret.docx")


def test_invalid_output_is_rejected():
    from services.coaching_summary import validate_summary, CoachingSummaryError
    with pytest.raises(CoachingSummaryError):
        validate_summary({"agenda_items": [{"title": "wrong"}]}, "small transcript")

def test_fulton_logo_processing_preserves_dark_art_on_transparent_source(tmp_path):
    from coaching_summary_skill.scripts.process_logos import process_fulton_grace

    uploads = tmp_path / "uploads"
    outputs = tmp_path / "outputs"
    uploads.mkdir()
    source = Image.new("RGBA", (40, 20), (255, 255, 255, 0))
    source.putpixel((10, 10), (43, 42, 41, 255))
    source.putpixel((20, 10), (243, 111, 58, 255))
    source.save(uploads / "FultonGrace_Logomark_Black.png")

    process_fulton_grace(uploads, outputs)

    with Image.open(outputs / "fg_logo.png") as processed:
        assert processed.getpixel((10, 10)) == (43, 42, 41, 255)
        assert processed.getpixel((0, 0))[3] == 0
    for name in ("fg_logo_small.png", "fg_logo_large.png"):
        with Image.open(outputs / name) as processed:
            processed.verify()

class _Requests:
    def __init__(self):
        self.row = None

    async def find_one(self, query, projection=None, sort=None):
        if self.row and self.row["user_id"] == query.get("user_id") and self.row["status"] == query.get("status"):
            return dict(self.row)
        return None

    async def insert_one(self, row):
        self.row = dict(row)

def test_extracts_utf8_text_and_caption_formats():
    assert extract_transcript("notes.md", b"\xef\xbb\xbfClient made progress") == "Client made progress"
    assert extract_transcript(
        "meeting.vtt",
        b"WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n<v Alex>First commitment</v>\n",
    ) == "First commitment"
    assert extract_transcript(
        "meeting.srt",
        b"1\n00:00:00,000 --> 00:00:02,000\nAlex: Second commitment\n",
    ) == "Alex: Second commitment"
    assert extract_transcript(
        "meeting.vtt",
        b"WEBVTT\n\nNOTE private export metadata\nmust not become transcript\n\n"
        b"cue-1\n00:00:00.000 --> 00:00:02.000\nActual words\n",
    ) == "Actual words"

def test_rejects_oversized_upload_and_docx_expansion():
    with pytest.raises(TranscriptExtractionError, match="file is too large"):
        extract_transcript("meeting.txt", b"x" * (MAX_UPLOAD_BYTES + 1))
    payload = io.BytesIO()
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", b"x" * 5_000_001)
    with pytest.raises(TranscriptExtractionError, match="safe processing limit"):
        extract_transcript("meeting.docx", payload.getvalue())

def test_extracts_docx_paragraphs_and_tables():
    from docx import Document

    document = Document()
    document.add_paragraph("A useful conversation")
    table = document.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "A client-owned commitment"
    payload = io.BytesIO()
    document.save(payload)
    text = extract_transcript("meeting.docx", payload.getvalue())
    assert "A useful conversation" in text
    assert "A client-owned commitment" in text

def test_rejects_malformed_or_textless_documents_with_guidance():
    with pytest.raises(TranscriptExtractionError, match="malformed"):
        extract_transcript("meeting.docx", b"not a zip")
    with pytest.raises(TranscriptExtractionError, match="malformed"):
        extract_transcript("meeting.srt", b"Alex says hello")
    with pytest.raises(TranscriptExtractionError, match="malformed"):
        extract_transcript("meeting.vtt", b"WEBVTT\n\nthis is not a cue")
    with pytest.raises(TranscriptExtractionError, match="malformed"):
        extract_transcript("meeting.srt", b"garbage --> garbage\nnot a cue")
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    payload = io.BytesIO()
    writer.write(payload)
    with pytest.raises(TranscriptExtractionError, match="scanned PDF"):
        extract_transcript("scan.pdf", payload.getvalue())

def test_rejects_pdf_stream_decompression_bomb():
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=100, height=100)
    stream = DecodedStreamObject()
    stream.set_data(b" " * 2_000_001)
    page[NameObject("/Contents")] = writer._add_object(stream.flate_encode())
    payload = io.BytesIO()
    writer.write(payload)
    assert len(payload.getvalue()) < MAX_UPLOAD_BYTES
    with pytest.raises(TranscriptExtractionError, match="malformed|safe processing limit"):
        extract_transcript("compressed.pdf", payload.getvalue())

def test_extracts_text_based_pdf():
    from pypdf import PdfWriter
    from pypdf.generic import (
        DecodedStreamObject,
        DictionaryObject,
        NameObject,
    )

    writer = PdfWriter()
    page = writer.add_blank_page(width=300, height=100)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({
            NameObject("/F1"): writer._add_object(font),
        }),
    })
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 10 50 Td (Client made progress) Tj ET")
    page[NameObject("/Contents")] = writer._add_object(stream)
    payload = io.BytesIO()
    writer.write(payload)
    assert "Client made progress" in extract_transcript("meeting.pdf", payload.getvalue())

def test_brand_assets_fail_explicitly_when_missing_or_invalid(tmp_path):
    from coaching_summary_skill.scripts.generate_doc import validate_brand_assets

    with pytest.raises(FileNotFoundError, match="logo is missing"):
        validate_brand_assets("fulton_grace", tmp_path)

    (tmp_path / "fg_logo_small.png").write_bytes(b"not a png")
    (tmp_path / "fg_logo_large.png").write_bytes(b"not a png")
    with pytest.raises(ValueError, match="logo is invalid"):
        validate_brand_assets("fulton_grace", tmp_path)

def test_brand_assets_reject_fully_transparent_pngs(tmp_path):
    from coaching_summary_skill.scripts.generate_doc import validate_brand_assets

    hidden_rgb = Image.new("RGBA", (20, 10), (255, 80, 40, 0))
    hidden_rgb.save(tmp_path / "fg_logo_small.png")
    hidden_rgb.save(tmp_path / "fg_logo_large.png")

    with pytest.raises(ValueError, match="logo is invalid"):
        validate_brand_assets("fulton_grace", tmp_path)

class _Db:
    def __init__(self):
        self.coaching_client_requests = _Requests()

@pytest.mark.asyncio
async def test_new_pending_request_schedules_one_alert_and_retry_does_not(monkeypatch):
    db = _Db()
    coaching_clients.init_coaching_router(
        db,
        AsyncMock(return_value={"user_id": "user_1", "name": "Alex", "email": "alex@example.com"}),
        AsyncMock(),
    )
    schedule = Mock()
    monkeypatch.setattr("emails.schedule_admin_coaching_client_request", schedule)

    first = await coaching_clients.request_coaching(Mock())
    second = await coaching_clients.request_coaching(Mock())

    assert first["status"] == second["status"] == "pending"
    schedule.assert_called_once_with(
        {"name": "Alex", "email": "alex@example.com"},
        first["request"]["request_id"],
    )

@pytest.mark.asyncio
async def test_alert_scheduling_failure_does_not_block_request(monkeypatch):
    db = _Db()
    coaching_clients.init_coaching_router(
        db,
        AsyncMock(return_value={"user_id": "user_2", "name": "Sam", "email": "sam@example.com"}),
        AsyncMock(),
    )
    monkeypatch.setattr(
        "emails.schedule_admin_coaching_client_request",
        Mock(side_effect=RuntimeError("delivery unavailable")),
    )

    result = await coaching_clients.request_coaching(Mock())

    assert result["status"] == "pending"
    assert db.coaching_client_requests.row is not None

@pytest.mark.asyncio
async def test_coaching_alert_contains_only_minimum_identity(monkeypatch):
    service = Mock()
    service.send_email_async = AsyncMock(return_value={"status": "sent"})
    monkeypatch.setattr(admin_alerts, "_alerts_enabled", lambda: True)
    monkeypatch.setattr(admin_alerts, "_admin_emails", lambda: ["admin@example.com"])
    monkeypatch.setattr(admin_alerts, "get_email_service", lambda: service)

    await admin_alerts.notify_admin_coaching_client_request(
        {
            "name": "<Alex>",
            "email": "alex@example.com",
            "user_id": "private-id",
            "transcript": "private transcript",
        },
        "ccr_123",
    )

    kwargs = service.send_email_async.call_args.kwargs
    assert "&lt;Alex&gt;" in kwargs["html_content"]
    assert "alex@example.com" in kwargs["html_content"]
    assert "private-id" not in kwargs["html_content"]
    assert "private transcript" not in kwargs["html_content"]
    assert kwargs["idempotency_key"] == "coaching-client-request:ccr_123"

def test_synthetic_fulton_document_has_branding_logos_and_valid_package(tmp_path):
    from coaching_summary_skill.scripts.generate_doc import (
        build_document,
        validate_no_em_dash,
    )
    from docx import Document

    data = {
        "client_name": "Sample Client",
        "session_date": "September 11, 2026",
        "next_session_date": "September 18, 2026",
        "session_number": "Session 1",
        "session_overview": "The client made progress and chose a clear next step.",
        "key_wins": ["Completed the agreed outreach."],
        "pull_quote": {"text": "The next step feels clear.", "attribution": "Sample Client"},
        "pipeline": {
            "is_real_estate": True,
            "active_listings": ["One active listing."],
            "buyer_pipeline": ["One qualified buyer."],
            "recent_appointment": ["Follow-up scheduled."],
        },
        "strategies": [{"title": "Keep the cadence", "description": "Continue weekly follow-up."}],
        "action_items": [{"n": 1, "action": "Call the client.", "owner": "Client", "due": "Friday"}],
        "open_items": ["Review progress next session."],
        "key_insights": ["Consistency is creating momentum."],
        "closing_quote": "Keep moving with clarity.",
        "agenda_items": [
            {"number": 1, "title": "Accountability Review", "time": "10 min", "bullets": ["Review the commitment."]},
            {"number": 2, "title": "Commitments for the Week", "time": "5 min", "bullets": ["Choose the next commitment."]},
        ],
        "agenda_closing_quote": "Progress comes from consistent action.",
    }
    assets = Path(__file__).parents[1] / "coaching_summary_skill" / "assets"
    output = tmp_path / "synthetic-fulton-grace.docx"

    build_document(data, "fulton_grace", str(assets), str(output))
    validate_no_em_dash(str(output))
    document = Document(output)
    text = "\n".join(paragraph.text for paragraph in document.paragraphs)
    assert "Fulton Grace Realty" in text
    assert "Ultradian Partners" not in text
    assert len(document.inline_shapes) == 3
    with ZipFile(output) as package:
        assert package.testzip() is None
        media = [name for name in package.namelist() if name.startswith("word/media/")]
        assert len(media) == 2

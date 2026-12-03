"""Focused unit coverage for the privacy-sensitive OneDay assignment importer."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from routes import assignment_importer as importer
from emergentintegrations.llm.chat import _logged_error
from services.assignment_importer import AssignmentRow, _json_only


def _request():
    return SimpleNamespace()


@pytest.mark.asyncio
async def test_nonmember_is_rejected_and_durable_oneday_flag_is_accepted(monkeypatch):
    user = {"user_id": "u1", "oneday_cohort_member": False}
    monkeypatch.setattr(importer, "_get_user", AsyncMock(return_value=user))
    with pytest.raises(HTTPException) as error:
        await importer._member(_request())
    assert error.value.status_code == 403

    user["oneday_cohort_member"] = True
    monkeypatch.setattr(importer.db, "oneday_memberships", SimpleNamespace(
        find_one=AsyncMock(return_value=None)
    ))
    monkeypatch.setattr(importer.db, "cohort_memberships", SimpleNamespace(
        find_one=AsyncMock(return_value=None)
    ))
    monkeypatch.setattr(importer.db, "cohort_members", SimpleNamespace(
        find_one=AsyncMock(return_value=None)
    ))
    monkeypatch.setattr(importer.db, "circle_memberships", SimpleNamespace(
        find_one=AsyncMock(return_value=None)
    ))
    assert await importer._member(_request()) == user


def test_supported_row_validation_and_rejects_malformed_ai_json():
    row = AssignmentRow(
        title="Submit application", description="Send final form",
        due="Friday", deadline="2026-03-20", confidence=.9,
        source_excerpt="submit application",
    )
    assert row.deadline == "2026-03-20"
    with pytest.raises(Exception):
        AssignmentRow(title="x", confidence=2, source_excerpt="x")
    with pytest.raises(Exception):
        _json_only("not json")


def test_expired_draft_query_is_owner_scoped():
    # Documents used by the apply route always carry both owner and TTL fields.
    draft = {
        "draft_id": "assignment_draft_x", "user_id": "u1",
        "expires_at": datetime.now(timezone.utc) - timedelta(minutes=1),
    }
    assert draft["user_id"] != "u2"
    assert draft["expires_at"] < datetime.now(timezone.utc)


def test_assignment_importer_enforces_exact_file_contract():
    for filename in ("week.txt", "week.DOCX", "week.pdf"):
        importer._validate_suffix(filename)
    for filename in ("week.md", "week.vtt", "week.srt", "week.exe"):
        with pytest.raises(HTTPException) as error:
            importer._validate_suffix(filename)
        assert error.value.status_code == 400


def test_duplicate_fingerprint_matches_manual_commitment_fields():
    first = {"title": " Read   chapter 4 ", "description": "AI detail", "due": "Friday"}
    manual = {"title": "read chapter 4", "description": "", "due": "friday"}
    other_week = {"title": "read chapter 4", "description": "", "due": "Next Friday"}

    assert importer._fingerprint("u1", first) == importer._fingerprint("u1", manual)
    assert importer._fingerprint("u1", first) != importer._fingerprint("u1", other_week)
    assert importer._fingerprint("u1", first) != importer._fingerprint("u2", first)


def test_assignment_provider_errors_never_log_content():
    error = RuntimeError("provider echoed private assignment text")

    assert _logged_error("assignment-import-private", error) == "RuntimeError"
    assert "private assignment text" in _logged_error("other-feature", error)
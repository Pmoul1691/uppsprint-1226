"""Measurement must not change delivery arguments, outcomes, or XML."""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from test_retention_report import database, person
from services import automated_message_measurement as measurement


@pytest.mark.parametrize("telemetry_raises", [False, True])
@pytest.mark.parametrize("automated", [False, True])
def test_successful_email_payload_and_result_are_unchanged(monkeypatch, telemetry_raises, automated):
    from emails import service
    sdk = SimpleNamespace(Emails=SimpleNamespace(send=Mock(return_value={"id": "resend-local-test"})))
    monkeypatch.setattr(service, "_get_resend", lambda: sdk)
    for name in ("brand_email_subject", "ensure_email_html_brand", "ensure_email_text_brand"):
        monkeypatch.setattr(service, name, lambda value: value)
    captured = Mock(side_effect=RuntimeError("measurement unavailable") if telemetry_raises else None)
    monkeypatch.setattr(measurement, "record_email_send", captured)
    sender = service.BrevoEmailService()
    sender.api_key = "local-test-not-a-real-key"
    sender.sender_email = "sender@example.test"
    sender.sender_name = "Sender"
    result = sender.send_email(
        [service.EmailRecipient("member@example.test", measurement_automated=automated)], "Reminder", "<p>Same content</p>",
        text_content="Same content", tags=["daily-briefing"], idempotency_key="same-key",
        measurement_type="daily-briefing",
    )
    sdk.Emails.send.assert_called_once_with({
        "from": "Sender <sender@example.test>", "to": ["member@example.test"],
        "subject": "Reminder", "html": "<p>Same content</p>", "text": "Same content",
        "tags": [{"name": "daily-briefing", "value": "true"}],
    }, {"idempotency_key": "same-key"})
    assert result == {"messageId": "resend-local-test", "status": "sent"}
    captured.assert_called_once_with(
        ["member@example.test"] if automated else [], ["daily-briefing"], "resend-local-test",
        message_type="daily-briefing",
    )


@pytest.mark.parametrize("disabled", [False, True])
def test_failed_and_disabled_email_never_count_as_a_send(monkeypatch, disabled):
    from emails import service
    sdk = SimpleNamespace(Emails=SimpleNamespace(send=Mock(side_effect=RuntimeError("provider unavailable"))))
    monkeypatch.setattr(service, "_get_resend", lambda: sdk)
    captured = Mock()
    monkeypatch.setattr(measurement, "record_email_send", captured)
    sender = service.BrevoEmailService()
    sender.api_key = "" if disabled else "local-test-not-a-real-key"
    result = sender.send_email([service.EmailRecipient("member@example.test")], "Reminder", "<p>Same</p>")
    assert result["status"] == ("disabled" if disabled else "error")
    captured.assert_not_called()
    assert sdk.Emails.send.call_count == (0 if disabled else 1)


@pytest.mark.parametrize("tags,kind", [
    (["room-nudge"], None), (["cowork-reminder"], None), ([], "circle-recap"),
    (["admin-broadcast"], None), (["admin-broadcast-test"], None),
    (["profile-completion-campaign-test"], None),
    (["meeting_report"], None), (["meeting_report_digest"], None),
])
def test_existing_complete_logs_and_manual_campaigns_are_not_copied(monkeypatch, tags, kind):
    submit = Mock()
    monkeypatch.setattr(measurement, "_workers", SimpleNamespace(submit=submit))
    measurement.record_email_send(["member@example.test"], tags, "provider-id", message_type=kind)
    submit.assert_not_called()


def test_queue_failure_never_escapes_or_leaks_a_slot(monkeypatch):
    monkeypatch.setattr(measurement, "_workers", SimpleNamespace(submit=Mock(side_effect=RuntimeError("queue stopped"))))
    from threading import BoundedSemaphore
    slots = BoundedSemaphore(1)
    monkeypatch.setattr(measurement, "_slots", slots)
    measurement.record_email_send(["member@example.test"], ["weekly-results-email"], "provider-id")
    assert slots.acquire(blocking=False)
    slots.release()


@pytest.mark.asyncio
async def test_per_person_log_is_idempotent_and_contains_no_message_content(database):
    await person(database, "member", email="member@example.test")
    at = datetime(2026, 11, 20, 9, tzinfo=timezone.utc)
    for _ in range(2):
        measurement.persist_email_measurement(
            database.delegate, ["MEMBER@example.test", "guest@example.test", "member@example.test"],
            "weekly-results-email", "same-provider-id", at,
        )
    rows = await database.automated_message_sends.find({}).to_list(None)
    assert len(rows) == 2
    row = next(r for r in rows if r["recipient_email"] == "member@example.test")
    assert row["user_id"] == "member"
    assert row["channel"] == "email"
    assert row["message_type"] == "weekly-results-email"
    assert row["status"] == "accepted"
    assert row["sent_at"].replace(tzinfo=timezone.utc) == at
    assert next(r for r in rows if r["recipient_email"] == "guest@example.test")["user_id"] is None
    assert not {"subject", "body", "html", "text", "phone"}.intersection(row)
    assert await database.users.count_documents({}) == 1


def test_twiml_xml_is_identical_when_measurement_fails(monkeypatch):
    from routes.sms import _twiml
    baseline = _twiml("Same reply <&>")
    captured = Mock(side_effect=RuntimeError("measurement unavailable"))
    monkeypatch.setattr(measurement, "record_sms_handoff", captured)
    result = _twiml("Same reply <&>", recipient_phone="+15550000000", inbound_sid="incoming-test", message_type="sms-coach-reply")
    assert result.body == baseline.body
    assert result.status_code == baseline.status_code == 200
    assert result.media_type == baseline.media_type
    captured.assert_called_once_with("+15550000000", "incoming-test", "sms-coach-reply")

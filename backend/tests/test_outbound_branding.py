"""Central brand guards for every email and SMS delivery path."""

from unittest.mock import MagicMock, patch

from emails import service as email_service
from emails.broadcast import render_broadcast
from routes.sms import _OPTIN_CONSENT_TEXT, _twiml
from sms.service import brand_sms_body, send_sms


def test_email_brand_helpers_are_canonical_and_idempotent():
    assert email_service.brand_email_subject("Your weekly results") == (
        "UpSprint.io | Your weekly results"
    )
    assert email_service.brand_email_subject("UPSPrint.io daily digest") == (
        "UpSprint.io daily digest"
    )
    assert email_service.brand_email_subject("Your Ultradia report") == (
        "Your UpSprint.io report"
    )

    plain_html = "<html><body><p>Your report is ready.</p></body></html>"
    branded_html = email_service.ensure_email_html_brand(plain_html)
    assert "UpSprint.io" in branded_html
    assert branded_html.count(email_service.BRAND_LOGO_URL) == 1
    assert '<img src="https://upsprint.io/upsprint-logo-red-dots.png"' in branded_html
    assert email_service.ensure_email_html_brand(branded_html) == branded_html

    branded_text = email_service.ensure_email_text_brand("Your report is ready.")
    assert branded_text.endswith("— UpSprint.io\nhttps://upsprint.io")
    assert email_service.ensure_email_text_brand(branded_text) == branded_text


def test_transactional_email_enforces_brand_before_provider_send():
    resend = MagicMock()
    resend.Emails.send.return_value = {"id": "email_123"}
    service = email_service.BrevoEmailService()
    service.api_key = "configured-for-test"

    with patch.object(email_service, "_get_resend", return_value=resend):
        result = service.send_email(
            to=[email_service.EmailRecipient("member@example.com")],
            subject="Your report",
            html_content="<p>Your report is ready.</p>",
            text_content="Your report is ready.",
        )

    params = resend.Emails.send.call_args.args[0]
    assert result["status"] == "sent"
    assert params["from"].startswith("UpSprint.io <")
    assert params["subject"] == "UpSprint.io | Your report"
    assert "UpSprint.io" in params["html"]
    assert email_service.BRAND_LOGO_URL in params["html"]
    assert "— UpSprint.io" in params["text"]


def test_raw_marketing_broadcast_cannot_bypass_brand():
    rendered = render_broadcast("html", "<p>News for you.</p>", is_marketing=True)
    assert "UpSprint.io" in rendered["html"]


def test_sms_brand_helper_is_idempotent():
    assert brand_sms_body("Your sprint starts now.") == (
        "UpSprint.io: Your sprint starts now."
    )
    already_branded = "UpSprint.io: Your sprint starts now."
    assert brand_sms_body(already_branded) == already_branded
    assert brand_sms_body("Your Ultradia sprint starts now.") == (
        "Your UpSprint.io sprint starts now."
    )


def test_sms_sender_enforces_brand_before_twilio_send():
    client = MagicMock()
    client.messages.create.return_value = MagicMock(sid="SM123", status="queued")
    with patch("sms.service._get_client", return_value=(client, "+15550001111")):
        result = send_sms("+15550002222", "Your sprint starts now.")

    assert result["status"] == "queued"
    assert client.messages.create.call_args.kwargs["body"] == (
        "UpSprint.io: Your sprint starts now."
    )
    assert "media_url" not in client.messages.create.call_args.kwargs


def test_sms_sender_adds_logo_when_mms_is_requested():
    client = MagicMock()
    client.messages.create.return_value = MagicMock(sid="MM123", status="queued")
    with patch("sms.service._get_client", return_value=(client, "+15550001111")):
        result = send_sms(
            "+15550002222",
            "Your sprint starts now.",
            media_url=email_service.BRAND_LOGO_URL,
        )

    assert result["status"] == "queued"
    assert client.messages.create.call_args.kwargs["media_url"] == [
        "https://upsprint.io/upsprint-logo-red-dots.png"
    ]


def test_sms_webhook_replies_and_consent_use_only_current_brand():
    response = _twiml("Done. Your commitment is complete.")
    assert b"<Message>UpSprint.io: Done." in response.body
    assert "UpSprint.io" in _OPTIN_CONSENT_TEXT
    assert "Ultradian Partners" not in _OPTIN_CONSENT_TEXT
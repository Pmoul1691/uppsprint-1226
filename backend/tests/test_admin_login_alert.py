"""Pure unit tests for best-effort owner SMS login alerts."""
import asyncio
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from services.admin_login_alerts import (  # noqa: E402
    build_login_alert,
    login_experience_from_request,
    notify_admin_login,
    schedule_admin_login_alert,
)


def test_skips_outside_production():
    sender = AsyncMock()
    with patch("services.admin_login_alerts._is_production", return_value=False), \
         patch.dict(os.environ, {}, clear=True), \
         patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "google_oauth"))
    sender.assert_not_awaited()


def test_skips_without_configured_recipient():
    sender = AsyncMock()
    with patch("services.admin_login_alerts._is_production", return_value=True), \
         patch.dict(os.environ, {}, clear=True), \
         patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "google_oauth"))
    sender.assert_not_awaited()


def test_sends_safe_expected_fields():
    sender = AsyncMock(return_value={"sid": "SM1", "status": "queued"})
    moment = datetime(2026, 8, 29, 15, 30, tzinfo=timezone.utc)
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_SMS_ALERTS": "true",
            "ADMIN_LOGIN_ALERT_PHONE": "+15551234567",
            "ADMIN_LOGIN_ALERT_TIMEZONE": "America/Chicago",
        },
        clear=True,
    ), patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(
            notify_admin_login(
                " Member@Example.COM ",
                "google_oauth",
                moment,
                name="Jordan Member",
                phone="+15559990000",
            )
        )
    sender.assert_awaited_once()
    to, body = sender.await_args.args
    assert to == "+15551234567"
    assert "Jordan Member" in body
    assert "member@example.com / +15559990000" in body
    assert "via Google" in body
    assert "Aug 29, 2026 at 10:30 AM CDT" in body
    assert "token" not in body.lower()


def test_invalid_recipient_is_not_sent():
    sender = AsyncMock()
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_SMS_ALERTS": "true",
            "ADMIN_LOGIN_ALERT_PHONE": "not-a-phone",
        },
        clear=True,
    ), patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "magic_link"))
    sender.assert_not_awaited()


def test_normalizes_common_us_recipient_format():
    sender = AsyncMock(return_value={"sid": "SM1", "status": "queued"})
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_SMS_ALERTS": "true",
            "ADMIN_LOGIN_ALERT_PHONE": "(555) 123-4567",
        },
        clear=True,
    ), patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "magic_link"))
    sender.assert_awaited_once()
    assert sender.await_args.args[0] == "+15551234567"


def test_normalizes_spaced_international_recipient_format():
    sender = AsyncMock(return_value={"sid": "SM1", "status": "queued"})
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_SMS_ALERTS": "true",
            "ADMIN_LOGIN_ALERT_PHONE": "+44 20 7946 0958",
        },
        clear=True,
    ), patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "google_oauth"))
    sender.assert_awaited_once()
    assert sender.await_args.args[0] == "+442079460958"


def test_sender_failure_never_raises():
    sender = AsyncMock(side_effect=RuntimeError("twilio down"))
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_SMS_ALERTS": "true",
            "ADMIN_LOGIN_ALERT_PHONE": "+15551234567",
        },
        clear=True,
    ), patch("services.admin_login_alerts.send_sms_async", sender):
        asyncio.run(notify_admin_login("member@example.com", "email_password"))


def test_scheduler_runs_once():
    sender = AsyncMock(return_value={"sid": "SM1", "status": "queued"})
    email_scheduler = MagicMock()

    async def run():
        with patch.dict(
            os.environ,
            {
                "ADMIN_LOGIN_SMS_ALERTS": "true",
                "ADMIN_LOGIN_ALERT_PHONE": "+15551234567",
            },
            clear=True,
        ), patch("services.admin_login_alerts.send_sms_async", sender), \
             patch("emails.admin_alerts.schedule_admin_login_email", email_scheduler):
            schedule_admin_login_alert("member@example.com", "team_invite")
            await asyncio.sleep(0.05)

    asyncio.run(run())
    sender.assert_awaited_once()
    email_scheduler.assert_called_once_with(
        "member@example.com", "team_invite", name=""
    )
    assert "via team invite" in sender.await_args.args[1]


def test_message_allowlists_fields_only():
    body = build_login_alert(
        "member@example.com",
        "email_password",
        datetime(2026, 8, 29, 15, 30, tzinfo=timezone.utc),
    )
    assert body.startswith("UpSprint.io sign-in:")
    assert "member@example.com" in body
    assert "email/password" in body


def test_oneday_login_message_is_distinct_from_upsprint():
    body = build_login_alert(
        "member@example.com",
        "magic_link",
        experience="oneday",
    )
    assert body.startswith("OneDay sign-in:")
    assert "UpSprint.io sign-in:" not in body


def test_login_experience_uses_forwarded_public_host():
    from starlette.requests import Request

    request = Request({
        "type": "http",
        "method": "POST",
        "path": "/api/auth/login",
        "query_string": b"",
        "headers": [
            (b"host", b"internal:8000"),
            (b"x-forwarded-host", b"oneday.upsprint.io"),
        ],
    })
    assert login_experience_from_request(request) == "oneday"


def test_message_uses_email_when_member_phone_is_missing():
    body = build_login_alert(
        "member@example.com",
        "magic_link",
        name="Jordan Member",
    )
    assert "Jordan Member" in body
    assert "member@example.com" in body
    assert "/" not in body


def test_legacy_wrapper_forwards_contact_fields_and_swallows_failure():
    import server

    with patch(
        "services.admin_login_alerts.schedule_admin_login_alert"
    ) as scheduler:
        server._schedule_admin_login_alert(
            "member@example.com",
            "email_password",
            name="Jordan Member",
            phone="+15559990000",
        )
        scheduler.assert_called_once_with(
            "member@example.com",
            "email_password",
            name="Jordan Member",
            phone="+15559990000",
            experience="upsprint",
        )

        scheduler.side_effect = RuntimeError("scheduler unavailable")
        server._schedule_admin_login_alert(
            "member@example.com",
            "google_oauth",
            name="Jordan Member",
            phone="+15559990000",
        )
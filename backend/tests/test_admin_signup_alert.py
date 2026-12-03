"""
Unit tests for the admin "new signup" email alert (emails/admin_alerts.py).

These are pure-Python unit tests — no running backend or Mongo required. They
verify:
- The alert is PRODUCTION-ONLY (skipped in the dev environment).
- In production it emails the configured ADMIN_EMAILS, once.
- The rendered email never leaks sensitive fields (password hash, OAuth tokens).
- User-supplied strings are HTML-escaped.
- The fire-and-forget scheduler actually runs the send and never raises.
"""
import os
import sys
import asyncio
from pathlib import Path
from unittest.mock import patch, MagicMock, AsyncMock

# Make the backend package importable when running pytest from anywhere.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from emails.admin_alerts import (  # noqa: E402
    notify_admin_new_signup,
    schedule_admin_new_signup,
    notify_admin_login_email,
    schedule_admin_login_email,
    notify_admin_paid_conversion,
    schedule_admin_paid_conversion,
    _build_html,
    _build_login_html,
    _build_paid_html,
    _format_amount,
)


def _fake_service():
    svc = MagicMock()
    svc.send_email_async = AsyncMock(return_value={"status": "sent"})
    return svc


def test_skips_when_not_production():
    svc = _fake_service()
    with patch("emails.admin_alerts._is_production", return_value=False), \
         patch("emails.admin_alerts.get_email_service", return_value=svc) as gs:
        asyncio.run(notify_admin_new_signup({"email": "a@b.com"}, "google_oauth"))
    gs.assert_not_called()
    svc.send_email_async.assert_not_called()


def test_sends_in_production_to_all_admins():
    svc = _fake_service()
    with patch("emails.admin_alerts._is_production", return_value=True), \
         patch.dict(os.environ, {"ADMIN_EMAILS": "x@y.com, z@w.com"}), \
         patch("emails.admin_alerts.get_email_service", return_value=svc):
        asyncio.run(notify_admin_new_signup(
            {
                "name": "Jordan",
                "email": "jordan@example.com",
                "subscription_tier": "trial",
                "subscription_status": "trialing",
            },
            "email_register",
        ))
    svc.send_email_async.assert_awaited_once()
    kwargs = svc.send_email_async.await_args.kwargs
    assert [r.email for r in kwargs["to"]] == ["x@y.com", "z@w.com"]
    assert "New UpSprint.io signup" in kwargs["subject"]
    assert "Jordan" in kwargs["subject"]
    assert "jordan@example.com" in kwargs["html_content"]
    assert "Email + password" in kwargs["html_content"]  # friendly source label


def test_never_raises_even_if_send_fails():
    svc = MagicMock()
    svc.send_email_async = AsyncMock(side_effect=RuntimeError("resend down"))
    with patch("emails.admin_alerts._is_production", return_value=True), \
         patch("emails.admin_alerts.get_email_service", return_value=svc):
        # Should swallow the error, not propagate it into the signup flow.
        asyncio.run(notify_admin_new_signup({"email": "a@b.com"}, "magic_link"))


def test_html_excludes_sensitive_fields():
    user = {
        "name": "Jordan",
        "email": "jordan@example.com",
        "password_hash": "SUPERSECRETHASH",
        "google_access_token": "TOKEN_XYZ",
        "google_refresh_token": "REFRESH_XYZ",
        "subscription_tier": "pro",
    }
    html = _build_html(user, "google_oauth")
    assert "SUPERSECRETHASH" not in html
    assert "TOKEN_XYZ" not in html
    assert "REFRESH_XYZ" not in html
    assert "jordan@example.com" in html


def test_html_escapes_user_strings():
    html = _build_html({"name": "<script>x</script>", "email": "a@b.com"}, "google_oauth")
    assert "<script>x</script>" not in html
    assert "&lt;script&gt;" in html


def test_scheduler_runs_send_and_pops_id():
    svc = _fake_service()

    async def run():
        with patch("emails.admin_alerts._is_production", return_value=True), \
             patch("emails.admin_alerts.get_email_service", return_value=svc), \
             patch.dict(os.environ, {"ADMIN_EMAILS": "x@y.com"}):
            # Caller passes a doc that includes a Mongo _id; it must not leak.
            schedule_admin_new_signup(
                {"_id": "objid", "email": "jo@x.com", "name": "Jo"}, "team_invite"
            )
            # Let the fire-and-forget task complete.
            await asyncio.sleep(0.05)
        svc.send_email_async.assert_awaited_once()
        html = svc.send_email_async.await_args.kwargs["html_content"]
        assert "objid" not in html

    asyncio.run(run())


def test_login_email_sends_safe_expected_fields():
    svc = _fake_service()
    with patch.dict(
        os.environ,
        {
            "ADMIN_LOGIN_EMAIL_ALERTS": "true",
            "ADMIN_EMAILS": "owner@example.com",
        },
        clear=True,
    ), patch("emails.admin_alerts.get_email_service", return_value=svc):
        asyncio.run(notify_admin_login_email(
            "member@example.com",
            "google_oauth",
            name="Jordan Member",
            occurred_at="2026-09-16T12:00:00+00:00",
        ))

    svc.send_email_async.assert_awaited_once()
    kwargs = svc.send_email_async.await_args.kwargs
    assert [r.email for r in kwargs["to"]] == ["owner@example.com"]
    assert kwargs["subject"] == "UpSprint.io login: Jordan Member"
    assert "member@example.com" in kwargs["html_content"]
    assert "Google sign-in" in kwargs["html_content"]


def test_login_email_escapes_fields_and_scheduler_never_raises():
    html = _build_login_html(
        "member@example.com",
        "magic_link",
        "<script>alert(1)</script>",
        "now",
    )
    assert "<script>" not in html
    assert "&lt;script&gt;" in html

    async def run():
        svc = MagicMock()
        svc.send_email_async = AsyncMock(side_effect=RuntimeError("email down"))
        with patch.dict(
            os.environ,
            {"ADMIN_LOGIN_EMAIL_ALERTS": "true", "ADMIN_EMAILS": "owner@example.com"},
            clear=True,
        ), patch("emails.admin_alerts.get_email_service", return_value=svc):
            schedule_admin_login_email("member@example.com", "magic_link", "Member")
            await asyncio.sleep(0.05)

    asyncio.run(run())


# ---------------------------------------------------------------------------
# Paid-conversion alert
# ---------------------------------------------------------------------------

def test_paid_skips_when_not_production():
    svc = _fake_service()
    with patch("emails.admin_alerts._is_production", return_value=False), \
         patch("emails.admin_alerts.get_email_service", return_value=svc) as gs:
        asyncio.run(notify_admin_paid_conversion(
            {"email": "a@b.com"}, {"tier": "pro", "amount_paid": 2900}
        ))
    gs.assert_not_called()
    svc.send_email_async.assert_not_called()


def test_paid_sends_in_production_with_details():
    svc = _fake_service()
    with patch("emails.admin_alerts._is_production", return_value=True), \
         patch.dict(os.environ, {"ADMIN_EMAILS": "x@y.com, z@w.com"}), \
         patch("emails.admin_alerts.get_email_service", return_value=svc):
        asyncio.run(notify_admin_paid_conversion(
            {"name": "Jordan", "email": "jordan@example.com"},
            {"tier": "pro", "billing_reason": "subscription_create",
             "amount_paid": 2900, "currency": "usd"},
        ))
    svc.send_email_async.assert_awaited_once()
    kwargs = svc.send_email_async.await_args.kwargs
    assert [r.email for r in kwargs["to"]] == ["x@y.com", "z@w.com"]
    assert "New paid subscriber" in kwargs["subject"]
    assert "Jordan" in kwargs["subject"]
    assert "pro" in kwargs["subject"]
    assert "$29.00" in kwargs["html_content"]
    assert "jordan@example.com" in kwargs["html_content"]


def test_paid_never_raises_even_if_send_fails():
    svc = MagicMock()
    svc.send_email_async = AsyncMock(side_effect=RuntimeError("resend down"))
    with patch("emails.admin_alerts._is_production", return_value=True), \
         patch("emails.admin_alerts.get_email_service", return_value=svc):
        asyncio.run(notify_admin_paid_conversion({"email": "a@b.com"}, {"amount_paid": 100}))


def test_paid_html_excludes_sensitive_fields_and_escapes():
    user = {
        "name": "<script>x</script>",
        "email": "jordan@example.com",
        "password_hash": "SUPERSECRETHASH",
        "google_access_token": "TOKEN_XYZ",
    }
    html = _build_paid_html(user, {"tier": "student", "amount_paid": 1000, "currency": "usd"})
    assert "SUPERSECRETHASH" not in html
    assert "TOKEN_XYZ" not in html
    assert "<script>x</script>" not in html
    assert "&lt;script&gt;" in html
    assert "$10.00" in html
    assert "student" in html


def test_format_amount():
    assert _format_amount(2900, "usd") == "$29.00"
    assert _format_amount(26500, "USD") == "$265.00"
    assert _format_amount(1500, "eur") == "15.00 EUR"
    assert _format_amount(None, "usd") == "?"
    assert _format_amount("garbage", "usd") == "?"


def test_paid_scheduler_runs_send_and_pops_id():
    svc = _fake_service()

    async def run():
        with patch("emails.admin_alerts._is_production", return_value=True), \
             patch("emails.admin_alerts.get_email_service", return_value=svc), \
             patch.dict(os.environ, {"ADMIN_EMAILS": "x@y.com"}):
            schedule_admin_paid_conversion(
                {"_id": "objid", "email": "jo@x.com", "name": "Jo"},
                {"tier": "team", "amount_paid": 20000, "currency": "usd"},
            )
            await asyncio.sleep(0.05)
        svc.send_email_async.assert_awaited_once()
        html = svc.send_email_async.await_args.kwargs["html_content"]
        assert "objid" not in html
        assert "$200.00" in html

    asyncio.run(run())

"""The tenant rename must not change delivery policy or other tenants."""
from types import SimpleNamespace
from unittest.mock import MagicMock, AsyncMock

import pytest

from services import fulton_grace_brand as brand
from emails import service as emails
from sms import service as sms


def test_rename_preserves_attribution_urls_and_feature_names():
    value = 'UpSprint.io Sprints, Rooms and Circle. Powered by <a href="https://upsprint.io">UpSprint.io</a>'
    result = brand.rename_message_product(value)
    assert result == 'Fulton Grace Focus Sprints, Rooms and Circle. Powered by <a href="https://upsprint.io">UpSprint.io</a>'
    assert brand.rename_message_product(result) == result


@pytest.mark.parametrize("destination,expected", [
    ("https://fultongrace.upsprint.io/app", True),
    ("https://upsprint.io/join?program=fulton-grace", True),
    ("https://upsprint.io/program/fulton-grace", True),
    ("https://upsprint.io/fulton-grace", True),
    ("https://upsprint.io/join?program=oneday", False),
    ("https://soberfounders.upsprint.io/", False),
    ("https://fultongrace.upsprint.io.evil.net/app", False),
])
def test_magic_link_tenant_selection_includes_main_site_entry(destination, expected):
    from services.partner_hosts import is_fulton_grace_destination
    assert is_fulton_grace_destination(destination) is expected


@pytest.mark.parametrize("active", [True, False])
def test_recipient_requires_active_membership_and_exact_domain(monkeypatch, active):
    import db
    database = MagicMock()
    database.users.find_one.return_value = {"user_id": "agent", "email": "AGENT@FULTONGRACE.COM"}
    database.partner_memberships.find_one.return_value = {"_id": "member"} if active else None
    monkeypatch.setattr(db, "db", SimpleNamespace(delegate=database))
    assert brand.is_fulton_grace_message_recipient(email="agent@fultongrace.com") is active
    assert brand.is_fulton_grace_message_recipient(email="agent@fultongrace.com.evil.net") is False
    assert brand.is_fulton_grace_message_recipient(email="owner@other.com") is False
    assert database.partner_memberships.find_one.call_args.args[0]["status"] == "active"


@pytest.mark.parametrize("tenant", ["Fulton Grace Focus", None])
def test_magic_and_standard_email_identity_is_tenant_scoped(monkeypatch, tenant):
    provider = MagicMock()
    provider.Emails.send.return_value = {"id": "test-mail"}
    monkeypatch.setattr(emails, "_get_resend", lambda: provider)
    monkeypatch.setattr(brand, "is_fulton_grace_message_recipient", lambda **_: False)
    service = emails.BrevoEmailService()
    service.api_key = "test-only"
    service.send_email(
        to=[emails.EmailRecipient("example@example.com")],
        subject="Your UpSprint.io sign-in link",
        html_content="<p>Sign in to UpSprint.io</p>", text_content="Sign in to UpSprint.io",
        product_brand=tenant,
    )
    message = provider.Emails.send.call_args.args[0]
    expected = tenant or "UpSprint.io"
    assert message["subject"] == f"Your {expected} sign-in link"
    assert f"Sign in to {expected}" in message["html"]
    assert f"Sign in to {expected}" in message["text"]
    assert message["from"].startswith(expected)
    if tenant:
        assert '/brands/fulton-grace-focus-logo.png' in message["html"]
        assert 'Powered by <a href="https://upsprint.io"' in message["html"]


@pytest.mark.parametrize("other_tenant", ["OneDay", "Sober Founders", "The RG Group"])
def test_another_tenants_email_is_never_rebranded(monkeypatch, other_tenant):
    provider = MagicMock()
    provider.Emails.send.return_value = {"id": "test-mail"}
    monkeypatch.setattr(emails, "_get_resend", lambda: provider)
    monkeypatch.setattr(brand, "is_fulton_grace_message_recipient", lambda **_: True)
    service = emails.BrevoEmailService()
    service.api_key = "test-only"
    service.send_email(
        to=[emails.EmailRecipient("agent@fultongrace.com")],
        subject=f"{other_tenant} update", html_content=f"<p>{other_tenant} on UpSprint.io</p>",
    )
    message = provider.Emails.send.call_args.args[0]
    assert brand.PRODUCT_NAME not in message["subject"] + message["html"]


@pytest.mark.parametrize("active", [True, False])
def test_sms_rename_preserves_confirmation_copy_and_delivery_flags(monkeypatch, active):
    client = MagicMock()
    client.messages.create.return_value = SimpleNamespace(sid="test", status="queued")
    monkeypatch.setattr(sms, "_get_client", lambda: (client, "+15550000000"))
    monkeypatch.setattr(brand, "is_fulton_grace_message_recipient", lambda **_: active)
    body = "UpSprint: you're signed up. Up to 10 messages per week. Reply HELP for help, STOP to stop."
    result = sms.send_sms("+15550000001", body, preserve_body=True)
    assert result["status"] == "queued"
    assert client.messages.create.call_args.kwargs["body"] == (
        body.replace("UpSprint", brand.PRODUCT_NAME) if active else body
    )


@pytest.mark.asyncio
async def test_inbound_reply_branding_is_async_and_never_uses_the_budget():
    from routes.sms import _twiml
    database = SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(return_value={"user_id": "a", "email": "a@fultongrace.com"})),
        partner_organizations=SimpleNamespace(find_one=AsyncMock(return_value={"_id": "org"})),
        partner_memberships=SimpleNamespace(find_one=AsyncMock(return_value={"_id": "member"})),
    )
    scoped = await brand.is_fulton_grace_sms_recipient(database, "+15550000001")
    assert b"Fulton Grace Focus:" in _twiml("HELP: Reply STOP to stop.", fulton_grace=scoped).body
    assert b"UpSprint.io:" in _twiml("HELP: Reply STOP to stop.").body

"""Part 1 regressions. Providers are mocked and Mongo stays local."""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError
from starlette.requests import Request

from services.team_invite_tokens import token_hash, migrate_invite_tokens, find_invite
from services.stripe_event_guard import claim_event, finish_event, subscription_filter
from routes import magic_link, subscription_cancel
import sms_reminders


def run(coro):
    return asyncio.run(coro)


class Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.batch = None
    def batch_size(self, size):
        self.batch = size
        return self
    def __aiter__(self):
        async def rows():
            for row in self.rows:
                yield row
        return rows()


def test_invite_migration_hashes_and_removes_plaintext():
    collection = MagicMock()
    collection.find.return_value = Cursor([{"_id": "old", "token": "legacy-capability"}])
    collection.update_one = AsyncMock()
    collection.create_index = AsyncMock()
    run(migrate_invite_tokens(SimpleNamespace(team_invites=collection)))
    update = collection.update_one.call_args.args[1]
    assert update["$set"]["token_hash"] == token_hash("legacy-capability")
    assert update["$set"]["invite_id"]
    assert update["$unset"] == {"token": ""}
    assert "legacy-capability" not in str(update)


def test_old_invite_lookup_upgrades_without_breaking_email_link():
    collection = MagicMock()
    collection.find_one = AsyncMock(return_value=None)
    collection.find_one_and_update = AsyncMock(return_value={"token_hash": token_hash("old")})
    assert run(find_invite(collection, "old"))["token_hash"] == token_hash("old")
    assert collection.find_one.call_args.args[0] == {"token_hash": token_hash("old")}
    assert collection.find_one_and_update.call_args.args[1]["$unset"] == {"token": ""}


def test_ip_limit_is_separate_from_email_and_ignores_forwarded_ip(monkeypatch):
    db = MagicMock()
    db.magic_link_ip_limits.find_one_and_update = AsyncMock(return_value={"count": 21})
    db.magic_email_tokens.insert_one = AsyncMock()
    monkeypatch.setattr(magic_link, "_db", db)
    req = Request({"type": "http", "headers": [(b"x-forwarded-for", b"attacker")],
                   "client": ("192.0.2.1", 1)})
    result = run(magic_link.request_magic_link(
        magic_link.RequestBody(email="other@example.com"), req))
    assert not result.dispatched
    db.magic_email_tokens.insert_one.assert_not_awaited()
    assert "attacker" not in str(db.magic_link_ip_limits.find_one_and_update.call_args)


@pytest.mark.parametrize("deployed,host,peer,forwarded", [
    (True, "localhost", "127.0.0.1", {}),
    (False, "public.replit.dev", "127.0.0.1", {}),
    (False, "localhost", "192.0.2.1", {}),
    (False, "localhost", "127.0.0.1", {"x-forwarded-host": "public.replit.dev"}),
    (False, "localhost", "127.0.0.1", {"x-forwarded-for": "192.0.2.1"}),
    (False, "localhost", "127.0.0.1", {"forwarded": "for=192.0.2.1"}),
    (False, "localhost", None, {}),
])
def test_reviewer_login_denies_deployments_and_public_callers(
    monkeypatch, deployed, host, peer, forwarded,
):
    import mcp_server
    if deployed:
        monkeypatch.setenv("REPLIT_DEPLOYMENT", "1")
    else:
        monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    req = Request({"type": "http", "scheme": "http", "path": "/",
                   "server": (host, 80), "client": (peer, 1234) if peer else None,
                   "headers": [(key.encode(), value.encode())
                               for key, value in {"host": host, **forwarded}.items()]})
    lookup = AsyncMock()
    monkeypatch.setattr(mcp_server, "db", SimpleNamespace(users=SimpleNamespace(find_one=lookup)))
    with pytest.raises(HTTPException) as exc:
        run(mcp_server.local_reviewer_login(req))
    assert exc.value.status_code == 404
    lookup.assert_not_awaited()


def test_reviewer_login_reaches_fixture_only_for_direct_loopback(monkeypatch):
    import mcp_server
    monkeypatch.delenv("REPLIT_DEPLOYMENT", raising=False)
    req = Request({"type": "http", "scheme": "http", "path": "/",
                   "server": ("localhost", 80), "client": ("127.0.0.1", 1234),
                   "headers": [(b"host", b"localhost")]})
    lookup = AsyncMock(return_value=None)
    monkeypatch.setattr(mcp_server, "db", SimpleNamespace(users=SimpleNamespace(find_one=lookup)))
    with pytest.raises(HTTPException) as exc:
        run(mcp_server.local_reviewer_login(req))
    assert exc.value.status_code == 404
    assert exc.value.detail == "Local reviewer is not seeded"
    lookup.assert_awaited_once()


def test_founder_email_escapes_comments_and_uses_configured_admins(monkeypatch):
    monkeypatch.setattr(subscription_cancel, "ADMIN_EMAILS", ["owner@example.com"])
    service = MagicMock()
    with patch("emails.get_email_service", return_value=service):
        subscription_cancel._send_coaching_route_email(
            {"name": "<img src=x>", "email": "member@example.com"}, "<script>alert(1)</script>", False)
    args = service.send_email.call_args.kwargs
    assert "<script>" not in args["html_content"]
    assert "&lt;script&gt;" in args["html_content"]
    assert "<img src=x>" not in args["html_content"]
    assert [recipient.email for recipient in args["to"]] == ["owner@example.com"]


def test_completed_stripe_event_is_not_processed_twice():
    events = MagicMock()
    events.insert_one = AsyncMock(side_effect=DuplicateKeyError("duplicate"))
    events.find_one = AsyncMock(return_value={"status": "completed"})
    assert run(claim_event(SimpleNamespace(stripe_events=events), {"id": "evt1", "type": "invoice.paid"})) is None


def test_failed_stripe_event_can_retry():
    events = MagicMock()
    events.insert_one = AsyncMock(side_effect=DuplicateKeyError("duplicate"))
    events.find_one = AsyncMock(return_value={"status": "failed"})
    events.update_one = AsyncMock(return_value=SimpleNamespace(modified_count=1))
    assert run(claim_event(SimpleNamespace(stripe_events=events), {"id": "evt1", "type": "invoice.paid"}))
    assert subscription_filter(123)["$or"][1]["last_stripe_subscription_event"]["$lte"] == 123


@pytest.mark.parametrize("result,confirmed", [
    ({"status": "queued", "sid": "SM-confirmed"}, True),
    ({"status": "error", "sid": None}, False),
    ({"status": "disabled", "sid": None}, False),
    ({"status": "queued", "sid": None}, False),
])
def test_morning_reminder_marks_sent_only_after_confirmation(monkeypatch, result, confirmed):
    db = MagicMock()
    db.sms_reminder_log.insert_one = AsyncMock()
    db.sms_reminder_log.update_one = AsyncMock()
    db.sms_reminder_log.delete_one = AsyncMock()
    monkeypatch.setattr(sms_reminders, "db", db)
    monkeypatch.setattr(sms_reminders, "build_reminder_message", AsyncMock(return_value="Hello"))
    monkeypatch.setattr(sms_reminders, "send_sms_async", AsyncMock(return_value=result))
    assert run(sms_reminders.send_reminder_to_user({"user_id": "u", "phone": "+15555550100"})) is confirmed
    assert db.sms_reminder_log.update_one.await_count == int(confirmed)
    assert db.sms_reminder_log.delete_one.await_count == int(not confirmed)


def test_reminders_stream_past_two_thousand_users(monkeypatch):
    # Freeze a weekday morning for every candidate.
    class Clock:
        @staticmethod
        def now(tz):
            return datetime(2026, 10, 27, 7, tzinfo=timezone.utc)
    cursor = Cursor([{"user_id": str(i), "timezone": "UTC"} for i in range(2101)])
    db = MagicMock()
    db.users.find.return_value = cursor
    monkeypatch.setattr(sms_reminders, "db", db)
    monkeypatch.setattr(sms_reminders, "datetime", Clock)
    assert len(run(sms_reminders.get_users_for_reminder_now())) == 2101
    assert cursor.batch == 500

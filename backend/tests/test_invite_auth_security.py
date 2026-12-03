"""Regression coverage for invite capabilities and authentication configuration.

All database and mail operations are mocked. No external providers are contacted.
"""
import ast
import asyncio
import os
from pathlib import Path
import subprocess
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from routes import teams, magic_link


def run(coro):
    return asyncio.run(coro)


def request(headers=None):
    return Request({
        "type": "http", "method": "POST", "path": "/", "scheme": "https",
        "server": ("testserver", 443), "query_string": b"",
        "headers": [(k.encode(), v.encode()) for k, v in (headers or {}).items()],
    })


@pytest.fixture
def invite_db(monkeypatch):
    db = MagicMock()
    db.team_invites.find_one = AsyncMock(return_value={
        "token": "private-invite", "email": "Member@Example.com",
        "team_id": "team1", "team_name": "Team", "status": "pending",
    })
    db.teams.find_one = AsyncMock(return_value={
        "team_id": "team1", "team_name": "Team", "status": "active",
        "seat_count": 5, "member_user_ids": ["leader"],
        "team_lead_user_id": "leader", "billing_period": "monthly",
    })
    db.users.find_one = AsyncMock(return_value=None)
    db.users.insert_one = AsyncMock()
    db.users.update_one = AsyncMock()
    db.teams.update_one = AsyncMock()
    db.team_invites.update_one = AsyncMock()
    db.team_invites.find_one_and_update = AsyncMock(return_value=None)
    monkeypatch.setattr(teams, "db", db)
    return db


def test_roster_does_not_return_invite_capabilities(invite_db, monkeypatch):
    monkeypatch.setattr(teams, "_get_user", AsyncMock(return_value={"user_id": "leader"}))
    team = run(invite_db.teams.find_one())
    monkeypatch.setattr(teams, "_require_admin_team", AsyncMock(return_value=team))
    invite_db.users.find.return_value.to_list = AsyncMock(return_value=[])
    invite_db.commitments.aggregate.return_value.to_list = AsyncMock(return_value=[])
    invite_db.sprint_logs.aggregate.return_value.to_list = AsyncMock(return_value=[])
    # Include a token even if a broken projection or legacy driver returns it.
    invite_db.team_invites.find.return_value.to_list = AsyncMock(return_value=[{
        "token": "private-invite", "email": "member@example.com", "status": "pending",
    }])
    result = run(teams.my_team_members(request()))
    assert "private-invite" not in str(result)
    projection = invite_db.team_invites.find.call_args.args[1]
    assert "token" not in projection


@pytest.mark.parametrize("status", ["pending", "accepted"])
def test_authenticated_accept_rejects_wrong_email_before_any_write(invite_db, monkeypatch, status):
    invite_db.team_invites.find_one.return_value["status"] = status
    monkeypatch.setattr(teams, "_get_user", AsyncMock(return_value={
        "user_id": "attacker", "email": "other@example.com",
    }))
    with pytest.raises(HTTPException) as exc, patch.object(teams.jwt, "encode") as encode:
        run(teams.accept_invite("private-invite", request()))
    assert exc.value.status_code == 403
    encode.assert_not_called()
    invite_db.teams.update_one.assert_not_awaited()
    invite_db.users.update_one.assert_not_awaited()
    invite_db.team_invites.update_one.assert_not_awaited()


def test_authenticated_accept_matches_email_case_insensitively(invite_db, monkeypatch):
    monkeypatch.setattr(teams, "_get_user", AsyncMock(return_value={
        "user_id": "member", "email": "member@example.com",
    }))
    with patch.object(teams.jwt, "encode") as encode:
        result = run(teams.accept_invite("private-invite", request()))
    assert result["team_id"] == "team1"
    assert "auth_token" not in result
    encode.assert_not_called()
    invite_db.team_invites.update_one.assert_awaited_once()


def test_authenticated_accept_requires_signin(invite_db, monkeypatch):
    monkeypatch.setattr(teams, "_get_user", AsyncMock(side_effect=HTTPException(401, "Sign in")))
    with pytest.raises(HTTPException) as exc:
        run(teams.accept_invite("private-invite", request()))
    assert exc.value.status_code == 401
    invite_db.team_invites.find_one.assert_not_awaited()


@pytest.mark.parametrize("accepted_uid", [None, "original"])
def test_used_magic_invite_never_mints_session(invite_db, accepted_uid):
    invite_db.team_invites.find_one.return_value.update(
        status="accepted", accepted_by_user_id=accepted_uid,
    )
    with pytest.raises(HTTPException) as exc, patch.object(teams.jwt, "encode") as encode:
        run(teams.magic_accept_invite("private-invite"))
    assert exc.value.status_code == 409
    encode.assert_not_called()
    invite_db.users.find_one.assert_not_awaited()


def test_losing_invite_claim_cannot_create_user_or_session(invite_db):
    with pytest.raises(HTTPException) as exc, patch.object(teams.jwt, "encode") as encode:
        run(teams.magic_accept_invite("private-invite"))
    assert exc.value.status_code == 409
    invite_db.users.insert_one.assert_not_awaited()
    encode.assert_not_called()
    assert invite_db.team_invites.find_one_and_update.call_args.args[0]["status"] == "pending"


def test_existing_email_never_uses_public_invite_as_login(invite_db):
    invite_db.users.find_one.return_value = {
        "user_id": "member", "email": "member@example.com",
    }
    with pytest.raises(HTTPException) as exc, patch.object(teams.jwt, "encode") as encode:
        run(teams.magic_accept_invite("private-invite"))
    assert exc.value.status_code == 401
    encode.assert_not_called()
    invite_db.team_invites.find_one_and_update.assert_not_awaited()
    invite_db.users.insert_one.assert_not_awaited()
    invite_db.teams.update_one.assert_not_awaited()
    query = invite_db.users.find_one.call_args.args[0]["email"]
    assert query["$options"] == "i"


def test_accepted_authenticated_invite_is_idempotent_without_jwt(invite_db, monkeypatch):
    invite_db.team_invites.find_one.return_value.update(
        status="accepted", accepted_by_user_id="member",
    )
    monkeypatch.setattr(teams, "_get_user", AsyncMock(return_value={
        "user_id": "member", "email": "member@example.com",
    }))
    with patch.object(teams.jwt, "encode") as encode:
        result = run(teams.accept_invite("private-invite", request()))
    assert result == {"team_id": "team1", "already_accepted": True}
    encode.assert_not_called()
    invite_db.teams.update_one.assert_not_awaited()


@pytest.mark.parametrize("headers", [
    {"x-forwarded-host": "attacker.example", "x-forwarded-proto": "http"},
    {"host": "attacker.example"},
    {"x-forwarded-host": "attacker.example, upsprint.io"},
])
def test_email_link_origin_ignores_untrusted_headers(monkeypatch, headers):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://upsprint.io")
    assert magic_link._base_url_from_request(request(headers)) == "https://upsprint.io"


def test_email_link_origin_uses_fixed_setting(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://oneday.upsprint.io/")
    assert magic_link._base_url_from_request(request()) == "https://oneday.upsprint.io"
    monkeypatch.delenv("PUBLIC_APP_URL")
    assert magic_link._base_url_from_request(request({"host": "attacker.example"})) == "https://upsprint.io"


@pytest.mark.parametrize("origin", ["", "//attacker.example", "https://user@host.example",
                                  "https://upsprint.io/path", "javascript:alert(1)"])
def test_invalid_public_origin_fails_closed(monkeypatch, origin):
    monkeypatch.setenv("PUBLIC_APP_URL", origin)
    with pytest.raises(RuntimeError):
        magic_link._base_url_from_request(request())


def test_delivered_email_never_contains_attacker_host(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://upsprint.io")
    db = MagicMock()
    db.magic_email_tokens.count_documents = AsyncMock(return_value=0)
    db.magic_email_tokens.insert_one = AsyncMock()
    db.magic_link_ip_limits.find_one_and_update = AsyncMock(return_value={"count": 1})
    monkeypatch.setattr(magic_link, "_db", db)
    service = MagicMock()
    with patch("emails.get_email_service", return_value=service):
        result = run(magic_link.request_magic_link(
            magic_link.RequestBody(email="member@example.com"),
            request({"host": "attacker.example", "x-forwarded-host": "attacker.example",
                     "x-forwarded-proto": "http"}),
        ))
    assert result.dispatched
    for field in ["html_content", "text_content"]:
        content = service.send_email.call_args.kwargs[field]
        assert "https://upsprint.io/auth/magic/" in content
        assert "attacker.example" not in content


def test_missing_jwt_secret_prevents_auth_module_loading():
    env = dict(os.environ)
    env.pop("JWT_SECRET", None)
    result = subprocess.run(
        [sys.executable, "-c", "import routes.magic_link"],
        cwd=Path(__file__).resolve().parents[1], env=env,
        capture_output=True, text=True, timeout=15,
    )
    assert result.returncode != 0
    assert "KeyError: 'JWT_SECRET'" in result.stderr


def test_no_jwt_secret_fallbacks_or_literals_in_backend_or_tests():
    root = Path(__file__).resolve().parents[1]
    for path in root.rglob("*.py"):
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                assert not node.value.startswith("ultradia_" + "jwt_secret"), f"{path}:{node.lineno}"
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                if node.func.attr in {"get", "setdefault"} and node.args:
                    if isinstance(node.args[0], ast.Constant) and node.args[0].value == "JWT_SECRET":
                        assert len(node.args) == 1 and node.func.attr == "get", f"{path}:{node.lineno}"
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id.upper() == "JWT_SECRET":
                        assert not isinstance(node.value, ast.Constant), f"{path}:{node.lineno}"


def test_server_jwt_configuration_rejects_missing_and_empty_secret():
    # Execute the actual startup configuration without loading databases,
    # dotenv, or unrelated startup services.
    tree = ast.parse((Path(__file__).resolve().parents[1] / "server.py").read_text())
    assignment = next(node for node in tree.body if isinstance(node, ast.Assign)
                      and any(isinstance(t, ast.Name) and t.id == "JWT_SECRET" for t in node.targets))
    validation = tree.body[tree.body.index(assignment) + 1]
    code = compile(ast.Module(body=[assignment, validation], type_ignores=[]), "jwt_config", "exec")
    from types import SimpleNamespace
    for environ in [{}, {"JWT_SECRET": ""}, {"JWT_SECRET": "  "}]:
        with pytest.raises((KeyError, RuntimeError)):
            exec(code, {"os": SimpleNamespace(environ=environ)})

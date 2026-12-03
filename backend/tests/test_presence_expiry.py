import asyncio
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock
from routes import presence
import ast
from pathlib import Path
from fastapi import HTTPException, Request, Response


def test_looking_expires_after_two_minutes_without_heartbeat(monkeypatch):
    db = MagicMock()
    db.presence.update_many = AsyncMock()
    monkeypatch.setattr(presence, "db", db)
    monkeypatch.setattr(presence, "_now", lambda: datetime(2026, 10, 27, 15, 2, tzinfo=timezone.utc))
    asyncio.run(presence._expire_stale_looking())
    query, update = db.presence.update_many.call_args.args
    assert query["last_seen"]["$lt"] == "2026-10-27T15:00:00+00:00"
    assert update["$set"]["looking_for_partner"] is False
    assert presence.LookingBody(looking=True).looking is True


def test_sign_out_clears_only_authenticated_members_looking_flag():
    tree = ast.parse((Path(__file__).parents[1] / "server_legacy_routes.py").read_text())
    fn = next(node for node in tree.body if isinstance(node, ast.AsyncFunctionDef) and node.name == "logout")
    fn.decorator_list = []
    db = MagicMock()
    db.presence.update_one = AsyncMock()
    namespace = {"db": db, "Request": Request, "Response": Response, "HTTPException": HTTPException,
                 "get_user_from_request": AsyncMock(return_value={"user_id": "signed-in"})}
    exec(compile(ast.Module(body=[fn], type_ignores=[]), "logout", "exec"), namespace)
    request = MagicMock(cookies={})
    asyncio.run(namespace["logout"](request, MagicMock()))
    query, update = db.presence.update_one.call_args.args
    assert query == {"user_id": "signed-in"}
    assert update["$set"]["looking_for_partner"] is False

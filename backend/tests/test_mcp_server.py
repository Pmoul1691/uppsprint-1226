"""Local, database-free contract tests for the MCP surface.

The integration suite supplies a Motor test database; these tests intentionally
also run on a fresh checkout without Mongo so protocol regressions are caught
early.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))

import asyncio
import mcp_server
from mcp_server import TOOLS, READ, WRITE, pkce  # noqa: E402
from types import SimpleNamespace


def test_exact_tool_names_and_no_destructive_tools():
    names = [tool["name"] for tool in TOOLS]
    assert names == [
        "list_commitments",
        "get_today_plan",
        "list_sprint_plan_objectives",
        "create_commitment",
        "update_commitment",
        "complete_commitment",
    ]
    assert not any("delete" in name or "billing" in name or "admin" in name for name in names)

def test_claude_titles_annotations_and_bounded_read_schemas():
    assert all(tool.get("title") and len(tool["title"]) <= 64 for tool in TOOLS)
    assert all(set(tool["annotations"]) == {
        "readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"
    } for tool in TOOLS)
    for tool in TOOLS[:3]:
        assert tool["annotations"]["readOnlyHint"] is True
        assert tool["inputSchema"]["properties"]["limit"]["default"] == 20
        assert tool["inputSchema"]["properties"]["limit"]["maximum"] == 50
        assert "cursor" in tool["inputSchema"]["properties"]
    for tool in TOOLS[3:]:
        assert tool["annotations"]["readOnlyHint"] is False
        assert tool["annotations"]["destructiveHint"] is False

def test_priority_order_and_callback_uri_policy():
    request = SimpleNamespace(url=SimpleNamespace(hostname="localhost"),
                              headers={},)
    assert [mcp_server._callback_uri_valid(uri, request) for uri in (
        "https://claude.ai/api/mcp/oauth/callback",
        "https://claude.com/oauth/callback",
        "http://localhost:8765/callback",
        "http://127.0.0.1/callback",
    )] == [True, True, True, True]
    assert not mcp_server._callback_uri_valid("http://example.com/callback", request)
    assert not mcp_server._callback_uri_valid("/relative/callback", request)
    assert not mcp_server._callback_uri_valid("https://claude.ai/callback#fragment", request)
    assert not mcp_server._callback_uri_valid("https://user:pass@claude.ai/callback", request)
    assert mcp_server._cursor(20) != "20"
    assert mcp_server._offset(mcp_server._cursor(20)) == 20
    for value in ("bad", "-1"):
        try:
            mcp_server._offset(value)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid cursor accepted")
    assert [mcp_server._page_args({})[0], mcp_server._page_args({"limit": 50})[0]] == [20, 50]

def test_write_schemas_are_narrow_and_safe():
    create, update, complete = (TOOLS[i]["inputSchema"] for i in (3, 4, 5))
    assert set(create["properties"]) == {"title", "description", "priority", "due", "scheduled_date", "idempotency_key"}
    assert set(update["properties"]) == {"commitment_id", "title", "description", "priority", "due", "scheduled_date"}
    assert set(complete["properties"]) == {"commitment_id"}
    assert create["required"] == ["title"]
    assert update["required"] == ["commitment_id"]
    assert complete["required"] == ["commitment_id"]


def test_pkce_s256_and_explicit_scopes():
    verifier = "a" * 43
    assert len(pkce(verifier)) == 43
    assert READ == "mcp:read"
    assert WRITE == "mcp:write"


def test_commitment_writes_schedule_google_hooks(monkeypatch):
    class Result:
        matched_count = modified_count = 1
    class Collection:
        def __init__(self):
            self.rows = {}
        async def insert_one(self, doc):
            self.rows[doc["id"]] = dict(doc)
        async def update_one(self, query, ops):
            row = self.rows.get(query.get("id"))
            if row:
                row.update(ops["$set"])
            return Result()
        async def find_one(self, query, projection=None):
            return self.rows.get(query.get("id"))
    class Audit:
        async def insert_one(self, doc): pass
    class FakeDB:
        commitments = Collection()
        mcp_audit_logs = Audit()
    calls = []
    monkeypatch.setattr(mcp_server, "db", FakeDB())
    async def create_commitment(user, doc, database):
        await database.commitments.insert_one(doc)
        return True
    monkeypatch.setattr("services.commitment_allowance.create_commitment", create_commitment)
    monkeypatch.setattr("services.google_tasks_sync.schedule_push_change",
                        lambda *args, **kwargs: calls.append(args[2]))
    user = {"user_id": "hook-user"}
    created = asyncio.run(mcp_server.call(user, "create_commitment", {"title": "hook"}))
    cid = created["commitment_id"]
    asyncio.run(mcp_server.call(user, "update_commitment", {"commitment_id": cid, "title": "changed"}))
    asyncio.run(mcp_server.call(user, "complete_commitment", {"commitment_id": cid}))
    assert calls == ["create", "update", "update"]


def test_create_commitment_idempotency_keys_and_rpc_retries(monkeypatch):
    class Collection:
        def __init__(self):
            self.rows = {}
        async def insert_one(self, doc):
            self.rows[doc["id"]] = dict(doc)
        async def find_one(self, query, projection=None):
            return self.rows.get(query.get("id"))
    class Audit:
        async def insert_one(self, doc):
            pass
    class FakeDB:
        commitments = Collection()
        mcp_audit_logs = Audit()

    monkeypatch.setattr(mcp_server, "db", FakeDB())
    async def create_commitment(user, doc, database):
        if doc["id"] not in database.commitments.rows:
            await database.commitments.insert_one(doc)
        return True
    monkeypatch.setattr("services.commitment_allowance.create_commitment", create_commitment)
    monkeypatch.setattr("services.google_tasks_sync.schedule_push_change", lambda *args, **kwargs: None)
    user = {"user_id": "mcp-idempotency-user"}

    async def create(args, context=None):
        return await mcp_server.call(user, "create_commitment", args, context)

    first = asyncio.run(create({"title": "intentional duplicate", "idempotency_key": "import-op-1"}))
    retry = asyncio.run(create({"title": "intentional duplicate", "idempotency_key": "import-op-1"}))
    assert first["commitment_id"] == retry["commitment_id"]

    distinct = asyncio.run(create({"title": "intentional duplicate", "idempotency_key": "import-op-2"}))
    assert distinct["commitment_id"] != first["commitment_id"]

    rpc_context = {"jsonrpc_request_id": "rpc-create-42"}
    rpc_first = asyncio.run(create({"title": "rpc retry"}, rpc_context))
    rpc_retry = asyncio.run(create({"title": "rpc retry"}, rpc_context))
    assert rpc_first["commitment_id"] == rpc_retry["commitment_id"]

    try:
        asyncio.run(create({"title": "different payload", "idempotency_key": "import-op-1"}))
    except ValueError as exc:
        assert "different commitment payload" in str(exc)
    else:
        raise AssertionError("same MCP idempotency key accepted a different payload")
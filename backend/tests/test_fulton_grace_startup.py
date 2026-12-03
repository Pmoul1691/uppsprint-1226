"""Exercise the actual startup handlers without database or messaging access."""
import ast
import asyncio
from pathlib import Path
import sys
from types import ModuleType
from unittest.mock import AsyncMock

from fastapi import FastAPI
import pytest


def startup_app(monkeypatch, production):
    # Load only these real handlers, retaining their FastAPI event decorators.
    # Importing the full server in production mode would start unrelated jobs.
    source = ast.parse(
        (Path(__file__).resolve().parents[1] / "server.py").read_text()
    )
    names = {"start_fulton_seat_alert_worker", "stop_fulton_seat_alert_worker"}
    nodes = []
    for node in source.body:
        if isinstance(node, ast.AsyncFunctionDef) and node.name in names:
            nodes.append(node)
        elif isinstance(node, ast.Import) and any(
            alias.name == "asyncio" for alias in node.names
        ):
            nodes.append(node)
        elif isinstance(node, ast.ImportFrom) and node.module == "asyncio":
            nodes.append(node)

    async def wait_until_shutdown(_database):
        await asyncio.Event().wait()

    worker = AsyncMock(side_effect=wait_until_shutdown)
    alerts = ModuleType("services.admin_login_alerts")
    alerts._is_production = lambda: production
    access = ModuleType("services.fulton_grace_access")
    access.alert_worker = worker
    monkeypatch.setitem(sys.modules, alerts.__name__, alerts)
    monkeypatch.setitem(sys.modules, access.__name__, access)

    app = FastAPI()
    database = object()
    scope = {"app": app, "db": database, "_fulton_seat_worker": None}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py", "exec"), scope)
    return app, scope, worker, database


@pytest.mark.asyncio
@pytest.mark.parametrize("production", [False, True], ids=["preview", "production"])
async def test_fulton_worker_lifespan(monkeypatch, production):
    app, scope, worker, database = startup_app(monkeypatch, production)
    async with app.router.lifespan_context(app):
        task = scope["_fulton_seat_worker"]
        if production:
            assert isinstance(task, asyncio.Task)
            await asyncio.sleep(0)
            worker.assert_awaited_once_with(database)
            assert not task.done()
        else:
            assert task is None
            worker.assert_not_called()
    if production:
        with pytest.raises(asyncio.CancelledError):
            await task

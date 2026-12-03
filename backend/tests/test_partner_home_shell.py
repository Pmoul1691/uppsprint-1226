"""Exercise the production catch-all without importing the app's startup jobs."""
import ast
import os
from pathlib import Path
from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse


@pytest.mark.asyncio
@pytest.mark.parametrize("host,path,expected", [
    ("soberfounders.upsprint.io", "", "APP_SHELL"),
    ("oneday.upsprint.io", "", "APP_SHELL"),
    ("fultongrace.upsprint.io", "", "APP_SHELL"),
    ("upsprint.io", "", "MARKETING"),
    ("soberfounders.upsprint.io.evil.example", "", "MARKETING"),
    ("fultongrace.upsprint.io.evil.example", "", "MARKETING"),
    ("soberfounders.upsprint.io", "method", "MARKETING"),
    ("oneday.upsprint.io", "method", "MARKETING"),
    ("fultongrace.upsprint.io", "method", "APP_SHELL"),
    ("fultongrace.upsprint.io", "blog", "APP_SHELL"),
    ("fultongrace.upsprint.io", "media/old-link", "APP_SHELL"),
])
async def test_partner_home_bypasses_marketing_but_other_hosts_do_not(host, path, expected, tmp_path):
    tree = ast.parse((Path(__file__).parents[1] / "server.py").read_text())
    route = next(n for n in ast.walk(tree) if isinstance(n, ast.AsyncFunctionDef) and n.name == "serve_spa")
    route.decorator_list = []
    island = Mock(return_value="marketing.html")
    async def reviews():
        return None
    namespace = {
        "Request": Request, "HTTPException": HTTPException,
        "RedirectResponse": RedirectResponse, "_HTMLResponse": HTMLResponse,
        "_CRA_ENABLED": True, "_MARKETING_ENABLED": True,
        "os": os, "_FRONTEND_BUILD": str(tmp_path),
        "_INDEX_HTML": "app.html", "_NO_STORE_HTML": {"Cache-Control": "no-store"},
        "_island_html_for_route": island,
        "_read_html": lambda path: "MARKETING" if path == "marketing.html" else "APP_SHELL",
        "render_index_html": lambda html, route: html,
        "_homepage_review_ld": reviews,
    }
    exec(compile(ast.fix_missing_locations(ast.Module(body=[route], type_ignores=[])),
                 "production_serve_spa", "exec"), namespace)
    request = Request({"type": "http", "method": "GET", "scheme": "https",
                       "path": "/" + path, "headers": [(b"host", host.encode())]})
    response = await namespace["serve_spa"](request, path)
    assert response.status_code == 200
    assert response.body.decode() == expected
    assert response.headers["cache-control"] == "no-store"
    assert island.call_count == (0 if expected == "APP_SHELL" else 1)
    assert ("x-robots-tag" in response.headers) == (host == "fultongrace.upsprint.io")

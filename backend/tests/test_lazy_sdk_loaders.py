"""Regression tests for SDKs intentionally deferred until they are needed.

The import check runs in a fresh interpreter because this test must distinguish
server import-time behavior from the explicit loader calls below.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from starlette.testclient import TestClient


_BACKEND = Path(__file__).resolve().parents[1]
_LAZY_SDK_ROOTS = ("livekit", "resend", "sentry_sdk")


def test_server_import_does_not_load_heavy_sdks():
    """A bare server import must keep cold-start-only SDKs out of sys.modules."""
    env = os.environ.copy()
    # Keep JWT_SECRET available, but force the subprocess through the local
    # development topology rather than inheriting a database target.
    env.pop("MONGO_URL", None)
    env.pop("REPLIT_DEPLOYMENT", None)
    env.pop("SENTRY_DSN", None)
    env["PYTHONPATH"] = str(_BACKEND)

    probe = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import json, sys; import server; "
                "loaded = sorted(name for name in sys.modules "
                "if name in ('livekit', 'resend', 'sentry_sdk') "
                "or name.startswith(('livekit.', 'resend.', 'sentry_sdk.'))); "
                "print(json.dumps(loaded))"
            ),
        ],
        cwd=_BACKEND,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )

    loaded = json.loads(probe.stdout.strip().splitlines()[-1])
    assert loaded == [], f"server import eagerly loaded SDK modules: {loaded}"


def test_lazy_loaders_and_live_room_auth_path():
    """All deferred loaders work, and a live-room request still reaches auth."""
    from emails import broadcast, service
    from routes import live_rooms, recordings, scheduled_rooms, sprint_rooms
    from server import app

    for module in (live_rooms, recordings, scheduled_rooms, sprint_rooms):
        module._ensure_livekit()
        assert module._LIVEKIT_AVAILABLE is True, (
            f"{module.__name__} could not load the LiveKit SDK"
        )

    resend_modules = (service._get_resend(), broadcast._get_resend())
    assert all(module.__name__ == "resend" for module in resend_modules)

    # This endpoint authenticates before touching Mongo or LiveKit. A loader
    # regression should therefore never turn the unauthenticated contract into
    # a 500 response.
    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/api/live-rooms")

    assert response.status_code == 401, response.text
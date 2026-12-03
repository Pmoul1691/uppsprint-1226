"""
Enforcement guard: Coaching Summaries feature must stay deleted.

Asserts (no live server or prod DB needed):
  1. GET /coaching and GET /coaching/<anything> return 301 → /focus via ASGI
     TestClient (Motor creates a lazy connection; the redirect fires before any
     DB await, so no real MongoDB connection is needed for this check).
  2. The three source files that constituted the feature do NOT exist on disk.
  3. backend/server.py contains no include_router call for coaching_summaries.
  4. The purge-manifest entries in backend/routes/account.py for the feature's
     Mongo collections (coaching_summaries, coaching_summary_events) ARE still
     present (they must never be removed — they purge historical user data on
     account deletion).

Run with:
    cd backend && env -u MONGO_URL python -m pytest tests/test_coaching_summaries_retired.py -q
"""
from __future__ import annotations

import os
import sys

import pytest

# ---------------------------------------------------------------------------
# Paths (resolve relative to this file so the test works from any cwd)
# ---------------------------------------------------------------------------
_HERE = os.path.dirname(os.path.abspath(__file__))
_BACKEND = os.path.dirname(_HERE)
_REPO = os.path.dirname(_BACKEND)
_FRONTEND_SRC = os.path.join(_REPO, "frontend", "src")


def _backend_path(*parts: str) -> str:
    return os.path.join(_BACKEND, *parts)


def _read_file(*parts: str) -> str:
    with open(os.path.join(_BACKEND, *parts), encoding="utf-8") as fh:
        return fh.read()


# ---------------------------------------------------------------------------
# 1. Redirect behaviour — ASGI TestClient, no live server
# ---------------------------------------------------------------------------

def _get_app():
    """Import the FastAPI app (lazy so path manipulation happens first)."""
    if _BACKEND not in sys.path:
        sys.path.insert(0, _BACKEND)
    from server import app  # noqa: PLC0415
    return app


@pytest.fixture(scope="module")
def client():
    from starlette.testclient import TestClient  # noqa: PLC0415
    app = _get_app()
    # follow_redirects=False so we can inspect the raw 301 response without the
    # client chasing it. The parameter lives on the constructor in this version
    # of starlette's TestClient (not per-request).
    with TestClient(app, raise_server_exceptions=False, follow_redirects=False) as c:
        yield c


def test_coaching_root_redirects_to_focus(client):
    """GET /coaching → 301 Location: /focus"""
    resp = client.get("/coaching")
    assert resp.status_code == 301, (
        f"Expected 301 from /coaching, got {resp.status_code}. "
        "The /coaching → /focus redirect has been removed from server.py."
    )
    location = resp.headers.get("location", "")
    assert location.endswith("/focus"), (
        f"Expected redirect to /focus, got Location: {location!r}"
    )


def test_coaching_nested_path_redirects_to_focus(client):
    """GET /coaching/anything → 301 Location: /focus"""
    resp = client.get("/coaching/anything")
    assert resp.status_code == 301, (
        f"Expected 301 from /coaching/anything, got {resp.status_code}. "
        "The /coaching/* → /focus redirect has been removed from server.py."
    )
    location = resp.headers.get("location", "")
    assert location.endswith("/focus"), (
        f"Expected redirect to /focus, got Location: {location!r}"
    )


# ---------------------------------------------------------------------------
# 2. Deleted source files must NOT exist on disk
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("rel_path", [
    os.path.join("routes", "coaching_summaries.py"),
    os.path.join("services", "coaching_summary_generator.py"),
])
def test_backend_coaching_file_absent(rel_path):
    full = _backend_path(rel_path)
    assert not os.path.exists(full), (
        f"Resurrected file detected: {full}\n"
        "backend/routes/coaching_summaries.py and "
        "backend/services/coaching_summary_generator.py must remain deleted."
    )


def test_frontend_coaching_page_absent():
    full = os.path.join(_FRONTEND_SRC, "components", "CoachingSummariesPage.jsx")
    assert not os.path.exists(full), (
        f"Resurrected file detected: {full}\n"
        "frontend/src/components/CoachingSummariesPage.jsx must remain deleted."
    )


# ---------------------------------------------------------------------------
# 3. server.py must not wire up the coaching_summaries router
# ---------------------------------------------------------------------------

def test_server_py_has_no_coaching_summaries_router():
    src = _read_file("server.py")
    # Any include_router call that references the deleted module is a red flag.
    assert "coaching_summaries" not in src, (
        "backend/server.py contains a reference to 'coaching_summaries'. "
        "The router must not be re-mounted. Check for a new include_router "
        "call or optional-router entry for coaching_summaries."
    )


# ---------------------------------------------------------------------------
# 4. Purge-manifest entries in account.py must still be present
# ---------------------------------------------------------------------------

def test_account_purge_manifest_has_coaching_summaries_collection():
    src = _read_file("routes", "account.py")
    assert "coaching_summaries" in src, (
        "'coaching_summaries' collection is missing from the purge manifest in "
        "backend/routes/account.py. This entry must be kept so historical user "
        "data is wiped on account deletion."
    )


def test_account_purge_manifest_has_coaching_summary_events_collection():
    src = _read_file("routes", "account.py")
    assert "coaching_summary_events" in src, (
        "'coaching_summary_events' collection is missing from the purge manifest "
        "in backend/routes/account.py. This entry must be kept so historical user "
        "data is wiped on account deletion."
    )

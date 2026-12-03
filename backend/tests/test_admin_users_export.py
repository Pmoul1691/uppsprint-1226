"""Regression tests for the admin users CSV export endpoint.

GET /api/admin/users/export must be admin-gated and must NEVER leak
credential/token fields — exclusion is by exact name AND substring pattern so
newly added secret-ish fields stay out by default.

Self-contained: drives the FastAPI app in-process via httpx.ASGITransport
against the local dev Mongo. Run with the dev harness so it never touches prod:

    env -u MONGO_URL python -m pytest tests/test_admin_users_export.py -q
"""
import csv
import io
import os

import httpx
import jwt as pyjwt
import pytest
import pytest_asyncio
from pymongo import MongoClient

from server import app  # noqa: E402
from db import MONGO_URL, DB_NAME  # noqa: E402

pytestmark = pytest.mark.asyncio(loop_scope="module")

JWT_SECRET = os.environ["JWT_SECRET"]

ADMIN_UID = "__csvexp_admin__"
PLAIN_UID = "__csvexp_plain__"
TEST_UIDS = [ADMIN_UID, PLAIN_UID]


def _hdr(uid):
    return {"Authorization": f"Bearer {pyjwt.encode({'user_id': uid}, JWT_SECRET, algorithm='HS256')}"}


@pytest.fixture(scope="module", autouse=True)
def _seed_and_cleanup():
    mc = MongoClient(MONGO_URL)
    users = mc[DB_NAME].users
    users.delete_many({"user_id": {"$in": TEST_UIDS}})
    users.insert_many([
        {
            "user_id": ADMIN_UID, "email": "csvexp-admin@test.local", "name": "Admin",
            "is_admin": True, "password_hash": "SENSITIVE_HASH",
            "google_access_token": "SENSITIVE_TOKEN", "session_secret_thing": "SENSITIVE_X",
            "created_at": "2026-08-01T00:00:00+00:00",
            "notifications": {"email": True},
        },
        {
            "user_id": PLAIN_UID, "email": "csvexp-plain@test.local",
            "name": 'Comma, "Quote"', "subscription_tier": "pro",
            "registration_utm": {"source": "x"},
            "bio": "=HYPERLINK(\"http://evil\")", "title": "+SUM(1)",
            "company": "-2+3", "occupation": "@cmd",
        },
    ])
    yield
    users.delete_many({"user_id": {"$in": TEST_UIDS}})
    mc.close()


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_requires_admin(client):
    r = await client.get("/api/admin/users/export")
    assert r.status_code == 401
    r = await client.get("/api/admin/users/export", headers=_hdr(PLAIN_UID))
    assert r.status_code == 403


async def test_csv_download_excludes_sensitive_fields(client):
    r = await client.get("/api/admin/users/export", headers=_hdr(ADMIN_UID))
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]

    body = r.text
    assert "SENSITIVE" not in body
    rows = list(csv.DictReader(io.StringIO(body)))
    header = rows[0].keys()
    for col in header:
        low = col.lower()
        assert "password" not in low and "token" not in low and "secret" not in low

    by_id = {row["user_id"]: row for row in rows if row.get("user_id") in TEST_UIDS}
    assert set(by_id) == set(TEST_UIDS)
    assert by_id[PLAIN_UID]["name"] == 'Comma, "Quote"'          # quoting survives round-trip
    assert '"source"' in by_id[PLAIN_UID]["registration_utm"]     # nested dict JSON-encoded
    assert by_id[ADMIN_UID]["notifications"] != ""

    # formula-leading values are neutralized with a quote prefix (Excel/Sheets)
    plain = by_id[PLAIN_UID]
    assert plain["bio"].startswith("'=")
    assert plain["title"].startswith("'+")
    assert plain["company"].startswith("'-")
    assert plain["occupation"].startswith("'@")

"""Sign-in-only Google tokens send users to the Tasks/Calendar connect step."""
import asyncio
from types import SimpleNamespace

import pytest

from services import google_scopes
from services.google_scopes import FEATURE_SCOPES, is_permission_error, missing_scope, scope_state

SIGN_IN = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile"
WITH_TASKS = SIGN_IN + " " + FEATURE_SCOPES["tasks"]


class FakeUsers:
    def __init__(self, doc=None):
        self.doc, self.updates = doc, []

    async def find_one(self, query, projection=None):
        return dict(self.doc) if self.doc else None

    async def update_one(self, query, update):
        self.updates.append((query, update))


def db_with(doc=None):
    return SimpleNamespace(users=FakeUsers(doc), google_tokens=FakeUsers(None))


def test_scope_state_reads_the_stored_grant():
    assert scope_state({"google_granted_scopes": SIGN_IN}, "tasks") is False
    assert scope_state({"google_granted_scopes": WITH_TASKS}, "tasks") is True
    assert scope_state({"google_granted_scopes": WITH_TASKS}, "calendar") is False
    assert scope_state({}, "tasks") is None  # older account: unknown


class HttpError(Exception):
    def __init__(self, status, content=b""):
        super().__init__(f"<HttpError {status}>")
        self.resp, self.content = SimpleNamespace(status=status), content


@pytest.mark.parametrize("err,expected", [
    (HttpError(403, b"Request had insufficient authentication scopes. insufficientPermissions"), True),
    (HttpError(401, b"invalid_grant"), True),
    (HttpError(403, b"rateLimitExceeded"), False),
    (HttpError(403, b"accessNotConfigured: API has not been used in project"), False),
    (HttpError(500, b"backend"), False),
    (ValueError("boom"), False),
])
def test_only_reconnectable_google_refusals_count(err, expected):
    assert is_permission_error(err) is expected


def test_older_token_scope_is_learned_once_and_saved(monkeypatch):
    class Resp:
        status_code = 200
        def json(self):
            return {"scope": SIGN_IN}

    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, url, params=None):
            assert url.endswith("/tokeninfo") and params == {"access_token": "tok"}
            return Resp()

    monkeypatch.setattr(google_scopes.httpx, "AsyncClient", Client)
    database = db_with()
    user = {"user_id": "u1", "google_access_token": "tok"}
    assert asyncio.run(missing_scope(database, user, "tasks")) is True
    (query, update), = database.users.updates
    assert query == {"user_id": "u1", "google_access_token": "tok"}
    assert update == {"$set": {"google_granted_scopes": SIGN_IN}}


def test_unknown_scope_never_blocks_when_google_cannot_say(monkeypatch):
    class Client:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, url, params=None):
            return SimpleNamespace(status_code=400, json=lambda: {"error": "invalid_token"})

    monkeypatch.setattr(google_scopes.httpx, "AsyncClient", Client)
    database = db_with()
    assert asyncio.run(missing_scope(database, {"user_id": "u1", "google_access_token": "old"}, "calendar")) is False
    assert database.users.updates == []


def test_plan_calendar_asks_to_connect_for_sign_in_only_token(monkeypatch):
    import services.sprint_plan_calendar as cal
    monkeypatch.setattr(cal, "db", db_with({
        "user_id": "u1", "google_access_token": "tok", "google_granted_scopes": SIGN_IN}))
    assert asyncio.run(cal.calendar_connected("u1")) is False
    monkeypatch.setattr(cal, "db", db_with({
        "user_id": "u1", "google_access_token": "tok",
        "google_granted_scopes": SIGN_IN + " " + FEATURE_SCOPES["calendar"]}))
    assert asyncio.run(cal.calendar_connected("u1")) is True

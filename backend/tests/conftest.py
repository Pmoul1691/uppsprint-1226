"""
Shared pytest fixtures for backend HTTP integration tests.

HARNESS PATTERN
===============
Authed HTTP tests (e.g. test_subscription_portal, test_billing_subscription,
test_promo_redeem, test_student_tier) need
a backend server that reads the SAME local MongoDB instance that the test fixtures
seed into.  The prod Backend API workflow connects to Atlas — so tests that seed
a user into local Mongo and then hit port 8000 get 401 "Invalid session" because
the user doesn't exist on Atlas.

Solution: this conftest spawns a *second* uvicorn instance on an available local port with
MONGO_URL explicitly removed from its environment.  db.py's dev guard then
kicks in and forces the server to use local mongod (mongodb://127.0.0.1:27017).
Tests seed into that same local instance, so auth works.

SAFETY GUARANTEE
================
The subprocess that runs the test server is built from a copy of the current
environment with MONGO_URL explicitly deleted *before* the process starts.
db.py's guard checks for ``REPLIT_DEPLOYMENT`` (the authoritative prod signal)
— not set in dev — so the server forces the local mongod URL and is
structurally incapable of connecting to Atlas.  The fixture asserts this at
startup.

Additionally, this conftest overrides the test-process MONGO_URL to
``mongodb://127.0.0.1:27017`` (explicit IPv4, required when running pymongo
from the agent shell where ``localhost`` resolves to IPv6 ::1 but mongod only
binds 127.0.0.1).

USAGE FOR NEW AUTHED TESTS
===========================
1. Do NOT define your own ``db`` fixture — use the one provided here.
2. Do NOT define your own ``BASE_URL`` at module level; it is inherited from
   the env this conftest sets before the test module is imported.
3. Tests use a fresh signing key shared with their local server. Do not import
   the app before this setup, or use a live session token in a fixture.

Run plain pytest from repo root or backend/; no env surgery is needed:
    cd backend && python -m pytest tests/test_promo_redeem.py -v

Keep seeded-user HTTP suites under this tests/ tree so this conftest is active.
"""
import os
import asyncio
import secrets
import weakref
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

import pytest
import requests
import pymongo
from pymongo import MongoClient
from pymongo.errors import ServerSelectionTimeoutError

# ---------------------------------------------------------------------------
# Module-level env setup — runs BEFORE test modules are imported/collected so
# module-level constants like ``BASE_URL`` in each test file pick up the right
# values.
# ---------------------------------------------------------------------------

# All HTTP tests talk to our local harness server, never a value inherited from
# a developer shell.  `setdefault` was unsafe here: a production URL exported
# by the shell could win before a legacy test module is imported.
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as _port_probe:
    _port_probe.bind(("127.0.0.1", 0))
    _HARNESS_PORT = _port_probe.getsockname()[1]
_HARNESS_URL = f"http://127.0.0.1:{_HARNESS_PORT}"
os.environ["REACT_APP_BACKEND_URL"] = _HARNESS_URL
# Trust only this disposable server's exact origin for OAuth URL construction.
# The application must never infer trust from the harness's Host header.
os.environ["GOOGLE_OAUTH_TRUSTED_ORIGINS"] = _HARNESS_URL
# Never mint a production-valid JWT, even when an old fixture reuses an actual
# account ID. This changes only the pytest process and its local child server.
_TEST_JWT_SECRET = "local-test-" + secrets.token_urlsafe(48)
os.environ["JWT_SECRET"] = _TEST_JWT_SECRET
_TEST_BLOG_KEY = "local-blog-" + secrets.token_urlsafe(32)
os.environ["BLOG_API_KEY"] = _TEST_BLOG_KEY

# Override MONGO_URL for the TEST PROCESS (pymongo fixtures) to use explicit
# IPv4 — ``localhost`` resolves to ::1 in the agent shell, but mongod only
# binds 127.0.0.1 (see shell-vs-workflow-netns.md).
# This env var is deliberately NOT forwarded to the uvicorn subprocess; db.py's
# dev guard sets its own URL independently.
os.environ["MONGO_URL"] = "mongodb://127.0.0.1:27017"

_LOCAL_MONGO_URL = "mongodb://127.0.0.1:27017"
# Every pytest process gets its own disposable database. Validation workflows
# run concurrently in Replit; sharing one local DB lets one suite's cleanup
# delete another suite's users or magic-link tokens mid-test.
_DB_NAME = f"ultradia_test_{_HARNESS_PORT}"
os.environ["DB_NAME"] = _DB_NAME
os.environ["DEV_MONGO_URL"] = _LOCAL_MONGO_URL
_OUTBOUND_PROVIDER_ENV = (
    "RESEND_API_KEY",
    "RESEND_FULL_API_KEY",
    "RESEND_WEBHOOK_SECRET",
    "STRIPE_API_KEY",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_API_KEY",
    "TWILIO_AUTH_TOKEN",
    "ADMIN_LOGIN_ALERT_PHONE",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "TWILIO_PHONE_NUMBER",
    "GOOGLE_CLIENT_SECRET",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "EMERGENT_LLM_KEY",
    "AI_INTEGRATIONS_OPENAI_API_KEY",
    "AI_INTEGRATIONS_ANTHROPIC_API_KEY",
    # The loopback managed gateway accepts a placeholder key. Removing only
    # its key still permits billed model calls when its base URL is inherited.
    "AI_INTEGRATIONS_OPENAI_BASE_URL",
    "AI_INTEGRATIONS_ANTHROPIC_BASE_URL",
    "REPL_IDENTITY",
    "WEB_REPL_RENEWAL",
    "REPLIT_CONNECTORS_HOSTNAME",
)

# Only this pytest process is changed. Never let an imported legacy test use
# workspace provider credentials, even outside the HTTP harness subprocess.
for _provider_env_name in _OUTBOUND_PROVIDER_ENV:
    os.environ.pop(_provider_env_name, None)
# OAuth URL construction needs a client ID, but never the workspace's value.
_TEST_GOOGLE_CLIENT_ID = "local-test-client"
os.environ["GOOGLE_CLIENT_ID"] = _TEST_GOOGLE_CLIENT_ID

_REAL_SOCKET_CONNECT = socket.socket.connect


def _local_only_socket_connect(sock, address):
    """Allow local test services and IPC, never external provider traffic."""
    if sock.family in (socket.AF_INET, socket.AF_INET6):
        host = address[0]
        if host not in ("localhost", "127.0.0.1", "::1"):
            raise OSError("External network is disabled in backend tests; mock the provider.")
    return _REAL_SOCKET_CONNECT(sock, address)


socket.socket.connect = _local_only_socket_connect

# Legacy tests sometimes construct their own client after loading backend/.env,
# including with override=True.  Keep those clients local too: conftest is loaded
# before test modules are imported, so replacing the package-level constructors
# makes ``from pymongo import MongoClient`` and Motor's delegate both safe.
_REAL_MONGO_CLIENT = MongoClient


def _local_only_mongo_client(*args, **kwargs):
    if args:
        args = (_LOCAL_MONGO_URL, *args[1:])
    else:
        kwargs["host"] = _LOCAL_MONGO_URL
    return _REAL_MONGO_CLIENT(*args, **kwargs)


pymongo.MongoClient = _local_only_mongo_client
MongoClient = _local_only_mongo_client

try:
    import motor.motor_asyncio

    _REAL_MOTOR_CLIENT = motor.motor_asyncio.AsyncIOMotorClient
    _REAL_MOTOR_CLOSE = _REAL_MOTOR_CLIENT.close
    _SHARED_TEST_MOTOR_CLIENTS = weakref.WeakValueDictionary()

    def _test_motor_loop(self):
        # Motor normally caches a loop for a long-running server. Pytest uses
        # several loops and TestClient threads. Its PyMongo delegate is
        # thread-safe; schedule each test operation on the currently active loop.
        try:
            return asyncio.get_running_loop()
        except RuntimeError:
            return asyncio.get_event_loop()

    _REAL_MOTOR_CLIENT.get_io_loop = _test_motor_loop

    def _test_motor_close(self):
        # Several TestClient contexts exercise application shutdown in one
        # pytest process. The session owns the imported db.py client, not any
        # individual context. Independent clients still close normally.
        if id(self) not in _SHARED_TEST_MOTOR_CLIENTS:
            _REAL_MOTOR_CLOSE.__get__(self, type(self))()

    _REAL_MOTOR_CLIENT.close = _test_motor_close

    def _local_only_motor_client(*args, **kwargs):
        if args:
            args = (_LOCAL_MONGO_URL, *args[1:])
        else:
            kwargs["host"] = _LOCAL_MONGO_URL
        client = _REAL_MOTOR_CLIENT(*args, **kwargs)
        if Path(sys._getframe(1).f_code.co_filename).name == "db.py":
            _SHARED_TEST_MOTOR_CLIENTS[id(client)] = client
        return client

    motor.motor_asyncio.AsyncIOMotorClient = _local_only_motor_client
except ImportError:
    pass


def pytest_sessionfinish(session, exitstatus):
    for client in list(globals().get("_SHARED_TEST_MOTOR_CLIENTS", {}).values()):
        _REAL_MOTOR_CLOSE.__get__(client, type(client))()


@pytest.fixture(autouse=True)
def _legacy_current_event_loop(request):
    # A small number of old synchronous suites construct Motor futures before
    # calling their module's persistent-loop runner.
    loop = getattr(request.module, "_loop", None)
    if isinstance(loop, asyncio.AbstractEventLoop) and not loop.is_closed():
        asyncio.set_event_loop(loop)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def local_member_factory(db):
    """Seed members in the same disposable database used by the HTTP server."""
    from http_members import LocalMembers
    members = LocalMembers(db)
    try:
        yield members.create
    finally:
        members.cleanup()

def _local_mongod_is_up(timeout_ms: int = 4000) -> bool:
    """Return True iff local mongod is reachable at 127.0.0.1:27017."""
    try:
        c = MongoClient(_LOCAL_MONGO_URL, serverSelectionTimeoutMS=timeout_ms)
        c.admin.command("ping")
        c.close()
        return True
    except ServerSelectionTimeoutError:
        return False


def _build_subprocess_env(source_env):
    """Return a local-only environment for the harness uvicorn process."""
    subprocess_env = dict(source_env)
    subprocess_env.pop("MONGO_URL", None)
    subprocess_env.pop("REPLIT_DEPLOYMENT", None)
    subprocess_env["DEV_MONGO_URL"] = _LOCAL_MONGO_URL
    subprocess_env["JWT_SECRET"] = _TEST_JWT_SECRET
    subprocess_env["BLOG_API_KEY"] = _TEST_BLOG_KEY
    for env_name in _OUTBOUND_PROVIDER_ENV:
        subprocess_env.pop(env_name, None)
    subprocess_env["GOOGLE_CLIENT_ID"] = _TEST_GOOGLE_CLIENT_ID
    subprocess_env["GOOGLE_OAUTH_TRUSTED_ORIGINS"] = _HARNESS_URL
    subprocess_env["ADMIN_LOGIN_SMS_ALERTS"] = "false"
    subprocess_env["ADMIN_SIGNUP_ALERTS"] = "false"

    assert "MONGO_URL" not in subprocess_env
    assert subprocess_env["DEV_MONGO_URL"] == _LOCAL_MONGO_URL
    assert "REPLIT_DEPLOYMENT" not in subprocess_env
    return subprocess_env


def _wait_for_server(url: str, timeout: float = 30.0, interval: float = 0.5) -> bool:
    """Poll GET *url* until 200 or timeout. Returns True on success."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            r = requests.get(url, timeout=2)
            if r.status_code < 500:
                return True
        except requests.RequestException:
            pass
        time.sleep(interval)
    return False


def _index_setup_state(database_name: str):
    """Return the mandatory safety indexes required by HTTP regression suites."""
    client = MongoClient(_LOCAL_MONGO_URL, serverSelectionTimeoutMS=1500)
    try:
        db = client[database_name]

        def has_index(collection, key, *, unique=False, ttl=None):
            for spec in collection.list_indexes():
                if list(spec.get("key", {}).items()) != key:
                    continue
                if unique and not spec.get("unique"):
                    continue
                if ttl is not None and spec.get("expireAfterSeconds") != ttl:
                    continue
                return True
            return False

        required = {
            "magic_email_tokens.expires_at TTL": has_index(
                db.magic_email_tokens, [("expires_at", 1)], ttl=0
            ),
            "project_apply_operations (user_id, apply_id) unique": has_index(
                db.project_apply_operations,
                [("user_id", 1), ("apply_id", 1)],
                unique=True,
            ),
            "commitments Project Apply action key unique": has_index(
                db.commitments,
                [
                    ("user_id", 1),
                    ("project_apply_id", 1),
                    ("project_action_index", 1),
                ],
                unique=True,
            ),
            "active project-name uniqueness": has_index(
                db.projects, [("user_id", 1), ("name_key", 1)], unique=True
            ),
        }
        return not [label for label, ready in required.items() if not ready], [
            label for label, ready in required.items() if not ready
        ]
    finally:
        client.close()


def _read_startup_log(log_file) -> str:
    log_file.flush()
    log_file.seek(0)
    return log_file.read().decode(errors="replace")


# ---------------------------------------------------------------------------
# Session-scoped server fixture — starts a dedicated local uvicorn instance.
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def local_test_server():
    """
    Start a uvicorn server on an available local port backed by local MongoDB.

    SAFETY:
    - MONGO_URL is removed from the subprocess environment, so db.py's dev
      guard forces it to mongodb://127.0.0.1:27017.
    - We assert this before yielding.
    - We assert local mongod is reachable first; if not, we fail loudly
      rather than silently falling back to any remote target.
    """
    # 1. Hard-check: local mongod must be up before we seed anything.
    if not _local_mongod_is_up():
        pytest.fail(
            "Local mongod is not reachable at 127.0.0.1:27017.\n"
            "Start the MongoDB workflow first:  WorkflowsRestart('MongoDB')\n"
            "Refusing to run — tests would 401 and we would NOT write to Atlas."
        )

    # 2. Build subprocess env: copy current env, DELETE MONGO_URL so db.py's
    #    dev guard takes over and points the server at local mongod. Remove
    #    outbound-provider credentials too: HTTP regressions may exercise a
    #    sign-in request or billing failure path, but must never deliver email,
    #    create a Stripe object, or contact a live provider.
    subprocess_env = _build_subprocess_env(os.environ)

    # STRUCTURAL SAFETY ASSERTIONS — the subprocess env must not carry Atlas
    # access or credentials for providers that can produce external side effects.
    assert "MONGO_URL" not in subprocess_env, (
        "BUG: MONGO_URL leaked into test-server subprocess env — "
        "this would connect the test server to prod Atlas."
    )
    assert subprocess_env.get("DEV_MONGO_URL") == _LOCAL_MONGO_URL, (
        "BUG: DEV_MONGO_URL is not pinned to local mongod — "
        "the test server could select a remote database."
    )
    leaked_provider_keys = sorted(
        env_name for env_name in _OUTBOUND_PROVIDER_ENV if subprocess_env.get(env_name)
    )
    assert not leaked_provider_keys, (
        "BUG: outbound provider credentials leaked into the test-server "
        f"subprocess: {', '.join(leaked_provider_keys)}"
    )

    # 3. Locate backend/ directory (conftest lives in backend/tests/).
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    # 4. Start uvicorn on the harness port.
    startup_log = tempfile.TemporaryFile()
    proc = subprocess.Popen(
        [
            sys.executable, "-m", "uvicorn",
            "server:app",
            "--host", "127.0.0.1",
            "--port", str(_HARNESS_PORT),
            "--workers", "1",
            "--log-level", "warning",
        ],
        cwd=backend_dir,
        env=subprocess_env,
        # Never leave a PIPE undrained: startup index creation logs can exceed
        # the OS pipe buffer and otherwise block the fire-and-forget index task.
        stdout=startup_log,
        stderr=subprocess.STDOUT,
    )

    # 5. Wait for server to be healthy.
    health_url = f"{_HARNESS_URL}/api/health"
    ready = _wait_for_server(health_url, timeout=40.0)

    if not ready:
        proc.terminate()
        try:
            proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
        output = _read_startup_log(startup_log)
        startup_log.close()
        pytest.fail(
            f"Test server on port {_HARNESS_PORT} did not become healthy within 40s.\n"
            f"Startup output:\n{output}"
        )

    # Health can be served before the background index task completes. Require
    # the exact indexes that guard Project Apply and magic-link expiry before
    # handing the server to tests; a failed index task is never treated as ready.
    index_deadline = time.monotonic() + 40.0
    index_ready, missing_indexes = _index_setup_state(_DB_NAME)
    while not index_ready and time.monotonic() < index_deadline and proc.poll() is None:
        time.sleep(0.25)
        index_ready, missing_indexes = _index_setup_state(_DB_NAME)
    if not index_ready:
        proc.terminate()
        try:
            proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()
        output = _read_startup_log(startup_log)
        startup_log.close()
        pytest.fail(
            "Test server became healthy, but mandatory database indexes did not "
            f"initialize: {missing_indexes}.\nStartup output:\n{output}"
        )

    yield _HARNESS_URL

    # 6. Teardown.
    proc.terminate()
    try:
        proc.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.communicate()
    cleanup_client = MongoClient(_LOCAL_MONGO_URL)
    cleanup_client.drop_database(_DB_NAME)
    cleanup_client.close()
    startup_log.close()


# ---------------------------------------------------------------------------
# Shared db fixture — provides a pymongo Database backed by local Mongo.
# Every authed test module that needs to seed users should use this fixture
# instead of defining its own.
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def db(local_test_server):  # noqa: F811 — intentional override for authed suites
    """
    PyMongo Database handle pointing at local mongod (127.0.0.1:27017).

    Depends on ``local_test_server`` so the harness server is guaranteed to be
    running and connected to the same local Mongo before any seeding occurs.
    """
    client = MongoClient(_LOCAL_MONGO_URL)
    yield client[_DB_NAME]
    client.close()


@pytest.fixture
def local_browser_proxy(local_test_server, tmp_path):
    """Pin both browser upstreams locally; outlive every browser callback."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        frontend = f"http://127.0.0.1:{probe.getsockname()[1]}"
    env = _build_subprocess_env(os.environ)
    env.update(LOCAL_JOURNEY_API=local_test_server, LOCAL_JOURNEY_FRONTEND=frontend)
    ready_file = tmp_path / "proxy-origin"
    script = Path(__file__).resolve().parents[2] / "frontend/tests/authenticated/local-journey-proxy.cjs"
    with tempfile.TemporaryFile() as log:
        proc = subprocess.Popen(
            ["node", str(script), str(ready_file)], env=env,
            stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            deadline = time.monotonic() + 10
            while not ready_file.exists() and proc.poll() is None and time.monotonic() < deadline:
                time.sleep(0.05)
            assert ready_file.exists(), "Local browser proxy failed to start"
            yield {**env, "LOCAL_JOURNEY_ORIGIN": ready_file.read_text()}
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


@pytest.fixture
def retired_fub_client():
    """Exercise retired routes without starting schedulers or using a key."""
    from fastapi.testclient import TestClient
    from server import app
    assert not any(
        getattr(route, "path", "").startswith("/api/integrations/fub")
        or getattr(route, "path", "") == "/api/webhooks/fub"
        for route in app.routes
    ), "The retired CRM router was mounted again."
    client = TestClient(app)
    yield client
    client.close()


@pytest.fixture(scope="module", autouse=True)
def legacy_http_member(request):
    """Replace old alpha snapshot credentials with a disposable real member.

    This is deliberately limited to named historical HTTP suites. Pure unit
    suites must not start a server, and invalid-token tests keep their literals.
    """
    module = request.module
    snapshots = {
        "test_alpha_final", "test_alpha_launch_verification",
        "test_community_api",
        "test_new_features", "test_new_features_v3",
    }
    helper_suites = {
        "test_coworking", "test_sprint_rooms", "test_sprint_syncs",
        "test_scheduled_rooms", "test_scheduled_rooms_public",
        "test_daily_analysis_and_ab", "test_iter76_supplemental",
        "test_community_feed", "test_iter84_favorites_categories_onboarding",
        "test_demo_mode", "test_demo_data", "test_hot_leads_seed_circles",
        "test_subscription_cancel", "test_posts_api",
        "test_stripe_health_and_testimonials", "test_iter85_featured_livecount_notify",
        "test_sprint_windows_dedup",
        "test_rooms_discover",
    }
    name = module.__name__.rsplit(".", 1)[-1]
    if name not in snapshots | helper_suites:
        yield
        return
    import jwt
    create = request.getfixturevalue("local_member_factory")
    patch = pytest.MonkeyPatch()
    if name in snapshots:
        member = create()
        for token_name in ("TEST_SESSION_TOKEN", "PRO_SESSION_TOKEN"):
            if hasattr(module, token_name):
                patch.setattr(module, token_name, member["token"])
        if hasattr(module, "TEST_USER_ID"):
            patch.setattr(module, "TEST_USER_ID", member["user_id"])
        if hasattr(module, "PRO_USER_ID"):
            patch.setattr(module, "PRO_USER_ID", member["user_id"])
        if name in {"test_new_features", "test_new_features_v3"}:
            from uuid import uuid4
            database = request.getfixturevalue("db")
            circle_id = f"messages_test_{uuid4().hex}"
            patch.setattr(module, "TEST_CIRCLE_ID", circle_id)
            database.circles.insert_one({
                "circle_id": circle_id, "owner_id": member["user_id"],
                "name": "Local messaging Circle", "status": "active", "max_members": 8,
            })
            database.circle_memberships.insert_one({
                "membership_id": uuid4().hex, "circle_id": circle_id,
                "user_id": member["user_id"], "role": "owner", "status": "active",
            })
    else:
        # These older suites already sign real JWTs, but assumed matching
        # database members existed. Seed precisely their declared principals.
        # Invalid-token tests and non-default principals are not altered.
        seeded = set()
        import inspect
        admin_helpers = {
            "_admin_token", "admin_token", "generate_admin_token",
            "generate_jwt_token", "get_auth_token",
        }
        for helper_name in (
            "_token", "_admin_token", "_no_team_token", "generate_jwt_token",
            "get_auth_token", "admin_token", "nonadmin_token",
            "generate_admin_token",
        ):
            helper = getattr(module, helper_name, None)
            if helper is None:
                continue
            claims = jwt.decode(
                inspect.unwrap(helper)(), os.environ["JWT_SECRET"], algorithms=["HS256"],
            )
            if claims["user_id"] not in seeded:
                create(
                    user_id=claims["user_id"],
                    email=claims.get("email") or (
                        getattr(module, "ADMIN_EMAIL", None) if helper_name in admin_helpers else None
                    ),
                    is_admin=(
                        helper_name in admin_helpers
                        or name == "test_iter85_featured_livecount_notify"
                    ),
                )
                seeded.add(claims["user_id"])
        if name == "test_sprint_syncs":
            from uuid import uuid4
            database = request.getfixturevalue("db")
            owner_id = jwt.decode(
                module._token(), os.environ["JWT_SECRET"], algorithms=["HS256"],
            )["user_id"]
            recipient = create(notifications={"sprint_sync": False})
            team_id = f"sync_test_{uuid4().hex}"
            database.teams.insert_one({
                "team_id": team_id, "name": "Local sync team", "status": "active",
                "owner_user_id": owner_id,
                "member_user_ids": [owner_id, recipient["user_id"]],
            })
            database.users.update_many(
                {"user_id": {"$in": [owner_id, recipient["user_id"]]}},
                {"$set": {"team_id": team_id}},
            )
        if name == "test_community_feed":
            from uuid import uuid4
            database = request.getfixturevalue("db")
            circle_id = f"feed_test_{uuid4().hex}"
            database.circles.insert_one({
                "circle_id": circle_id, "owner_id": module.USER_ID,
                "name": "Local feed Circle", "status": "active", "max_members": 8,
            })
            database.circle_memberships.insert_one({
                "membership_id": uuid4().hex, "circle_id": circle_id,
                "user_id": module.USER_ID, "role": "owner", "status": "active",
            })
        if name == "test_demo_data":
            import requests
            response = requests.post(
                f"{_HARNESS_URL}/api/demo/generate",
                headers={"Authorization": f"Bearer {module.get_auth_token()}"},
                timeout=15,
            )
            assert response.status_code == 200, "Local demo setup failed."
    try:
        yield
    finally:
        patch.undo()

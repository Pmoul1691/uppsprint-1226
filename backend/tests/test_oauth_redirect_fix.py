"""
Regression test for the mobile-Safari 502 bug where Google OAuth callback emitted
a Location header of //auth?error=session_expired (protocol-relative URL with
'auth' as hostname) when session cookies were blocked.

Fix: callbacks use a fully-qualified approved origin, never '/'.
Request headers can select an approved origin but cannot establish trust.
"""
import pytest
import os
import urllib.parse
import httpx

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8000"


@pytest.fixture(scope="module", autouse=True)
def _start_local_server(local_test_server):
    """Ensure this HTTP regression suite has its isolated local backend."""
    yield local_test_server


def _follow_one_redirect(path: str) -> tuple[int, str]:
    """Hit a backend path that we expect to 30x and return (status_code, location_header)."""
    with httpx.Client(follow_redirects=False, timeout=10.0) as client:
        r = client.get(f"{BASE_URL}{path}")
    return r.status_code, r.headers.get("location", "")


@pytest.mark.parametrize("path", [
    "/api/auth/google/callback",
    "/api/auth/google/callback?code=bogus&state=missing",
    "/api/auth/google/callback?error=access_denied",
    "/api/auth/google/callback?error=access_denied&error_description=user_canceled",
])
def test_oauth_callback_emits_absolute_redirect(path):
    status, location = _follow_one_redirect(path)
    assert status in {302, 307}, f"Expected redirect, got {status} for {path}"
    assert location, f"Empty Location header for {path}"
    
    # Critical check: must be a fully-qualified URL, never start with '//' or just '/'.
    assert location.startswith(("http://", "https://")), (
        f"FATAL — protocol-relative or relative redirect on path {path}: '{location}'. "
        f"This causes mobile browsers to interpret 'auth' as a hostname and triggers "
        f"a 502 at the proxy layer."
    )
    
    # Sanity: the resulting URL should parse to a real host
    parsed = urllib.parse.urlparse(location)
    assert parsed.scheme in {"http", "https"}, f"Bad scheme: {parsed.scheme}"
    assert parsed.netloc, f"No host in redirect: {location}"
    assert parsed.path.startswith("/auth"), f"Expected /auth path, got: {parsed.path}"


def test_oauth_start_includes_absolute_redirect_uri():
    """The OAuth start endpoint must include a fully-qualified redirect_uri in the Google URL."""
    status, location = _follow_one_redirect("/api/oauth/start/google")
    assert status in {302, 307}
    assert location.startswith("https://accounts.google.com/")
    
    parsed = urllib.parse.urlparse(location)
    qs = urllib.parse.parse_qs(parsed.query)
    redirect_uri = qs.get("redirect_uri", [""])[0]
    # This fixture explicitly trusts its disposable HTTP loopback origin.
    # Public HTTPS and hostile-header behavior are covered by the origin tests.
    expected = f"{BASE_URL.rstrip('/')}/api/auth/google/callback"
    assert redirect_uri == expected, f"Expected local callback {expected}, got: {redirect_uri}"


@pytest.mark.parametrize(
    ("path", "required_scope", "forbidden_scopes"),
    [
        (
            "/api/oauth/start/google",
            "openid",
            {
                "https://www.googleapis.com/auth/calendar",
                "https://www.googleapis.com/auth/tasks",
                "https://www.googleapis.com/auth/gmail.metadata",
                "https://www.googleapis.com/auth/contacts.readonly",
            },
        ),
        (
            "/api/oauth/start/google?purpose=calendar",
            "https://www.googleapis.com/auth/calendar",
            {
                "https://www.googleapis.com/auth/tasks",
                "https://www.googleapis.com/auth/gmail.metadata",
                "https://www.googleapis.com/auth/contacts.readonly",
            },
        ),
        (
            "/api/oauth/start/google?purpose=tasks",
            "https://www.googleapis.com/auth/tasks",
            {
                "https://www.googleapis.com/auth/calendar",
                "https://www.googleapis.com/auth/gmail.metadata",
                "https://www.googleapis.com/auth/contacts.readonly",
            },
        ),
        (
            "/api/oauth/start/google?purpose=people",
            "https://www.googleapis.com/auth/gmail.metadata",
            {
                "https://www.googleapis.com/auth/calendar",
                "https://www.googleapis.com/auth/tasks",
            },
        ),
    ],
)
def test_oauth_scopes_are_feature_specific(path, required_scope, forbidden_scopes):
    status, location = _follow_one_redirect(path)
    assert status in {302, 307}
    query = urllib.parse.parse_qs(urllib.parse.urlparse(location).query)
    scopes = set(query.get("scope", [""])[0].split())

    assert {"openid", "email", "profile"} <= scopes
    assert required_scope in scopes
    assert scopes.isdisjoint(forbidden_scopes)

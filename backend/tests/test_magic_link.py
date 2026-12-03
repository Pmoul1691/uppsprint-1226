"""Backend tests for the email magic-link authentication flow.

All requests run through the shared local HTTP harness.  The fixture forces
local MongoDB and removes outbound-provider credentials from the server process,
so these tests cannot create members or send email in a production environment.
"""
import os
import re
import secrets
import time
import jwt
import requests
import pytest
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
JWT_SECRET = os.environ["JWT_SECRET"]

# Ensure the local harness server starts even for requests that do not seed
# data. The shared ``db`` fixture is the only MongoDB access in this module.
pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.mark.parametrize("destination", [
    "javascript:alert(document.domain)",
    "//evil.example/steal",
    "data:text/html,bad",
    "https://upsprint.io.evil.example/steal",
])
def test_final_destination_rejects_non_http_and_lookalike_origins(destination):
    from routes.magic_link import _safe_final_destination

    assert _safe_final_destination(destination, "https://oneday.upsprint.io") == "/app"


def test_final_destination_allows_oneday_invite_path_and_origin():
    from routes.magic_link import _safe_final_destination

    path = "/mentor/safe-token"
    absolute = "https://oneday.upsprint.io/mentor/safe-token"
    assert _safe_final_destination(path, "https://oneday.upsprint.io") == path
    assert _safe_final_destination(absolute, "https://oneday.upsprint.io") == absolute


def test_sober_founders_destination_is_an_exact_trusted_origin():
    from routes.magic_link import _safe_final_destination
    url = "https://soberfounders.upsprint.io/group-spaces/group_space_sober-productivity-group"
    assert _safe_final_destination(url, "https://upsprint.io") == url
    for unsafe in (
        "https://soberfounders.upsprint.io.evil.example/",
        "https://soberfounders.upsprint.io:444/",
        "http://soberfounders.upsprint.io/",
        "https://attacker@soberfounders.upsprint.io/",
    ):
        assert _safe_final_destination(unsafe, "https://upsprint.io") == "/app"


@pytest.mark.parametrize("host", ["soberfounders.upsprint.io", "fultongrace.upsprint.io", "oneday.upsprint.io"])
def test_partner_email_handoff_authenticates_on_destination_origin_once(db, host):
    from urllib.parse import urlsplit, parse_qs
    email = f"test_{host.split('.')[0]}_handoff@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
        "final_destination": f"https://{host}/group-spaces/group_space_sober-productivity-group" if host.startswith("soberfounders.") else f"https://{host}/join?program=fulton-grace",
    })
    url = f"{BASE_URL}/api/auth/email-link/consume/{_mint(email, nonce)}"
    response = requests.get(url, allow_redirects=False)
    assert response.status_code == 302
    destination = urlsplit(response.headers["location"])
    assert destination.netloc == host
    assert destination.path == "/auth/callback"
    assert not destination.query
    handoff = parse_qs(destination.fragment)
    assert set(handoff) == {"code"}
    exchange = requests.post(f"{BASE_URL}/api/auth/handoff",
                             json={"code": handoff["code"][0]},
                             headers={"Origin": f"https://{host}"})
    assert exchange.status_code == 200
    result = exchange.json()
    assert result["auth_method"] == "magic_link"
    assert result["is_new_user"] is True
    expected_path = "/group-spaces/group_space_sober-productivity-group" if host.startswith("soberfounders.") else "/join?program=fulton-grace"
    assert result["next_path"] == expected_path
    session = jwt.decode(result["token"], JWT_SECRET, algorithms=["HS256"])
    assert session["email"] == email
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert requests.post(f"{BASE_URL}/api/auth/handoff",
                         json={"code": handoff["code"][0]},
                         headers={"Origin": f"https://{host}"}).status_code == 401
    retry = requests.get(url, allow_redirects=False)
    assert "token=" not in retry.headers.get("location", "")


@pytest.fixture(autouse=True)
def _cleanup(db):
    yield
    test_users = list(db.users.find(
        {"email": {"$regex": "^test_"}},
        {"_id": 0, "user_id": 1},
    ))
    test_user_ids = [row["user_id"] for row in test_users if row.get("user_id")]
    db.magic_email_tokens.delete_many({"email": {"$regex": "^test_"}})
    if test_user_ids:
        db.oneday_memberships.delete_many({"user_id": {"$in": test_user_ids}})
    db.users.delete_many({"email": {"$regex": "^test_"}})
    db.login_attempts.delete_many({"email": {"$regex": "^test_"}})


def _mint(email, nonce, exp_minutes=15):
    return jwt.encode({
        "email": email, "nonce": nonce, "magic_email": True,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=exp_minutes),
    }, JWT_SECRET, algorithm="HS256")


# 1. Request returns 200 with correct shape
def test_request_returns_200_with_shape():
    email = "test_req1@example.com"
    r = requests.post(f"{BASE_URL}/api/auth/email-link/request", json={"email": email})
    assert r.status_code == 200
    d = r.json()
    assert d["ok"] is True
    assert "message" in d and "dispatched" in d


# 2. Invalid email returns 422
def test_request_invalid_email_422():
    r = requests.post(f"{BASE_URL}/api/auth/email-link/request", json={"email": "not-an-email"})
    assert r.status_code == 422


# 3. Email normalized to lowercase + token row created
def test_request_normalizes_and_persists(db):
    mixed = "test_NormCase@Example.COM"
    requests.post(f"{BASE_URL}/api/auth/email-link/request", json={"email": mixed})
    row = db.magic_email_tokens.find_one({"email": mixed.lower()})
    assert row is not None
    assert row["status"] == "unused"


# 4. Rate limit: 6th request -> dispatched=false, no new row
def test_rate_limit_blocks_sixth(db):
    email = "test_rate@example.com"
    # Seed 5 fresh rows
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_many([{
        "email": email, "nonce": secrets.token_urlsafe(16),
        "status": "unused", "created_at": now,
        "expires_at": now + timedelta(minutes=15),
    } for _ in range(5)])
    before = db.magic_email_tokens.count_documents({"email": email})
    r = requests.post(f"{BASE_URL}/api/auth/email-link/request", json={"email": email})
    assert r.status_code == 200
    assert r.json()["dispatched"] is False
    after = db.magic_email_tokens.count_documents({"email": email})
    assert after == before  # no new row inserted


# 5. Consume with invalid token -> 307 redirect to /auth?magic_error=invalid
def test_consume_invalid_token_redirects():
    r = requests.get(f"{BASE_URL}/api/auth/email-link/consume/not-a-jwt",
                     allow_redirects=False)
    assert r.status_code == 307
    assert "magic_error=invalid" in r.headers.get("location", "")


# 6. Consume valid token -> 200 HTML with bootstrap
def test_consume_valid_returns_bootstrap_html(db):
    email = "test_consume@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
        "final_destination": "/app",
    })
    token = _mint(email, nonce)
    r = requests.get(f"{BASE_URL}/api/auth/email-link/consume/{token}",
                     allow_redirects=False)
    assert r.status_code == 200
    assert "Signing you in" in r.text
    assert "localStorage.setItem('ultradia-token'" in r.text


# 7. Second consume -> already_used_or_expired redirect
def test_consume_twice_already_used(db):
    email = "test_twice@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
    })
    token = _mint(email, nonce)
    r1 = requests.get(f"{BASE_URL}/api/auth/email-link/consume/{token}",
                      allow_redirects=False)
    assert r1.status_code == 200
    r2 = requests.get(f"{BASE_URL}/api/auth/email-link/consume/{token}",
                      allow_redirects=False)
    assert r2.status_code == 307
    assert "already_used_or_expired" in r2.headers.get("location", "")


# 8. New user created via magic link
def test_consume_creates_new_user(db):
    email = "test_newuser@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
    })
    token = _mint(email, nonce)
    requests.get(f"{BASE_URL}/api/auth/email-link/consume/{token}",
                 allow_redirects=False)
    user = db.users.find_one({"email": email})
    assert user is not None
    assert user["auth_type"] == "magic_link"
    assert user["auth_methods"] == ["magic_link"]
    assert user["subscription_tier"] == "free"
    assert user["subscription_status"] == "active"
    assert user.get("trial_expires_at") is None


# 9. Existing google user gets auth_methods extended
def test_consume_links_existing_google_user(db):
    email = "test_google_link@example.com"
    db.users.insert_one({
        "user_id": "user_test_gl", "email": email,
        "auth_type": "google", "auth_methods": ["google"],
        "subscription_tier": "active",
    })
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email, "nonce": nonce, "status": "unused",
        "created_at": now, "expires_at": now + timedelta(minutes=15),
    })
    token = _mint(email, nonce)
    r = requests.get(f"{BASE_URL}/api/auth/email-link/consume/{token}",
                     allow_redirects=False)
    assert r.status_code == 200
    user = db.users.find_one({"email": email})
    assert user["auth_type"] == "google"  # unchanged
    assert "google" in user["auth_methods"]
    assert "magic_link" in user["auth_methods"]


def test_fresh_oneday_magic_link_then_explicit_code_free_join(db):
    email = "test_oneday_activation@example.com"
    nonce = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    db.magic_email_tokens.insert_one({
        "email": email,
        "nonce": nonce,
        "status": "unused",
        "created_at": now,
        "expires_at": now + timedelta(minutes=15),
        "final_destination": "/oneday",
    })

    response = requests.get(
        f"{BASE_URL}/api/auth/email-link/consume/{_mint(email, nonce)}",
        allow_redirects=False,
        timeout=15,
    )
    assert response.status_code == 200, response.text
    assert 'window.location.replace("/oneday")' in response.text
    match = re.search(
        r"localStorage\.setItem\('ultradia-token', '([^']+)'\)",
        response.text,
    )
    assert match, response.text
    headers = {"Authorization": f"Bearer {match.group(1)}"}

    signed_in_user = db.users.find_one({"email": email})
    assert signed_in_user
    assert db.oneday_memberships.find_one({
        "user_id": signed_in_user["user_id"],
    }) is None
    joined = requests.post(
        f"{BASE_URL}/api/oneday/join",
        headers=headers,
        timeout=15,
    )
    assert joined.status_code == 200, joined.text
    current_user = requests.get(
        f"{BASE_URL}/api/auth/me",
        headers=headers,
        timeout=15,
    )
    assert current_user.status_code == 200, current_user.text
    assert current_user.json()["oneday_cohort_member"] is True
    membership = db.oneday_memberships.find_one({
        "user_id": current_user.json()["user_id"],
        "status": "active",
    })
    assert membership and membership["role"] == "student"


# 10. TTL index exists on expires_at
def test_ttl_index_exists(db):
    deadline = time.monotonic() + 10
    ttl = []
    while time.monotonic() < deadline and not ttl:
        indexes = list(db.magic_email_tokens.list_indexes())
        ttl = [i for i in indexes if i.get("expireAfterSeconds") is not None
               and "expires_at" in i.get("key", {})]
        if not ttl:
            time.sleep(0.1)
    assert len(ttl) >= 1


# 11. Regression: Google OAuth start still 307s to accounts.google.com
def test_google_oauth_start_still_redirects():
    r = requests.get(f"{BASE_URL}/api/oauth/start/google",
                     allow_redirects=False)
    assert r.status_code in (302, 307)
    assert "accounts.google.com" in r.headers.get("location", "")

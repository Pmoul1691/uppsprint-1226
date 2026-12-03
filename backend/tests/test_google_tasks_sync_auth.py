"""Unit tests for the Google Tasks reconnect-detection classifier.

`_is_auth_error` decides whether a persistent 4xx from the Google Tasks API means
the user must re-consent (revoked token or missing Tasks scope) versus a transient
or non-user-fixable error. It is the crux of the Focus-room one-tap reconnect — a
false positive loops a working user through consent for nothing, a false negative
leaves tasks silently un-synced — so its behavior is pinned here. Pure function:
no DB/HTTP, safe to import directly.
"""
from services.google_tasks_sync import _is_auth_error, _should_skip


class _Resp:
    """Minimal stand-in: _is_auth_error only reads .status_code and .text."""

    def __init__(self, status_code, text=""):
        self.status_code = status_code
        self.text = text


def test_401_is_auth_error():
    # Revoked/dead token that a refresh could not fix -> reconnect.
    assert _is_auth_error(_Resp(401, "invalid authentication credentials")) is True


def test_403_missing_scope_is_auth_error():
    body = (
        '{"error":{"status":"PERMISSION_DENIED",'
        '"message":"Request had insufficient authentication scopes.",'
        '"details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}'
    )
    assert _is_auth_error(_Resp(403, body)) is True


def test_403_insufficient_permissions_is_auth_error():
    assert _is_auth_error(_Resp(403, '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}')) is True


def test_403_rate_limit_is_transient():
    assert _is_auth_error(_Resp(403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}')) is False


def test_403_user_rate_limit_is_transient():
    assert _is_auth_error(_Resp(403, '{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}')) is False


def test_403_quota_exceeded_is_transient():
    assert _is_auth_error(_Resp(403, '{"error":{"errors":[{"reason":"quotaExceeded"}]}}')) is False


def test_403_api_not_enabled_is_not_reconnect():
    # Project-level config problem — reconnecting the user can't fix it.
    body = (
        '{"error":{"status":"PERMISSION_DENIED",'
        '"message":"Google Tasks API has not been used in project 123 before or it is disabled.",'
        '"details":[{"reason":"accessNotConfigured"}]}}'
    )
    assert _is_auth_error(_Resp(403, body)) is False


def test_transient_and_other_4xx_5xx_not_auth():
    assert _is_auth_error(_Resp(429, "too many requests")) is False
    assert _is_auth_error(_Resp(500, "internal error")) is False
    assert _is_auth_error(_Resp(404, "not found")) is False


def test_local_only_commitment_is_excluded_from_google_backfill():
    assert _should_skip({"id": "local-only", "title": "Write proposal", "google_sync_excluded": True}) is True
    assert _should_skip({"id": "sync_virtual", "title": "Sprint"}) is True
    assert _should_skip({"id": "commitment-1", "title": "Call client"}) is False

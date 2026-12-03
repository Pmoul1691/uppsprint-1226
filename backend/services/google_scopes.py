"""Which Google product permissions a user's stored token actually carries.

Sign-in tokens only hold identity scopes. Tasks and Calendar need their own
grant, so callers check here and send the user through the feature connect
flow (``/api/oauth/start/google?purpose=...``) instead of failing with
Google's "insufficient authentication scopes" error.
"""
import logging

import httpx

logger = logging.getLogger(__name__)

FEATURE_SCOPES = {
    "tasks": "https://www.googleapis.com/auth/tasks",
    "calendar": "https://www.googleapis.com/auth/calendar",
}
_QUOTA_MARKERS = ("ratelimitexceeded", "userratelimitexceeded", "quotaexceeded", "dailylimitexceeded")
_CONFIG_MARKERS = ("accessnotconfigured", "has not been used in project", "api has not been used")


def scope_state(user, feature):
    """True/False when the stored grant is known; None for older accounts."""
    granted = (user or {}).get("google_granted_scopes")
    if not isinstance(granted, str):
        return None
    return FEATURE_SCOPES[feature] in granted.split()


async def learn_scopes(database, user):
    """Record the scopes of an older stored token once; never raises."""
    if not user or isinstance(user.get("google_granted_scopes"), str):
        return user
    token = user.get("google_access_token")
    if not token:
        return user
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get("https://oauth2.googleapis.com/tokeninfo",
                                    params={"access_token": token})
    except Exception:
        return user
    scope = resp.json().get("scope") if resp.status_code == 200 else None
    if not isinstance(scope, str):
        return user  # Expired or unreadable token: leave it unknown.
    await database.users.update_one(
        {"user_id": user["user_id"], "google_access_token": token},
        {"$set": {"google_granted_scopes": scope}})
    return {**user, "google_granted_scopes": scope}


async def missing_scope(database, user, feature):
    """True only when we know the token lacks this feature's permission."""
    return scope_state(await learn_scopes(database, user), feature) is False


def is_permission_error(exc):
    """Google refused for a reason reconnecting fixes (revoked or missing scope)."""
    resp = getattr(exc, "resp", None)
    status = getattr(resp, "status", None) or getattr(exc, "status_code", None)
    try:
        status = int(status)
    except (TypeError, ValueError):
        return False
    if status == 401:
        return True
    if status != 403:
        return False
    text = (str(getattr(exc, "content", b"") or b"") + " " + str(exc)).lower()
    return not any(m in text for m in _QUOTA_MARKERS + _CONFIG_MARKERS)

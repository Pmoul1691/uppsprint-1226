"""Same-origin cookie backup restores the original bearer, never a new session."""
from datetime import datetime, timezone
from urllib.parse import urlsplit

from fastapi import HTTPException

from services.auth_handoff import PRIVATE_HEADERS
from services.google_oauth_origins import trusted_destination_origin


def require_recovery_origin(request):
    origin = request.headers.get("origin")
    trusted = trusted_destination_origin(origin)
    host = request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    if (not origin or trusted != origin
            or urlsplit(origin).netloc.lower() != host.lower()):
        raise HTTPException(403, "Unapproved sign-in origin", headers=PRIVATE_HEADERS)

async def cookie_session_user(request, db, decode_token):
    """Only auth/me and explicit recovery may use the JWT backup cookie.

    Do not add this fallback to general mutation authentication.
    """
    token = request.cookies.get("auth_token")
    if not token:
        raise HTTPException(401, "Not authenticated", headers=PRIVATE_HEADERS)
    try:
        payload = decode_token(token)
        user_id = payload["user_id"]
    except (HTTPException, KeyError, TypeError):
        raise HTTPException(401, "Session expired. Please sign in again.", headers=PRIVATE_HEADERS)
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(401, "Invalid session", headers=PRIVATE_HEADERS)
    from services.fulton_grace_access import resolve_access
    return await resolve_access(db, user, request)


async def recover_browser_session(request, db, decode_token):
    """Only a valid, unexpired JWT already held by this browser can be restored."""
    require_recovery_origin(request)
    # Explicit credentials must not be replaced with a different cookie account.
    if request.headers.get("authorization"):
        raise HTTPException(400, "Recovery does not accept explicit credentials", headers=PRIVATE_HEADERS)
    await cookie_session_user(request, db, decode_token)
    token = request.cookies.get("auth_token")
    # Never mint or renew a token here. Its original expiration remains binding.
    return {"token": token}


def set_recovery_cookie(response, token, decode_token):
    payload = decode_token(token)
    remaining = int(payload["exp"] - datetime.now(timezone.utc).timestamp())
    if remaining > 0:
        response.set_cookie("auth_token", token, httponly=True, secure=True,
                            samesite="lax", path="/", max_age=remaining)

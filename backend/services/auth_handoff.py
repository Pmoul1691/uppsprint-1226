"""Short-lived, single-use browser bootstrap. Session JWTs never enter URLs."""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit

from fastapi import HTTPException
from starlette.responses import RedirectResponse

HANDOFF_SECONDS = 90
PRIVATE_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}


async def redirect_session(db, origin, token, *, is_new=False, method="google_oauth", next_path=None):
    """Caller must supply an already trusted origin and a safe local destination."""
    from services.google_oauth_origins import trusted_destination_origin
    if trusted_destination_origin(origin) != origin:
        raise HTTPException(status_code=400, detail="Unapproved sign-in origin", headers=PRIVATE_HEADERS)
    code = secrets.token_urlsafe(32)
    await db.auth_handoffs.insert_one({
        "_id": hashlib.sha256(code.encode()).hexdigest(),
        "origin": origin,
        "token": token,
        "is_new_user": bool(is_new),
        "auth_method": method,
        "next_path": next_path,
        "expires_at": datetime.now(timezone.utc) + timedelta(seconds=HANDOFF_SECONDS),
    })
    return RedirectResponse(
        origin + "/auth/callback#" + urlencode({"code": code}),
        status_code=302, headers=PRIVATE_HEADERS,
    )


async def consume_session(db, code, origin):
    if not isinstance(code, str) or not 20 <= len(code) <= 128 or not origin:
        raise HTTPException(status_code=401, detail="Sign-in expired. Please sign in again.", headers=PRIVATE_HEADERS)
    # Atomic delete, not read-then-delete: concurrent requests can only win once.
    row = await db.auth_handoffs.find_one_and_delete({
        "_id": hashlib.sha256(code.encode()).hexdigest(),
        "origin": origin,
        "expires_at": {"$gt": datetime.now(timezone.utc)},
    })
    if not row:
        raise HTTPException(status_code=401, detail="Sign-in expired. Please sign in again.", headers=PRIVATE_HEADERS)
    return {key: row.get(key) for key in ("token", "is_new_user", "auth_method", "next_path")}


def destination_parts(destination, base):
    """Split a validated destination for origin-local browser storage."""
    parsed = urlsplit(destination)
    origin = f"{parsed.scheme}://{parsed.netloc}" if parsed.netloc else base
    path = parsed.path or "/"
    if parsed.query:
        path += "?" + parsed.query
    if parsed.fragment:
        path += "#" + parsed.fragment
    return origin, path

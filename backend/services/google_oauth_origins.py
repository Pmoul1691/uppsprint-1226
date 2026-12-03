"""Exact-origin policy for Google OAuth, independent of request host trust."""
import os
from urllib.parse import urlsplit

from cors_policy import TRUSTED_PUBLIC_ORIGINS

CALLBACK_PATH = "/api/auth/google/callback"


def _origin(value, *, origin_only=False):
    if not isinstance(value, str) or any(
        char.isspace() or ord(char) < 32 or char in "\\%\"'<>*"
        for char in value
    ):
        return None
    try:
        parsed = urlsplit(value)
        if (
            not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.scheme not in {"https", "http"}
            or (parsed.scheme == "http" and parsed.hostname not in {"localhost", "127.0.0.1"})
            or (origin_only and (parsed.path not in {"", "/"} or parsed.query or parsed.fragment))
        ):
            return None
        port = parsed.port
        # A default HTTPS port is the same browser origin.
        authority = parsed.hostname.lower()
        if port is not None and not (parsed.scheme == "https" and port == 443):
            authority += f":{port}"
        return f"{parsed.scheme}://{authority}"
    except ValueError:
        return None


def _policy():
    """Only operator settings and approved public origins establish trust."""
    default = os.environ.get("PUBLIC_APP_URL", "https://upsprint.io")
    default_origin = _origin(default, origin_only=True)
    if not default_origin:
        raise RuntimeError("PUBLIC_APP_URL must be a valid public origin")
    trusted = set(TRUSTED_PUBLIC_ORIGINS) | {default_origin}
    for value in os.environ.get("GOOGLE_OAUTH_TRUSTED_ORIGINS", "").split(","):
        if value.strip():
            origin = _origin(value.strip(), origin_only=True)
            if not origin:
                raise RuntimeError("GOOGLE_OAUTH_TRUSTED_ORIGINS must contain exact origins")
            trusted.add(origin)
    if not os.environ.get("REPLIT_DEPLOYMENT"):
        trusted.update({"http://localhost:5000", "http://127.0.0.1:5000"})
        domain = os.environ.get("REPLIT_DEV_DOMAIN")
        if domain:
            origin = _origin(f"https://{domain}", origin_only=True)
            if origin:
                trusted.add(origin)
    return default_origin, trusted


def trusted_destination_origin(value):
    _, trusted = _policy()
    origin = _origin(value)
    return origin if origin in trusted else None


def request_origin(request):
    default, trusted = _policy()
    # Headers can select an already trusted origin, never create a new one.
    # Ignore forwarded protocol: public callbacks always use HTTPS.
    for host in (request.headers.get("x-forwarded-host"), request.headers.get("host")):
        if not host or any(char in host for char in "/?#"):
            continue
        for scheme in ("https", "http"):
            origin = _origin(f"{scheme}://{host}", origin_only=True)
            if origin in trusted:
                return origin
    return default


def redirect_origin(request, destination=None):
    return trusted_destination_origin(destination) or request_origin(request)


def callback_uri(request, stored_uri=None):
    origin = trusted_destination_origin(stored_uri)
    if origin:
        parsed = urlsplit(stored_uri)
        if parsed.path == CALLBACK_PATH and not parsed.query and not parsed.fragment:
            return origin + CALLBACK_PATH
    return request_origin(request) + CALLBACK_PATH

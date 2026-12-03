"""Explicit browser origins. Never reflect arbitrary credentialed origins."""

import logging
from urllib.parse import urlsplit

TRUSTED_PUBLIC_ORIGINS = (
    "https://upsprint.io",
    "https://www.upsprint.io",
    "https://oneday.upsprint.io",
    "https://fultongrace.upsprint.io",
    "https://soberfounders.upsprint.io",
    "https://upsprint.pro",
    "https://ultradia.io",
    "https://www.ultradia.io",
    "https://ultradians.com",
    "https://www.ultradians.com",
    "https://ultradia-reposit.replit.app",
)


def _exact_origin(value):
    value = value.strip()
    try:
        parsed = urlsplit(value)
        if (
            parsed.scheme not in ("http", "https")
            or not parsed.hostname
            or "*" in value
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path not in ("", "/")
            or parsed.query
            or parsed.fragment
        ):
            return None
        # Accessing port validates malformed ports, even if no port is needed.
        port = parsed.port
        host = parsed.hostname.lower()
        if ":" in host:
            host = f"[{host}]"
        return f"{parsed.scheme}://{host}" + (f":{port}" if port is not None else "")
    except ValueError:
        return None


def allowed_origins(environment):
    """Return fixed public origins plus validated, operator-configured origins.

    A legacy CORS_ORIGINS=* value is ignored rather than reopening all origins.
    Deployment never automatically trusts preview domains or localhost.
    """
    origins = set(TRUSTED_PUBLIC_ORIGINS)
    for value in environment.get("CORS_ORIGINS", "").split(","):
        if not value.strip():
            continue
        origin = _exact_origin(value)
        if origin:
            origins.add(origin)
        else:
            logging.getLogger(__name__).warning("Ignored invalid CORS origin configuration")
    if not environment.get("REPLIT_DEPLOYMENT"):
        origins.update(("http://localhost:5000", "http://127.0.0.1:5000"))
        domain = environment.get("REPLIT_DEV_DOMAIN", "")
        if domain:
            origin = _exact_origin(f"https://{domain}")
            if origin:
                origins.add(origin)
    return sorted(origins)

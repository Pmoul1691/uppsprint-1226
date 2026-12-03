"""Trusted return-URL handling for Stripe-hosted billing flows."""

import os
from urllib.parse import urlparse

from fastapi import HTTPException


_PRODUCTION_HOSTS = {
    "upsprint.io",
    "www.upsprint.io",
    "oneday.upsprint.io",
    "fultongrace.upsprint.io",
    "ultradia.io",
    "www.ultradia.io",
}
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def trusted_billing_origin(value: str | None) -> str:
    """Return a normalized trusted origin or reject the request.

    Stripe return URLs must never preserve paths, queries, fragments, credentials,
    or caller-selected third-party hosts.
    """
    candidate = (value or "").strip()
    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower()
    is_production = bool(os.environ.get("REPLIT_DEPLOYMENT"))

    configured_host = (
        urlparse(os.environ.get("FRONTEND_URL", "")).hostname or ""
    ).lower()
    allowed_hosts = set(_PRODUCTION_HOSTS)
    if configured_host:
        allowed_hosts.add(configured_host)
    if not is_production:
        allowed_hosts.update(_LOCAL_HOSTS)
        if host.endswith(".replit.dev"):
            allowed_hosts.add(host)

    valid_scheme = parsed.scheme == "https" or (
        not is_production and parsed.scheme == "http" and host in _LOCAL_HOSTS
    )
    if (
        not valid_scheme
        or host not in allowed_hosts
        or parsed.username
        or parsed.password
    ):
        raise HTTPException(status_code=400, detail="Invalid billing return URL")

    port = f":{parsed.port}" if parsed.port else ""
    return f"{parsed.scheme}://{host}{port}"

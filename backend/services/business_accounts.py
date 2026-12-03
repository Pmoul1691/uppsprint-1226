"""Canonical business-account levels and compatibility helpers.

Business accounts continue to be stored in the historic ``teams`` collection.
The missing level on an existing record intentionally means ``team``: this
allows the product to evolve without rewriting paid customer records.
"""
from typing import Any, Dict, Tuple

ACCOUNT_LEVEL_INDIVIDUAL = "individual"
ACCOUNT_LEVEL_GROUP = "group"
ACCOUNT_LEVEL_TEAM = "team"
ACCOUNT_LEVEL_ORGANIZATION = "organization"
BUSINESS_ACCOUNT_LEVELS: Tuple[str, ...] = (
    ACCOUNT_LEVEL_GROUP, ACCOUNT_LEVEL_TEAM, ACCOUNT_LEVEL_ORGANIZATION,
)
ACCOUNT_LEVEL_SCOPES: Dict[str, Tuple[str, ...]] = {
    ACCOUNT_LEVEL_INDIVIDUAL: ("individual",),
    ACCOUNT_LEVEL_GROUP: ("group",),
    ACCOUNT_LEVEL_TEAM: ("team", "group"),
    ACCOUNT_LEVEL_ORGANIZATION: ("organization", "team", "group"),
}


def resolve_account_level(account: Dict[str, Any]) -> str:
    """Return a valid level, with legacy team documents resolving to team."""
    value = str((account or {}).get("account_level") or "").strip().lower()
    return value if value in BUSINESS_ACCOUNT_LEVELS else ACCOUNT_LEVEL_TEAM


def account_scopes(account_or_level: Any) -> Tuple[str, ...]:
    level = (
        resolve_account_level(account_or_level)
        if isinstance(account_or_level, dict)
        else str(account_or_level or ACCOUNT_LEVEL_INDIVIDUAL).lower()
    )
    return ACCOUNT_LEVEL_SCOPES.get(level, ACCOUNT_LEVEL_SCOPES[ACCOUNT_LEVEL_INDIVIDUAL])
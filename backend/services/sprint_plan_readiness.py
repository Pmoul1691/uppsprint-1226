"""Process-local readiness gate for Sprint Plan schema migrations."""

from typing import Optional

_ready = False
_error: Optional[str] = None


def mark_migrations_started() -> None:
    global _ready, _error
    _ready = False
    _error = None


def mark_migrations_ready() -> None:
    global _ready, _error
    _ready = True
    _error = None


def mark_migrations_failed(error: Exception) -> None:
    global _ready, _error
    _ready = False
    _error = str(error)


def sprint_plan_indexes_ready() -> bool:
    return _ready


def migrations_ready() -> bool:
    """Backward-compatible alias for callers using the initial helper name."""
    return sprint_plan_indexes_ready()


def migration_error() -> Optional[str]:
    return _error
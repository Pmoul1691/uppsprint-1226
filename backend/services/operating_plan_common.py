"""
Shared, pure primitives for the deterministic "My Plan" faithful template engines
(real estate, financial advisor, small business). These mirror the spreadsheet's
arithmetic exactly and the small builders shape the payload that the ONE generic
frontend view (OperatingPlanTemplate.jsx) and the weekday seeder consume.

Whole-number targets use ROUNDUP (= ceil; you cannot close half a deal). The one
template ROUND (database-delivered contacts/day, client referrals) uses Excel
half-away-from-zero rounding so the numbers match the sheet exactly.
"""
from __future__ import annotations

import math
from typing import Any, Dict, List


def num(v: Any, default: float) -> float:
    """Coerce to float, falling back to ``default`` for junk / NaN / inf."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f or f in (float("inf"), float("-inf")):  # NaN / inf
        return default
    return f


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(v, hi))


def safe_div(a: float, b: float) -> float:
    """Division that yields 0 for a non-positive denominator, so a zeroed-out
    rate (e.g. a user clearing a conversion mid-edit) never blows up the rollup."""
    return a / b if b and b > 0 else 0.0


def ceil_up(x: float) -> int:
    """ROUNDUP to a whole number. round() first to absorb FP fuzz so an exact
    integer like 8.0 doesn't ceil to 9."""
    return int(math.ceil(round(x, 9)))


def ceil_up1(x: float) -> float:
    """ROUNDUP to one decimal place (the template's weekly-appointments cells)."""
    return math.ceil(round(x * 10, 9)) / 10.0


def excel_round(x: float) -> int:
    """Excel ROUND (half away from zero) for non-negative x, matches the sheet's
    database-delivered contacts/day cell exactly (Python round() is banker's)."""
    return int(math.floor(round(x, 9) + 0.5))


# --- tiny payload builders (keep engine output uniform across plan kinds) ----- #
def metric(label: str, value: Any, fmt: str = "count") -> Dict[str, Any]:
    """A labelled display number (daily-action extra metric / reality-check cell)."""
    return {"label": label, "value": value, "format": fmt}


def row(label: str, value: Any, fmt: str = "count", strong: bool = False) -> Dict[str, Any]:
    """A row inside a summary card."""
    return {"label": label, "value": value, "format": fmt, "strong": strong}


def group(title: str, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    """A titled summary card."""
    return {"title": title, "rows": rows}


def commit(label: str, value: Any, kind: str = "count") -> Dict[str, Any]:
    """A commitment-cadence line. ``kind='text'`` renders the value verbatim."""
    return {"label": label, "value": value, "kind": kind}


def plural(n: int, singular: str, suffix: str = "/yr") -> str:
    """Pluralized headline stat, e.g. ``1 transaction/yr`` / ``12 transactions/yr``."""
    word = singular if n == 1 else f"{singular}s"
    return f"{n:,} {word}{suffix}"

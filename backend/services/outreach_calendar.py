"""Deterministic, local-calendar outreach pacing. No provider calls or writes."""
import calendar
from datetime import date, timedelta
from math import ceil


def _nth(year, month, weekday, count):
    first = date(year, month, 1)
    return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (count - 1))


def federal_holidays(year):
    """Observed federal holidays, including adjacent-year New Year's observance."""
    result = set()
    for y in (year - 1, year, year + 1):
        for month, day in ((1, 1), (6, 19), (7, 4), (11, 11), (12, 25)):
            actual = date(y, month, day)
            result.add(actual + timedelta(days=-1 if actual.weekday() == 5 else 1 if actual.weekday() == 6 else 0))
        result.update((_nth(y, 1, 0, 3), _nth(y, 2, 0, 3),
                       _nth(y, 9, 0, 1), _nth(y, 10, 0, 2), _nth(y, 11, 3, 4)))
        last_may = date(y, 5, 31)
        result.add(last_may - timedelta(days=last_may.weekday()))
    return result


def working_dates(start, excluded=()):
    holidays = federal_holidays(start.year)
    end = date(start.year, start.month, calendar.monthrange(start.year, start.month)[1])
    excluded = set(excluded)
    days = []
    while start <= end:
        key = start.isoformat()
        if start.weekday() < 5 and start not in holidays and key not in excluded:
            days.append(key)
        start += timedelta(days=1)
    return days


def distribute(ids, days):
    """Even list-order assignments, with the larger quotas first."""
    if not days:
        return {}
    assignments = {}
    for index, contact_id in enumerate(ids):
        # ceil-balanced groups rather than round-robin: list order is preserved.
        quotient, remainder = divmod(len(ids), len(days))
        boundary = (quotient + 1) * remainder
        slot = index // (quotient + 1) if index < boundary else remainder + (index - boundary) // max(1, quotient)
        assignments[contact_id] = days[min(slot, len(days) - 1)]
    return assignments


def daily_schedule(plan, today, completed, deferred, available_ids):
    """Rebalance from immutable base quota, prioritize overdue, never overfill."""
    days = [day for day in plan["working_dates"] if day >= today]
    ids = [cid for cid in plan["contact_ids"] if cid in available_ids]
    done_ids = {row["contact_id"] for row in completed}
    done_today = sum(row.get("local_date") == today for row in completed)
    remaining = [cid for cid in ids if cid not in done_ids]
    cap = ceil(plan["base_quota"] * 1.5)
    needed = max(0, plan["goal"] - len(done_ids))
    target = min(cap, ceil((needed + done_today) / len(days))) if days else done_today
    target = max(done_today, target)
    if today not in days:
        target = done_today
    assignments = plan.get("assignments", {})
    order = {cid: index for index, cid in enumerate(ids)}
    remaining.sort(key=lambda cid: (assignments.get(cid, today) >= today,
                                    assignments.get(cid, today), order[cid]))
    eligible = [cid for cid in remaining if deferred.get(cid, "") <= today]
    selected = eligible[:max(0, target - done_today)] if today in days else []
    overdue = [cid for cid in remaining if assignments.get(cid, today) < today]
    overflow = max(0, len(overdue) - sum(cid in overdue for cid in selected))
    # If the monthly goal no longer fits under the cap, make the deficit visible.
    overflow = max(overflow, max(0, needed - max(0, len(days) * cap - done_today)))
    future_days = [day for day in days if day > today]
    rest = [cid for cid in remaining if cid not in selected]
    future, pending = {}, list(rest)
    for index, day in enumerate(future_days):
        quota = min(cap, ceil(len(pending) / (len(future_days) - index)))
        batch = [cid for cid in pending if deferred.get(cid, "") <= day][:quota]
        for cid in batch:
            future[cid] = day
        batch_ids = set(batch)
        pending = [cid for cid in pending if cid not in batch_ids]
    overflow = max(overflow, len(rest) - len(future))
    return {"ids": selected, "target": target, "done_today": done_today,
            "month_done": len(done_ids), "carried_over": overflow,
            "dates": {**future, **{cid: today for cid in selected}}}

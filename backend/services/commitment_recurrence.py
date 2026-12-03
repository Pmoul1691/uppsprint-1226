from datetime import date, timedelta


def next_weekday_occurrence(base_date: date, after_date: date) -> date:
    """Return the next Monday-Friday occurrence after a recurring Commitment."""
    candidate = max(base_date, after_date) + timedelta(days=1)
    while candidate.weekday() >= 5:
        candidate += timedelta(days=1)
    return candidate

from datetime import date

from services.commitment_recurrence import next_weekday_occurrence


def test_weekday_repeat_skips_weekend():
    assert next_weekday_occurrence(date(2026, 11, 20), date(2026, 11, 20)) == date(2026, 11, 23)


def test_weekday_repeat_advances_one_day_during_the_week():
    assert next_weekday_occurrence(date(2026, 11, 24), date(2026, 11, 24)) == date(2026, 11, 25)

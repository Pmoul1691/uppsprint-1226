import asyncio
from datetime import date
from unittest.mock import AsyncMock, MagicMock
import pytest
from pydantic import ValidationError
from routes import sprint_model as routes
from sprint_windows import SPRINT_FOCUS_MINUTES, SPRINT_MODEL, SPRINT_WINDOWS


def test_every_sprint_is_same_model():
    assert set(SPRINT_FOCUS_MINUTES.values()) == {75}
    assert SPRINT_MODEL["recovery_minutes"] == 15
    for start, end in SPRINT_WINDOWS.values():
        minutes = lambda t: int(t[:2]) * 60 + int(t[3:])
        assert minutes(end) - minutes(start) == 90


def test_daily_choice_defaults_to_yesterday_and_saves_by_local_day(monkeypatch):
    db = MagicMock()
    db.daily_sprint_choices.find_one = AsyncMock(side_effect=[None, {"count": 3}])
    db.daily_sprint_choices.update_one = AsyncMock()
    monkeypatch.setattr(routes, "db", db)
    monkeypatch.setattr(routes, "_get_user", AsyncMock(return_value={"user_id": "u"}))
    monkeypatch.setattr(routes, "local_day", lambda user: date(2026, 10, 27))
    result = asyncio.run(routes.daily_choice(None))
    assert result == {"date": "2026-10-27", "count": 3, "chosen": False, "focus_minutes_goal": 225}
    saved = asyncio.run(routes.save_daily_choice(routes.DailyChoice(count=4), None))
    assert saved["focus_minutes_goal"] == 300 and saved["chosen"]
    assert db.daily_sprint_choices.update_one.call_args.args[0] == {"_id": "u:2026-10-27"}


@pytest.mark.parametrize("count", [0, 7, -1, True, 2.5])
def test_daily_choice_validation(count):
    with pytest.raises(ValidationError):
        routes.DailyChoice(count=count)

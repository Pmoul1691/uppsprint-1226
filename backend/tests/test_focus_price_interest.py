from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from routes import focus_price_interest as survey


class FakeUsers:
    def __init__(self, user):
        self.user = user

    async def update_one(self, query, update):
        if self.user["user_id"] != query["user_id"] or "daily_focus_price_interest" in self.user:
            return SimpleNamespace(modified_count=0)
        self.user.update(update["$set"])
        return SimpleNamespace(modified_count=1)


@pytest.mark.asyncio
async def test_first_login_records_only_one_answer_across_requests(monkeypatch):
    user = {
        "user_id": "new-member",
        "created_at": (survey.FIRST_LOGIN_ROLLOUT + timedelta(days=1)).isoformat(),
    }
    async def get_user(request):
        return user

    monkeypatch.setattr(survey, "_get_user", get_user)
    monkeypatch.setattr(survey, "db", SimpleNamespace(users=FakeUsers(user)))
    assert await survey.get_interest(None) == {"eligible": True}
    assert await survey.record_interest(survey.InterestAnswer(answer="yes"), None) == {
        "eligible": False, "recorded": True,
    }
    assert user["daily_focus_price_interest"]["answer"] == "yes"
    assert await survey.get_interest(None) == {"eligible": False}
    assert await survey.record_interest(survey.InterestAnswer(answer="no"), None) == {"eligible": False}
    assert user["daily_focus_price_interest"]["answer"] == "yes"


@pytest.mark.parametrize("created", [
    "2025-01-01T00:00:00+00:00",
    None,
    "invalid",
    datetime(2025, 1, 1, tzinfo=timezone.utc),
])
def test_existing_or_unknown_accounts_are_not_prompted(created):
    assert not survey._eligible({"created_at": created})


@pytest.mark.asyncio
async def test_requires_auth(monkeypatch):
    async def reject(request):
        raise HTTPException(401, "Sign in required")

    monkeypatch.setattr(survey, "_get_user", reject)
    with pytest.raises(HTTPException) as error:
        await survey.get_interest(None)
    assert error.value.status_code == 401


@pytest.mark.asyncio
async def test_summary_is_admin_only(monkeypatch):
    async def reject(request):
        raise HTTPException(403, "Admin access required")

    monkeypatch.setattr(survey, "_verify_admin", reject)
    with pytest.raises(HTTPException) as error:
        await survey.get_interest_summary(None)
    assert error.value.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("rows, expected", [
    ([], {"yes": 0, "no": 0, "not_now": 0}),
    ([{"_id": "yes", "count": 4}, {"_id": "not_now", "count": 2}],
     {"yes": 4, "no": 0, "not_now": 2}),
])
async def test_summary_counts_only_recorded_answers(monkeypatch, rows, expected):
    async def verify(request):
        return {"is_admin": True}

    class Cursor:
        async def to_list(self, length):
            assert length == 3
            return rows

    class Users:
        def aggregate(self, pipeline):
            assert pipeline[0]["$match"]["daily_focus_price_interest.answer"]["$in"] == [
                "yes", "no", "not_now",
            ]
            return Cursor()

    monkeypatch.setattr(survey, "_verify_admin", verify)
    monkeypatch.setattr(survey, "db", SimpleNamespace(users=Users()))
    assert await survey.get_interest_summary(None) == {
        "total": sum(expected.values()), "counts": expected,
    }
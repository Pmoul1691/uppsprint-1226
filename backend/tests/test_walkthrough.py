from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from routes import walkthrough as guide


@pytest.fixture
def account(monkeypatch):
    user = {"user_id": "member-1"}
    stored = {}

    async def load(query, projection):
        assert query == {"user_id": "member-1"}
        return stored.copy()

    async def update(query, values):
        assert query["user_id"] == "member-1"
        if query.get("walkthrough.status") and stored.get("walkthrough", {}).get("status") == "completed":
            return
        stored.update(values["$set"])

    async def reject_admin(request):
        raise HTTPException(403, "Not an admin")

    fake = SimpleNamespace(
        users=SimpleNamespace(find_one=AsyncMock(side_effect=load), update_one=AsyncMock(side_effect=update)),
        sprint_logs=SimpleNamespace(find_one=AsyncMock(return_value=None)),
        partner_memberships=SimpleNamespace(find_one=AsyncMock(return_value=None)),
    )
    monkeypatch.setattr(guide, "db", fake)
    monkeypatch.setattr(guide, "_get_user", AsyncMock(return_value=user))
    monkeypatch.setattr(guide, "_verify_admin", reject_admin)
    return user, stored, fake


@pytest.mark.asyncio
async def test_first_member_is_eligible(account):
    assert await guide.get_walkthrough(None) == {
        "version": 1, "role": "member", "status": "new", "eligible": True,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["skipped", "completed"])
async def test_status_persists_across_new_reads(account, status):
    assert await guide.save_walkthrough(guide.WalkthroughAnswer(status=status), None) == {
        "version": 1, "status": status,
    }
    assert (await guide.get_walkthrough(None))["eligible"] is False
    assert (await guide.get_walkthrough(None))["status"] == status


@pytest.mark.asyncio
async def test_replay_skip_cannot_erase_completion(account):
    await guide.save_walkthrough(guide.WalkthroughAnswer(status="completed"), None)
    result = await guide.save_walkthrough(guide.WalkthroughAnswer(status="skipped"), None)
    assert result["status"] == "completed"


@pytest.mark.asyncio
async def test_existing_sprinter_not_interrupted_but_role_available_for_replay(account):
    account[2].sprint_logs.find_one.return_value = {"_id": "saved"}
    assert (await guide.get_walkthrough(None))["eligible"] is False
    account[2].sprint_logs.find_one.assert_awaited_once_with(
        {"user_id": "member-1", "completed": True}, {"_id": 1}
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("role,expected", [("mentor", "coach"), ("admin", "leader")])
async def test_role_comes_from_active_membership(account, role, expected):
    async def membership(query, projection):
        assert query["user_id"] == "member-1"
        assert query["status"] == "active"
        return {"_id": "membership"} if query["role"] == role else None
    account[2].partner_memberships.find_one.side_effect = membership
    assert (await guide.get_walkthrough(None))["role"] == expected


@pytest.mark.asyncio
async def test_verified_platform_coach(monkeypatch, account):
    monkeypatch.setattr(guide, "_verify_admin", AsyncMock(return_value={"is_admin": True}))
    assert (await guide.get_walkthrough(None))["role"] == "coach"


@pytest.mark.asyncio
async def test_team_leader(account):
    account[0]["is_team_admin"] = True
    assert (await guide.get_walkthrough(None))["role"] == "leader"


@pytest.mark.asyncio
async def test_auth_required_for_read_and_write(monkeypatch, account):
    monkeypatch.setattr(guide, "_get_user", AsyncMock(side_effect=HTTPException(401, "Sign in")))
    with pytest.raises(HTTPException) as read:
        await guide.get_walkthrough(None)
    with pytest.raises(HTTPException) as write:
        await guide.save_walkthrough(guide.WalkthroughAnswer(status="skipped"), None)
    assert read.value.status_code == write.value.status_code == 401
    account[2].users.update_one.assert_not_awaited()


def test_cannot_submit_role_or_unrecognised_status():
    with pytest.raises(ValidationError):
        guide.WalkthroughAnswer(status="new")

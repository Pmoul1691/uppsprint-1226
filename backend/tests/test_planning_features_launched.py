"""Launch-state guards for the member planning surfaces."""

from __future__ import annotations

import pytest

from routes import operating_plans, sprint_plans


NORMAL_MEMBER = {
    "user_id": "member-planning-launch",
    "email": "member@example.com",
    "is_admin": False,
}


@pytest.mark.parametrize(
    ("module", "flag_name", "cohort_name"),
    [
        (sprint_plans, "SPRINT_PLANS_ENABLED", "SPRINT_PLANS_COHORT"),
        (operating_plans, "OPERATING_PLANS_ENABLED", "OPERATING_PLANS_COHORT"),
    ],
)
def test_planning_is_enabled_for_normal_members_by_default(
    monkeypatch,
    module,
    flag_name,
    cohort_name,
):
    monkeypatch.delenv(flag_name, raising=False)
    monkeypatch.delenv(cohort_name, raising=False)

    assert module._enabled_for(NORMAL_MEMBER) is True


@pytest.mark.parametrize(
    ("module", "flag_name"),
    [
        (sprint_plans, "SPRINT_PLANS_ENABLED"),
        (operating_plans, "OPERATING_PLANS_ENABLED"),
    ],
)
def test_explicit_emergency_disable_is_preserved(monkeypatch, module, flag_name):
    monkeypatch.setenv(flag_name, "false")

    assert module._enabled_for(NORMAL_MEMBER) is False


@pytest.mark.asyncio
async def test_sprint_plans_config_reports_launched_for_normal_member(monkeypatch):
    monkeypatch.delenv("SPRINT_PLANS_ENABLED", raising=False)
    monkeypatch.delenv("SPRINT_PLANS_COHORT", raising=False)

    async def get_normal_member(_request):
        return dict(NORMAL_MEMBER)

    monkeypatch.setattr(sprint_plans, "_get_user", get_normal_member)

    config = await sprint_plans.sprint_plans_config(object())

    assert config["enabled"] is True


@pytest.mark.asyncio
async def test_operating_plans_config_reports_launched_for_normal_member(monkeypatch):
    monkeypatch.delenv("OPERATING_PLANS_ENABLED", raising=False)
    monkeypatch.delenv("OPERATING_PLANS_COHORT", raising=False)

    async def get_normal_member(_request):
        return dict(NORMAL_MEMBER)

    monkeypatch.setattr(operating_plans, "_get_user", get_normal_member)

    config = await operating_plans.get_config(object())

    assert config["enabled"] is True
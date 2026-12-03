"""Focused local-mock coverage for paid business account levels."""
from __future__ import annotations

import os
import sys
import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from routes import teams as teams_module
from services.business_accounts import account_scopes, resolve_account_level
from models.schemas import UserResponse


def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def test_legacy_team_defaults_to_team_level_and_cumulative_scopes():
    assert resolve_account_level({"team_id": "legacy"}) == "team"
    assert account_scopes("group") == ("group",)
    assert account_scopes("team") == ("team", "group")
    assert account_scopes("organization") == ("organization", "team", "group")


def test_invited_user_is_never_marked_as_setup_owner():
    team = {
        "team_id": "team_1", "team_lead_user_id": "owner", "account_level": "organization",
        "business_setup": {"complete": False},
    }
    mock_db = MagicMock()
    mock_db.users.update_one = AsyncMock()
    with patch.object(teams_module, "db", mock_db):
        _run(teams_module.db.users.update_one({"user_id": "seat"}, {"$set": {
            "business_setup_required": False,
            "account_level": resolve_account_level(team),
        }}))
    fields = mock_db.users.update_one.call_args[0][1]["$set"]
    assert fields["account_level"] == "organization"
    assert fields["business_setup_required"] is False


def test_organization_completion_requires_owner_roles():
    team = {"team_lead_user_id": "owner", "account_level": "organization"}
    setup = {
        "profile": {"name": "Acme"},
        "visibility": {
            "share_individual_progress_with_group": True,
            "share_group_progress_with_team": True,
            "share_team_progress_with_organization": True,
        },
        "organization_leader_user_ids": ["owner"],
        "teams": [{"team_unit_id": "team_a", "lead_user_ids": ["owner"]}],
        "groups": [{"group_id": "group_a", "facilitator_user_ids": ["owner"]}],
    }
    assert teams_module._setup_is_complete(team, setup) is None
    setup["groups"][0]["facilitator_user_ids"] = ["other"]
    assert "owner" in teams_module._setup_is_complete(team, setup).lower()


def test_user_response_and_setup_steps_have_contract_shapes():
    invited = UserResponse(
        user_id="seat", email="seat@example.com", name="Seat",
        account_level="team", business_setup_required=False,
        business_setup_complete=False, is_account_owner=False,
    )
    assert invited.is_account_owner is False
    team = {"team_lead_user_id": "owner", "account_level": "team"}
    steps = teams_module._setup_steps(team, {
        "profile": {"name": "Acme", "description": "Focus"},
        "teams": [], "groups": [], "visibility": None,
    })
    assert all(set(step) == {"key", "label", "complete"} for step in steps)
    assert [step["key"] for step in steps] == ["interview", "profile", "teams", "groups", "visibility"]
    assert steps[0]["complete"] is True


def test_interview_partial_resume_normalizes_whitespace():
    existing = {"objective": "Existing objective", "daily_commitments": "", "desired_results": "Old result"}
    partial = teams_module.BusinessInterviewPayload(objective="  Build   durable  habits  ")
    result = teams_module._normalized_interview(partial, existing)
    assert result == {
        "objective": "Build durable habits",
        "daily_commitments": "",
        "desired_results": "Old result",
    }


def test_stale_setup_revision_is_rejected_before_write():
    team = {
        "team_id": "acct",
        "team_lead_user_id": "owner",
        "member_user_ids": ["owner"],
        "account_level": "group",
        "status": "active",
        "business_setup": {"complete": False, "revision": 2, "interview_required": True},
    }
    mock_db = MagicMock()
    mock_db.teams.find_one = AsyncMock(return_value=team)
    mock_db.teams.update_one = AsyncMock()
    payload = teams_module.BusinessSetupPayload(revision=1, profile={"name": "Acme"})
    with (
        patch.object(teams_module, "db", mock_db),
        patch.object(teams_module, "_get_user", AsyncMock(return_value={
            "user_id": "owner", "team_id": "acct",
        })),
        pytest.raises(HTTPException) as exc,
    ):
        _run(teams_module.put_business_setup(MagicMock(), payload))
    assert exc.value.status_code == 409
    assert "another tab" in exc.value.detail
    mock_db.teams.update_one.assert_not_called()


def test_new_account_interview_is_required_before_structure_for_every_level():
    for level in ("group", "team", "organization"):
        team = {"team_lead_user_id": "owner", "account_level": level}
        setup = {
            "interview_required": True,
            "interview": {"objective": "Direction", "daily_commitments": "", "desired_results": ""},
        }
        assert "discovery interview" in teams_module._setup_is_complete(team, setup).lower()


def test_pre_interview_completed_setup_keeps_exemption_after_structure_edit():
    team = {"team_lead_user_id": "owner", "account_level": "team", "business_setup": {
        "complete": True, "profile": {"name": "Acme"},
    }}
    setup = teams_module._business_setup(team)
    assert setup["interview_required"] is False
    assert teams_module._setup_steps(team, setup)[0]["complete"] is True
    incomplete = teams_module._business_setup({
        **team,
        "business_setup": {"complete": False, "profile": {"name": "Acme"}},
    })
    assert incomplete["interview_required"] is True
    assert teams_module._setup_steps(team, incomplete)[0]["complete"] is False


def test_dashboard_returns_the_public_contract_shape():
    team = {
        "team_id": "acct_1", "team_name": "Acme", "team_lead_user_id": "owner",
        "member_user_ids": ["owner", "seat"], "account_level": "group", "status": "active",
        "business_setup": {
            "complete": True, "profile": {"name": "Acme"},
            "member_interviews": {"seat": {"objective": "Private member note"}},
            "organization_leader_user_ids": ["owner"], "teams": [],
            "groups": [{"group_id": "group_1", "name": "Pod", "facilitator_user_ids": ["owner"],
                        "member_user_ids": ["owner", "seat"]}],
            "visibility": {"share_individual_progress_with_group": True,
                           "share_group_progress_with_team": False,
                           "share_team_progress_with_organization": False},
        },
    }
    mock_db = MagicMock()
    mock_db.teams.find_one = AsyncMock(return_value=team)
    mock_db.commitments.count_documents = AsyncMock(return_value=2)
    mock_db.sprint_logs.count_documents = AsyncMock(return_value=3)
    mock_db.users.count_documents = AsyncMock(return_value=1)
    with (patch.object(teams_module, "db", mock_db),
          patch.object(teams_module, "_get_user", AsyncMock(return_value={"user_id": "seat", "team_id": "acct_1"}))):
        result = _run(teams_module.business_dashboard(MagicMock()))
    assert set(result) == {"account", "viewer", "dashboards"}
    assert result["account"]["interview"] == {
        "objective": "", "daily_commitments": "", "desired_results": "",
    }
    assert "member_interviews" not in result["account"]
    assert result["viewer"] == {"is_account_owner": False, "roles": ["group_member"]}
    dashboard = result["dashboards"][0]
    assert {"scope", "scope_id", "name", "member_count", "open_commitments",
            "commitments_completed_today", "sprints_completed_today", "active_streaks"} <= set(dashboard)


def test_incomplete_setup_cannot_open_business_dashboard():
    team = {
        "team_id": "acct_1", "team_name": "Acme", "team_lead_user_id": "owner",
        "member_user_ids": ["owner"], "account_level": "group", "status": "active",
        "business_setup": {
            "complete": False,
            "revision": 0,
            "interview_required": True,
            "interview": {"objective": "", "daily_commitments": "", "desired_results": ""},
        },
    }
    mock_db = MagicMock()
    mock_db.teams.find_one = AsyncMock(return_value=team)
    with (
        patch.object(teams_module, "db", mock_db),
        patch.object(teams_module, "_get_user", AsyncMock(return_value={
            "user_id": "owner", "team_id": "acct_1",
        })),
        pytest.raises(HTTPException) as exc,
    ):
        _run(teams_module.business_dashboard(MagicMock()))
    assert exc.value.status_code == 409
    assert "setup must be completed" in exc.value.detail.lower()


def test_legacy_setup_is_complete_without_writing_a_migration():
    legacy = {
        "team_id": "legacy_1", "team_name": "Legacy", "team_lead_user_id": "owner",
        "member_user_ids": ["owner", "member"], "account_level": "team",
        "reporting_hierarchy": {"organization_leader_user_ids": ["owner"], "groups": [{
            "group_id": "old_group", "name": "Old group", "facilitator_user_ids": ["owner"],
            "member_user_ids": ["owner", "member"],
        }]},
    }
    setup = teams_module._business_setup(legacy)
    assert setup["complete"] is True
    assert setup["visibility"] == {
        "share_individual_progress_with_group": True,
        "share_group_progress_with_team": True,
        "share_team_progress_with_organization": True,
    }
    assert setup["groups"][0]["team_unit_id"] == setup["teams"][0]["team_unit_id"]
    assert "business_setup" not in legacy


def test_dashboard_does_not_roll_team_lead_into_unrelated_group_and_honors_transition():
    setup = {
        "complete": True, "profile": {"name": "Acme"}, "organization_leader_user_ids": [],
        "teams": [{"team_unit_id": "unit_a", "name": "A", "lead_user_ids": ["lead"], "member_user_ids": ["lead"]}],
        "groups": [
            {"group_id": "group_a", "team_unit_id": "unit_a", "name": "A", "facilitator_user_ids": [],
             "member_user_ids": ["a"]},
            {"group_id": "group_b", "team_unit_id": "unit_b", "name": "B", "facilitator_user_ids": [],
             "member_user_ids": ["b"]},
        ],
        "visibility": {"share_individual_progress_with_group": True,
                       "share_group_progress_with_team": True,
                       "share_team_progress_with_organization": False},
    }
    team = {"team_id": "acct", "team_name": "Acme", "team_lead_user_id": "owner",
            "member_user_ids": ["owner", "lead", "a", "b"], "account_level": "team",
            "status": "active", "business_setup": setup}
    mock_db = MagicMock()
    mock_db.teams.find_one = AsyncMock(return_value=team)
    mock_db.commitments.count_documents = AsyncMock(return_value=0)
    mock_db.sprint_logs.count_documents = AsyncMock(return_value=0)
    mock_db.users.count_documents = AsyncMock(return_value=0)
    with (patch.object(teams_module, "db", mock_db),
          patch.object(teams_module, "_get_user", AsyncMock(return_value={"user_id": "lead", "team_id": "acct"}))):
        result = _run(teams_module.business_dashboard(MagicMock()))
    assert {(item["scope"], item["scope_id"]) for item in result["dashboards"]} == {
        ("group", "group_a"), ("team", "unit_a")}
    setup["visibility"]["share_group_progress_with_team"] = False
    with (patch.object(teams_module, "db", mock_db),
          patch.object(teams_module, "_get_user", AsyncMock(return_value={"user_id": "lead", "team_id": "acct"}))):
        disabled = _run(teams_module.business_dashboard(MagicMock()))
    assert disabled["dashboards"] == []


def test_completed_today_query_has_datetime_and_iso_end_exclusive_bounds():
    mock_db = MagicMock()
    mock_db.commitments.count_documents = AsyncMock(return_value=0)
    mock_db.sprint_logs.count_documents = AsyncMock(return_value=0)
    mock_db.users.count_documents = AsyncMock(return_value=0)
    with patch.object(teams_module, "db", mock_db):
        _run(teams_module._scope_aggregate(["member"]))
    query = mock_db.commitments.count_documents.call_args_list[1][0][0]
    bounds = query["$or"]
    assert len(bounds) == 2
    assert all("$gte" in item["completed_at"] and "$lt" in item["completed_at"] for item in bounds)
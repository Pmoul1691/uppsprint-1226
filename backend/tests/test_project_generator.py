from datetime import date

import pytest

from services.project_generator import ProjectGenerationError, validate_project_proposal
from services.project_generator import ProjectGenerationError, validate_and_normalize

TODAY = date(2026, 8, 30)


def _action(title="Sort the garage", **overrides):
    return {
        "title": title,
        "description": "All loose items are grouped by category.",
        "estimated_minutes": 45,
        "timeframe": "This week",
        "target_date": "2026-09-02",
        "priority": "medium",
        **overrides,
    }


def test_validates_and_normalizes_project_proposal():
    result = validate_project_proposal({
        "project_name": "  Clear   the garage ",
        "outcome_summary": " Both cars fit inside. ",
        "actions": [
            _action(),
            _action("Label every storage zone", estimated_minutes=999, priority="unexpected"),
            _action("Sweep the garage floor"),
        ],
    }, TODAY)

    assert result["project_name"] == "Clear the garage"
    assert [item["action_id"] for item in result["actions"]] == ["action-1", "action-2", "action-3"]
    assert result["actions"][1]["estimated_minutes"] == 180
    assert result["actions"][1]["priority"] == "medium"


@pytest.mark.parametrize("bad_date", ["not-a-date", "2026-08-29", "2028-01-01"])
def test_rejects_proposal_when_any_action_has_invalid_date(bad_date):
    with pytest.raises(ProjectGenerationError, match="date"):
        validate_project_proposal({
            "project_name": "Clear the garage",
            "outcome_summary": "Both cars fit inside.",
            "actions": [
                _action(target_date=bad_date),
                _action("Label shelves"),
                _action("Sweep the floor"),
            ],
        }, TODAY)


def test_rejects_duplicate_action_titles():
    with pytest.raises(ProjectGenerationError, match="duplicate"):
        validate_project_proposal({
            "project_name": "Clear the garage",
            "outcome_summary": "Both cars fit inside.",
            "actions": [
                _action(),
                _action("  SORT THE GARAGE  "),
                _action("Sweep the floor"),
            ],
        }, TODAY)

def test_project_proposal_uses_local_ids_and_normalizes_actions():
    result = validate_and_normalize(
        {
            "project_name": " Clean the garage ",
            "summary": "Make room for both bikes.",
            "actions": [
                {
                    "action_id": "model-controlled-id",
                    "title": "Sort the loose tools",
                    "description": "Put each tool into a keep or donate group.",
                    "estimated_minutes": 999,
                    "target_date": "2026-09-01",
                    "timeframe": "",
                }
            ],
        },
        "Clean the garage",
        TODAY,
    )

    action = result["actions"][0]
    assert result["project_name"] == "Clean the garage"
    assert action["action_id"] != "model-controlled-id"
    assert action["estimated_minutes"] == 180
    assert action["target_date"] == "2026-09-01"

def test_project_proposal_drops_invalid_dates_but_keeps_honest_timeframes():
    result = validate_and_normalize(
        {
            "project_name": "Certification application",
            "actions": [
                {
                    "title": "Gather the required records",
                    "estimated_minutes": 45,
                    "target_date": "2020-01-01",
                    "timeframe": "This week",
                }
            ],
        },
        "Submit my certification application",
        TODAY,
    )
    assert result["actions"][0]["target_date"] is None
    assert result["actions"][0]["timeframe"] == "This week"

def test_project_proposal_rejects_actions_without_date_or_timeframe():
    with pytest.raises(ProjectGenerationError):
        validate_and_normalize(
            {
                "project_name": "Clean the garage",
                "actions": [{"title": "Sort tools", "estimated_minutes": 30}],
            },
            "Clean the garage",
            TODAY,
        )

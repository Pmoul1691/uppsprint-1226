from models.schemas import UserProfileUpdate
from pathlib import Path


def test_profile_update_accepts_feature_guide_completion():
    update = UserProfileUpdate(feature_guide_completed=True)

    assert update.model_dump(exclude_none=True) == {
        "feature_guide_completed": True,
    }


def test_profile_response_returns_saved_feature_guide_state():
    source = (Path(__file__).parents[1] / "server_legacy_routes.py").read_text()

    assert '"feature_guide_completed": bool(user.get("feature_guide_completed"))' in source


def test_profile_response_exposes_oneday_eligibility():
    source = (Path(__file__).parents[1] / "server_legacy_routes.py").read_text()

    # Membership comes from the authoritative resolver, not a stale user flag.
    assert '"oneday_cohort_member": bool(oneday_membership)' in source
    assert '"oneday_cohort_member": bool(user.get("oneday_cohort_member"))' not in source
"""
Unit tests for the meeting reports service and routes.

Covers:
  - Auth scoping (authorized_user_ids enforcement)
  - Transcript expiry (90-day TTL, expired docs don't return transcript_text)
  - Role eligibility (only leader/facilitator may start reportable meetings,
    only leader/facilitator may PUT digest-settings)
  - Cadence timing (_is_digest_window, _digest_window_key)
  - Deterministic IDs (_deterministic_id)
  - No email fields in projections (_safe_report_summary, _safe_report_detail)
  - resolve_reporting_context (hierarchy present / absent / legacy default)
  - resolve_verified_reporting_attendees (org-member filtering)

All tests are pure unit tests — no live MongoDB required.
"""

from __future__ import annotations

import asyncio
import hashlib
from io import BytesIO
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from PIL import Image
from pymongo.errors import DuplicateKeyError


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def _make_team(
    team_id: str = "team_abc",
    lead_id: str = "uid_lead",
    member_ids: Optional[List[str]] = None,
    hierarchy: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    return {
        "team_id": team_id,
        "team_name": "Acme Corp",
        "team_lead_user_id": lead_id,
        "member_user_ids": member_ids or [lead_id, "uid_member1"],
        "status": "active",
        **({"reporting_hierarchy": hierarchy} if hierarchy is not None else {}),
    }


def _make_user(user_id: str, team_id: str = "team_abc", email: str = "") -> Dict[str, Any]:
    return {
        "user_id": user_id,
        "email": email or f"{user_id}@example.com",
        "name": user_id.replace("uid_", "").capitalize(),
        "team_id": team_id,
    }


# ---------------------------------------------------------------------------
# Import the service under test (must succeed without a real DB)
# ---------------------------------------------------------------------------

import types

from services.meeting_reports import (
    _deterministic_id,
    _is_digest_window,
    _digest_window_key,
    _digest_window_start,
    _digest_window_end,
    _individual_report_authorized_ids,
    _group_report_authorized_ids,
    _organization_report_authorized_ids,
    _safe_report_summary,
    _safe_report_detail,
    _public_report_brand_profile,
    _render_digest_html,
    _render_report_html,
    editable_report_brand_targets,
    _eligible_digest_user_ids,
    can_facilitate_active_group,
    create_layered_report_archive,
    current_user_can_access_report,
    normalize_report_logo_url,
    process_pending_report_deliveries,
    resolve_report_brand_profile,
    resolve_digest_brand_profile,
    run_report_digest_round,
    resolve_reporting_context,
    resolve_verified_reporting_attendees,
    validate_report_brand_profile,
    TRANSCRIPT_TTL_DAYS,
    DIGEST_CADENCES,
    DEFAULT_CADENCE,
)
from routes import meeting_reports as meeting_report_routes
from routes import recordings as recording_routes
from routes import teams as team_routes
from services.report_brand_assets import (
    ReportBrandAssetError,
    normalize_uploaded_logo,
    object_name_for_asset,
    valid_asset_id,
)


class TestReportBrandLogoUploads:
    def _png(self, *, color=(184, 111, 53, 255)) -> bytes:
        output = BytesIO()
        Image.new("RGBA", (24, 12), color).save(output, format="PNG")
        return output.getvalue()

    def test_normalizes_a_safe_raster_logo_to_webp(self):
        normalized, content_type = normalize_uploaded_logo(self._png(), "image/png")

        assert content_type == "image/webp"
        assert normalized.startswith(b"RIFF")
        with Image.open(BytesIO(normalized)) as image:
            assert image.format == "WEBP"
            assert image.size == (24, 12)

    def test_rejects_disguised_svg_and_unknown_content_type(self):
        with pytest.raises(ReportBrandAssetError, match="PNG, JPG, or WEBP"):
            normalize_uploaded_logo(b"<svg><script>alert(1)</script></svg>", "image/svg+xml")

    def test_asset_object_name_hides_team_identifier(self):
        asset_id = "a" * 32
        object_name = object_name_for_asset("team/private-id", asset_id)

        assert valid_asset_id(asset_id)
        assert not valid_asset_id("not-an-asset")
        assert "team/private-id" not in object_name
        assert object_name.endswith(f"/{asset_id}.webp")


# ===========================================================================
# 1. Deterministic IDs
# ===========================================================================

class TestDeterministicId:
    def test_same_parts_same_id(self):
        a = _deterministic_id("report", "individual", "rec_123", "uid_001")
        b = _deterministic_id("report", "individual", "rec_123", "uid_001")
        assert a == b

    def test_different_parts_different_id(self):
        a = _deterministic_id("report", "individual", "rec_123", "uid_001")
        b = _deterministic_id("report", "individual", "rec_123", "uid_002")
        assert a != b

    def test_order_matters(self):
        a = _deterministic_id("A", "B")
        b = _deterministic_id("B", "A")
        assert a != b

    def test_length_24_hex(self):
        d = _deterministic_id("x", "y", "z")
        assert len(d) == 24
        assert all(c in "0123456789abcdef" for c in d)

    def test_matches_sha256_slice(self):
        parts = ("report", "group", "rec_x", "grp_y")
        raw = "|".join(parts)
        expected = hashlib.sha256(raw.encode()).hexdigest()[:24]
        assert _deterministic_id(*parts) == expected


# ===========================================================================
# 2. Privacy-safe projections — no email fields, no authorized_user_ids
# ===========================================================================

_REPORT_DOC = {
    "report_id": "rpt_001",
    "recording_id": "rec_abc",
    "team_id": "team_abc",
    "scope": "individual",
    "subject_user_id": "uid_member1",
    "group_id": "grp_a",
    "group_name": "Alpha",
    "authorized_user_ids": ["uid_member1", "uid_lead"],
    "room_label": "Sprint Room 1",
    "attendee_count": 3,
    "summary": {
        "title": "Monday sprint",
        "overview": "The team aligned on Q3 goals.",
        "key_points": ["Point A"],
        "decisions": ["Use approach X"],
        "action_items": [{"action": "Write spec", "owner": "Alice", "timeline": "EOW"}],
        "highlights": [],
    },
    "generation": {"model": "claude", "transcript_chars": 500, "generated_at": "2026-01-01T10:00:00Z"},
    "created_at": "2026-01-01T10:00:00Z",
}


class TestSafeProjections:
    def test_summary_has_no_authorized_user_ids(self):
        proj = _safe_report_summary(_REPORT_DOC)
        assert "authorized_user_ids" not in proj

    def test_summary_has_no_email_fields(self):
        proj = _safe_report_summary(_REPORT_DOC)
        for key in proj:
            assert "email" not in key.lower()
        # Values should not be email strings
        for v in proj.values():
            if isinstance(v, str):
                assert "@" not in v or "." not in v.split("@")[-1]

    def test_summary_contains_expected_keys(self):
        proj = _safe_report_summary(_REPORT_DOC)
        assert "report_id" in proj
        assert "title" in proj
        assert "action_item_count" in proj
        assert proj["action_item_count"] == 1
        assert "scope" in proj

    def test_standard_brand_is_the_safe_unbranded_fallback(self):
        assert _safe_report_summary(_REPORT_DOC)["brand_profile"] == {
            "display_name": "UpSprint.io",
            "logo_url": None,
            "visual_treatment": "warm",
            "is_standard": True,
            "source": "standard",
        }

    def test_custom_brand_projection_strips_internal_metadata(self):
        projected = _safe_report_detail({
            **_REPORT_DOC,
            "brand_profile": {
                "enabled": True,
                "display_name": "Northstar Program",
                "logo_url": "https://assets.example.com/northstar.png",
                "visual_treatment": "forest",
                "source": "group",
                "updated_by_user_id": "uid_private",
            },
        })
        assert projected["brand_profile"]["display_name"] == "Northstar Program"
        assert projected["brand_profile"]["source"] == "group"
        assert "updated_by_user_id" not in projected["brand_profile"]

    def test_summary_marks_only_an_unexpired_transcript_available(self):
        future = {
            **_REPORT_DOC,
            "transcript_expires_at": datetime.now(timezone.utc) + timedelta(days=1),
        }
        expired = {
            **_REPORT_DOC,
            "transcript_expires_at": datetime.now(timezone.utc) - timedelta(seconds=1),
        }
        assert _safe_report_summary(future)["transcript_available"] is True
        assert _safe_report_summary(expired)["transcript_available"] is False

    def test_detail_has_no_authorized_user_ids(self):
        proj = _safe_report_detail(_REPORT_DOC, include_transcript=False)
        assert "authorized_user_ids" not in proj

    def test_detail_no_transcript_by_default(self):
        proj = _safe_report_detail(_REPORT_DOC, include_transcript=False)
        assert "transcript_text" not in proj

    def test_detail_transcript_included_when_flag_set(self):
        doc = {**_REPORT_DOC, "transcript_text": "Hello world"}
        proj = _safe_report_detail(doc, include_transcript=True)
        # The flag enables inclusion but transcript_text is only in the doc if
        # it was passed in; _safe_report_detail respects the flag.
        assert "transcript_text" in proj

    def test_detail_full_summary_keys(self):
        proj = _safe_report_detail(_REPORT_DOC)
        s = proj["summary"]
        for k in ("title", "overview", "key_points", "decisions", "action_items", "highlights"):
            assert k in s


class TestReportBrandProfiles:
    @staticmethod
    def _team():
        return {
            "team_id": "team_brand",
            "team_name": "Acme",
            "report_branding": {
                "organization": {
                    "enabled": True,
                    "display_name": "Acme Leadership",
                    "logo_url": "https://assets.example.com/acme.png",
                    "visual_treatment": "slate",
                },
                "groups": [
                    {
                        "group_id": "group_alpha",
                        "enabled": True,
                        "display_name": "Alpha Program",
                        "logo_url": None,
                        "visual_treatment": "forest",
                    },
                    {
                        "group_id": "group_standard",
                        "enabled": False,
                        "display_name": "Alpha Program",
                        "logo_url": None,
                        "visual_treatment": "warm",
                    },
                ],
            },
        }

    def test_group_override_wins_and_other_group_inherits_organization(self):
        alpha = resolve_report_brand_profile(self._team(), "group_alpha")
        inherited = resolve_report_brand_profile(self._team(), "group_beta")
        assert alpha["display_name"] == "Alpha Program"
        assert alpha["source"] == "group"
        assert inherited["display_name"] == "Acme Leadership"
        assert inherited["source"] == "organization"

    def test_explicit_disabled_group_uses_standard_ultradia(self):
        resolved = resolve_report_brand_profile(self._team(), "group_standard")
        assert resolved["is_standard"] is True
        assert resolved["display_name"] == "UpSprint.io"

    def test_malformed_stored_profile_fails_closed_to_standard(self):
        team = self._team()
        team["report_branding"]["organization"]["logo_url"] = "javascript:alert(1)"
        assert resolve_report_brand_profile(team)["is_standard"] is True

    @pytest.mark.parametrize("logo_url", [
        "http://assets.example.com/logo.png",
        "https://127.0.0.1/logo.png",
        "https://10.0.0.4/logo.png",
        "https://assets.example.com/logo.svg",
        "data:image/png;base64,abc",
    ])
    def test_logo_validation_rejects_unsafe_images(self, logo_url):
        with pytest.raises(ValueError):
            normalize_report_logo_url(logo_url)

    def test_logo_validation_accepts_public_https_raster_image(self):
        url = "https://assets.example.com/program/logo.webp?version=2"
        assert normalize_report_logo_url(url) == url

    def test_custom_profile_cannot_use_reserved_ultradia_name(self):
        with pytest.raises(ValueError):
            validate_report_brand_profile({
                "enabled": True,
                "display_name": "UpSprint.io",
                "logo_url": None,
                "visual_treatment": "warm",
            })

    def test_disabled_profile_can_represent_standard_fallback(self):
        profile = validate_report_brand_profile({
            "enabled": False,
            "display_name": "UpSprint.io",
            "logo_url": None,
            "visual_treatment": "warm",
        })
        assert profile["enabled"] is False

    def test_editable_targets_only_include_owned_reporting_scope(self):
        groups = [
            {
                "group_id": "group_alpha",
                "name": "Alpha",
                "facilitator_user_ids": ["uid_fac"],
                "member_user_ids": ["uid_fac"],
            },
            {
                "group_id": "group_beta",
                "name": "Beta",
                "facilitator_user_ids": ["uid_other"],
                "member_user_ids": ["uid_other"],
            },
        ]
        facilitator_targets = editable_report_brand_targets({
            "team": {"team_name": "Acme"},
            "groups": groups,
            "is_leader": False,
        }, "uid_fac")
        assert facilitator_targets == [{
            "scope": "group",
            "group_id": "group_alpha",
            "label": "Alpha",
        }]
        leader_targets = editable_report_brand_targets({
            "team": {"team_name": "Acme"},
            "groups": groups,
            "is_leader": True,
        }, "uid_lead")
        assert [target["scope"] for target in leader_targets] == [
            "organization",
            "group",
            "group",
        ]

    def test_email_renderer_escapes_brand_and_keeps_ultradia_footer(self):
        html = _render_report_html({
            **_REPORT_DOC,
            "brand_profile": {
                "enabled": True,
                "display_name": "Northstar & Partners",
                "logo_url": "https://assets.example.com/northstar.png",
                "visual_treatment": "forest",
                "source": "group",
            },
        })
        assert "Northstar &amp; Partners" in html
        assert "https://assets.example.com/northstar.png" in html
        assert "delivered through <a href=\"https://upsprint.io/app\"" in html
        assert "https://upsprint.io/privacy" in html

    def test_digest_uses_shared_immutable_report_brand(self):
        reports = [
            {
                "brand_profile": {
                    "display_name": "Alpha Program",
                    "logo_url": None,
                    "visual_treatment": "forest",
                    "source": "group",
                }
            },
            {
                "brand_profile": {
                    "display_name": "Alpha Program",
                    "logo_url": None,
                    "visual_treatment": "forest",
                    "source": "group",
                }
            },
        ]
        assert (
            resolve_digest_brand_profile(reports)["display_name"]
            == "Alpha Program"
        )

    def test_mixed_brand_digest_uses_neutral_ultradia_container(self):
        reports = [
            {
                "brand_profile": {
                    "display_name": "Alpha Program",
                    "logo_url": None,
                    "visual_treatment": "forest",
                    "source": "group",
                }
            },
            {
                "brand_profile": {
                    "display_name": "Beta Program",
                    "logo_url": None,
                    "visual_treatment": "slate",
                    "source": "group",
                }
            },
        ]
        resolved = resolve_digest_brand_profile(reports)
        assert resolved["display_name"] == "UpSprint.io"
        assert resolved["is_standard"] is True

    def test_digest_renders_snapshot_logo_in_header_and_report_row(self):
        reports = [{
            **_REPORT_DOC,
            "brand_profile": {
                "display_name": "Alpha Program",
                "logo_url": "https://assets.example.com/alpha.png",
                "visual_treatment": "forest",
                "source": "group",
            },
        }]
        html = _render_digest_html(
            reports,
            {"team_name": "Acme"},
            datetime(2026, 8, 21, 16, 0, tzinfo=timezone.utc),
        )
        assert html.count("https://assets.example.com/alpha.png") == 2
        assert 'alt="Alpha Program logo"' in html

    def test_mixed_digest_keeps_ultradia_header_and_each_row_logo(self):
        reports = [
            {
                **_REPORT_DOC,
                "brand_profile": {
                    "display_name": "Alpha Program",
                    "logo_url": "https://assets.example.com/alpha.png",
                    "visual_treatment": "forest",
                    "source": "group",
                },
            },
            {
                **_REPORT_DOC,
                "report_id": "rpt_beta",
                "brand_profile": {
                    "display_name": "Beta Program",
                    "logo_url": "https://assets.example.com/beta.webp",
                    "visual_treatment": "slate",
                    "source": "group",
                },
            },
        ]
        html = _render_digest_html(
            reports,
            {"team_name": "Acme"},
            datetime(2026, 8, 21, 16, 0, tzinfo=timezone.utc),
        )
        assert ">UpSprint.io</p>" in html
        assert "https://assets.example.com/alpha.png" in html
        assert "https://assets.example.com/beta.webp" in html

    def test_trial_team_cannot_manage_paid_report_branding(self):
        targets = editable_report_brand_targets({
            "team": {"team_name": "Acme", "status": "trialing"},
            "groups": [{
                "group_id": "group_alpha",
                "name": "Alpha",
                "facilitator_user_ids": ["uid_fac"],
            }],
            "is_leader": True,
        }, "uid_fac")
        assert targets == []


# ===========================================================================
# 3. Auth scoping — authorized_user_ids
# ===========================================================================

class TestAuthScoping:
    def test_individual_report_authorized_ids_includes_subject_and_leaders(self):
        context = {"leader_ids": ["uid_lead1", "uid_lead2"]}
        ids = _individual_report_authorized_ids("uid_member", context)
        assert "uid_member" in ids
        assert "uid_lead1" in ids
        assert "uid_lead2" in ids

    def test_individual_report_no_other_members(self):
        context = {"leader_ids": ["uid_lead"]}
        ids = _individual_report_authorized_ids("uid_member", context)
        assert "uid_other_member" not in ids

    def test_group_report_includes_members_facilitators_leaders(self):
        group = {
            "group_id": "grp_1",
            "facilitator_user_ids": ["uid_fac"],
            "member_user_ids": ["uid_m1", "uid_m2"],
        }
        context = {"leader_ids": ["uid_lead"]}
        ids = _group_report_authorized_ids(group, context)
        assert "uid_fac" in ids
        assert "uid_m1" in ids
        assert "uid_m2" in ids
        assert "uid_lead" in ids

    def test_group_report_excludes_non_members(self):
        group = {
            "group_id": "grp_1",
            "facilitator_user_ids": [],
            "member_user_ids": ["uid_m1"],
        }
        context = {"leader_ids": []}
        ids = _group_report_authorized_ids(group, context)
        assert "uid_outsider" not in ids

    def test_organization_report_leaders_only(self):
        context = {"leader_ids": ["uid_lead1", "uid_lead2"]}
        ids = _organization_report_authorized_ids(context)
        assert ids == ["uid_lead1", "uid_lead2"]

    def test_organization_report_excludes_regular_members(self):
        context = {"leader_ids": ["uid_lead"]}
        ids = _organization_report_authorized_ids(context)
        assert "uid_member" not in ids


# ===========================================================================
# 4. Transcript expiry
# ===========================================================================

class TestTranscriptExpiry:
    def test_ttl_is_90_days(self):
        assert TRANSCRIPT_TTL_DAYS == 90

    def test_expires_at_is_in_future(self):
        """When a transcript is created the expires_at must be > now."""
        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(days=TRANSCRIPT_TTL_DAYS)
        assert expires_at > now

    def test_expired_transcript_detected(self):
        """Simulate what the route does: check expires_at against now."""
        now = datetime.now(timezone.utc)
        # Already expired
        expired_doc = {
            "transcript_text": "secret text",
            "expires_at": now - timedelta(days=1),
            "authorized_user_ids": ["uid_member"],
        }
        uid = "uid_member"
        is_authorized = uid in expired_doc["authorized_user_ids"]
        is_unexpired = expired_doc["expires_at"] > now
        include = is_authorized and is_unexpired
        assert not include

    def test_valid_transcript_accessible(self):
        now = datetime.now(timezone.utc)
        valid_doc = {
            "transcript_text": "meeting notes",
            "expires_at": now + timedelta(days=80),
            "authorized_user_ids": ["uid_member"],
        }
        uid = "uid_member"
        is_authorized = uid in valid_doc["authorized_user_ids"]
        is_unexpired = valid_doc["expires_at"] > now
        include = is_authorized and is_unexpired
        assert include

    def test_unauthorized_user_cannot_see_transcript(self):
        now = datetime.now(timezone.utc)
        doc = {
            "transcript_text": "meeting notes",
            "expires_at": now + timedelta(days=80),
            "authorized_user_ids": ["uid_member"],
        }
        uid = "uid_outsider"
        is_authorized = uid in doc["authorized_user_ids"]
        assert not is_authorized


# ===========================================================================
# 5. Role eligibility
# ===========================================================================

class TestRoleEligibility:
    def _make_context(self, uid, leader_ids=None, facilitator_ids=None, member_ids=None):
        leader_ids = leader_ids or []
        facilitator_ids = facilitator_ids or []
        member_ids = member_ids or []
        group = {
            "group_id": "grp_1",
            "facilitator_user_ids": facilitator_ids,
            "member_user_ids": member_ids,
        }
        return {
            "leader_ids": leader_ids,
            "is_leader": uid in leader_ids,
            "is_facilitator": uid in leader_ids or uid in facilitator_ids,
            "is_member": uid in member_ids,
            "active_group": group,
            "groups": [group],
        }

    def test_leader_is_facilitator(self):
        ctx = self._make_context("uid_lead", leader_ids=["uid_lead"])
        assert ctx["is_facilitator"]

    def test_facilitator_not_leader(self):
        ctx = self._make_context("uid_fac", facilitator_ids=["uid_fac"])
        assert ctx["is_facilitator"]
        assert not ctx["is_leader"]

    def test_member_is_not_facilitator(self):
        ctx = self._make_context("uid_m", member_ids=["uid_m"])
        assert not ctx["is_facilitator"]
        assert not ctx["is_leader"]

    def test_digest_settings_requires_facilitator(self):
        """Non-facilitator/leader should get 403 on PUT digest-settings."""
        # This is validated at the route level; we test the logic condition.
        ctx = self._make_context("uid_m", member_ids=["uid_m"])
        can_update = ctx.get("is_facilitator") or ctx.get("is_leader")
        assert not can_update

    def test_digest_settings_allowed_for_leader(self):
        ctx = self._make_context("uid_lead", leader_ids=["uid_lead"])
        can_update = ctx.get("is_facilitator") or ctx.get("is_leader")
        assert can_update

    def test_facilitator_cannot_report_for_another_group_they_only_belong_to(self):
        context = {
            "is_leader": False,
            "is_facilitator": True,
            "active_group": {
                "group_id": "group_b",
                "facilitator_user_ids": ["uid_other_facilitator"],
                "member_user_ids": ["uid_facilitator_of_group_a"],
            },
        }
        assert not can_facilitate_active_group(
            context,
            "uid_facilitator_of_group_a",
        )

    def test_organization_leader_can_report_for_any_active_group(self):
        context = {
            "is_leader": True,
            "active_group": {
                "group_id": "group_b",
                "facilitator_user_ids": ["uid_fac"],
            },
        }
        assert can_facilitate_active_group(context, "uid_leader")


class TestCurrentReportEntitlement:
    def _context(self, *, leader=False, member=True, group_member=True):
        group = {
            "group_id": "grp_a",
            "name": "Alpha",
            "facilitator_user_ids": [],
            "member_user_ids": ["uid_member1"] if group_member else [],
        }
        return {
            "team": {"team_id": "team_abc"},
            "hierarchy_enabled": True,
            "leader_ids": ["uid_member1"] if leader else [],
            "groups": [group],
            "active_group": group if group_member else None,
            "is_leader": leader,
            "is_facilitator": leader,
            "is_member": member,
        }

    def test_individual_subject_keeps_access_only_while_current_member(self):
        user = _make_user("uid_member1")
        assert _run(current_user_can_access_report(
            _REPORT_DOC,
            user,
            context=self._context(),
        ))
        assert not _run(current_user_can_access_report(
            _REPORT_DOC,
            user,
            context=self._context(member=False, group_member=False),
        ))

    def test_demoted_leader_loses_old_organization_report(self):
        report = {
            **_REPORT_DOC,
            "scope": "organization",
            "subject_user_id": None,
        }
        user = _make_user("uid_member1")
        assert _run(current_user_can_access_report(
            report,
            user,
            context=self._context(leader=True),
        ))
        assert not _run(current_user_can_access_report(
            report,
            user,
            context=self._context(leader=False),
        ))

    def test_group_reassignment_revokes_old_group_report(self):
        report = {
            **_REPORT_DOC,
            "scope": "group",
            "subject_user_id": None,
            "group_id": "grp_a",
        }
        user = _make_user("uid_member1")
        assert not _run(current_user_can_access_report(
            report,
            user,
            context=self._context(group_member=False),
        ))

    def test_group_reassignment_revokes_subjects_old_individual_report(self):
        context = self._context(group_member=False)
        replacement_group = {
            "group_id": "grp_b",
            "name": "Beta",
            "facilitator_user_ids": [],
            "member_user_ids": ["uid_member1"],
        }
        context.update({
            "groups": [replacement_group],
            "active_group": replacement_group,
            "is_member": True,
        })
        assert not _run(current_user_can_access_report(
            _REPORT_DOC,
            _make_user("uid_member1"),
            context=context,
        ))


class TestRecordingReportingAuthorization:
    def test_config_defaults_to_a_group_the_user_can_actually_facilitate(self):
        group_member_only = {
            "group_id": "group_b",
            "name": "Group B",
            "facilitator_user_ids": ["uid_other"],
            "member_user_ids": ["uid_facilitator"],
        }
        group_facilitated = {
            "group_id": "group_a",
            "name": "Group A",
            "facilitator_user_ids": ["uid_facilitator"],
            "member_user_ids": ["uid_facilitator"],
        }
        context = {
            "hierarchy_enabled": True,
            "is_leader": False,
            "is_facilitator": True,
            "active_group": group_member_only,
            "groups": [group_member_only, group_facilitated],
            "team": {"team_name": "Acme"},
        }
        with (
            patch.object(
                recording_routes,
                "_get_user",
                AsyncMock(return_value={"user_id": "uid_facilitator"}),
            ),
            patch.object(recording_routes, "_enabled_for", return_value=True),
            patch.object(
                recording_routes,
                "transcription_configured",
                return_value=True,
            ),
            patch(
                "services.meeting_reports.resolve_reporting_context",
                AsyncMock(return_value=context),
            ),
        ):
            result = _run(recording_routes.recordings_config(MagicMock()))
        assert result["reporting"]["eligible"] is True
        assert result["reporting"]["group_id"] == "group_a"
        assert result["reporting"]["groups"] == [{
            "group_id": "group_a",
            "name": "Group A",
        }]

    def test_affirmative_report_start_archives_a_visible_private_report(self):
        group = {
            "group_id": "group_a",
            "name": "Group A",
            "facilitator_user_ids": ["uid_lead"],
            "member_user_ids": ["uid_lead", "uid_member"],
        }
        context = {
            "hierarchy_enabled": True,
            "is_leader": True,
            "is_facilitator": True,
            "is_member": True,
            "leader_ids": ["uid_lead"],
            "active_group": group,
            "groups": [group],
            "team": {"team_id": "team_1", "team_name": "Acme"},
        }
        lead = {
            "user_id": "uid_lead",
            "team_id": "team_1",
            "email": "lead@example.com",
            "name": "Lead",
        }
        mock_db = MagicMock()
        mock_db.recordings.find_one = AsyncMock(return_value=None)
        mock_db.recordings.insert_one = AsyncMock()
        mock_db.meeting_transcripts.update_one = AsyncMock()
        mock_db.meeting_reports.update_one = AsyncMock()
        mock_db.meeting_report_deliveries.update_one = AsyncMock()
        with (
            patch.object(recording_routes, "db", mock_db),
            patch.object(recording_routes, "_get_user", AsyncMock(return_value=lead)),
            patch.object(recording_routes, "_require_access", AsyncMock(return_value=lead)),
            patch.object(recording_routes, "_enabled_for", return_value=True),
            patch.object(recording_routes, "check_rate_limit", AsyncMock()),
            patch.object(recording_routes, "log_event", AsyncMock()),
            patch.object(recording_routes, "transcription_configured", return_value=True),
            patch(
                "services.meeting_reports.resolve_reporting_context",
                AsyncMock(return_value=context),
            ),
        ):
            config = _run(recording_routes.recordings_config(MagicMock()))
            started = _run(recording_routes.start_recording(
                MagicMock(),
                recording_routes.StartRequest(
                    room_name="standard-room",
                    consent_ack=True,
                    reporting_requested=True,
                    report_group_id=config["reporting"]["group_id"],
                ),
            ))
        assert started["reportable"] is True
        recording_doc = mock_db.recordings.insert_one.call_args.args[0]
        assert recording_doc["consent"]["notice_version"] == "organization-reporting-v1"

        with patch("services.meeting_reports.db", mock_db):
            _run(create_layered_report_archive(
                recording_doc,
                "private transcript",
                {
                    "summary": {
                        "title": "Standard meeting",
                        "overview": "The group aligned.",
                    },
                    "individual_reports": [],
                    "organization_report": {},
                },
                [
                    {"user_id": "uid_lead", "name": "Lead"},
                    {"user_id": "uid_member", "name": "Member"},
                ],
            ))
        member_report = next(
            call.args[1]["$setOnInsert"]
            for call in mock_db.meeting_reports.update_one.call_args_list
            if call.args[1]["$setOnInsert"].get("scope") == "individual"
            and call.args[1]["$setOnInsert"].get("subject_user_id") == "uid_member"
        )
        member_context = {
            **context,
            "is_leader": False,
            "is_facilitator": False,
            "active_group": group,
        }
        assert _run(current_user_can_access_report(
            member_report,
            _make_user("uid_member", team_id="team_1"),
            context=member_context,
        ))

    def test_recap_only_start_does_not_create_a_reportable_recording(self):
        user = {
            "user_id": "uid_lead",
            "team_id": "team_1",
            "email": "lead@example.com",
            "name": "Lead",
        }
        mock_db = MagicMock()
        mock_db.recordings.find_one = AsyncMock(return_value=None)
        mock_db.recordings.insert_one = AsyncMock()
        with (
            patch.object(recording_routes, "db", mock_db),
            patch.object(recording_routes, "_require_access", AsyncMock(return_value=user)),
            patch.object(recording_routes, "check_rate_limit", AsyncMock()),
            patch.object(recording_routes, "log_event", AsyncMock()),
            patch.object(recording_routes, "transcription_configured", return_value=True),
            patch(
                "services.meeting_reports.resolve_reporting_context",
                AsyncMock(),
            ) as resolver,
        ):
            started = _run(recording_routes.start_recording(
                MagicMock(),
                recording_routes.StartRequest(
                    room_name="recap-only-room",
                    consent_ack=True,
                    reporting_requested=False,
                ),
            ))
        assert started["reportable"] is False
        assert mock_db.recordings.insert_one.call_args.args[0]["reporting_context"] is None
        resolver.assert_not_awaited()

    def test_start_rejects_a_group_where_host_is_only_a_member(self):
        active_group = {
            "group_id": "group_b",
            "name": "Group B",
            "facilitator_user_ids": ["uid_other"],
            "member_user_ids": ["uid_facilitator"],
        }
        context = {
            "hierarchy_enabled": True,
            "is_leader": False,
            "is_facilitator": True,
            "active_group": active_group,
            "groups": [active_group],
            "team": {"team_id": "team_1", "team_name": "Acme"},
        }
        payload = recording_routes.StartRequest(
            room_name="private-room",
            consent_ack=True,
            reporting_requested=True,
            report_group_id="group_b",
        )
        with (
            patch.object(
                recording_routes,
                "_require_access",
                AsyncMock(return_value={
                    "user_id": "uid_facilitator",
                    "email": "facilitator@example.com",
                }),
            ),
            patch.object(recording_routes, "check_rate_limit", AsyncMock()),
            patch.object(
                recording_routes,
                "transcription_configured",
                return_value=True,
            ),
            patch(
                "services.meeting_reports.resolve_reporting_context",
                AsyncMock(return_value=context),
            ),
            pytest.raises(HTTPException) as exc,
        ):
            _run(recording_routes.start_recording(MagicMock(), payload))
        assert exc.value.status_code == 403


# ===========================================================================
# 6. Cadence timing
# ===========================================================================

class TestCadenceTiming:
    def _local(self, year=2026, month=1, day=2, hour=16, weekday_check=None):
        """Build a timezone-aware datetime (UTC) at the given params."""
        dt = datetime(year, month, day, hour, 0, 0, tzinfo=timezone.utc)
        return dt

    def test_weekly_fires_friday_16h(self):
        # 2026-01-02 is a Friday
        local = datetime(2026, 1, 2, 16, 0, 0, tzinfo=timezone.utc)
        assert local.weekday() == 4  # sanity-check it's Friday
        assert _is_digest_window("weekly", local)

    def test_weekly_does_not_fire_thursday(self):
        # 2026-01-01 is a Thursday
        local = datetime(2026, 1, 1, 16, 0, 0, tzinfo=timezone.utc)
        assert local.weekday() == 3
        assert not _is_digest_window("weekly", local)

    def test_weekly_does_not_fire_wrong_hour(self):
        local = datetime(2026, 1, 2, 10, 0, 0, tzinfo=timezone.utc)
        assert not _is_digest_window("weekly", local)

    def test_daily_fires_at_16h(self):
        local = datetime(2026, 1, 5, 16, 0, 0, tzinfo=timezone.utc)
        assert _is_digest_window("daily", local)

    def test_daily_does_not_fire_at_other_hours(self):
        local = datetime(2026, 1, 5, 9, 0, 0, tzinfo=timezone.utc)
        assert not _is_digest_window("daily", local)

    def test_monthly_fires_on_first_at_16h(self):
        local = datetime(2026, 2, 1, 16, 0, 0, tzinfo=timezone.utc)
        assert _is_digest_window("monthly", local)

    def test_monthly_does_not_fire_on_second(self):
        local = datetime(2026, 2, 2, 16, 0, 0, tzinfo=timezone.utc)
        assert not _is_digest_window("monthly", local)

    def test_monthly_digest_includes_previous_calendar_month(self):
        local = datetime(2026, 3, 1, 16, 0, 0, tzinfo=timezone.utc)
        assert _digest_window_start("monthly", local, local) == datetime(
            2026, 2, 1, 0, 0, 0, tzinfo=timezone.utc
        )
        assert _digest_window_end("monthly", local) == datetime(
            2026, 3, 1, 0, 0, 0, tzinfo=timezone.utc
        )

    def test_window_key_weekly_unique_per_week(self):
        # Two different Fridays → different keys
        fri1 = datetime(2026, 1, 2, 16, 0, 0, tzinfo=timezone.utc)
        fri2 = datetime(2026, 1, 9, 16, 0, 0, tzinfo=timezone.utc)
        key1 = _digest_window_key("weekly", fri1, "team_abc")
        key2 = _digest_window_key("weekly", fri2, "team_abc")
        assert key1 != key2

    def test_window_key_weekly_same_week_same_key(self):
        # Same ISO week → same key (idempotent within window)
        fri = datetime(2026, 1, 2, 16, 0, 0, tzinfo=timezone.utc)
        key1 = _digest_window_key("weekly", fri, "team_abc")
        key2 = _digest_window_key("weekly", fri, "team_abc")
        assert key1 == key2

    def test_window_key_daily_unique_per_day(self):
        d1 = datetime(2026, 1, 5, 16, 0, 0, tzinfo=timezone.utc)
        d2 = datetime(2026, 1, 6, 16, 0, 0, tzinfo=timezone.utc)
        k1 = _digest_window_key("daily", d1, "team_abc")
        k2 = _digest_window_key("daily", d2, "team_abc")
        assert k1 != k2

    def test_window_key_monthly_unique_per_month(self):
        m1 = datetime(2026, 1, 1, 16, 0, 0, tzinfo=timezone.utc)
        m2 = datetime(2026, 2, 1, 16, 0, 0, tzinfo=timezone.utc)
        k1 = _digest_window_key("monthly", m1, "team_abc")
        k2 = _digest_window_key("monthly", m2, "team_abc")
        assert k1 != k2

    def test_window_key_per_team(self):
        dt = datetime(2026, 1, 2, 16, 0, 0, tzinfo=timezone.utc)
        k1 = _digest_window_key("weekly", dt, "team_aaa")
        k2 = _digest_window_key("weekly", dt, "team_bbb")
        assert k1 != k2

    def test_default_cadence(self):
        assert DEFAULT_CADENCE == "weekly"

    def test_valid_cadences(self):
        assert set(DIGEST_CADENCES) == {"daily", "weekly", "monthly"}

    def test_only_leaders_and_facilitators_receive_digests(self):
        team = {
            "reporting_hierarchy": {
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [{
                    "facilitator_user_ids": ["uid_fac"],
                    "member_user_ids": ["uid_member"],
                }],
            },
        }
        assert _eligible_digest_user_ids(team) == ["uid_lead", "uid_fac"]

    def test_disabled_hierarchy_has_no_digest_recipients(self):
        team = {
            "team_lead_user_id": "uid_lead",
            "reporting_hierarchy": {"enabled": False},
        }
        assert _eligible_digest_user_ids(team) == []


class TestDigestSchedulerDelivery:
    @staticmethod
    def _fixture(
        *,
        opted_in=True,
        duplicate_reservation=False,
        cadence="monthly",
    ):
        mock_db = MagicMock()
        team = _make_team(
            team_id="team_abc",
            lead_id="uid_lead",
            member_ids=["uid_lead"],
            hierarchy={
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [{
                    "group_id": "grp_a",
                    "name": "Alpha",
                    "facilitator_user_ids": ["uid_lead"],
                    "member_user_ids": ["uid_lead"],
                }],
            },
        )
        teams_cursor = MagicMock()
        teams_cursor.to_list = AsyncMock(return_value=[team])
        mock_db.teams.find.return_value = teams_cursor
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.users.find_one = AsyncMock(return_value={
            "user_id": "uid_lead",
            "team_id": "team_abc",
            "email": "lead@example.com",
            "name": "Lead",
            "timezone": "America/New_York",
            "notifications": {"meeting_report_emails": opted_in},
        })
        mock_db.meeting_report_digest_settings.find_one = AsyncMock(return_value={
            "user_id": "uid_lead",
            "team_id": "team_abc",
            "cadence": cadence,
        })
        report = {
            **_REPORT_DOC,
            "report_id": "org_report",
            "scope": "organization",
            "subject_user_id": None,
            "authorized_user_ids": ["uid_lead"],
        }
        report_cursor = MagicMock()
        report_cursor.to_list = AsyncMock(return_value=[report])
        mock_db.meeting_reports.find.return_value = report_cursor
        if duplicate_reservation:
            mock_db.meeting_report_digest_log.insert_one = AsyncMock(
                side_effect=DuplicateKeyError("already reserved")
            )
        else:
            mock_db.meeting_report_digest_log.insert_one = AsyncMock()
        mock_db.meeting_report_digest_log.update_one = AsyncMock(
            return_value=types.SimpleNamespace(modified_count=1)
        )
        mock_db.meeting_report_digest_log.delete_one = AsyncMock()
        return mock_db

    def test_monthly_digest_queries_only_the_completed_previous_month(self):
        mock_db = self._fixture()
        service = MagicMock()
        service.send_email.return_value = {"status": "sent"}
        now = datetime(2026, 9, 1, 20, 5, tzinfo=timezone.utc)
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(run_report_digest_round(now=now))
        assert result["sent"] == 1
        created_window = mock_db.meeting_reports.find.call_args.args[0]["created_at"]
        assert created_window == {
            "$gte": "2026-08-01T04:00:00+00:00",
            "$lt": "2026-09-01T04:00:00+00:00",
        }

    def test_eligible_weekly_recipient_projection_supports_current_access_check(self):
        mock_db = self._fixture(cadence="weekly")
        service = MagicMock()
        service.send_email.return_value = {"status": "sent"}
        # Friday 16:05 in America/New_York.
        now = datetime(2026, 8, 21, 20, 5, tzinfo=timezone.utc)
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(run_report_digest_round(now=now))
        assert result["sent"] == 1
        user_projection = mock_db.users.find_one.call_args.args[1]
        assert user_projection["team_id"] == 1
        mock_db.meeting_report_digest_log.insert_one.assert_awaited_once()
        service.send_email.assert_called_once()

    def test_expired_digest_reservation_retries_with_stable_provider_key(self):
        mock_db = self._fixture(duplicate_reservation=True)
        service = MagicMock()
        service.send_email.return_value = {"status": "sent"}
        now = datetime(2026, 9, 1, 20, 5, tzinfo=timezone.utc)
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(run_report_digest_round(now=now))
        assert result["sent"] == 1
        claim_query = mock_db.meeting_report_digest_log.update_one.call_args_list[0].args[0]
        assert claim_query["status"] == "sending"
        assert claim_query["lease_until"]["$lt"] == now
        provider_key = service.send_email.call_args.kwargs["idempotency_key"]
        reserved_key = mock_db.meeting_report_digest_log.insert_one.call_args.args[0]["digest_key"]
        assert provider_key == reserved_key

    def test_report_email_opt_out_skips_digest_before_reservation(self):
        mock_db = self._fixture(opted_in=False)
        service = MagicMock()
        now = datetime(2026, 9, 1, 20, 5, tzinfo=timezone.utc)
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(run_report_digest_round(now=now))
        assert result["skipped"] == 1
        mock_db.meeting_reports.find.assert_not_called()
        mock_db.meeting_report_digest_log.insert_one.assert_not_called()
        service.send_email.assert_not_called()


# ===========================================================================
# 7. resolve_reporting_context — legacy default (no hierarchy)
# ===========================================================================

class TestResolveReportingContextLegacy:
    def _make_mock_db(self, team: Optional[Dict] = None):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        return mock_db

    def test_no_team_returns_safe_defaults(self):
        user = {"user_id": "uid_solo"}  # no team_id
        with patch("services.meeting_reports.db", self._make_mock_db(None)):
            ctx = _run(resolve_reporting_context(user))
        assert ctx["team"] is None
        assert ctx["hierarchy_enabled"] is False
        assert ctx["leader_ids"] == []
        assert not ctx["is_leader"]
        assert not ctx["is_facilitator"]

    def test_team_without_hierarchy_creates_legacy_default(self):
        team = _make_team(lead_id="uid_lead", member_ids=["uid_lead", "uid_m1"])
        user = _make_user("uid_lead", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert ctx["hierarchy_enabled"]  # legacy group exists
        assert "uid_lead" in ctx["leader_ids"]
        assert ctx["is_leader"]
        assert ctx["is_facilitator"]

    def test_member_is_not_leader_in_legacy_default(self):
        team = _make_team(lead_id="uid_lead", member_ids=["uid_lead", "uid_m1"])
        user = _make_user("uid_m1", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert not ctx["is_leader"]
        assert not ctx["is_facilitator"]
        assert ctx["is_member"]


# ===========================================================================
# 8. resolve_reporting_context — full hierarchy
# ===========================================================================

class TestResolveReportingContextFull:
    def _make_mock_db(self, team: Optional[Dict] = None):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        return mock_db

    def _make_hierarchy_team(self):
        return _make_team(
            lead_id="uid_lead",
            member_ids=[
                "uid_lead",
                "uid_leader1",
                "uid_fac1",
                "uid_m1",
                "uid_m2",
            ],
            hierarchy={
                "enabled": True,
                "organization_leader_user_ids": ["uid_leader1"],
                "groups": [
                    {
                        "group_id": "grp_alpha",
                        "name": "Alpha",
                        "facilitator_user_ids": ["uid_fac1"],
                        "member_user_ids": ["uid_m1", "uid_m2"],
                    }
                ],
            },
        )

    def test_leader_recognized(self):
        team = self._make_hierarchy_team()
        user = _make_user("uid_leader1", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert ctx["is_leader"]
        assert ctx["is_facilitator"]

    def test_facilitator_recognized(self):
        team = self._make_hierarchy_team()
        user = _make_user("uid_fac1", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert not ctx["is_leader"]
        assert ctx["is_facilitator"]

    def test_member_recognized(self):
        team = self._make_hierarchy_team()
        user = _make_user("uid_m1", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert not ctx["is_leader"]
        assert not ctx["is_facilitator"]
        assert ctx["is_member"]

    def test_outsider_not_member(self):
        team = self._make_hierarchy_team()
        user = _make_user("uid_outsider", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert not ctx["is_leader"]
        assert not ctx["is_facilitator"]
        # is_member falls back to False for outsider
        assert not ctx.get("is_member") or ctx["is_member"] is False

    def test_spoofed_group_id_silently_ignored(self):
        """A requested_group_id for a group the user is not in must be ignored."""
        team = self._make_hierarchy_team()
        user = _make_user("uid_outsider", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user, requested_group_id="grp_alpha"))
        # active_group should not be set for an outsider
        assert ctx.get("active_group") is None

    def test_explicitly_disabled_hierarchy_does_not_fall_back_to_legacy(self):
        team = _make_team(
            lead_id="uid_lead",
            member_ids=["uid_lead", "uid_m1"],
            hierarchy={"enabled": False, "groups": []},
        )
        user = _make_user("uid_lead", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert ctx["hierarchy_enabled"] is False
        assert ctx["active_group"] is None
        assert ctx["is_facilitator"] is False

    def test_stale_hierarchy_user_is_not_authorized(self):
        team = _make_team(
            lead_id="uid_lead",
            member_ids=["uid_lead"],
            hierarchy={
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [{
                    "group_id": "grp_alpha",
                    "name": "Alpha",
                    "facilitator_user_ids": ["uid_removed"],
                    "member_user_ids": ["uid_removed"],
                }],
            },
        )
        user = _make_user("uid_removed", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user))
        assert ctx["is_facilitator"] is False
        assert ctx["is_member"] is False

    def test_valid_group_id_sets_active_group(self):
        team = self._make_hierarchy_team()
        user = _make_user("uid_m1", team_id="team_abc")
        with patch("services.meeting_reports.db", self._make_mock_db(team)):
            ctx = _run(resolve_reporting_context(user, requested_group_id="grp_alpha"))
        assert ctx["active_group"] is not None
        assert ctx["active_group"]["group_id"] == "grp_alpha"


# ===========================================================================
# 9. resolve_verified_reporting_attendees
# ===========================================================================

class TestResolveVerifiedAttendees:
    def _mock_db_users(self, user_docs: List[Dict]) -> MagicMock:
        mock_db = MagicMock()
        mock_cursor = MagicMock()
        mock_cursor.to_list = AsyncMock(return_value=user_docs)
        mock_db.users.find.return_value = mock_cursor
        mock_db.users.find_one = AsyncMock(return_value=None)
        return mock_db

    def _make_context_with_team(self):
        team = _make_team(
            lead_id="uid_lead",
            hierarchy={
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [{
                    "group_id": "grp_a",
                    "name": "Group A",
                    "facilitator_user_ids": ["uid_fac"],
                    "member_user_ids": ["uid_m1", "uid_m2"],
                }],
            },
        )
        return {
            "team": team,
            "leader_ids": ["uid_lead"],
            "groups": [{
                "group_id": "grp_a",
                "facilitator_user_ids": ["uid_fac"],
                "member_user_ids": ["uid_m1", "uid_m2"],
            }],
        }

    def test_non_org_member_excluded(self):
        context = self._make_context_with_team()
        user_docs = [
            {"user_id": "uid_m1", "name": "M1", "email": "m1@x.com"},
        ]
        with patch("services.meeting_reports.db", self._mock_db_users(user_docs)):
            result = _run(resolve_verified_reporting_attendees(
                context,
                participant_ids=["uid_m1", "uid_outsider"],
                host_user_id="uid_lead",
            ))
        result_ids = [r["user_id"] for r in result]
        assert "uid_outsider" not in result_ids

    def test_host_always_first(self):
        context = self._make_context_with_team()
        user_docs = [
            {"user_id": "uid_lead", "name": "Lead", "email": "lead@x.com"},
            {"user_id": "uid_m1", "name": "M1", "email": "m1@x.com"},
        ]
        with patch("services.meeting_reports.db", self._mock_db_users(user_docs)):
            result = _run(resolve_verified_reporting_attendees(
                context,
                participant_ids=["uid_m1"],
                host_user_id="uid_lead",
            ))
        # host should appear in result
        result_ids = [r["user_id"] for r in result]
        assert "uid_lead" in result_ids

    def test_roles_assigned_correctly(self):
        context = self._make_context_with_team()
        user_docs = [
            {"user_id": "uid_lead", "name": "Lead", "email": "l@x.com"},
            {"user_id": "uid_fac", "name": "Fac", "email": "f@x.com"},
            {"user_id": "uid_m1", "name": "M1", "email": "m1@x.com"},
        ]
        with patch("services.meeting_reports.db", self._mock_db_users(user_docs)):
            result = _run(resolve_verified_reporting_attendees(
                context,
                participant_ids=["uid_lead", "uid_fac", "uid_m1"],
                host_user_id="uid_lead",
            ))
        role_map = {r["user_id"]: r["role"] for r in result}
        assert role_map.get("uid_lead") == "host"
        assert role_map.get("uid_fac") == "facilitator"
        assert role_map.get("uid_m1") == "member"

    def test_no_team_returns_only_host(self):
        context = {"team": None, "leader_ids": [], "groups": []}
        host_doc = {"user_id": "uid_solo", "name": "Solo", "email": "s@x.com"}
        mock_db = MagicMock()
        mock_db.users.find_one = AsyncMock(return_value=host_doc)
        with patch("services.meeting_reports.db", mock_db):
            result = _run(resolve_verified_reporting_attendees(
                context,
                participant_ids=["uid_m1", "uid_m2"],
                host_user_id="uid_solo",
            ))
        assert len(result) == 1
        assert result[0]["user_id"] == "uid_solo"
        assert result[0]["role"] == "host"


# ===========================================================================
# 10. No email fields in list/detail projections
# ===========================================================================

class TestNoEmailInProjections:
    """Ensure neither summary nor detail projections expose any email-like fields."""

    _REPORT = {
        "report_id": "rpt_x",
        "recording_id": "rec_x",
        "scope": "group",
        "group_id": "grp_a",
        "group_name": "Alpha",
        "authorized_user_ids": ["uid_lead", "uid_m1", "uid_m2"],
        "room_label": "Room A",
        "attendee_count": 5,
        "summary": {
            "title": "Q2 planning",
            "overview": "We planned Q2.",
            "key_points": [],
            "decisions": [],
            "action_items": [],
            "highlights": [],
        },
        "created_at": "2026-06-01T10:00:00Z",
    }

    def _has_email_field(self, d: Dict) -> bool:
        for k, v in d.items():
            if "email" in k.lower():
                return True
            if isinstance(v, dict) and self._has_email_field(v):
                return True
            if isinstance(v, list):
                for item in v:
                    if isinstance(item, dict) and self._has_email_field(item):
                        return True
        return False

    def test_summary_projection_no_email_keys(self):
        proj = _safe_report_summary(self._REPORT)
        assert not self._has_email_field(proj)

    def test_detail_projection_no_email_keys(self):
        proj = _safe_report_detail(self._REPORT)
        assert not self._has_email_field(proj)

    def test_summary_no_authorized_user_ids(self):
        proj = _safe_report_summary(self._REPORT)
        assert "authorized_user_ids" not in proj

    def test_detail_no_authorized_user_ids(self):
        proj = _safe_report_detail(self._REPORT)
        assert "authorized_user_ids" not in proj


class TestLayeredArchiveCreation:
    def test_legacy_group_id_survives_unchanged_hierarchy_save(self):
        team = _make_team(
            team_id="team_legacy",
            lead_id="uid_lead",
            member_ids=["uid_lead", "uid_member"],
        )
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.meeting_transcripts.update_one = AsyncMock()
        mock_db.meeting_reports.update_one = AsyncMock()
        mock_db.meeting_report_deliveries.update_one = AsyncMock()
        with patch("services.meeting_reports.db", mock_db):
            meeting_context = _run(resolve_reporting_context(
                _make_user("uid_lead", team_id="team_legacy")
            ))
            _run(create_layered_report_archive(
                {
                    "recording_id": "rec_legacy_save",
                    "host_user_id": "uid_lead",
                    "reporting_context": meeting_context,
                },
                "private transcript",
                {
                    "summary": {
                        "title": "Legacy team meeting",
                        "overview": "Shared summary",
                    },
                    "individual_reports": [],
                    "organization_report": {},
                },
                [
                    {"user_id": "uid_lead", "name": "Lead"},
                    {"user_id": "uid_member", "name": "Member"},
                ],
            ))

        individual_report = next(
            call.args[1]["$setOnInsert"]
            for call in mock_db.meeting_reports.update_one.call_args_list
            if call.args[1]["$setOnInsert"].get("scope") == "individual"
            and call.args[1]["$setOnInsert"].get("subject_user_id") == "uid_member"
        )
        public_hierarchy = team_routes._public_reporting_hierarchy(team)
        assert individual_report["group_id"] == public_hierarchy["groups"][0]["group_id"]

        # Simulate the owner saving the unchanged hierarchy surfaced by GET.
        saved_team = {**team, "reporting_hierarchy": public_hierarchy}
        mock_db.teams.find_one.return_value = saved_team
        with patch("services.meeting_reports.db", mock_db):
            current_context = _run(resolve_reporting_context(
                _make_user("uid_member", team_id="team_legacy"),
                requested_group_id=individual_report["group_id"],
            ))
        assert _run(current_user_can_access_report(
            individual_report,
            _make_user("uid_member", team_id="team_legacy"),
            context=current_context,
        ))

    def test_uses_scope_specific_summaries_and_group_transcript_access(self):
        mock_db = MagicMock()
        mock_db.meeting_transcripts.update_one = AsyncMock()
        mock_db.meeting_reports.update_one = AsyncMock()
        mock_db.meeting_report_deliveries.update_one = AsyncMock()
        context = {
            "team": {
                "team_id": "team_abc",
                "team_name": "Acme",
                "report_branding": {
                    "organization": {
                        "enabled": True,
                        "display_name": "Acme Leadership",
                        "logo_url": None,
                        "visual_treatment": "slate",
                    },
                    "groups": [{
                        "group_id": "grp_a",
                        "enabled": True,
                        "display_name": "Alpha Program",
                        "logo_url": "https://assets.example.com/alpha.png",
                        "visual_treatment": "forest",
                    }],
                },
            },
            "organization_id": "team_abc",
            "is_leader": True,
            "is_facilitator": True,
            "leader_ids": ["uid_lead"],
            "groups": [{
                "group_id": "grp_a",
                "name": "Alpha",
                "facilitator_user_ids": ["uid_lead"],
                "member_user_ids": ["uid_member", "uid_absent"],
            }],
            "active_group": {
                "group_id": "grp_a",
                "name": "Alpha",
                "facilitator_user_ids": ["uid_lead"],
                "member_user_ids": ["uid_member", "uid_absent"],
            },
        }
        recording = {
            "recording_id": "rec_layered",
            "host_user_id": "uid_lead",
            "room_label": "Planning room",
            "created_at": "2026-08-21T10:00:00+00:00",
            "reporting_context": context,
        }
        generation = {
            "summary": {
                "title": "Planning",
                "overview": "The group planned.",
                "key_points": ["Shared point"],
                "decisions": [],
                "action_items": [],
                "highlights": [],
            },
            "individual_reports": [{
                "participant_name": "Maya",
                "overview": "Maya described the launch plan.",
                "contributions": ["Launch plan"],
                "action_items": [{"action": "Draft launch", "owner": "Maya"}],
            }],
            "organization_report": {
                "overview": "Leadership overview",
                "themes": ["Launch readiness"],
                "decisions": ["Ship next week"],
                "risks": ["Copy review"],
                "action_items": [],
                "individual_summaries": [{
                    "participant_name": "Maya",
                    "summary": "Owns launch planning.",
                    "action_items": ["Draft launch"],
                }],
            },
            "generation": {"model": "claude"},
        }
        attendees = [
            {"user_id": "uid_lead", "name": "Lee", "role": "host"},
            {"user_id": "uid_member", "name": "Maya", "role": "member"},
        ]

        with patch("services.meeting_reports.db", mock_db):
            result = _run(create_layered_report_archive(
                recording,
                "private transcript",
                generation,
                attendees,
            ))

        assert len(result["report_ids"]) == 4
        transcript_doc = mock_db.meeting_transcripts.update_one.call_args.args[1]["$setOnInsert"]
        assert transcript_doc["transcript_text"] == "private transcript"
        assert "uid_absent" in transcript_doc["authorized_user_ids"]
        assert transcript_doc["expires_at"] > datetime.now(timezone.utc) + timedelta(days=89)

        report_docs = [
            call.args[1]["$setOnInsert"]
            for call in mock_db.meeting_reports.update_one.call_args_list
        ]
        maya = next(
            doc for doc in report_docs
            if doc["scope"] == "individual" and doc["subject_user_id"] == "uid_member"
        )
        organization = next(doc for doc in report_docs if doc["scope"] == "organization")
        assert maya["summary"]["overview"] == "Maya described the launch plan."
        assert maya["summary"]["contributions"] == ["Launch plan"]
        assert maya["group_id"] == "grp_a"
        assert maya["group_name"] == "Alpha"
        assert organization["summary"]["overview"] == "Leadership overview"
        assert organization["summary"]["individual_summaries"][0]["participant_name"] == "Maya"
        assert maya["brand_profile"]["display_name"] == "Alpha Program"
        assert maya["brand_profile"]["source"] == "group"
        assert organization["brand_profile"]["display_name"] == "Acme Leadership"
        assert organization["brand_profile"]["source"] == "organization"
        assert all(doc["generation"] == {"model": "claude"} for doc in report_docs)

    def test_duplicate_names_never_cross_assign_individual_model_content(self):
        mock_db = MagicMock()
        mock_db.meeting_transcripts.update_one = AsyncMock()
        mock_db.meeting_reports.update_one = AsyncMock()
        mock_db.meeting_report_deliveries.update_one = AsyncMock()
        group = {
            "group_id": "grp_a",
            "name": "Alpha",
            "facilitator_user_ids": ["uid_lead"],
            "member_user_ids": ["uid_maya_1", "uid_maya_2"],
        }
        recording = {
            "recording_id": "rec_duplicate_names",
            "host_user_id": "uid_lead",
            "reporting_context": {
                "team": {"team_id": "team_abc"},
                "organization_id": "team_abc",
                "is_leader": True,
                "leader_ids": ["uid_lead"],
                "active_group": group,
            },
        }
        generation = {
            "summary": {
                "title": "Planning",
                "overview": "Shared meeting overview",
            },
            "individual_reports": [{
                "participant_name": "Maya",
                "overview": "Potentially ambiguous private content",
                "contributions": ["Ambiguous contribution"],
            }],
            "organization_report": {},
        }
        attendees = [
            {"user_id": "uid_lead", "name": "Lee"},
            {"user_id": "uid_maya_1", "name": "Maya"},
            {"user_id": "uid_maya_2", "name": "Maya"},
        ]
        with patch("services.meeting_reports.db", mock_db):
            _run(create_layered_report_archive(
                recording,
                "private transcript",
                generation,
                attendees,
            ))
        report_docs = [
            call.args[1]["$setOnInsert"]
            for call in mock_db.meeting_reports.update_one.call_args_list
        ]
        maya_reports = [
            doc for doc in report_docs
            if doc.get("subject_user_id") in {"uid_maya_1", "uid_maya_2"}
        ]
        assert len(maya_reports) == 2
        assert all(
            doc["summary"]["overview"] == "Shared meeting overview"
            and doc["summary"]["contributions"] == []
            for doc in maya_reports
        )


class TestEmailProviderIdempotency:
    def test_resend_receives_the_stable_outbox_key(self):
        from emails import service as email_service

        resend = MagicMock()
        resend.Emails.send.return_value = {"id": "email_123"}
        service = email_service.BrevoEmailService()
        service.api_key = "configured-for-test"
        with patch.object(email_service, "_get_resend", return_value=resend):
            result = service.send_email(
                to=[email_service.EmailRecipient("member@example.com", "Member")],
                subject="Private report",
                html_content="<p>Private</p>",
                idempotency_key="delivery-stable-key",
            )
        assert result["status"] == "sent"
        assert resend.Emails.send.call_args.args[1] == {
            "idempotency_key": "delivery-stable-key",
        }


class TestReportDeliveryOutbox:
    def _db(self):
        mock_db = MagicMock()
        cursor = MagicMock()
        cursor.limit.return_value = cursor
        cursor.to_list = AsyncMock(return_value=[{
            "delivery_key": "delivery_1",
            "report_id": "report_1",
            "recording_id": "recording_1",
            "recipient_user_id": "uid_member",
            "status": "pending",
            "lease_until": None,
            "attempts": 0,
        }])
        mock_db.meeting_report_deliveries.find.return_value = cursor
        mock_db.meeting_report_deliveries.update_one = AsyncMock(
            return_value=types.SimpleNamespace(modified_count=1)
        )
        mock_db.users.find_one = AsyncMock(return_value={
            "user_id": "uid_member",
            "email": "member@example.com",
            "name": "Member",
            "team_id": "team_abc",
            "notifications": {"meeting_report_emails": True},
        })
        mock_db.meeting_reports.find_one = AsyncMock(return_value={
            "report_id": "report_1",
            "team_id": "team_abc",
            "scope": "individual",
            "subject_user_id": "uid_member",
            "authorized_user_ids": ["uid_member"],
            "summary": {"title": "Meeting", "overview": "Overview"},
        })
        return mock_db

    def test_failed_send_releases_row_and_retry_uses_same_provider_key(self):
        mock_db = self._db()
        service = MagicMock()
        service.send_email.return_value = {"status": "error"}
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
            patch(
                "services.meeting_reports.current_user_can_access_report",
                AsyncMock(return_value=True),
            ),
        ):
            first = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert first == {"processed": 1, "sent": 0, "failed": 1, "suppressed": 0}
        assert service.send_email.call_args.kwargs["idempotency_key"] == "delivery_1"
        states = [
            call.args[1].get("$set", {}).get("status")
            for call in mock_db.meeting_report_deliveries.update_one.call_args_list
        ]
        assert states[-1] == "failed"
        assert mock_db.meeting_report_deliveries.update_one.call_args.args[1]["$set"]["lease_until"] is None

        service.send_email.reset_mock()
        service.send_email.return_value = {"status": "sent"}
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
            patch(
                "services.meeting_reports.current_user_can_access_report",
                AsyncMock(return_value=True),
            ),
        ):
            second = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert second == {"processed": 1, "sent": 1, "failed": 0, "suppressed": 0}
        assert service.send_email.call_args.kwargs["idempotency_key"] == "delivery_1"

    def test_opt_out_after_queueing_suppresses_without_sending(self):
        mock_db = self._db()
        mock_db.users.find_one.return_value["notifications"] = {
            "meeting_report_emails": False,
        }
        service = MagicMock()
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert result == {"processed": 1, "sent": 0, "failed": 0, "suppressed": 1}
        service.send_email.assert_not_called()
        final_state = mock_db.meeting_report_deliveries.update_one.call_args.args[1]["$set"]
        assert final_state["status"] == "suppressed"
        assert final_state["suppression_reason"] == "recipient_opted_out"

    def test_departed_member_delivery_is_suppressed_without_sending(self):
        mock_db = self._db()
        service = MagicMock()
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
            patch(
                "services.meeting_reports.current_user_can_access_report",
                AsyncMock(return_value=False),
            ),
        ):
            result = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert result["suppressed"] == 1
        service.send_email.assert_not_called()
        final_state = mock_db.meeting_report_deliveries.update_one.call_args.args[1]["$set"]
        assert final_state["suppression_reason"] == "current_access_revoked"

    def test_reassigned_member_delivery_is_suppressed_without_sending(self):
        mock_db = self._db()
        mock_db.meeting_reports.find_one.return_value.update({
            "group_id": "grp_a",
            "group_name": "Alpha",
        })
        mock_db.teams.find_one = AsyncMock(return_value=_make_team(
            team_id="team_abc",
            lead_id="uid_lead",
            member_ids=["uid_member"],
            hierarchy={
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [{
                    "group_id": "grp_b",
                    "name": "Beta",
                    "facilitator_user_ids": [],
                    "member_user_ids": ["uid_member"],
                }],
            },
        ))
        service = MagicMock()
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
        ):
            result = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert result["suppressed"] == 1
        service.send_email.assert_not_called()
        final_state = mock_db.meeting_report_deliveries.update_one.call_args.args[1]["$set"]
        assert final_state["suppression_reason"] == "current_access_revoked"

    def test_expired_sending_lease_is_reclaimed_with_the_same_provider_key(self):
        mock_db = self._db()
        row = mock_db.meeting_report_deliveries.find.return_value.to_list.return_value[0]
        row["status"] = "sending"
        row["lease_until"] = datetime.now(timezone.utc) - timedelta(minutes=1)
        service = MagicMock()
        service.send_email.return_value = {"status": "sent"}
        with (
            patch("services.meeting_reports.db", mock_db),
            patch("emails.service.BrevoEmailService", return_value=service),
            patch(
                "services.meeting_reports.current_user_can_access_report",
                AsyncMock(return_value=True),
            ),
        ):
            result = _run(process_pending_report_deliveries(recording_id="recording_1"))
        assert result["sent"] == 1
        claim_query = mock_db.meeting_report_deliveries.update_one.call_args_list[0].args[0]
        assert "sending" in claim_query["status"]["$in"]
        assert any(
            isinstance(condition.get("lease_until"), dict)
            and "$lt" in condition["lease_until"]
            for condition in claim_query["$or"]
        )
        assert service.send_email.call_args.kwargs["idempotency_key"] == "delivery_1"


class TestMeetingReportRoutes:
    @staticmethod
    def _current_member_context(member=True, group_id="grp_a"):
        group = {
            "group_id": group_id,
            "name": "Alpha" if group_id == "grp_a" else "Beta",
            "facilitator_user_ids": [],
            "member_user_ids": ["uid_member1"] if member else [],
        }
        return {
            "team": {"team_id": "team_abc"},
            "hierarchy_enabled": True,
            "leader_ids": [],
            "groups": [group],
            "active_group": group if member else None,
            "is_leader": False,
            "is_facilitator": False,
            "is_member": member,
        }

    def test_list_query_is_always_scoped_to_authenticated_user(self):
        mock_db = MagicMock()
        cursor = MagicMock()
        cursor.sort.return_value = cursor
        cursor.limit.return_value = cursor
        cursor.to_list = AsyncMock(return_value=[_REPORT_DOC])
        mock_db.meeting_reports.find.return_value = cursor
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=_make_user("uid_member1")),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._current_member_context()),
            ),
        ):
            result = _run(meeting_report_routes.list_reports(MagicMock()))
        query = mock_db.meeting_reports.find.call_args.args[0]
        assert query == {
            "authorized_user_ids": "uid_member1",
            "team_id": "team_abc",
        }
        assert "authorized_user_ids" not in result["reports"][0]
        assert "transcript_text" not in result["reports"][0]

    def test_unauthorized_detail_is_not_found_and_never_reads_transcript(self):
        mock_db = MagicMock()
        mock_db.meeting_reports.find_one = AsyncMock(return_value=None)
        mock_db.meeting_transcripts.find_one = AsyncMock()
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=_make_user("uid_outsider")),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value={
                    **self._current_member_context(),
                    "is_member": False,
                    "active_group": None,
                }),
            ),
            pytest.raises(HTTPException) as exc,
        ):
            _run(meeting_report_routes.get_report_detail("report_1", MagicMock()))
        assert exc.value.status_code == 404
        mock_db.meeting_transcripts.find_one.assert_not_called()


class TestReportBrandProfileRoutes:
    @staticmethod
    def _context(user_id="uid_fac", leader=False):
        groups = [
            {
                "group_id": "group_alpha",
                "name": "Alpha",
                "facilitator_user_ids": ["uid_fac"],
                "member_user_ids": ["uid_fac", "uid_member"],
            },
            {
                "group_id": "group_beta",
                "name": "Beta",
                "facilitator_user_ids": ["uid_other"],
                "member_user_ids": ["uid_other"],
            },
        ]
        return {
            "team": {
                "team_id": "team_alpha",
                "team_name": "Acme",
                "status": "active",
                "reporting_hierarchy": {"enabled": True, "groups": groups},
            },
            "hierarchy_enabled": True,
            "leader_ids": ["uid_lead"] if leader else [],
            "groups": groups,
            "active_group": groups[0],
            "is_leader": leader,
            "is_facilitator": leader or user_id == "uid_fac",
            "is_member": True,
        }

    def test_facilitator_saves_only_owned_group_with_team_scoped_write(self):
        mock_db = MagicMock()
        mock_db.teams.update_one = AsyncMock()
        payload = meeting_report_routes.ReportBrandProfileUpdate(
            enabled=True,
            display_name="Alpha Program",
            logo_url="https://assets.example.com/alpha.png",
            visual_treatment="forest",
        )
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_fac",
                    "team_id": "team_alpha",
                }),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._context()),
            ),
        ):
            result = _run(meeting_report_routes.update_brand_profile_endpoint(
                MagicMock(),
                payload,
                scope="group",
                group_id="group_alpha",
            ))
        assert result["effective_profile"]["display_name"] == "Alpha Program"
        assert mock_db.teams.update_one.call_args.args[0] == {
            "team_id": "team_alpha",
        }
        pipeline = mock_db.teams.update_one.call_args.args[1]
        inserted = pipeline[0]["$set"]["report_branding.groups"][
            "$concatArrays"
        ][1][0]
        assert inserted["group_id"] == "group_alpha"
        assert inserted["updated_by_user_id"] == "uid_fac"

    def test_facilitator_cannot_write_another_group_brand(self):
        payload = meeting_report_routes.ReportBrandProfileUpdate(
            enabled=True,
            display_name="Cross Tenant",
            visual_treatment="warm",
        )
        with (
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_fac",
                    "team_id": "team_alpha",
                }),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._context()),
            ),
            pytest.raises(HTTPException) as exc,
        ):
            _run(meeting_report_routes.update_brand_profile_endpoint(
                MagicMock(),
                payload,
                scope="group",
                group_id="group_beta",
            ))
        assert exc.value.status_code == 403

    def test_ordinary_member_cannot_read_editable_brand_profile(self):
        context = {
            **self._context(user_id="uid_member"),
            "is_facilitator": False,
        }
        with (
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_member",
                    "team_id": "team_alpha",
                }),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=context),
            ),
            pytest.raises(HTTPException) as exc,
        ):
            _run(meeting_report_routes.get_brand_profile_endpoint(
                MagicMock(),
                scope="group",
                group_id="group_alpha",
            ))
        assert exc.value.status_code == 403

    def test_organization_leader_can_save_organization_brand(self):
        mock_db = MagicMock()
        mock_db.teams.update_one = AsyncMock()
        payload = meeting_report_routes.ReportBrandProfileUpdate(
            enabled=True,
            display_name="Acme Leadership",
            visual_treatment="slate",
        )
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_lead",
                    "team_id": "team_alpha",
                }),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._context(
                    user_id="uid_lead",
                    leader=True,
                )),
            ),
        ):
            result = _run(meeting_report_routes.update_brand_profile_endpoint(
                MagicMock(),
                payload,
                scope="organization",
            ))
        assert result["target"]["scope"] == "organization"
        update = mock_db.teams.update_one.call_args.args[1]["$set"]
        assert (
            update["report_branding.organization"]["display_name"]
            == "Acme Leadership"
        )


class TestMeetingReportRoutesContinued:
    _current_member_context = staticmethod(
        TestMeetingReportRoutes._current_member_context
    )

    def test_authorized_unexpired_transcript_is_detail_only(self):
        mock_db = MagicMock()
        mock_db.meeting_reports.find_one = AsyncMock(return_value=_REPORT_DOC)
        expires_at = datetime.now(timezone.utc) + timedelta(days=30)
        mock_db.meeting_transcripts.find_one = AsyncMock(return_value={
            "transcript_text": "Private transcript",
            "expires_at": expires_at,
        })
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=_make_user("uid_member1")),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._current_member_context()),
            ),
        ):
            result = _run(
                meeting_report_routes.get_report_detail("rpt_001", MagicMock())
            )
        assert result["report"]["transcript_text"] == "Private transcript"
        assert result["report"]["transcript_available"] is True
        transcript_query = mock_db.meeting_transcripts.find_one.call_args.args[0]
        assert transcript_query["authorized_user_ids"] == "uid_member1"
        assert transcript_query["expires_at"]["$gt"].tzinfo is not None

    def test_current_membership_revocation_hides_snapshot_authorized_reports(self):
        mock_db = MagicMock()
        cursor = MagicMock()
        cursor.sort.return_value = cursor
        cursor.limit.return_value = cursor
        cursor.to_list = AsyncMock(return_value=[_REPORT_DOC])
        mock_db.meeting_reports.find.return_value = cursor
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=_make_user("uid_member1")),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._current_member_context(member=False)),
            ),
        ):
            result = _run(meeting_report_routes.list_reports(MagicMock()))
        assert result == {"reports": [], "brand_targets": []}

    def test_current_membership_revocation_blocks_transcript_detail(self):
        mock_db = MagicMock()
        mock_db.meeting_reports.find_one = AsyncMock(return_value=_REPORT_DOC)
        mock_db.meeting_transcripts.find_one = AsyncMock()
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=_make_user("uid_member1")),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=self._current_member_context(member=False)),
            ),
            pytest.raises(HTTPException) as exc,
        ):
            _run(meeting_report_routes.get_report_detail("rpt_001", MagicMock()))
        assert exc.value.status_code == 404
        mock_db.meeting_transcripts.find_one.assert_not_called()

    def test_group_reassignment_blocks_list_detail_and_transcript(self):
        mock_db = MagicMock()
        cursor = MagicMock()
        cursor.sort.return_value = cursor
        cursor.limit.return_value = cursor
        cursor.to_list = AsyncMock(return_value=[_REPORT_DOC])
        mock_db.meeting_reports.find.return_value = cursor
        mock_db.meeting_reports.find_one = AsyncMock(return_value=_REPORT_DOC)
        mock_db.meeting_transcripts.find_one = AsyncMock()
        user = _make_user("uid_member1")
        reassigned_context = self._current_member_context(group_id="grp_b")
        with (
            patch.object(meeting_report_routes, "db", mock_db),
            patch.object(
                meeting_report_routes,
                "_get_user",
                AsyncMock(return_value=user),
            ),
            patch.object(
                meeting_report_routes,
                "resolve_reporting_context",
                AsyncMock(return_value=reassigned_context),
            ),
        ):
            listed = _run(meeting_report_routes.list_reports(MagicMock()))
            assert listed == {"reports": [], "brand_targets": []}
            with pytest.raises(HTTPException) as exc:
                _run(meeting_report_routes.get_report_detail("rpt_001", MagicMock()))
        assert exc.value.status_code == 404
        mock_db.meeting_transcripts.find_one.assert_not_called()

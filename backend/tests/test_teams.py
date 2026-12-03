"""Tests for /app/backend/routes/teams.py — pricing + helpers + invite flow."""
from __future__ import annotations

import os
import sys
import asyncio
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")

BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, MagicMock, AsyncMock

from routes import teams as teams_module
from routes.teams import (
    per_seat_monthly_cents,
    per_seat_annual_cents,
    quote_for_seats,
    _clean_emails,
    _is_expired,
)
from fastapi import HTTPException


def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


@pytest.fixture(autouse=True)
def _no_external_signup_notifications(monkeypatch):
    monkeypatch.setattr("emails.schedule_admin_new_signup", MagicMock())
    monkeypatch.setattr(teams_module, "_schedule_admin_login_alert", MagicMock())


# -----------------------------------------------------------
# Volume-tier pricing
# -----------------------------------------------------------
class TestPricing:
    def test_tier1_min_5_seats(self):
        assert per_seat_monthly_cents(5) == 2500

    def test_tier1_upper_bound_9_seats(self):
        assert per_seat_monthly_cents(9) == 2500

    def test_tier2_starts_at_10_seats(self):
        assert per_seat_monthly_cents(10) == 2000

    def test_tier2_upper_bound_25_seats(self):
        assert per_seat_monthly_cents(25) == 2000

    def test_tier3_starts_at_26_seats(self):
        assert per_seat_monthly_cents(26) == 1500

    def test_tier3_upper_bound_49_seats(self):
        assert per_seat_monthly_cents(49) == 1500

    def test_tier4_starts_at_50_and_handles_brokerage_scale(self):
        assert per_seat_monthly_cents(50) == 1000
        assert per_seat_monthly_cents(51) == 1000
        assert per_seat_monthly_cents(150) == 1000

    def test_rejects_seat_count_below_5(self):
        with pytest.raises(ValueError):
            per_seat_monthly_cents(4)
        with pytest.raises(ValueError):
            per_seat_monthly_cents(0)

    def test_annual_per_seat_by_tier(self):
        assert per_seat_annual_cents(5) == 20000
        assert per_seat_annual_cents(20) == 17500
        assert per_seat_annual_cents(49) == 14500
        assert per_seat_annual_cents(50) == 12000
        assert per_seat_annual_cents(51) == 12000

    def test_quote_5_seats_monthly(self):
        q = quote_for_seats(5, "monthly")
        assert q["per_seat_cents"] == 2500
        assert q["total_cents"] == 5 * 2500
        assert q["per_seat_display"] == "$25"
        assert q["total_display"] == "$125"
        assert q["savings_label"] is None  # tier 1 has no label

    def test_quote_20_seats_monthly_has_tier2_label(self):
        q = quote_for_seats(20, "monthly")
        assert q["per_seat_cents"] == 2000
        assert q["total_cents"] == 40000
        assert "Volume tier 2" in q["savings_label"]

    def test_quote_50_seats_monthly_has_tier4_label(self):
        q = quote_for_seats(50, "monthly")
        assert q["per_seat_cents"] == 1000
        assert q["total_cents"] == 50000
        assert "Volume tier 4" in q["savings_label"]

    def test_50_seat_annual_total_is_twelve_months_at_ten_dollars(self):
        q = quote_for_seats(50, "annual")
        assert q["per_seat_cents"] == 12000
        assert q["total_cents"] == 600000
        assert q["total_cents"] == 12 * quote_for_seats(50, "monthly")["total_cents"]
        assert "$120 per seat / year" in q["savings_label"]

    def test_fifty_seat_annual_tier_preserves_boundary_and_scales(self):
        assert quote_for_seats(49, "annual")["per_seat_cents"] == 14500
        assert quote_for_seats(51, "annual")["total_cents"] == 612000
        assert quote_for_seats(100, "annual")["total_cents"] == 1200000

    def test_quote_annual_5_seats(self):
        q = quote_for_seats(5, "annual")
        assert q["per_seat_cents"] == 20000
        assert q["total_cents"] == 5 * 20000
        assert q["total_display"] == f"${5 * 20000 // 100:,}"

    def test_quote_rejects_seat_count_below_5(self):
        with pytest.raises(HTTPException) as exc:
            quote_for_seats(4, "monthly")
        assert exc.value.status_code == 400

    def test_quote_rejects_invalid_billing_period(self):
        with pytest.raises(HTTPException) as exc:
            quote_for_seats(5, "quarterly")
        assert exc.value.status_code == 400


class TestReportingHierarchyAccess:
    def _team(self):
        return {
            "team_id": "team_x",
            "team_name": "Rocket",
            "team_lead_user_id": "uid_lead",
            "member_user_ids": ["uid_lead", "uid_member", "uid_other"],
            "status": "active",
            "reporting_hierarchy": {
                "enabled": True,
                "organization_leader_user_ids": ["uid_lead"],
                "groups": [
                    {
                        "group_id": "group_a",
                        "name": "Alpha",
                        "facilitator_user_ids": ["uid_lead"],
                        "member_user_ids": ["uid_lead", "uid_member"],
                    },
                    {
                        "group_id": "group_b",
                        "name": "Beta",
                        "facilitator_user_ids": ["uid_other"],
                        "member_user_ids": ["uid_other"],
                    },
                ],
            },
        }

    def test_non_admin_cannot_read_other_groups_or_role_assignments(self):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=self._team())
        with (
            patch.object(teams_module, "db", mock_db),
            patch.object(
                teams_module,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_member",
                    "team_id": "team_x",
                }),
            ),
        ):
            with pytest.raises(HTTPException) as exc:
                _run(teams_module.get_reporting_hierarchy(MagicMock()))
        assert exc.value.status_code == 403

    def test_team_admin_can_read_the_management_hierarchy(self):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=self._team())
        with (
            patch.object(teams_module, "db", mock_db),
            patch.object(
                teams_module,
                "_get_user",
                AsyncMock(return_value={
                    "user_id": "uid_lead",
                    "team_id": "team_x",
                }),
            ),
        ):
            result = _run(teams_module.get_reporting_hierarchy(MagicMock()))
        assert result["reporting_hierarchy"]["can_manage"] is True
        assert len(result["reporting_hierarchy"]["groups"]) == 2


# -----------------------------------------------------------
# _clean_emails
# -----------------------------------------------------------
class TestCleanEmails:
    def test_lowercases_and_strips(self):
        assert _clean_emails(["  Foo@Bar.com "]) == ["foo@bar.com"]

    def test_dedupes_case_insensitive(self):
        assert _clean_emails(["a@b.com", "A@B.COM"]) == ["a@b.com"]

    def test_drops_invalid_addresses(self):
        assert _clean_emails(["not-an-email", "", "ok@x.io"]) == ["ok@x.io"]

    def test_excludes_lead_email(self):
        out = _clean_emails(["lead@team.io", "member@team.io"], exclude="lead@team.io")
        assert out == ["member@team.io"]

    def test_exclude_is_case_insensitive(self):
        out = _clean_emails(["LEAD@team.io", "member@team.io"], exclude="lead@team.io")
        assert out == ["member@team.io"]


# -----------------------------------------------------------
# _is_expired
# -----------------------------------------------------------
class TestIsExpired:
    def test_future_invite_not_expired(self):
        future = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
        assert _is_expired({"expires_at": future}) is False

    def test_past_invite_expired(self):
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        assert _is_expired({"expires_at": past}) is True

    def test_malformed_expires_at_returns_false(self):
        assert _is_expired({"expires_at": "not-a-date"}) is False

    def test_missing_expires_at_returns_false(self):
        assert _is_expired({}) is False


# -----------------------------------------------------------
# handle_team_checkout_completed — webhook activation flow
# -----------------------------------------------------------
class TestHandleTeamCheckoutCompleted:
    def test_promotes_draft_team_to_active_and_creates_invites(self):
        team_id = "team_xyz"
        team_doc = {
            "team_id": team_id,
            "team_name": "Bird's Eye",
            "team_lead_user_id": "lead_1",
            "team_lead_email": "lead@bird.io",
            "seat_count": 5,
            "billing_period": "monthly",
            "pending_member_emails": ["a@b.com", "c@d.com"],
            "member_user_ids": ["lead_1"],
            "status": "draft",
        }

        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team_doc)
        mock_db.teams.update_one = AsyncMock()
        mock_db.users.update_one = AsyncMock()
        mock_db.team_invites.insert_many = AsyncMock()

        mock_stripe = MagicMock()
        mock_stripe.Subscription.retrieve.return_value.to_dict.return_value = {
            "status": "trialing",
            "trial_end": int((datetime.now(timezone.utc) + timedelta(days=7)).timestamp()),
        }
        mock_stripe.Subscription.retrieve_async = AsyncMock(
            return_value=mock_stripe.Subscription.retrieve.return_value
        )

        with patch.object(teams_module, "db", mock_db), \
             patch.object(teams_module, "_send_team_invites", new=AsyncMock()):
            session_obj = {
                "metadata": {"kind": "team", "team_id": team_id},
                "subscription": "sub_123",
                "customer": "cus_456",
            }
            _run(teams_module.handle_team_checkout_completed(session_obj, mock_stripe))

        update_call = mock_db.teams.update_one.call_args_list[0]
        assert update_call[0][0] == {"team_id": team_id}
        update_set = update_call[0][1]["$set"]
        assert update_set["status"] == "active"
        assert update_set["stripe_subscription_id"] == "sub_123"
        assert update_set["stripe_customer_id"] == "cus_456"
        assert update_set["stripe_subscription_status"] == "trialing"
        assert update_set["trial_expires_at"] is not None

        insert_call = mock_db.team_invites.insert_many.call_args[0][0]
        assert len(insert_call) == 2
        invite_emails = sorted([i["email"] for i in insert_call])
        assert invite_emails == ["a@b.com", "c@d.com"]
        for inv in insert_call:
            assert inv["status"] == "pending"
            assert inv["team_id"] == team_id
            assert "token" not in inv and inv["invite_id"]
            assert inv["invited_by_user_id"] == "lead_1"

        user_update = mock_db.users.update_one.call_args[0]
        assert user_update[0] == {"user_id": "lead_1"}
        assert user_update[1]["$set"]["is_team_admin"] is True
        assert user_update[1]["$set"]["subscription_tier"] == "team"
        assert user_update[1]["$set"]["team_id"] == team_id

    def test_idempotent_when_team_already_active(self):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value={
            "team_id": "team_done",
            "status": "active",
        })
        mock_db.teams.update_one = AsyncMock()
        mock_db.users.update_one = AsyncMock()
        mock_db.team_invites.insert_many = AsyncMock()

        with patch.object(teams_module, "db", mock_db):
            _run(teams_module.handle_team_checkout_completed(
                {"metadata": {"kind": "team", "team_id": "team_done"},
                 "subscription": "sub", "customer": "cus"},
                MagicMock(),
            ))
        mock_db.teams.update_one.assert_not_called()
        mock_db.users.update_one.assert_not_called()
        mock_db.team_invites.insert_many.assert_not_called()

    def test_missing_team_id_no_op(self):
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock()
        with patch.object(teams_module, "db", mock_db):
            _run(teams_module.handle_team_checkout_completed(
                {"metadata": {"kind": "team"}}, MagicMock()
            ))
        mock_db.teams.find_one.assert_not_called()

    def test_no_pending_emails_still_activates_team(self):
        team_doc = {
            "team_id": "team_solo_lead",
            "team_name": "Just the lead",
            "team_lead_user_id": "lead_1",
            "team_lead_email": "lead@x.io",
            "seat_count": 3,
            "billing_period": "monthly",
            "pending_member_emails": [],
            "member_user_ids": ["lead_1"],
            "status": "draft",
        }
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team_doc)
        mock_db.teams.update_one = AsyncMock()
        mock_db.users.update_one = AsyncMock()
        mock_db.team_invites.insert_many = AsyncMock()

        with patch.object(teams_module, "db", mock_db), \
             patch.object(teams_module, "_send_team_invites", new=AsyncMock()):
            _run(teams_module.handle_team_checkout_completed(
                {"metadata": {"kind": "team", "team_id": "team_solo_lead"},
                 "subscription": None, "customer": "cus"},
                MagicMock(),
            ))
        mock_db.team_invites.insert_many.assert_not_called()
        mock_db.teams.update_one.assert_called_once()
        assert mock_db.teams.update_one.call_args[0][1]["$set"]["status"] == "active"


# -----------------------------------------------------------
# Invite HTML rendering
# -----------------------------------------------------------
class TestInviteHTML:
    def test_renders_team_name_and_inviter(self):
        html = teams_module._render_invite_html(
            team_name="Bird's Eye",
            inviter="Peter",
            accept_url="https://x.io/teams/accept/tok",
        )
        assert "Bird's Eye" in html
        assert "Peter invited you" in html
        assert "https://x.io/teams/accept/tok" in html
        assert "Accept your seat" in html
        assert "UpSprint.io" in html
        assert "color:#C15E5F" in html
        assert ">Upsprint<" not in html
        assert "#AD893E" in html  # gold CTA


# -----------------------------------------------------------
# Admin: add invites — seat math + de-dupe
# -----------------------------------------------------------
class TestAdminAddInvites:
    def _setup(self, monkeypatch, *, seat_count=5, filled=2, pending=1, dedupe=None):
        from unittest.mock import MagicMock, AsyncMock
        team = {
            "team_id": "team_a",
            "team_name": "Test",
            "team_lead_user_id": "lead_1",
            "team_lead_email": "lead@x.io",
            "seat_count": seat_count,
            "billing_period": "monthly",
            "member_user_ids": [f"u_{i}" for i in range(filled)],
            "pending_member_emails": [],
            "status": "active",
        }
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        existing = [{"email": e} for e in (dedupe or [])]
        mock_db.team_invites.find = MagicMock(return_value=MagicMock(to_list=AsyncMock(return_value=existing)))
        mock_db.team_invites.count_documents = AsyncMock(return_value=pending)
        mock_db.team_invites.insert_many = AsyncMock()
        monkeypatch.setattr(teams_module, "db", mock_db)
        monkeypatch.setattr(teams_module, "_send_team_invites", AsyncMock())
        return mock_db, team

    def test_invites_respect_seat_capacity(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        # seat_count=5, filled=2, pending=1 → capacity = 5-2-1 = 2
        mock_db, team = self._setup(monkeypatch, seat_count=5, filled=2, pending=1)
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        payload = teams_module.TeamInviteRequest(emails=["a@b.com", "c@d.com", "e@f.com"])
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            with pytest.raises(HTTPException) as exc:
                _run(teams_module.admin_add_invites(MagicMock(), payload))
        assert exc.value.status_code == 409
        assert "Not enough seats" in exc.value.detail

    def test_invites_dedupe_against_existing_pending(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        mock_db, _ = self._setup(monkeypatch, seat_count=10, filled=1, pending=0, dedupe=["dup@x.io"])
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        payload = teams_module.TeamInviteRequest(emails=["dup@x.io"])
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            with pytest.raises(HTTPException) as exc:
                _run(teams_module.admin_add_invites(MagicMock(), payload))
        assert exc.value.status_code == 409
        assert "already have a pending invite" in exc.value.detail

    def test_invites_insert_when_capacity_ok(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        mock_db, _ = self._setup(monkeypatch, seat_count=10, filled=1, pending=0)
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        payload = teams_module.TeamInviteRequest(emails=["new1@x.io", "new2@x.io"])
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            result = _run(teams_module.admin_add_invites(MagicMock(), payload))
        assert sorted(result["invited"]) == ["new1@x.io", "new2@x.io"]
        mock_db.team_invites.insert_many.assert_called_once()
        docs = mock_db.team_invites.insert_many.call_args[0][0]
        assert len(docs) == 2
        for d in docs:
            assert d["status"] == "pending"
            assert "token" not in d and d["invite_id"]

    def test_invites_lead_email_excluded(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        mock_db, _ = self._setup(monkeypatch, seat_count=10, filled=1, pending=0)
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        payload = teams_module.TeamInviteRequest(emails=["lead@x.io", "new@x.io"])
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            result = _run(teams_module.admin_add_invites(MagicMock(), payload))
        assert result["invited"] == ["new@x.io"]


# -----------------------------------------------------------
# Admin: cancel invite
# -----------------------------------------------------------
class TestAdminCancelInvite:
    def test_cancel_marks_pending_invite_cancelled(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        team = {
            "team_id": "team_a",
            "team_lead_user_id": "lead_1",
            "seat_count": 5,
            "member_user_ids": ["lead_1"],
            "status": "active",
        }
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.team_invites.update_one = AsyncMock(return_value=MagicMock(matched_count=1))
        mock_db.team_invites.find_one = AsyncMock(return_value={"email": "x@y.io"})
        mock_db.teams.update_one = AsyncMock()
        monkeypatch.setattr(teams_module, "db", mock_db)
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            result = _run(teams_module.admin_cancel_invite("tok123", MagicMock()))
        assert result["cancelled"] is True
        update_set = mock_db.team_invites.update_one.call_args[0][1]["$set"]
        assert update_set["status"] == "cancelled"
        assert "cancelled_at" in update_set
        mock_db.teams.update_one.assert_called_once()

    def test_cancel_missing_invite_404(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock, patch
        team = {"team_id": "team_a", "team_lead_user_id": "lead_1", "seat_count": 5, "member_user_ids": ["lead_1"], "status": "active"}
        mock_db = MagicMock()
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.team_invites.update_one = AsyncMock(return_value=MagicMock(matched_count=0))
        monkeypatch.setattr(teams_module, "db", mock_db)
        user = {"user_id": "lead_1", "email": "lead@x.io", "team_id": "team_a"}
        with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
            with pytest.raises(HTTPException) as exc:
                _run(teams_module.admin_cancel_invite("missing", MagicMock()))
        assert exc.value.status_code == 404


# Helper to call an endpoint after replacing _get_user with a fixed user.
def _call_with_user(endpoint, user, *args, **kwargs):
    from unittest.mock import AsyncMock, MagicMock, patch
    with patch.object(teams_module, "_get_user", new=AsyncMock(return_value=user)):
        return endpoint(MagicMock(), *args, **kwargs) if args or kwargs else endpoint(MagicMock())


# -----------------------------------------------------------
# Magic-link accept (no auth required, auto-creates user)
# -----------------------------------------------------------
class TestMagicAccept:
    def _team(self, **overrides):
        base = {
            "team_id": "team_x",
            "team_name": "Rocket",
            "team_lead_user_id": "lead_1",
            "seat_count": 5,
            "stripe_subscription_status": "trialing",
            "member_user_ids": ["lead_1"],
            "status": "active",
        }
        base.update(overrides)
        return base

    def _invite(self, **overrides):
        base = {
            "token": "tok_abc",
            "team_id": "team_x",
            "team_name": "Rocket",
            "email": "newbie@x.io",
            "status": "pending",
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(),
        }
        base.update(overrides)
        return base

    def test_creates_new_user_attaches_and_returns_jwt(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite()
        team = self._team()
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        mock_db.team_invites.find_one_and_update = AsyncMock(return_value=invite)
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.users.find_one = AsyncMock(return_value=None)  # No existing user
        mock_db.users.insert_one = AsyncMock()
        mock_db.users.update_one = AsyncMock()
        mock_db.teams.update_one = AsyncMock()
        mock_db.team_invites.update_one = AsyncMock()
        monkeypatch.setattr(teams_module, "db", mock_db)

        import emails.welcome_sender as welcome_sender_module
        welcome_mock = AsyncMock()
        monkeypatch.setattr(welcome_sender_module, "maybe_send_welcome_email", welcome_mock)

        result = _run(teams_module.magic_accept_invite("tok_abc"))

        assert "auth_token" in result
        assert len(result["auth_token"]) > 50
        assert result["team_id"] == "team_x"
        assert result["team_name"] == "Rocket"
        assert result["user"]["email"] == "newbie@x.io"
        assert result["user"]["user_id"].startswith("user_")

        # Insert was called once with auth_type=team_invite + subscription_tier=team
        insert_doc = mock_db.users.insert_one.call_args[0][0]
        assert insert_doc["auth_type"] == "team_invite"
        assert insert_doc["subscription_tier"] == "team"
        assert insert_doc["email"] == "newbie@x.io"
        assert insert_doc["password_hash"] is None
        assert insert_doc["team_id"] == "team_x"

        # Team membership updated
        mock_db.teams.update_one.assert_called_once()
        team_set = mock_db.teams.update_one.call_args[0][1]
        assert "newbie@x.io" in team_set["$pull"]["pending_member_emails"]

        # Invite marked accepted
        invite_set = mock_db.team_invites.update_one.call_args[0][1]["$set"]
        assert invite_set["status"] == "accepted"

        # New team-invite users get the shared welcome email exactly once.
        welcome_mock.assert_awaited_once()
        assert welcome_mock.call_args[0][2] == "newbie@x.io"

    def test_existing_user_must_sign_in_without_account_changes(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite(email="existing@x.io")
        team = self._team()
        existing = {"user_id": "user_existing", "email": "existing@x.io", "name": "Existing"}
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        mock_db.teams.find_one = AsyncMock(return_value=team)
        mock_db.users.find_one = AsyncMock(return_value=existing)
        mock_db.users.insert_one = AsyncMock()
        mock_db.users.update_one = AsyncMock()
        mock_db.teams.update_one = AsyncMock()
        mock_db.team_invites.update_one = AsyncMock()
        monkeypatch.setattr(teams_module, "db", mock_db)

        import emails.welcome_sender as welcome_sender_module
        welcome_mock = AsyncMock()
        monkeypatch.setattr(welcome_sender_module, "maybe_send_welcome_email", welcome_mock)
        import services.admin_login_alerts as login_alert_module
        login_alert_mock = MagicMock(side_effect=RuntimeError("scheduler unavailable"))
        monkeypatch.setattr(
            login_alert_module, "schedule_admin_login_alert", login_alert_mock
        )

        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 401
        # Should NOT insert a new user
        mock_db.users.insert_one.assert_not_called()
        # Existing users must NOT receive a welcome email.
        welcome_mock.assert_not_awaited()
        login_alert_mock.assert_not_called()
        mock_db.users.update_one.assert_not_awaited()
        mock_db.teams.update_one.assert_not_awaited()
        mock_db.team_invites.update_one.assert_not_awaited()

    def test_rejects_expired(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite(
            expires_at=(datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),
        )
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 410

    def test_rejects_cancelled(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite(status="cancelled")
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 410

    def test_rejects_full_team(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite()
        team = self._team(seat_count=2, member_user_ids=["lead_1", "u_2"])
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        mock_db.teams.find_one = AsyncMock(return_value=team)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 409

    def test_rejects_inactive_team(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite()
        team = self._team(status="draft")
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        mock_db.teams.find_one = AsyncMock(return_value=team)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 400

    def test_already_accepted_never_returns_existing_user_jwt(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        invite = self._invite(status="accepted", accepted_by_user_id="user_already")
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=invite)
        existing = {"user_id": "user_already", "email": "newbie@x.io", "name": "Newbie"}
        mock_db.users.find_one = AsyncMock(return_value=existing)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("tok_abc"))
        assert exc.value.status_code == 409
        mock_db.users.find_one.assert_not_awaited()

    def test_missing_token_404(self, monkeypatch):
        from unittest.mock import MagicMock, AsyncMock
        mock_db = MagicMock()
        mock_db.team_invites.find_one = AsyncMock(return_value=None)
        mock_db.team_invites.find_one_and_update = AsyncMock(return_value=None)
        monkeypatch.setattr(teams_module, "db", mock_db)
        with pytest.raises(HTTPException) as exc:
            _run(teams_module.magic_accept_invite("missing"))
        assert exc.value.status_code == 404

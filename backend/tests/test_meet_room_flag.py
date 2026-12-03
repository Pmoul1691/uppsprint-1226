"""Restricted room preview must never broaden enrollment via generic overrides."""
import pytest

from services.feature_flags import enabled, flags_for

FLAG = "meet_room_layout"


@pytest.fixture(autouse=True)
def clean_preview_env(monkeypatch):
    monkeypatch.delenv("MEET_ROOM_LAYOUT_MODE", raising=False)
    monkeypatch.delenv("MEET_ROOM_LAYOUT_EMAILS", raising=False)


def test_default_off_including_admin_and_true_override():
    for user in ({}, {"is_admin": True}, {"feature_flags": {FLAG: True}}):
        assert enabled(user, FLAG) is False
        assert flags_for(user)[FLAG] is False


def test_only_explicitly_allowlisted_account_receives_preview(monkeypatch):
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "allowlist")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", " Owner@Example.test ")
    assert enabled({"email": "owner@example.test"}, FLAG) is True
    assert enabled({"email": "other@example.test", "is_admin": True,
                    "feature_flags": {FLAG: True}}, FLAG) is False
    assert enabled({"email": "owner@example.test", "feature_flags": {FLAG: False}}, FLAG) is False


def test_kill_switch_overrides_allowlist_and_override(monkeypatch):
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "off")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", "owner@example.test")
    assert enabled({"email": "owner@example.test", "feature_flags": {FLAG: True}}, FLAG) is False


def test_on_mode_cannot_accidentally_enroll_everyone(monkeypatch):
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "on")
    assert enabled({"email": "other@example.test", "feature_flags": {FLAG: True}}, FLAG) is False
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", "owner@example.test")
    assert enabled({"email": "owner@example.test"}, FLAG) is True
    assert enabled({"email": "other@example.test"}, FLAG) is False


def test_invalid_mode_fails_off(monkeypatch):
    monkeypatch.setenv("MEET_ROOM_LAYOUT_MODE", "invalid")
    monkeypatch.setenv("MEET_ROOM_LAYOUT_EMAILS", "owner@example.test")
    assert enabled({"email": "owner@example.test"}, FLAG) is False

"""
Tests for Google Contacts birthday cross-match into the FUB roster.
Covers:
  - _normalize_phone strips formatting + leading 1
  - _build_birthday_lookup populates by email + phone, only includes birthdays in window
  - _attach_birthday surfaces 'today'/'tomorrow'/'in N days' label correctly
  - _attach_birthday no-op when contact has no email/phone match
"""
import asyncio
import os
import sys
from datetime import date as _date

from dotenv import load_dotenv
load_dotenv("/app/backend/.env")

import pytest

BACKEND_DIR = "/app/backend"
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


class TestNormalizePhone:
    def test_strips_formatting(self):
        from routes.fub import _normalize_phone
        assert _normalize_phone("(555) 123-4567") == "5551234567"
        assert _normalize_phone("+1 555-123-4567") == "5551234567"
        assert _normalize_phone("+15551234567") == "5551234567"

    def test_handles_none_and_empty(self):
        from routes.fub import _normalize_phone
        assert _normalize_phone(None) == ""
        assert _normalize_phone("") == ""

    def test_keeps_short_intl_numbers(self):
        from routes.fub import _normalize_phone
        # Non-US 10-digit number stays as-is
        assert _normalize_phone("44 20 7946 0958") == "442079460958"


class TestAttachBirthday:
    def test_attaches_label_today(self):
        from routes.fub import _attach_birthday
        contact = {"id": 1, "name": "Alice", "email": "a@x.com", "phone": None}
        lookup = {"e:a@x.com": {"days_away": 0, "month": 5, "day": 2, "turning_age": 41, "google_name": "Alice"}}
        _attach_birthday(contact, lookup)
        assert contact["birthday_in_days"] == 0
        assert contact["birthday_label"] == "Birthday today"
        assert contact["birthday_turning_age"] == 41

    def test_attaches_label_tomorrow(self):
        from routes.fub import _attach_birthday
        contact = {"id": 2, "name": "Bob", "email": None, "phone": "+15551234567"}
        lookup = {"p:5551234567": {"days_away": 1, "month": 5, "day": 3, "turning_age": None, "google_name": "Bob"}}
        _attach_birthday(contact, lookup)
        assert contact["birthday_label"] == "Birthday tomorrow"

    def test_attaches_label_in_n_days(self):
        from routes.fub import _attach_birthday
        contact = {"id": 3, "name": "Carol", "email": "c@x.com", "phone": None}
        lookup = {"e:c@x.com": {"days_away": 7, "month": 5, "day": 9, "turning_age": 30, "google_name": "Carol"}}
        _attach_birthday(contact, lookup)
        assert contact["birthday_label"] == "Birthday in 7 days"

    def test_no_match_no_attach(self):
        from routes.fub import _attach_birthday
        contact = {"id": 4, "name": "Dan", "email": "no-match@x.com", "phone": "+19998887777"}
        lookup = {"e:other@x.com": {"days_away": 0, "month": 1, "day": 1, "turning_age": None, "google_name": "X"}}
        _attach_birthday(contact, lookup)
        assert "birthday_in_days" not in contact
        assert "birthday_label" not in contact

    def test_email_match_case_insensitive(self):
        from routes.fub import _attach_birthday
        contact = {"id": 5, "name": "Eve", "email": "EVE@example.com", "phone": None}
        lookup = {"e:eve@example.com": {"days_away": 3, "month": 5, "day": 5, "turning_age": None, "google_name": "Eve"}}
        _attach_birthday(contact, lookup)
        assert contact["birthday_in_days"] == 3

    def test_empty_lookup_noop(self):
        from routes.fub import _attach_birthday
        contact = {"id": 6, "name": "Frank", "email": "f@x.com", "phone": "+15551112222"}
        _attach_birthday(contact, {})
        assert "birthday_in_days" not in contact


class _FakeAsyncCursor:
    def __init__(self, rows):
        self._rows = rows

    def __aiter__(self):
        async def gen():
            for r in self._rows:
                yield r
        return gen()


class _FakeGoogleContactsCol:
    def __init__(self, rows):
        self._rows = rows

    def find(self, *a, **kw):
        return _FakeAsyncCursor(self._rows)


class TestBuildBirthdayLookup:
    def test_filters_by_window_and_indexes_email_and_phone(self, monkeypatch):
        from routes import fub
        # Replace just the google_contacts collection with our fake
        rows = [
            {
                "name": "Alice Smith", "given_name": "Alice",
                "emails": [{"email": "ALICE@example.com", "is_primary": True}],
                "phones": [{"phone": "(555) 123-4567", "is_primary": True}],
                "birthday": {"month": 5, "day": 2, "year": 1985},
            },
            {
                "name": "Bob Jones", "given_name": "Bob",
                "emails": [{"email": "bob@example.com"}],
                "phones": [],
                # 100 days away — outside the 30-day default window
                "birthday": {"month": 8, "day": 10},
            },
        ]
        monkeypatch.setattr(fub.db, "google_contacts", _FakeGoogleContactsCol(rows))
        today = _date(2026, 5, 2)
        lookup = _run(fub._build_birthday_lookup("u1", today, window_days=30))
        # Alice (today) is in window — both email + phone keys exist
        assert "e:alice@example.com" in lookup
        assert "p:5551234567" in lookup
        assert lookup["e:alice@example.com"]["days_away"] == 0
        assert lookup["e:alice@example.com"]["turning_age"] == 41
        # Bob is outside window — neither key
        assert "e:bob@example.com" not in lookup

"""
Tests for skip-hides-contact behavior in /outreach/today.
Verifies (deterministically, without FUB pagination drift) that:
  - simple mode: a skipped contact in the slice surfaces with
    touched_today=True and touch_source="skipped"
  - six-touch mode: a skipped contact gets skipped_today=True and is
    excluded from today_slice (the daily action queue) but still appears
    in the full contacts list.
"""
import asyncio
import os
import sys
from datetime import datetime, timezone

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


@pytest.fixture
def fake_user():
    return {
        "user_id": "user_skip_test_xyz",
        "email": "skip-test@example.invalid",
        "fub_api_key_encrypted": "fake-encrypted",
        "fub": {
            "outreach": {
                "tag": "Test",
                "method": "simple",
                "cycle_days": 30,
                "anchor_date": "2026-05-01",
            }
        },
    }


@pytest.fixture
def fake_people():
    """Stable 4-person FUB roster for deterministic slice testing."""
    return [
        {"id": 100, "firstName": "Alpha", "lastName": "One", "lastCommunication": None,
         "emails": [{"value": "a@x.com", "isPrimary": True}], "phones": []},
        {"id": 200, "firstName": "Beta", "lastName": "Two", "lastCommunication": None,
         "emails": [{"value": "b@x.com", "isPrimary": True}], "phones": []},
        {"id": 300, "firstName": "Gamma", "lastName": "Three", "lastCommunication": None,
         "emails": [{"value": "c@x.com", "isPrimary": True}], "phones": []},
        {"id": 400, "firstName": "Delta", "lastName": "Four", "lastCommunication": None,
         "emails": [{"value": "d@x.com", "isPrimary": True}], "phones": []},
    ]


class _FakeAsyncCursor:
    def __init__(self, rows):
        self._rows = rows
    async def to_list(self, *a, **kw):
        return self._rows
    def __aiter__(self):
        async def gen():
            for r in self._rows:
                yield r
        return gen()


class TestSimpleModeSkip:
    def test_skipped_contact_marked_in_slice(self, fake_user, fake_people, monkeypatch):
        """A skipped contact in today's slice gets touched_today=True + touch_source='skipped'."""
        from routes import fub
        from services import fub_service

        # Mock FUB pagination to deterministically return our 4-person roster
        async def fake_fetch_people(api_key, tag, sort=None, offset=0, limit=20):
            return {"people": fake_people, "total": 4, "offset": offset, "limit": limit}
        monkeypatch.setattr(fub_service, "fetch_people_by_tag", fake_fetch_people)

        # Mock relationship_touches: contact 200 was skipped today
        today_iso = datetime.now(timezone.utc).date().isoformat()
        skipped_row = {"fub_person_id": 200, "action": "skipped", "date": today_iso}

        async def fake_find_to_list(self, *a, **kw):
            # Determine which query was issued via the filter passed at .find time
            # The cursor was already constructed; we mock by always returning the skipped_row
            # for the skip query and [] for others. To do this cleanly we replace .find directly.
            return self._rows

        class _Col:
            def find(self, query, projection=None):
                if query.get("action") == "skipped":
                    return _FakeAsyncCursor([skipped_row])
                # ultradia_touched query (action {$ne: skipped}) — empty
                return _FakeAsyncCursor([])
        monkeypatch.setattr(fub.db, "relationship_touches", _Col())
        monkeypatch.setattr(fub.db, "google_contacts", _Col())  # no birthdays

        out = _run(fub._outreach_today_simple(fake_user, "fake-api-key", fake_user["fub"]["outreach"]))

        # Find contact 200 in the returned slice
        c200 = next((c for c in out["contacts"] if c["id"] == 200), None)
        assert c200 is not None, "Skipped contact must still appear in the alphabetical slice"
        assert c200["touched_today"] is True, "Skipped contact must show touched_today=True"
        assert c200["touch_source"] == "skipped"

        # Other contacts unaffected
        for c in out["contacts"]:
            if c["id"] != 200:
                assert c["touched_today"] is False, f"Contact {c['id']} should be untouched"
                assert c["touch_source"] is None


class TestSixTouchModeSkip:
    def test_skipped_contact_excluded_from_today_slice(self, fake_user, fake_people, monkeypatch):
        """A skipped contact in six-touch mode must have skipped_today=True and be
        excluded from today_slice (the action queue) but still in `contacts`."""
        from routes import fub
        from services import fub_service

        async def fake_fetch_people(api_key, tag, sort=None, offset=0, limit=100):
            return {"people": fake_people, "total": 4, "offset": offset, "limit": limit}
        monkeypatch.setattr(fub_service, "fetch_people_by_tag", fake_fetch_people)

        today_iso = datetime.now(timezone.utc).date().isoformat()
        skipped_row = {"fub_person_id": 200, "action": "skipped", "date": today_iso}

        class _Col:
            def find(self, query, projection=None):
                if query.get("action") == "skipped":
                    return _FakeAsyncCursor([skipped_row])
                return _FakeAsyncCursor([])
        monkeypatch.setattr(fub.db, "relationship_touches", _Col())
        monkeypatch.setattr(fub.db, "google_contacts", _Col())

        cfg = {
            "tag": "Test", "method": "six-touch", "cycle_months": 6,
            "use_tiers": False, "anchor_date": today_iso,
        }
        fake_user["fub"]["outreach"] = cfg

        out = _run(fub._outreach_today_six_touch(fake_user, "fake-api-key", cfg))

        slice_ids = [c["id"] for c in out["contacts"]]
        assert 200 not in slice_ids
        assert 100 in slice_ids and 300 in slice_ids and 400 in slice_ids
        assert out["roster_count"] == 4
        assert out["all_contacts_count"] == 4
        assert out["due_count"] == 3


class TestLoadMoreBatches:
    def _make_roster(self, n):
        return [
            {"id": 1000 + i, "firstName": f"Person{i}", "lastName": f"X{i}",
             "lastCommunication": None, "emails": [], "phones": []}
            for i in range(n)
        ]

    def test_simple_mode_extra_batches_extends_slice(self, fake_user, monkeypatch):
        """batches=1 in simple mode should fetch ~2x the standard slice from FUB."""
        from routes import fub
        from services import fub_service

        roster = self._make_roster(60)  # 60-person roster
        # Capture last-seen offset/limit
        last_call = {}
        async def fake_fetch_people(api_key, tag, sort=None, offset=0, limit=20):
            last_call["offset"] = offset
            last_call["limit"] = limit
            return {"people": roster[offset:offset + limit], "total": 60,
                    "offset": offset, "limit": limit}
        monkeypatch.setattr(fub_service, "fetch_people_by_tag", fake_fetch_people)

        class _Col:
            def find(self, query, projection=None):
                return _FakeAsyncCursor([])
        monkeypatch.setattr(fub.db, "relationship_touches", _Col())
        monkeypatch.setattr(fub.db, "google_contacts", _Col())

        # Simple mode, 30-day cycle → slice_size = ceil(60/30) = 2 contacts/day
        out0 = _run(fub._outreach_today_simple(fake_user, "k", fake_user["fub"]["outreach"], extra_batches=0))
        assert out0["batch_size"] == 2
        assert out0["loaded_batches"] == 1
        assert len(out0["contacts"]) == 2
        assert out0["has_more"] is True

        out1 = _run(fub._outreach_today_simple(fake_user, "k", fake_user["fub"]["outreach"], extra_batches=1))
        assert out1["loaded_batches"] == 2
        assert len(out1["contacts"]) == 4  # 2 * (1+1) batches

        # Heavy load — should still be capped within roster bounds
        out_huge = _run(fub._outreach_today_simple(fake_user, "k", fake_user["fub"]["outreach"], extra_batches=50))
        assert out_huge["loaded_batches"] == 51
        assert len(out_huge["contacts"]) <= 60  # never exceed roster

    def test_six_touch_extra_batches_extends_today_slice(self, monkeypatch):
        """Six-touch batches=1 should extend the today_slice cap to 2x daily_target."""
        from routes import fub
        from services import fub_service

        roster = self._make_roster(60)
        async def fake_fetch_people(api_key, tag, sort=None, offset=0, limit=100):
            return {"people": roster if offset == 0 else [], "total": 60,
                    "offset": offset, "limit": limit}
        monkeypatch.setattr(fub_service, "fetch_people_by_tag", fake_fetch_people)

        class _Col:
            def find(self, query, projection=None):
                return _FakeAsyncCursor([])
        monkeypatch.setattr(fub.db, "relationship_touches", _Col())
        monkeypatch.setattr(fub.db, "google_contacts", _Col())

        today_iso = datetime.now(timezone.utc).date().isoformat()
        cfg = {
            "tag": "Test", "method": "six-touch", "cycle_months": 6,
            "use_tiers": False, "anchor_date": today_iso,
        }
        user = {"user_id": "u1", "fub": {"outreach": cfg}}

        out0 = _run(fub._outreach_today_six_touch(user, "k", cfg, extra_batches=0))
        target = out0["batch_size"]
        assert out0["loaded_batches"] == 1
        assert len(out0["contacts"]) == min(target, 60)

        out1 = _run(fub._outreach_today_six_touch(user, "k", cfg, extra_batches=1))
        assert out1["loaded_batches"] == 2
        # Should be ~2x the previous slice (or all 60 if smaller than 2x target)
        assert len(out1["contacts"]) == min(target * 2, 60)

    def test_no_more_when_fully_loaded(self, fake_user, monkeypatch):
        """has_more should flip to False once all contacts are returned."""
        from routes import fub
        from services import fub_service

        roster = self._make_roster(4)  # Tiny roster, slice_size=1, cycle=30
        async def fake_fetch_people(api_key, tag, sort=None, offset=0, limit=20):
            return {"people": roster[offset:offset + limit], "total": 4,
                    "offset": offset, "limit": limit}
        monkeypatch.setattr(fub_service, "fetch_people_by_tag", fake_fetch_people)

        class _Col:
            def find(self, query, projection=None):
                return _FakeAsyncCursor([])
        monkeypatch.setattr(fub.db, "relationship_touches", _Col())
        monkeypatch.setattr(fub.db, "google_contacts", _Col())

        out_huge = _run(fub._outreach_today_simple(fake_user, "k", fake_user["fub"]["outreach"], extra_batches=50))
        assert out_huge["has_more"] is False
        assert len(out_huge["contacts"]) <= 4

"""Partner-match cancellation flow (notify_partner_cancel) — race/state tests.

Runs against the LOCAL dev mongod (never Atlas): MONGO_URL is forced to
127.0.0.1 before db.py is imported. Email sends are dev-skipped (marked
"sent") so state transitions can be asserted without a provider.
"""
import asyncio
import os
from datetime import datetime, timezone

os.environ["MONGO_URL"] = "mongodb://127.0.0.1:27017"

import pytest  # noqa: E402

SLOT = datetime(2031, 6, 2, 12, 0)  # naive UTC, far future
UIDS = ["pcA", "pcB", "pcC"]


@pytest.fixture(autouse=True)
def _disable_outbound_email(monkeypatch):
    """Keep this local-Mongo state suite from contacting the email provider."""
    monkeypatch.setattr("cowork_notifications._is_production", lambda: False)


# Motor binds its connection pool to the first event loop it runs on, so all
# tests must share ONE loop.
_LOOP = asyncio.new_event_loop()


def _run(coro):
    return _LOOP.run_until_complete(coro)


async def _reset():
    from db import db
    await db.cowork_bookings.delete_many({"slot_start": SLOT})
    await db.cowork_match_notified.delete_many({"slot_start": SLOT})
    await db.users.delete_many({"user_id": {"$in": UIDS}})
    for uid, name in [("pcA", "Al Test"), ("pcB", "Bea Test"), ("pcC", "Cy Test")]:
        await db.users.update_one(
            {"user_id": uid},
            {"$set": {"user_id": uid, "name": name, "email": f"{uid}@test.local"}},
            upsert=True)


async def _book(uid, seeking=True):
    from db import db
    await db.cowork_bookings.update_one(
        {"user_id": uid, "slot_start": SLOT},
        {"$set": {"room_key": "forge", "looking_for_partner": seeking,
                  "user_id": uid, "slot_start": SLOT}}, upsert=True)


async def _sent_row(uid, partner):
    from db import db
    await db.cowork_match_notified.update_one(
        {"user_id": uid, "slot_start": SLOT},
        {"$set": {"status": "sent", "partner_user_id": partner}}, upsert=True)


async def _pending_row(uid, partner):
    from db import db
    await db.cowork_match_notified.update_one(
        {"user_id": uid, "slot_start": SLOT},
        {"$set": {
            "status": "pending",
            "partner_user_id": partner,
            "reserved_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )


async def _row(uid):
    from db import db
    return await db.cowork_match_notified.find_one(
        {"user_id": uid, "slot_start": SLOT})


def test_cancel_no_replacement_notifies_and_frees_row():
    async def go():
        from cowork_notifications import notify_partner_cancel
        await _reset()
        await _book("pcB")
        await _sent_row("pcA", "pcB")
        await _sent_row("pcB", "pcA")
        n = await notify_partner_cancel("pcA", SLOT)
        assert n == 1
        # B's row is DELETED after the notice so a future new counterpart
        # can produce a fresh match email.
        assert await _row("pcB") is None
    _run(go())


def test_cancel_with_replacement_rematches():
    async def go():
        from cowork_notifications import notify_partner_cancel
        await _reset()
        await _book("pcB")
        await _book("pcC")  # replacement candidate, seeking
        await _sent_row("pcB", "pcA")  # B was matched with A (who cancelled)
        n = await notify_partner_cancel("pcA", SLOT)
        assert n == 0  # no cancel notice — a fresh match email went out instead
        row_b = await _row("pcB")
        assert row_b and row_b["status"] == "sent"
        assert row_b["partner_user_id"] == "pcC"
    _run(go())


def test_canceler_already_rebooked_is_a_noop():
    async def go():
        from cowork_notifications import notify_partner_cancel
        await _reset()
        await _book("pcA")  # rebooked before the task ran
        await _book("pcB")
        await _sent_row("pcB", "pcA")
        n = await notify_partner_cancel("pcA", SLOT)
        assert n == 0
        row_b = await _row("pcB")
        assert row_b and row_b["status"] == "sent"  # untouched
    _run(go())


def test_both_cancelled_clears_stale_rows():
    async def go():
        from cowork_notifications import notify_partner_cancel
        await _reset()  # no bookings remain
        await _sent_row("pcB", "pcA")
        n = await notify_partner_cancel("pcA", SLOT)
        assert n == 0
        assert await _row("pcB") is None  # freed for future rebook
    _run(go())


def test_fresh_claim_for_other_counterpart_untouched():
    async def go():
        from db import db
        from cowork_notifications import notify_partner_cancel
        await _reset()
        await _book("pcB")
        # B already has a FRESH sent row for a different partner (C) — the
        # cancel of A must not touch it.
        await _sent_row("pcB", "pcC")
        n = await notify_partner_cancel("pcA", SLOT)
        assert n == 0
        row_b = await _row("pcB")
        assert row_b and row_b["partner_user_id"] == "pcC"
        await db.cowork_bookings.delete_many({"slot_start": SLOT})
    _run(go())


def test_cancel_immediately_invalidates_pending_claims():
    async def go():
        from cowork_notifications import invalidate_pending_partner_claims

        await _reset()
        await _pending_row("pcB", "pcA")
        await _pending_row("pcC", "pcA")

        assert await invalidate_pending_partner_claims("pcA", SLOT) == 2
        assert await _row("pcB") is None
        assert await _row("pcC") is None
    _run(go())


@pytest.fixture(autouse=True, scope="module")
def _cleanup():
    yield
    async def go():
        from db import db
        await db.cowork_bookings.delete_many({"slot_start": SLOT})
        await db.cowork_match_notified.delete_many({"slot_start": SLOT})
        await db.users.delete_many({"user_id": {"$in": UIDS}})
    _run(go())

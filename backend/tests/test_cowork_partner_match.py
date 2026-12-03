"""Partner-match notifications (cowork_notifications.py) — unit tests.

Uses an in-memory fake of the two collections involved so no Mongo is needed.
Run: cd backend && python -m pytest tests/test_cowork_partner_match.py -q
"""

import asyncio
from datetime import datetime

import pytest

import cowork_notifications as cn
from pymongo.errors import DuplicateKeyError

SLOT = datetime(2026, 8, 4, 15, 0, 0)  # naive UTC, matches storage convention


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return self._docs


class FakeCollection:
    """Just enough of motor's API for these code paths."""

    def __init__(self, docs=None, unique_keys=None):
        self.docs = list(docs or [])
        self.unique_keys = unique_keys or []

    def find(self, query, projection=None):
        out = []
        for d in self.docs:
            if all(self._match(d.get(k), v) for k, v in query.items()):
                out.append(dict(d))
        return FakeCursor(out)

    async def find_one(self, query, projection=None):
        for d in self.docs:
            if all(self._match(d.get(k), v) for k, v in query.items()):
                return dict(d)
        return None

    async def insert_one(self, doc):
        if self.unique_keys:
            key = tuple(doc.get(k) for k in self.unique_keys)
            for d in self.docs:
                if tuple(d.get(k) for k in self.unique_keys) == key:
                    raise DuplicateKeyError("dup")
        self.docs.append(dict(doc))

    async def delete_one(self, query):
        for i, d in enumerate(self.docs):
            if all(self._match(d.get(k), v) for k, v in query.items()):
                del self.docs[i]
                return

    async def update_one(self, query, update):
        class Res:
            modified_count = 0

        for d in self.docs:
            if all(self._match(d.get(k), v) for k, v in query.items()):
                d.update(update.get("$set", {}))
                for key in update.get("$unset", {}):
                    d.pop(key, None)
                Res.modified_count = 1
                break
        return Res()

    @staticmethod
    def _match(val, cond):
        if isinstance(cond, dict):
            if "$in" in cond:
                return val in cond["$in"]
            if "$lt" in cond:
                return val is not None and val < cond["$lt"]
            if "$exists" in cond:
                return (val is not None) == bool(cond["$exists"])
        return val == cond


class FakeDB:
    def __init__(self):
        self.cowork_bookings = FakeCollection()
        self.cowork_match_notified = FakeCollection(unique_keys=["user_id", "slot_start"])
        self.users = FakeCollection()


def _user(uid, name, email, **over):
    d = {"user_id": uid, "name": name, "email": email, "timezone": "America/Chicago"}
    d.update(over)
    return d


def _booking(uid, seeking, room="deep-work"):
    return {"user_id": uid, "slot_start": SLOT, "room_key": room,
            "looking_for_partner": seeking}


@pytest.fixture
def env(monkeypatch):
    fdb = FakeDB()
    sends = []

    def fake_send(user, subject, html, tag):
        sends.append({"user_id": user["user_id"], "email": user["email"],
                      "subject": subject, "html": html, "tag": tag})
        return {"status": "sent"}

    monkeypatch.setattr(cn, "db", fdb)
    monkeypatch.setattr(cn, "_send", fake_send)
    return fdb, sends


@pytest.mark.asyncio
async def test_two_seekers_both_notified(env):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice Smith", "a@x.com"),
                      _user("u2", "Bob Jones", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", True)]

    n = await cn.notify_partner_matches("u2", SLOT)
    assert n == 2
    assert {s["user_id"] for s in sends} == {"u1", "u2"}
    # Privacy: first names + time only, never the other member's email address.
    for s in sends:
        other_email = "a@x.com" if s["user_id"] == "u2" else "b@y.com"
        assert other_email not in s["html"] and other_email not in s["subject"]
        assert "Smith" not in s["subject"]  # first name only in subject
    bob_mail = next(s for s in sends if s["user_id"] == "u2")
    assert "Alice" in bob_mail["subject"] or "Alice" in bob_mail["html"]


@pytest.mark.asyncio
async def test_seeker_nudged_when_nonseeker_books(env):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", False)]

    n = await cn.notify_partner_matches("u2", SLOT)
    assert n == 2  # seeker gets the match, non-seeker gets the heads-up
    assert {s["user_id"] for s in sends} == {"u1", "u2"}


@pytest.mark.asyncio
async def test_no_seekers_no_emails(env):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", False), _booking("u2", False)]
    assert await cn.notify_partner_matches("u2", SLOT) == 0
    assert sends == []


@pytest.mark.asyncio
async def test_alone_on_slot_no_emails(env):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True)]
    assert await cn.notify_partner_matches("u1", SLOT) == 0
    assert sends == []


@pytest.mark.asyncio
async def test_at_most_one_email_per_user_per_slot(env):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", True)]

    assert await cn.notify_partner_matches("u2", SLOT) == 2
    # Re-booking (e.g. room change upsert) must not re-email either side.
    assert await cn.notify_partner_matches("u2", SLOT) == 0
    assert await cn.notify_partner_matches("u1", SLOT) == 0
    assert len(sends) == 2


@pytest.mark.asyncio
async def test_failed_send_releases_claim_for_retry(env, monkeypatch):
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", True)]

    monkeypatch.setattr(cn, "_send", lambda *a, **k: {"status": "error"})
    assert await cn.notify_partner_matches("u2", SLOT) == 0
    assert fdb.cowork_match_notified.docs == []  # claims rolled back

    monkeypatch.setattr(cn, "_send", lambda u, s, h, t: (sends.append(
        {"user_id": u["user_id"], "email": u["email"], "subject": s, "html": h, "tag": t}
    ) or {"status": "sent"}))
    assert await cn.notify_partner_matches("u2", SLOT) == 2


@pytest.mark.asyncio
async def test_stale_pending_claim_is_reclaimed_but_fresh_is_not(env):
    from datetime import timedelta, timezone as tzmod
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", True)]
    now = datetime.now(tzmod.utc)
    # u2 has a FRESH pending claim (concurrent sender) — must not double-send.
    # u1 has a STALE pending claim (crashed sender) — must be reclaimed + sent.
    fdb.cowork_match_notified.docs = [
        {"user_id": "u2", "slot_start": SLOT, "status": "pending", "reserved_at": now},
        {"user_id": "u1", "slot_start": SLOT, "status": "pending",
         "reserved_at": now - timedelta(seconds=cn.STALE_CLAIM_S + 60)},
    ]
    assert await cn.notify_partner_matches("u2", SLOT) == 1
    assert [s["user_id"] for s in sends] == ["u1"]


@pytest.mark.asyncio
async def test_pending_claim_for_cancelled_partner_never_sends(env):
    """A late task must discard its claim when its original booking is gone."""
    from datetime import timedelta, timezone as tzmod

    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    # Alice remains booked, but Bob cancelled after a previous task claimed the
    # pairing. There is deliberately no Bob booking left on this slot.
    fdb.cowork_bookings.docs = [_booking("u1", True)]
    fdb.cowork_match_notified.docs = [{
        "user_id": "u1",
        "slot_start": SLOT,
        "status": "pending",
        "reserved_at": datetime.now(tzmod.utc) - timedelta(seconds=cn.STALE_CLAIM_S + 60),
        "partner_user_id": "u2",
        "partner_booking_token": "cancelled-booking",
    }]

    sent = await cn._notify_one(
        _user("u1", "Alice", "a@x.com"),
        _user("u2", "Bob", "b@y.com"),
        {**_booking("u2", True), "booking_token": "cancelled-booking"},
        SLOT,
        True,
    )

    assert sent is False
    assert sends == []
    assert fdb.cowork_match_notified.docs == []


@pytest.mark.asyncio
async def test_old_sender_cannot_delete_replacement_claim(env, monkeypatch):
    """A cancel/rebook replacement must survive cleanup by an old task."""
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [
        _booking("u1", True),
        {**_booking("u2", True), "booking_token": "old-booking"},
    ]

    async def old_booking_disappears_and_replacement_claims(_query, _projection=None):
        # Simulate cancellation + rebook after the old sender reserved its
        # claim but before it verifies the counterpart.
        fdb.cowork_bookings.docs = [
            _booking("u1", True),
            {**_booking("u2", True), "booking_token": "replacement-booking"},
        ]
        fdb.cowork_match_notified.docs = [{
            "user_id": "u1",
            "slot_start": SLOT,
            "status": "pending",
            "reserved_at": datetime.now(),
            "partner_user_id": "u2",
            "partner_booking_token": "replacement-booking",
        }]
        return None

    monkeypatch.setattr(fdb.cowork_bookings, "find_one",
                        old_booking_disappears_and_replacement_claims)
    sent = await cn._notify_one(
        _user("u1", "Alice", "a@x.com"),
        _user("u2", "Bob", "b@y.com"),
        {**_booking("u2", True), "booking_token": "old-booking"},
        SLOT,
        True,
    )

    assert sent is False
    assert sends == []
    assert fdb.cowork_match_notified.docs[0]["partner_booking_token"] == "replacement-booking"


@pytest.mark.asyncio
async def test_cancellation_waits_for_an_inflight_match_send(env, monkeypatch):
    """A cancellation cannot cut between the final validation and provider call."""
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [
        {**_booking("u1", True), "booking_token": "alice-booking"},
        {**_booking("u2", True), "booking_token": "bob-booking"},
    ]
    send_started = asyncio.Event()
    release_send = asyncio.Event()
    finalization_started = asyncio.Event()
    release_finalization = asyncio.Event()

    async def blocking_send(user, subject, html, tag):
        send_started.set()
        await release_send.wait()
        sends.append({"user_id": user["user_id"], "tag": tag})
        return {"status": "sent"}

    monkeypatch.setattr(cn, "_send_async", blocking_send)
    original_update_one = fdb.cowork_match_notified.update_one

    async def hold_sent_finalization(query, update):
        if update.get("$set", {}).get("status") == "sent":
            finalization_started.set()
            await release_finalization.wait()
        return await original_update_one(query, update)

    monkeypatch.setattr(fdb.cowork_match_notified, "update_one", hold_sent_finalization)
    send_task = asyncio.create_task(cn._notify_one(
        _user("u1", "Alice", "a@x.com"),
        _user("u2", "Bob", "b@y.com"),
        {**_booking("u2", True), "booking_token": "bob-booking"},
        SLOT,
        True,
    ))
    await send_started.wait()

    async def cancel_pair():
        async with cn.partner_match_delivery_lock():
            fdb.cowork_bookings.docs = [_booking("u1", True)]
            await fdb.cowork_match_notified.delete_one({
                "user_id": "u1",
                "slot_start": SLOT,
                "status": "pending",
                "partner_user_id": "u2",
                "partner_booking_token": "bob-booking",
            })

    cancel_task = asyncio.create_task(cancel_pair())
    await asyncio.sleep(0)
    assert not cancel_task.done()
    release_send.set()
    await finalization_started.wait()
    # The provider has accepted the match email, but the claim has not yet
    # been marked sent. Cancellation must still wait for that finalization so
    # its follow-up handler can find the sent pairing and notify the member.
    assert not cancel_task.done()
    release_finalization.set()
    assert await send_task is True
    await cancel_task
    # The match email began before cancellation acquired the lock, so the
    # follow-up cancellation handler delivers its established update and frees
    # the claim for a future replacement.
    assert await cn.notify_partner_cancel("u2", SLOT) == 1
    assert sends == [
        {"user_id": "u1", "tag": "cowork-partner-match"},
        {"user_id": "u1", "tag": "cowork-partner-cancel"},
    ]
    assert fdb.cowork_match_notified.docs == []


@pytest.mark.asyncio
async def test_cancel_corrects_a_provider_accepted_sending_claim(env, monkeypatch):
    """A failed sent-state write cannot erase evidence needed for cancellation."""
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [
        {**_booking("u1", True), "booking_token": "alice-booking"},
        {**_booking("u2", True), "booking_token": "bob-booking"},
    ]

    async def accepted_send(user, _subject, _html, tag):
        sends.append({"user_id": user["user_id"], "tag": tag})
        return {"status": "sent"}

    monkeypatch.setattr(cn, "_send_async", accepted_send)
    original_update_one = fdb.cowork_match_notified.update_one

    async def lose_only_the_sent_finalization(query, update):
        if update.get("$set", {}).get("status") == "sent":
            return type("Result", (), {"modified_count": 0})()
        return await original_update_one(query, update)

    monkeypatch.setattr(fdb.cowork_match_notified, "update_one",
                        lose_only_the_sent_finalization)
    sent = await cn._notify_one(
        _user("u1", "Alice", "a@x.com"),
        _user("u2", "Bob", "b@y.com"),
        {**_booking("u2", True), "booking_token": "bob-booking"},
        SLOT,
        True,
    )
    assert sent is False
    assert fdb.cowork_match_notified.docs[0]["status"] == "sending"

    # Simulate a process/database failure after provider acceptance, followed
    # by Bob cancelling. The durable "sending" state must produce the same
    # corrective notice as a fully finalized match.
    fdb.cowork_bookings.docs = [_booking("u1", True)]
    assert await cn.notify_partner_cancel("u2", SLOT) == 1
    assert sends == [
        {"user_id": "u1", "tag": "cowork-partner-match"},
        {"user_id": "u1", "tag": "cowork-partner-cancel"},
    ]
    assert fdb.cowork_match_notified.docs == []


@pytest.mark.asyncio
async def test_cancel_resolution_rechecks_a_rebook_and_rematches(env, monkeypatch):
    """A rebook after cancellation is never sent a false cancellation notice."""
    fdb, sends = env
    fdb.users.docs = [_user("u1", "Alice", "a@x.com"), _user("u2", "Bob", "b@y.com")]
    fdb.cowork_bookings.docs = [_booking("u1", True)]
    fdb.cowork_match_notified.docs = [{
        "user_id": "u1",
        "slot_start": SLOT,
        "status": "sent",
        "partner_user_id": "u2",
        "partner_booking_token": "cancelled-booking",
    }]
    original_user_find_one = fdb.users.find_one

    async def rebook_after_stale_snapshot(query, projection=None):
        if query.get("user_id") == "u2":
            fdb.cowork_bookings.docs.append(
                {**_booking("u2", True), "booking_token": "rebooked-booking"}
            )
        return await original_user_find_one(query, projection)

    monkeypatch.setattr(fdb.users, "find_one", rebook_after_stale_snapshot)
    assert await cn.notify_partner_cancel("u2", SLOT) == 0
    assert not [s for s in sends if s["tag"] == "cowork-partner-cancel"]
    assert {s["user_id"] for s in sends if s["tag"] == "cowork-partner-match"} == {
        "u1", "u2"
    }
    assert any(
        row["user_id"] == "u1"
        and row["status"] == "sent"
        and row["partner_user_id"] == "u2"
        for row in fdb.cowork_match_notified.docs
    )


@pytest.mark.asyncio
async def test_consent_dnd_and_optout_respected(env):
    fdb, sends = env
    fdb.users.docs = [
        _user("u1", "Alice", "a@x.com", do_not_disturb=True),
        _user("u2", "Bob", "b@y.com", notifications={"partner_match_alerts": False}),
    ]
    fdb.cowork_bookings.docs = [_booking("u1", True), _booking("u2", True)]
    assert await cn.notify_partner_matches("u2", SLOT) == 0
    assert sends == []


@pytest.mark.asyncio
async def test_never_raises_on_db_failure(monkeypatch):
    class Boom:
        def __getattr__(self, _):
            raise RuntimeError("db down")

    monkeypatch.setattr(cn, "db", Boom())
    assert await cn.notify_partner_matches("u1", SLOT) == 0

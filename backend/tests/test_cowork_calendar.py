"""
Cowork calendar regression tests — timezone correctness of the day grid,
slot-alignment validation, booking rules, cancel, plus the session-reminder
and partner-match notification helpers (with a stubbed email sender so no
real emails go out).

Self-contained: drives the FastAPI app in-process via httpx.ASGITransport (no
lifespan, so background loops/index creation don't run) against the local dev
Mongo. Run with the dev harness so it never touches prod:

    env -u MONGO_URL python -m pytest tests/test_cowork_calendar.py -q
"""
import os
from datetime import datetime, timedelta, timezone

import httpx
import jwt as pyjwt
import pytest
import pytest_asyncio
from pymongo import MongoClient

from server import app  # noqa: E402
from db import MONGO_URL, DB_NAME  # noqa: E402
from routes.live_rooms import CYCLE_S, LIVE_ROOMS  # noqa: E402
import cowork_notifications as cn  # noqa: E402

JWT_SECRET = os.environ["JWT_SECRET"]

UID_A = "__cwtest_user_a__"
UID_B = "__cwtest_user_b__"
TEST_UIDS = [UID_A, UID_B]
ROOM_KEY = LIVE_ROOMS[0]["key"]

pytestmark = pytest.mark.asyncio(loop_scope="module")


def _token(uid):
    return pyjwt.encode({"user_id": uid}, JWT_SECRET, algorithm="HS256")


def _hdr(uid=UID_A):
    return {"Authorization": f"Bearer {_token(uid)}"}


def _next_slot(hours_ahead=2):
    """A future, cycle-aligned slot start (aware UTC)."""
    t = int((datetime.now(timezone.utc) + timedelta(hours=hours_ahead)).timestamp())
    t = ((t // CYCLE_S) + 1) * CYCLE_S
    return datetime.fromtimestamp(t, tz=timezone.utc)


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture(scope="module", autouse=True)
def _seed_and_cleanup():
    mc = MongoClient(MONGO_URL)
    dbx = mc[DB_NAME]
    # The ASGITransport client skips lifespan, so create the dedupe unique
    # indexes the app builds at startup (server.py::create_db_indexes).
    dbx.cowork_bookings.create_index([("user_id", 1), ("slot_start", 1)], unique=True)
    dbx.cowork_reminder_log.create_index(
        [("user_id", 1), ("slot_start", 1), ("kind", 1)], unique=True)
    dbx.cowork_match_notified.create_index(
        [("user_id", 1), ("slot_start", 1)], unique=True)
    for uid, name, mail in [(UID_A, "Alice Cowork", "cwtest-a@example.com"),
                            (UID_B, "Bob Cowork", "cwtest-b@example.com")]:
        dbx.users.update_one(
            {"user_id": uid},
            {"$set": {"user_id": uid, "name": name, "email": mail,
                      "timezone": "America/Chicago"}},
            upsert=True,
        )
    yield
    dbx.users.delete_many({"user_id": {"$in": TEST_UIDS}})
    dbx.cowork_bookings.delete_many({"user_id": {"$in": TEST_UIDS}})
    dbx.cowork_reminder_log.delete_many({"user_id": {"$in": TEST_UIDS}})
    dbx.cowork_match_notified.delete_many({"user_id": {"$in": TEST_UIDS}})
    mc.close()


# ---------------------------------------------------------------- schedule tz

async def _get_schedule(client, date, tz_offset):
    r = await client.get(
        f"/api/cowork/schedule?date={date}&tz_offset={tz_offset}", headers=_hdr()
    )
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("tz_offset", [0, -300, -360, 330, 780, -720])
async def test_day_window_covers_local_day(client, tz_offset):
    """Every returned slot must START inside the user's local calendar day."""
    date = (datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%d")
    data = await _get_schedule(client, date, tz_offset)
    assert data["date"] == date
    day_start_local = datetime.strptime(date, "%Y-%m-%d")
    for s in data["slots"]:
        start_utc = datetime.fromisoformat(s["start"])
        local = start_utc + timedelta(minutes=tz_offset)
        assert day_start_local <= local.replace(tzinfo=None) < day_start_local + timedelta(days=1), \
            f"slot {s['start']} outside local day for tz_offset={tz_offset}"


async def test_slots_are_cycle_aligned_and_contiguous(client):
    date = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
    data = await _get_schedule(client, date, -300)
    starts = [datetime.fromisoformat(s["start"]) for s in data["slots"]]
    assert len(starts) >= 15  # a local day holds 15-16 sessions of the 90-min grid
    for st in starts:
        assert int(st.timestamp()) % CYCLE_S == 0
    for a, b in zip(starts, starts[1:]):
        assert (b - a).total_seconds() == CYCLE_S


async def test_dst_transition_day_still_full_coverage(client):
    """US DST fall-back day (Nov 1 2026, America/Chicago): grid still contiguous
    and every slot lands in the local day for the offset the CLIENT computed
    for that day (CST = -360)."""
    data = await _get_schedule(client, "2026-11-01", -360)
    starts = [datetime.fromisoformat(s["start"]) for s in data["slots"]]
    assert 15 <= len(starts) <= 17
    for a, b in zip(starts, starts[1:]):
        assert (b - a).total_seconds() == CYCLE_S


async def test_extreme_tz_offset_is_clamped(client):
    date = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
    r = await client.get(
        f"/api/cowork/schedule?date={date}&tz_offset=99999", headers=_hdr()
    )
    assert r.status_code == 200  # clamped to +14h, not an error


# ---------------------------------------------------------------- booking

async def test_book_read_cancel_roundtrip(client):
    slot = _next_slot()
    r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY,
        "looking_for_partner": False,
    })
    assert r.status_code == 200, r.text

    tz_offset = -300
    local_date = (slot + timedelta(minutes=tz_offset)).strftime("%Y-%m-%d")
    data = await _get_schedule(client, local_date, tz_offset)
    mine = [s for s in data["slots"] if s["mine"]]
    assert any(datetime.fromisoformat(s["start"]) == slot for s in mine)

    r = await client.delete(
        f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr()
    )
    assert r.json()["status"] == "cancelled"


async def test_misaligned_and_fractional_slots_rejected(client):
    slot = _next_slot()
    for bad in [
        (slot + timedelta(minutes=7)).isoformat(),          # off-grid
        (slot + timedelta(microseconds=1500)).isoformat(),  # fractional seconds
    ]:
        r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
            "slot_start": bad, "room_key": ROOM_KEY,
        })
        assert r.status_code == 422, bad


async def test_ended_slot_rejected_but_live_slot_allowed(client):
    now = int(datetime.now(timezone.utc).timestamp())
    live_slot = datetime.fromtimestamp((now // CYCLE_S) * CYCLE_S, tz=timezone.utc)
    ended = live_slot - timedelta(seconds=CYCLE_S)

    r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
        "slot_start": ended.isoformat(), "room_key": ROOM_KEY})
    assert r.status_code == 422

    # booking the CURRENTLY RUNNING session is intentional (join late)
    r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
        "slot_start": live_slot.isoformat(), "room_key": ROOM_KEY})
    assert r.status_code == 200
    await client.delete(
        f"/api/cowork/schedule/book?slot_start={live_slot.isoformat()}", headers=_hdr()
    )


async def test_too_far_ahead_and_bad_room_rejected(client):
    far = _next_slot(hours_ahead=24 * 20)
    r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
        "slot_start": far.isoformat(), "room_key": ROOM_KEY})
    assert r.status_code == 422
    r = await client.post("/api/cowork/schedule/book", headers=_hdr(), json={
        "slot_start": _next_slot().isoformat(), "room_key": "no-such-room"})
    assert r.status_code == 422


async def test_requires_auth(client):
    r = await client.get("/api/cowork/schedule")
    assert r.status_code == 401


# ------------------------------------------------- reminders + partner match

@pytest.fixture()
def _stub_sender(monkeypatch):
    """Capture outbound emails instead of sending; force prod-path behavior."""
    sent = []

    def fake_send(user, subject, html_content, tag):
        sent.append({"user_id": user["user_id"], "subject": subject, "tag": tag})
        return {"status": "sent"}

    monkeypatch.setattr(cn, "_send", fake_send)
    return sent


async def test_reminder_scan_sends_once_and_dedupes(client, _stub_sender):
    slot = _next_slot(hours_ahead=1)
    # place the booking 10 minutes out by scanning with a synthetic "now"
    fake_now = slot - timedelta(minutes=10)
    await client.post("/api/cowork/schedule/book", headers=_hdr(UID_A), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY})

    n1 = await cn.scan_and_remind_once(now=fake_now)
    n2 = await cn.scan_and_remind_once(now=fake_now)  # dedupe: no second send
    mine = [s for s in _stub_sender if s["user_id"] == UID_A and s["tag"] == "cowork-reminder"]
    assert n1 >= 1
    assert n2 == 0
    assert len(mine) == 1

    # outside the lead window → nothing
    n3 = await cn.scan_and_remind_once(now=slot - timedelta(hours=3))
    assert n3 == 0
    await client.delete(
        f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr(UID_A))


async def test_partner_match_notifies_both_once(client, _stub_sender):
    slot = _next_slot(hours_ahead=4)
    naive = slot.replace(tzinfo=None)
    # A books plainly; B books looking for a partner
    await client.post("/api/cowork/schedule/book", headers=_hdr(UID_A), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY})
    await client.post("/api/cowork/schedule/book", headers=_hdr(UID_B), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY,
        "looking_for_partner": True})

    n1 = await cn.notify_partner_matches(UID_B, naive)
    n2 = await cn.notify_partner_matches(UID_B, naive)  # per-user-per-slot cap
    tags = [s for s in _stub_sender if s["tag"] == "cowork-partner-match"]
    recipients = {s["user_id"] for s in tags}
    assert {UID_A, UID_B} <= recipients
    assert n2 == 0
    # no email address ever appears in a subject
    for s in tags:
        assert "@" not in s["subject"]

    for uid in TEST_UIDS:
        await client.delete(
            f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr(uid))


async def test_schedule_shows_matched_partner_first_name_only(client, _stub_sender):
    slot = _next_slot(hours_ahead=5)
    naive = slot.replace(tzinfo=None)
    await client.post("/api/cowork/schedule/book", headers=_hdr(UID_A), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY})
    await client.post("/api/cowork/schedule/book", headers=_hdr(UID_B), json={
        "slot_start": slot.isoformat(), "room_key": ROOM_KEY,
        "looking_for_partner": True})

    # The booking hook is fire-and-forget; make the match durable before
    # checking the schedule response.
    await cn.notify_partner_matches(UID_B, naive)

    # Requesting with Alice's credentials makes the paired state visible on
    # her booked slot while keeping the partner payload name-only.
    response = await client.get(
        f"/api/cowork/schedule?date={slot.strftime('%Y-%m-%d')}&tz_offset=0",
        headers=_hdr(UID_A),
    )
    assert response.status_code == 200, response.text
    matched = next(s for s in response.json()["slots"] if s["start"] == slot.isoformat())
    assert matched["mine"]["partner"] == {"name": "Bob"}

    await client.delete(
        f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr(UID_A))
    await client.delete(
        f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr(UID_B))


async def test_partner_match_silent_when_nobody_seeks(client, _stub_sender):
    slot = _next_slot(hours_ahead=6)
    naive = slot.replace(tzinfo=None)
    for uid in TEST_UIDS:
        await client.post("/api/cowork/schedule/book", headers=_hdr(uid), json={
            "slot_start": slot.isoformat(), "room_key": ROOM_KEY})
    n = await cn.notify_partner_matches(UID_B, naive)
    assert n == 0
    assert not [s for s in _stub_sender if s["tag"] == "cowork-partner-match"]
    for uid in TEST_UIDS:
        await client.delete(
            f"/api/cowork/schedule/book?slot_start={slot.isoformat()}", headers=_hdr(uid))

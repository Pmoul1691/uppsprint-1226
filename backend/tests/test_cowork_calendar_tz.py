"""
Cowork calendar timezone / booking correctness tests (Task: booking + schedule
display stay correct across timezones).

Drives the FastAPI app in-process via httpx.ASGITransport (no lifespan) against
the local dev Mongo. Run with the dev harness so it never touches prod:

    cd backend && env -u MONGO_URL python -m pytest tests/test_cowork_calendar_tz.py -q

Covers:
  - /api/cowork/schedule day windows for positive & negative tz_offset
    (every slot falls inside the requested LOCAL day, echoed date matches)
  - DST-transition dates (US Eastern, Europe/Berlin, and Australia/Lord_Howe:
    the two offsets a client sends on either side yield complete grids)
  - tz_offset clamping and garbage tz_offset handling
  - slot alignment rejection (misaligned + fractional-second timestamps)
  - booking a live slot (started but not ended) vs an ended slot
  - booking too far ahead / unknown room
  - cancel (idempotent not_found on second delete)
  - a booking shows up as "mine" on the correct local day and only there

Cleanup: the seeded test user + its bookings are removed in module teardown.
"""
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx
import jwt as pyjwt
import pytest
import pytest_asyncio
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()

from server import app  # noqa: E402
from db import MONGO_URL, DB_NAME  # noqa: E402
from routes.live_rooms import CYCLE_S, LIVE_ROOMS  # noqa: E402

JWT_SECRET = os.environ["JWT_SECRET"]
USER_ID = "TEST_coworktz_user"
EMAIL = "test-coworktz@example.com"
ROOM_KEY = LIVE_ROOMS[0]["key"]

pytestmark = pytest.mark.asyncio(loop_scope="module")


def _headers():
    token = pyjwt.encode(
        {"user_id": USER_ID, "email": EMAIL,
         "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        JWT_SECRET, algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module", autouse=True)
def _seed_user():
    mc = MongoClient(MONGO_URL)
    dbx = mc[DB_NAME]
    dbx.users.update_one(
        {"user_id": USER_ID},
        {"$set": {"user_id": USER_ID, "email": EMAIL, "name": "TZ Tester"}},
        upsert=True,
    )
    yield
    dbx.cowork_bookings.delete_many({"user_id": USER_ID})
    dbx.users.delete_many({"user_id": USER_ID})
    mc.close()


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


def _aligned(dt: datetime) -> datetime:
    """Floor a UTC datetime to the global 90-min cycle boundary."""
    return datetime.fromtimestamp(
        (int(dt.timestamp()) // CYCLE_S) * CYCLE_S, tz=timezone.utc
    )


async def _schedule(client, date: str, tz_offset: int, tz_offset_end: int | None = None):
    params: dict = {"date": date, "tz_offset": tz_offset}
    if tz_offset_end is not None:
        params["tz_offset_end"] = tz_offset_end
    r = await client.get(
        "/api/cowork/schedule",
        params=params,
        headers=_headers(),
    )
    assert r.status_code == 200, r.text
    return r.json()


def _window(date: str, tz_offset: int):
    local_day = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    start = local_day - timedelta(minutes=tz_offset)
    return start, start + timedelta(days=1)


def _civil_day_offsets(zone: str, date: str) -> tuple[int, int]:
    """Return the real client offsets at 00:01 on this and the next day."""
    tz = ZoneInfo(zone)
    local_day = datetime.strptime(date, "%Y-%m-%d")
    start = local_day.replace(tzinfo=tz) + timedelta(minutes=1)
    end = (local_day + timedelta(days=1)).replace(tzinfo=tz) + timedelta(minutes=1)
    return (
        int(start.utcoffset().total_seconds() // 60),
        int(end.utcoffset().total_seconds() // 60),
    )


def _assert_slots_cover_local_day(
    body,
    date: str,
    tz_offset: int,
    expected_slots: int = 16,
    tz_offset_end: int | None = None,
):
    """Assert the response contains exactly every global boundary in the day.

    expected_slots is normally 16 (24 h), 17 on a 60-minute fall-back, and
    can remain 16 on a 30-minute fall-back when the global 90-minute clock
    phase does not add another boundary.
    """
    start, end = _window(date, tz_offset)
    tz_offset_end = tz_offset if tz_offset_end is None else tz_offset_end
    if tz_offset_end < tz_offset:
        end += timedelta(minutes=tz_offset - tz_offset_end)

    slots = body["slots"]
    assert len(slots) == expected_slots, (
        f"expected {expected_slots} 90-min sessions in a day, got {len(slots)}"
    )

    # Compare against the complete expected sequence, rather than checking
    # only its length and spacing. This catches a missing boundary hidden by a
    # duplicate, including the shadow-hour slot on fallback days.
    first = ((int(start.timestamp()) + CYCLE_S - 1) // CYCLE_S) * CYCLE_S
    expected_starts = list(range(first, int(end.timestamp()), CYCLE_S))
    actual_starts = [int(datetime.fromisoformat(s["start"]).timestamp()) for s in slots]
    assert actual_starts == expected_starts, (
        f"unexpected slot boundaries: expected {expected_starts}, got {actual_starts}"
    )
    assert len(actual_starts) == len(set(actual_starts)), "duplicate slot boundary"
    for s in slots:
        ss = datetime.fromisoformat(s["start"])
        assert start <= ss < end, f"slot {s['start']} outside local-day window"
        se = datetime.fromisoformat(s["end"])
        assert (se - ss) == timedelta(seconds=CYCLE_S)
    assert body["date"] == date


# ---------------------------------------------------------------- day windows

async def test_schedule_requires_auth(client):
    r = await client.get("/api/cowork/schedule")
    assert r.status_code == 401


async def test_positive_tz_offset_day_window(client):
    # UTC+2 (e.g. Berlin summer): local day starts 2h BEFORE the UTC date line
    body = await _schedule(client, "2026-08-01", 120)
    _assert_slots_cover_local_day(body, "2026-08-01", 120)


async def test_negative_tz_offset_day_window(client):
    # UTC-5 (e.g. US Eastern winter / Central summer)
    body = await _schedule(client, "2026-08-01", -300)
    _assert_slots_cover_local_day(body, "2026-08-01", -300)


async def test_extreme_offsets_clamped_not_erroring(client):
    # +14:00 (Kiritimati) is valid; anything beyond is clamped, never a 500
    body = await _schedule(client, "2026-08-01", 840)
    _assert_slots_cover_local_day(body, "2026-08-01", 840)
    body2 = await _schedule(client, "2026-08-01", 100000)  # clamped to +840
    assert body2["slots"] == body["slots"]
    body3 = await _schedule(client, "2026-08-01", -100000)  # clamped to -840
    _assert_slots_cover_local_day(body3, "2026-08-01", -840)


async def test_garbage_tz_offset_falls_back_to_utc(client):
    r = await client.get(
        "/api/cowork/schedule",
        params={"date": "2026-08-01", "tz_offset": "not-a-number"},
        headers=_headers(),
    )
    assert r.status_code == 200
    _assert_slots_cover_local_day(r.json(), "2026-08-01", 0)


async def test_invalid_date_rejected(client):
    r = await client.get(
        "/api/cowork/schedule",
        params={"date": "08/01/2026", "tz_offset": 0},
        headers=_headers(),
    )
    assert r.status_code == 422
    r2 = await client.get(
        "/api/cowork/schedule",
        params={"date": (datetime.now(timezone.utc) + timedelta(days=400)).strftime("%Y-%m-%d"),
                "tz_offset": 0},
        headers=_headers(),
    )
    assert r2.status_code == 422  # beyond 366-day viewing horizon


# ------------------------------------------------------------ DST transitions

async def test_dst_spring_forward_us_eastern(client):
    """US Eastern 2026 spring-forward is Sun Mar 8.

    The corrected frontend now samples the offset at 00:01 AM of the selected
    day.  On the spring-forward day that is still EST (-300, pre-transition),
    and tz_offset_end (00:01 AM of Mar 9) is EDT (-240).  Since
    tz_offset_end > tz_offset the backend does NOT extend the window — the
    spring-forward day is a 23-hour civil day so no extension is desired.

    The pre-transition grid (tz_offset=-300) is the real-client path.
    The post-transition grid (tz_offset=-240) is tested separately to confirm
    both offsets produce valid 16-slot grids and their windows differ by 1 h.
    """
    # Real-client request: 00:01 AM is pre-transition EST, tz_offset_end is EDT.
    # tz_offset_end > tz_offset → no extension → same 16-slot grid as -300 alone.
    real_client = await _schedule(client, "2026-03-08", -300, tz_offset_end=-240)
    _assert_slots_cover_local_day(real_client, "2026-03-08", -300)
    assert len(real_client["slots"]) == 16, "spring-forward must NOT extend (23-h day)"

    # Independent single-offset checks (backend regression).
    before = await _schedule(client, "2026-03-08", -300)  # EST anchor
    after  = await _schedule(client, "2026-03-08", -240)  # EDT anchor
    _assert_slots_cover_local_day(before, "2026-03-08", -300)
    _assert_slots_cover_local_day(after,  "2026-03-08", -240)
    b0 = datetime.fromisoformat(before["slots"][0]["start"])
    a0 = datetime.fromisoformat(after["slots"][0]["start"])
    # EDT window starts 1h earlier in UTC; slot grid is global, so the first
    # slot shifts back by 0 or 1 cycle — the WINDOWS differ by exactly 1h.
    assert _window("2026-03-08", -240)[0] - _window("2026-03-08", -300)[0] == timedelta(hours=-1)
    assert b0 >= a0  # earlier window ⇒ first slot no later


async def test_dst_fall_back_us_eastern(client):
    """Fall-back Sun Nov 2 2025 (past dates avoid the 14-day horizon): a
    25-hour civil day.

    The transition day is queried with both offsets (EDT at start / EST at end)
    so the backend extends the window by 1 h and returns 17 slots covering the
    full civil day including the shadow hour.  Across the three-day seam there
    should be NO gaps — every 90-min boundary appears in exactly one day's grid.

    A booking placed in the shadow slot (04:30 UTC = 00:30 AM EDT = just before
    the fall-back) must appear as "mine" on the transition day's grid.
    """
    # ---- shadow-slot booking ------------------------------------------------
    SHADOW_SLOT_TS = 1762057800  # 2025-11-02T04:30:00Z — the only 90-min
    # boundary in the EDT→EST shadow hour (04:00–05:00 UTC Nov 2 2025)
    shadow_slot_iso = datetime.fromtimestamp(SHADOW_SLOT_TS, tz=timezone.utc).isoformat()
    shadow_slot_dt = datetime.fromtimestamp(SHADOW_SLOT_TS)  # naive UTC for Mongo

    # The shadow slot is in the past, so the booking endpoint rightly rejects
    # it with "already ended". Seed it directly into MongoDB to simulate a
    # booking that was made while the slot was still in the future.
    mc = MongoClient(MONGO_URL)
    try:
        mc[DB_NAME].cowork_bookings.update_one(
            {"user_id": USER_ID, "slot_start": shadow_slot_dt},
            {"$set": {
                "room_key": ROOM_KEY,
                "looking_for_partner": False,
                "updated_at": datetime.utcnow(),
            }, "$setOnInsert": {
                "user_id": USER_ID,
                "slot_start": shadow_slot_dt,
                "created_at": datetime.utcnow(),
            }},
            upsert=True,
        )
    finally:
        mc.close()

    # ---- three-day grid -----------------------------------------------------
    d1 = await _schedule(client, "2025-11-01", -240)              # EDT, 16 slots
    # Transition day: send tz_offset_end=-300 so the backend extends to 17 slots.
    d2 = await _schedule(client, "2025-11-02", -240, tz_offset_end=-300)
    d3 = await _schedule(client, "2025-11-03", -300)              # EST, 16 slots

    _assert_slots_cover_local_day(d1, "2025-11-01", -240)                        # 16
    _assert_slots_cover_local_day(
        d2, "2025-11-02", -240, expected_slots=17, tz_offset_end=-300
    )  # 17
    _assert_slots_cover_local_day(d3, "2025-11-03", -300)                        # 16

    # Shadow slot must be visible as "mine" on the transition day's grid.
    shadow_in_grid = [
        s for s in d2["slots"]
        if int(datetime.fromisoformat(s["start"]).timestamp()) == SHADOW_SLOT_TS
    ]
    assert len(shadow_in_grid) == 1, "shadow-hour slot missing from transition day grid"
    assert shadow_in_grid[0]["mine"] is not None, "shadow-slot booking not marked as mine"
    assert shadow_in_grid[0]["mine"]["room_key"] == ROOM_KEY

    # No gaps across the three-day seam.
    all_starts = sorted({s["start"] for b in (d1, d2, d3) for s in b["slots"]})
    times = [datetime.fromisoformat(s) for s in all_starts]
    gaps = [(b - a) for a, b in zip(times, times[1:])]
    seam_gaps = [g for g in gaps if g != timedelta(seconds=CYCLE_S)]
    assert len(seam_gaps) == 0, f"unexpected gap in slot coverage: {seam_gaps}"

    # ---- cancel the shadow booking ------------------------------------------
    r_cancel = await client.delete(
        "/api/cowork/schedule/book",
        params={"slot_start": shadow_slot_iso},
        headers=_headers(),
    )
    assert r_cancel.status_code == 200
    assert r_cancel.json()["status"] == "cancelled"

    # Confirm it is gone from the grid after cancellation.
    d2_after = await _schedule(client, "2025-11-02", -240, tz_offset_end=-300)
    gone = [
        s for s in d2_after["slots"]
        if int(datetime.fromisoformat(s["start"]).timestamp()) == SHADOW_SLOT_TS
           and s["mine"] is not None
    ]
    assert len(gone) == 0, "cancelled shadow-slot booking still visible as mine"


async def test_dst_fall_back_europe_berlin_has_complete_three_day_grid(client):
    """Berlin's last Sunday in October has a 25-hour local civil day."""
    before_offset, after_offset = _civil_day_offsets("Europe/Berlin", "2025-10-26")
    assert (before_offset, after_offset) == (120, 60)

    before = await _schedule(client, "2025-10-25", before_offset)
    transition = await _schedule(
        client, "2025-10-26", before_offset, tz_offset_end=after_offset
    )
    after = await _schedule(client, "2025-10-27", after_offset)

    _assert_slots_cover_local_day(before, "2025-10-25", before_offset)
    _assert_slots_cover_local_day(
        transition, "2025-10-26", before_offset, expected_slots=17,
        tz_offset_end=after_offset,
    )
    _assert_slots_cover_local_day(after, "2025-10-27", after_offset)

    # The three windows meet at civil-day boundaries. No start may be emitted
    # twice or omitted when the UTC offset changes at the weekend transition.
    starts = [
        int(datetime.fromisoformat(slot["start"]).timestamp())
        for body in (before, transition, after)
        for slot in body["slots"]
    ]
    assert len(starts) == len(set(starts)), "duplicate Berlin slot across day grids"
    assert all(
        later - earlier == CYCLE_S
        for earlier, later in zip(sorted(starts), sorted(starts)[1:])
    ), "missing Berlin slot across day grids"


async def test_dst_fall_back_lord_howe_preserves_half_hour_transition(client):
    """Lord Howe's 30-minute fallback must not be treated as a 60-minute one."""
    before_offset, after_offset = _civil_day_offsets(
        "Australia/Lord_Howe", "2025-04-06"
    )
    assert (before_offset, after_offset) == (660, 630)

    before = await _schedule(client, "2025-04-05", before_offset)
    transition = await _schedule(
        client, "2025-04-06", before_offset, tz_offset_end=after_offset
    )
    after = await _schedule(client, "2025-04-07", after_offset)

    _assert_slots_cover_local_day(before, "2025-04-05", before_offset)
    # The civil day is 24.5 hours, but the shared clock is 90 minutes, so the
    # exact boundary sequence still contains 16 sessions (not a fabricated
    # 17th session and not a hidden/duplicated boundary).
    _assert_slots_cover_local_day(
        transition, "2025-04-06", before_offset, expected_slots=16,
        tz_offset_end=after_offset,
    )
    _assert_slots_cover_local_day(after, "2025-04-07", after_offset)

    starts = [
        int(datetime.fromisoformat(slot["start"]).timestamp())
        for body in (before, transition, after)
        for slot in body["slots"]
    ]
    assert len(starts) == len(set(starts)), "duplicate Lord Howe slot across day grids"
    assert all(
        later - earlier == CYCLE_S
        for earlier, later in zip(sorted(starts), sorted(starts)[1:])
    ), "missing Lord Howe slot across day grids"


# ------------------------------------------------------- booking + alignment

async def test_book_rejects_misaligned_and_fractional_slots(client):
    live = _aligned(datetime.now(timezone.utc))
    misaligned = live + timedelta(minutes=7)
    fractional = (live + timedelta(seconds=CYCLE_S)).replace(microsecond=123456)
    for bad in (misaligned.isoformat(), fractional.isoformat()):
        r = await client.post(
            "/api/cowork/schedule/book",
            json={"slot_start": bad, "room_key": ROOM_KEY},
            headers=_headers(),
        )
        assert r.status_code == 422, f"{bad}: {r.text}"
        assert "Sprint start time" in r.json()["detail"]
    r2 = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": "not-a-timestamp", "room_key": ROOM_KEY},
        headers=_headers(),
    )
    assert r2.status_code == 422


async def test_book_live_slot_ok_but_ended_slot_rejected(client):
    now = datetime.now(timezone.utc)
    live = _aligned(now)  # in progress: started, not yet ended
    r = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": live.isoformat(), "room_key": ROOM_KEY,
              "looking_for_partner": False},
        headers=_headers(),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "booked"

    ended = live - timedelta(seconds=2 * CYCLE_S)
    r2 = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": ended.isoformat(), "room_key": ROOM_KEY},
        headers=_headers(),
    )
    assert r2.status_code == 422
    assert "ended" in r2.json()["detail"]


async def test_book_too_far_ahead_and_unknown_room(client):
    far = _aligned(datetime.now(timezone.utc) + timedelta(days=15))
    r = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": far.isoformat(), "room_key": ROOM_KEY},
        headers=_headers(),
    )
    assert r.status_code == 422
    ok_slot = _aligned(datetime.now(timezone.utc) + timedelta(days=1))
    r2 = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": ok_slot.isoformat(), "room_key": "no_such_room"},
        headers=_headers(),
    )
    assert r2.status_code == 422
    assert "room" in r2.json()["detail"].lower()


async def test_booking_appears_on_correct_local_day_only_then_cancel(client):
    """Book tomorrow's 18:00 UTC-aligned slot; a UTC+2 user sees it on their
    local date, and it does NOT appear on the adjacent local day."""
    tz_offset = 120  # UTC+2
    target = _aligned(
        datetime.now(timezone.utc).replace(hour=18, minute=0, second=0, microsecond=0)
        + timedelta(days=1)
    )
    r = await client.post(
        "/api/cowork/schedule/book",
        json={"slot_start": target.isoformat(), "room_key": ROOM_KEY,
              "looking_for_partner": True},
        headers=_headers(),
    )
    assert r.status_code == 200, r.text

    local_date = (target + timedelta(minutes=tz_offset)).strftime("%Y-%m-%d")
    body = await _schedule(client, local_date, tz_offset)
    mine = [s for s in body["slots"]
            if s["mine"] and datetime.fromisoformat(s["start"]) == target]
    assert len(mine) == 1, "booking missing from its local day grid"
    assert mine[0]["mine"]["room_key"] == ROOM_KEY
    assert mine[0]["mine"]["looking_for_partner"] is True
    assert mine[0]["attendee_count"] >= 1
    # my own card is not duplicated in the public attendees list
    assert all(a["user_id"] != USER_ID for a in mine[0]["attendees"])

    prev_date = (datetime.strptime(local_date, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
    prev = await _schedule(client, prev_date, tz_offset)
    assert not any(
        s["mine"] and datetime.fromisoformat(s["start"]) == target
        for s in prev["slots"]
    ), "booking leaked onto the wrong local day"

    # cancel: first delete removes it, second is an honest not_found
    r2 = await client.delete(
        "/api/cowork/schedule/book",
        params={"slot_start": target.isoformat()},
        headers=_headers(),
    )
    assert r2.status_code == 200 and r2.json()["status"] == "cancelled"
    r3 = await client.delete(
        "/api/cowork/schedule/book",
        params={"slot_start": target.isoformat()},
        headers=_headers(),
    )
    assert r3.json()["status"] == "not_found"
    after = await _schedule(client, local_date, tz_offset)
    assert not any(
        s["mine"] and datetime.fromisoformat(s["start"]) == target
        for s in after["slots"]
    )


async def test_cancel_rejects_misaligned_slot(client):
    bad = (_aligned(datetime.now(timezone.utc)) + timedelta(minutes=3)).isoformat()
    r = await client.delete(
        "/api/cowork/schedule/book",
        params={"slot_start": bad},
        headers=_headers(),
    )
    assert r.status_code == 422

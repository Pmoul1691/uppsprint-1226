"""Compatibility-only cap arithmetic and guarded-writer regressions.

Direct service tests retain the dormant Free-cap contract for legacy callers.
They do not describe current member access: HTTP journeys use a seven-day
trial, then require a subscription. See test_freemium_routes.py.

Run with ``env -u MONGO_URL python -m pytest tests/test_commitment_allowance.py -q``.
The shared test harness pins Mongo to local ``DEV_MONGO_URL``.
"""
from __future__ import annotations

import asyncio
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import requests
from fastapi import HTTPException
from pymongo import MongoClient

from db import DB_NAME, MONGO_URL, db
from models.schemas import Commitment, CommitmentCreate
from services.commitment_allowance import (
    LEDGER_COLLECTION,
    create_commitment,
    get_commitment_allowance,
)

pytestmark = pytest.mark.asyncio(loop_scope="module")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


def _uid() -> str:
    return f"allowance-test-{uuid.uuid4().hex}"


def _user(user_id: str, **values) -> dict:
    return {"user_id": user_id, "subscription_tier": "free", "timezone": "UTC", **values}


def _doc(user_id: str, commitment_id: str) -> dict:
    return {
        "id": commitment_id,
        "user_id": user_id,
        "title": commitment_id,
        "completed": False,
        "created_at": "client-controlled",
        "updated_at": "client-controlled",
    }


@pytest.fixture
def clean_member():
    user_id = _uid()
    client = MongoClient(MONGO_URL)
    target = client[DB_NAME]
    yield user_id, target
    target.commitments.delete_many({"user_id": user_id})
    target[LEDGER_COLLECTION].delete_many({"user_id": user_id})
    target.teams.delete_many({"owner_user_id": user_id})
    target.partner_memberships.delete_many({"user_id": user_id})
    target.partner_organizations.delete_many({"organization_id": f"org-{user_id}"})
    client.close()


async def test_three_creation_limit_retry_and_server_owned_timestamps(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    for index in range(3):
        assert await create_commitment(user, _doc(user_id, f"c{index}"), db)

    # Retrying an already-created ID is idempotent, even after the allowance is full.
    assert not await create_commitment(user, _doc(user_id, "c0"), db)
    with pytest.raises(HTTPException) as caught:
        await create_commitment(user, _doc(user_id, "c3"), db)
    assert caught.value.status_code == 402
    assert caught.value.detail["code"] == "commitment_daily_limit"
    assert caught.value.detail["limit"] == 3
    assert caught.value.detail["remaining"] == 0
    assert caught.value.detail["resets_at"].endswith("+00:00")

    row = await db.commitments.find_one({"user_id": user_id, "id": "c0"})
    assert row["created_at"] != "client-controlled"
    assert row["updated_at"] == row["created_at"]
    allowance = await get_commitment_allowance(user, db)
    assert allowance == {
        "is_pro": False,
        "limit": 3,
        "used": 3,
        "remaining": 0,
        "timezone": "UTC",
        "resets_at": allowance["resets_at"],
    }


async def test_deleting_a_creation_does_not_refund_its_slot(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    for index in range(3):
        await create_commitment(user, _doc(user_id, f"del{index}"), db)
    await db.commitments.delete_one({"user_id": user_id, "id": "del0"})
    with pytest.raises(HTTPException) as caught:
        await create_commitment(user, _doc(user_id, "after-delete"), db)
    assert caught.value.status_code == 402


async def test_rollout_baseline_counts_existing_same_day_creations(clean_member):
    user_id, _ = clean_member
    now = datetime.now(timezone.utc)
    await db.commitments.insert_many([
        {
            "id": f"legacy{index}",
            "user_id": user_id,
            "created_at": (now - timedelta(minutes=index)).isoformat(),
        }
        for index in range(3)
    ])
    allowance = await get_commitment_allowance(_user(user_id), db, now=now)
    assert allowance["used"] == 3
    assert allowance["remaining"] == 0
    with pytest.raises(HTTPException) as caught:
        await create_commitment(_user(user_id), _doc(user_id, "rollout-fourth"), db)
    assert caught.value.status_code == 402


async def test_concurrent_fourth_creation_is_rejected_atomically(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    results = await asyncio.gather(
        *(
            create_commitment(user, _doc(user_id, f"parallel{index}"), db)
            for index in range(8)
        ),
        return_exceptions=True,
    )
    assert sum(result is True for result in results) == 3
    rejected = [result for result in results if isinstance(result, HTTPException)]
    assert len(rejected) == 5
    assert all(result.status_code == 402 for result in rejected)
    assert await db.commitments.count_documents({"user_id": user_id}) == 3


async def test_same_id_parallel_retries_consume_one_slot(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    results = await asyncio.gather(
        *(create_commitment(user, _doc(user_id, "same-id"), db) for _ in range(5)),
        return_exceptions=True,
    )
    assert sum(result is True for result in results) == 1
    assert not any(isinstance(result, Exception) for result in results)
    assert await db.commitments.count_documents({"user_id": user_id}) == 1
    allowance = await get_commitment_allowance(user, db)
    assert allowance["used"] == 1


async def test_same_id_failed_owner_cannot_release_a_waiters_reservation(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    first_insert_entered = asyncio.Event()
    fail_first_insert = asyncio.Event()
    second_insert_entered = asyncio.Event()
    finish_second_insert = asyncio.Event()

    class InterleavedCollection:
        def __init__(self, collection):
            self.collection = collection
            self.shared_calls = 0

        def __getattr__(self, name):
            return getattr(self.collection, name)

        async def insert_one(self, document):
            if document.get("id") == "shared-owner":
                self.shared_calls += 1
                if self.shared_calls == 1:
                    first_insert_entered.set()
                    await fail_first_insert.wait()
                    raise RuntimeError("first owner's insert failed")
                if self.shared_calls == 2:
                    second_insert_entered.set()
                    await finish_second_insert.wait()
            return await self.collection.insert_one(document)

    class InterleavedDatabase:
        def __init__(self, database):
            self.database = database
            self.commitments = InterleavedCollection(database.commitments)

        def __getattr__(self, name):
            return getattr(self.database, name)

        def __getitem__(self, name):
            return self.commitments if name == "commitments" else self.database[name]

    controlled_db = InterleavedDatabase(db)
    first = asyncio.create_task(
        create_commitment(user, _doc(user_id, "shared-owner"), controlled_db)
    )
    await first_insert_entered.wait()
    retry = asyncio.create_task(
        create_commitment(user, _doc(user_id, "shared-owner"), controlled_db)
    )
    await asyncio.sleep(0.05)
    # The retry waits on the first owner. It cannot enter a second insert or
    # share a reservation that the first owner could later remove.
    assert not second_insert_entered.is_set()

    assert await create_commitment(
        user, _doc(user_id, "other-owner-1"), controlled_db
    )
    assert await create_commitment(
        user, _doc(user_id, "other-owner-2"), controlled_db
    )
    with pytest.raises(HTTPException) as fourth:
        await create_commitment(
            user, _doc(user_id, "blocked-fourth"), controlled_db
        )
    assert fourth.value.status_code == 402

    fail_first_insert.set()
    first_result = await asyncio.gather(first, return_exceptions=True)
    assert isinstance(first_result[0], RuntimeError)
    await asyncio.wait_for(second_insert_entered.wait(), timeout=2)
    assert (await get_commitment_allowance(user, db))["used"] == 3
    with pytest.raises(HTTPException) as late_fourth:
        await create_commitment(
            user, _doc(user_id, "late-fourth"), controlled_db
        )
    assert late_fourth.value.status_code == 402
    finish_second_insert.set()
    assert await retry
    assert await db.commitments.count_documents({"user_id": user_id}) == 3
    assert (await get_commitment_allowance(user, db))["used"] == 3


async def test_manual_idempotency_key_generates_one_stable_commitment_id(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    payload = CommitmentCreate(
        title="Retry-safe manual commitment",
        idempotency_key="manual-submit-123",
    ).model_dump()
    first = Commitment(user_id=user_id, **payload)
    retry = Commitment(user_id=user_id, **payload)
    assert first.id == retry.id
    assert "idempotency_key" not in first.model_dump()
    assert await create_commitment(user, first.model_dump(), db)
    assert not await create_commitment(user, retry.model_dump(), db)
    assert await db.commitments.count_documents({"user_id": user_id}) == 1
    assert (await get_commitment_allowance(user, db))["used"] == 1


async def test_bulk_import_requires_pro_without_writing_commitments(clean_member):
    user_id, _ = clean_member
    with pytest.raises(HTTPException) as caught:
        await create_commitment(
            _user(user_id),
            {**_doc(user_id, "bulk-free"), "imported_from_bulk": True},
            db,
        )
    assert caught.value.status_code == 402
    assert caught.value.detail["code"] == "pro_required"
    assert await db.commitments.count_documents({"user_id": user_id}) == 0


async def test_manual_api_trial_allows_concurrent_creations_and_idempotent_retry(
    local_test_server, local_member_factory,
):
    member = local_member_factory(
        subscription_status="trialing",
        trial_expires_at=(datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
    )
    user_id = member["user_id"]
    headers = member["headers"]
    payloads = [
        {
            "title": f"Concurrent manual {index}",
            "idempotency_key": f"manual-{user_id}-{index}",
        }
        for index in range(5)
    ]
    try:
        with ThreadPoolExecutor(max_workers=5) as pool:
            responses = list(pool.map(
                lambda payload: requests.post(
                    f"{BASE_URL}/api/commitments",
                    headers=headers,
                    json=payload,
                ),
                payloads,
            ))

        successful = [response for response in responses if response.status_code == 200]
        assert len(successful) == 5, [response.text for response in responses]
        replay_payload, first_response = next(
            (payload, response)
            for payload, response in zip(payloads, responses)
            if response.status_code == 200
        )
        replay = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=headers,
            json=replay_payload,
        )
        assert replay.status_code == 200, replay.text
        assert replay.json()["id"] == first_response.json()["id"]
        assert await db.commitments.count_documents({"user_id": user_id}) == 5
        allowance = await get_commitment_allowance(member, db)
        assert allowance["is_pro"] is True
        assert allowance["limit"] is None
    finally:
        await db.commitments.delete_many({"user_id": user_id})
        await db[LEDGER_COLLECTION].delete_many({"user_id": user_id})


async def test_local_midnight_and_dst_reset_are_calendar_based(clean_member):
    user_id, _ = clean_member
    user = _user(user_id, timezone="America/New_York")
    # DST begins on 2026-03-08; local midnight-to-midnight is 23 hours.
    now = datetime(2026, 3, 8, 12, 0, tzinfo=timezone.utc)
    allowance = await get_commitment_allowance(user, db, now=now)
    local_tomorrow = (now.astimezone(ZoneInfo("America/New_York")).date() + timedelta(days=1))
    expected = datetime.combine(
        local_tomorrow, datetime.min.time(), tzinfo=ZoneInfo("America/New_York")
    ).astimezone(timezone.utc)
    assert allowance["resets_at"] == expected.isoformat()
    assert (expected - datetime(2026, 3, 8, 5, 0, tzinfo=timezone.utc)).total_seconds() == 23 * 3600

    before_midnight = datetime(2026, 3, 9, 3, 59, tzinfo=timezone.utc)
    after_midnight = datetime(2026, 3, 9, 4, 1, tzinfo=timezone.utc)
    assert (await get_commitment_allowance(user, db, now=before_midnight))["resets_at"] != (
        await get_commitment_allowance(user, db, now=after_midnight)
    )["resets_at"]


async def test_creation_allowance_resets_at_dst_local_midnight(clean_member):
    user_id, _ = clean_member
    user = _user(user_id, timezone="America/New_York")
    before_reset = datetime(2026, 3, 9, 3, 50, tzinfo=timezone.utc)
    after_reset = datetime(2026, 3, 9, 4, 10, tzinfo=timezone.utc)
    for index in range(3):
        assert await create_commitment(
            user, _doc(user_id, f"dst{index}"), db, now=before_reset
        )
    with pytest.raises(HTTPException):
        await create_commitment(
            user, _doc(user_id, "dst-blocked"), db, now=before_reset
        )
    assert await create_commitment(
        user, _doc(user_id, "dst-new-day"), db, now=after_reset
    )
    assert (await get_commitment_allowance(user, db, now=after_reset))["used"] == 1


async def test_invalid_member_timezone_uses_utc_fallback(clean_member):
    user_id, _ = clean_member
    allowance = await get_commitment_allowance(
        _user(user_id, timezone="Not/A_Real_Zone"),
        db,
        now=datetime(2026, 1, 2, 23, 59, tzinfo=timezone.utc),
    )
    assert allowance["timezone"] == "UTC"
    assert allowance["resets_at"] == "2026-01-03T00:00:00+00:00"


async def test_pro_tiers_and_active_trials_are_exempt(clean_member):
    user_id, target = clean_member
    team_id = f"team-{user_id}"
    target.teams.insert_one({
        "team_id": team_id,
        "owner_user_id": user_id,
        "member_user_ids": [],
        "status": "active",
    })
    organization_id = f"org-{user_id}"
    target.partner_organizations.insert_one({
        "organization_id": organization_id,
        "status": "active",
        "complimentary_pro": True,
    })
    target.partner_memberships.insert_one({
        "user_id": user_id,
        "organization_id": organization_id,
        "status": "active",
    })
    users = [
        _user(user_id, subscription_tier="pro", subscription_status="active"),
        _user(
            user_id,
            subscription_tier="trial",
            subscription_status="trialing",
            trial_expires_at=(datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
        ),
        _user(user_id, subscription_tier="student", subscription_status="active"),
        _user(user_id, is_permanent_pro=True),
        _user(user_id, team_id=team_id),
        _user(user_id),
        _user(user_id, subscription_tier="brokerage", subscription_status="active"),
    ]
    for index, user in enumerate(users):
        doc_id = f"pro{index}"
        assert await create_commitment(user, _doc(user_id, doc_id), db)
    allowance = await get_commitment_allowance(users[-1], db)
    assert allowance["is_pro"] is True
    assert allowance["limit"] is None
    assert allowance["remaining"] is None
    assert allowance["used"] == len(users)


async def test_paid_creations_count_after_downgrade(clean_member):
    user_id, _ = clean_member
    paid_user = _user(
        user_id,
        subscription_tier="pro",
        subscription_status="active",
    )
    assert (await get_commitment_allowance(paid_user, db))["used"] == 0
    for index in range(3):
        assert await create_commitment(
            paid_user, _doc(user_id, f"paid-before-downgrade-{index}"), db
        )

    free_user = _user(user_id)
    allowance = await get_commitment_allowance(free_user, db)
    assert allowance["used"] == 3
    assert allowance["remaining"] == 0
    with pytest.raises(HTTPException) as caught:
        await create_commitment(
            free_user, _doc(user_id, "free-after-downgrade"), db
        )
    assert caught.value.status_code == 402


async def test_deleted_paid_creation_still_counts_after_downgrade(clean_member):
    user_id, _ = clean_member
    paid_user = _user(
        user_id,
        subscription_tier="pro",
        subscription_status="active",
    )
    await get_commitment_allowance(paid_user, db)
    for index in range(3):
        assert await create_commitment(
            paid_user, _doc(user_id, f"paid-then-delete-{index}"), db
        )
    await db.commitments.delete_one(
        {"user_id": user_id, "id": "paid-then-delete-0"}
    )

    free_user = _user(user_id)
    allowance = await get_commitment_allowance(free_user, db)
    assert allowance["used"] == 3
    assert allowance["remaining"] == 0
    with pytest.raises(HTTPException) as caught:
        await create_commitment(
            free_user, _doc(user_id, "free-after-paid-delete"), db
        )
    assert caught.value.status_code == 402


async def test_pro_can_restore_deleted_committed_id_without_counting_it_twice(clean_member):
    user_id, _ = clean_member
    paid_user = _user(
        user_id,
        subscription_tier="pro",
        subscription_status="active",
    )
    await get_commitment_allowance(paid_user, db)
    document = _doc(user_id, "paid-recovery-id")
    assert await create_commitment(paid_user, document, db)
    for index in range(2):
        assert await create_commitment(
            paid_user, _doc(user_id, f"paid-recovery-other-{index}"), db
        )
    await db.commitments.delete_one({"user_id": user_id, "id": "paid-recovery-id"})

    restores = await asyncio.gather(
        create_commitment(paid_user, document, db),
        create_commitment(paid_user, document, db),
    )
    assert sum(restores) == 1
    restored = await db.commitments.find_one(
        {"user_id": user_id, "id": "paid-recovery-id"}
    )
    assert restored is not None
    assert (await get_commitment_allowance(paid_user, db))["used"] == 3
    with pytest.raises(HTTPException) as caught:
        await create_commitment(
            _user(user_id), _doc(user_id, "paid-recovery-fourth"), db
        )
    assert caught.value.status_code == 402


async def test_free_deleted_id_stays_counted_but_is_not_restored(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    document = _doc(user_id, "free-deleted-id")
    assert await create_commitment(user, document, db)
    await db.commitments.delete_one({"user_id": user_id, "id": "free-deleted-id"})

    assert not await create_commitment(user, document, db)
    assert await db.commitments.find_one(
        {"user_id": user_id, "id": "free-deleted-id"}
    ) is None
    assert (await get_commitment_allowance(user, db))["used"] == 1


async def test_failed_insert_releases_its_reservation(clean_member):
    user_id, _ = clean_member

    class FailingCollection:
        def __init__(self, collection):
            self.collection = collection

        def __getattr__(self, name):
            return getattr(self.collection, name)

        async def insert_one(self, document):
            raise RuntimeError("simulated insert failure")

    class FailingDatabase:
        def __init__(self, database):
            self.database = database
            self.commitments = FailingCollection(database.commitments)

        def __getattr__(self, name):
            return getattr(self.database, name)

        def __getitem__(self, name):
            return self.database[name]

    with pytest.raises(RuntimeError, match="simulated"):
        await create_commitment(_user(user_id), _doc(user_id, "fail"), FailingDatabase(db))
    allowance = await get_commitment_allowance(_user(user_id), db)
    assert allowance["used"] == 0
    assert allowance["remaining"] == 3


async def test_expired_same_id_reservation_is_reclaimed_without_freeing_its_slot(clean_member):
    user_id, _ = clean_member
    user = _user(user_id)
    now = datetime.now(timezone.utc)
    ledger_id = f"{user_id}:{now.date().isoformat()}"
    await db[LEDGER_COLLECTION].insert_one({
        "_id": ledger_id,
        "user_id": user_id,
        "local_date": now.date().isoformat(),
        "baseline_used": 0,
        "commitment_ids": [],
        "reservations": [{
            "commitment_id": "stale-retry",
            "owner_token": "abandoned-owner",
            "lease_until": now - timedelta(minutes=1),
            "recovered": False,
        }],
    })

    assert await create_commitment(
        user, _doc(user_id, "stale-retry"), db, now=now
    )
    ledger = await db[LEDGER_COLLECTION].find_one({"_id": ledger_id})
    assert ledger["commitment_ids"] == ["stale-retry"]
    assert ledger["reservations"] == []
    assert (await get_commitment_allowance(user, db, now=now))["used"] == 1


async def test_all_production_creation_modules_use_the_common_guard():
    root = Path(__file__).resolve().parents[1]
    covered = (
        "server_legacy_routes.py",
        "mcp_server.py",
        "routes/projects.py",
        "routes/assignment_importer.py",
        "routes/oneday.py",
        "routes/sprint_syncs.py",
        "routes/coaching_clients.py",
        "services/google_tasks_sync.py",
        "services/operating_plan_daily.py",
    )
    for relative in covered:
        source = (root / relative).read_text()
        assert "from services.commitment_allowance import" in source, relative
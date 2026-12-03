"""Atomic per-member daily allowance for creating new commitments."""
from __future__ import annotations

import asyncio
from datetime import date, datetime, time, timedelta, timezone
from dataclasses import dataclass
from typing import Any, Dict, Optional
import uuid
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from services.freemium import ensure_pro_access, has_pro_access

FREE_DAILY_LIMIT = 3
LEDGER_COLLECTION = "commitment_allowance_ledger"
RESERVATION_LEASE_SECONDS = 300
RESERVATION_WAIT_SECONDS = 30


@dataclass(frozen=True)
class CommitmentReservation:
    owner_token: Optional[str] = None
    pro_bypass: bool = False
    already_committed: bool = False


def _timezone(user: Dict[str, Any]) -> tuple[str, ZoneInfo]:
    name = user.get("timezone")
    if isinstance(name, str) and name:
        try:
            return name, ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return "UTC", ZoneInfo("UTC")


def _day_bounds(now: datetime, tz: ZoneInfo) -> tuple[date, datetime, datetime]:
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    local_now = now.astimezone(tz)
    local_date = local_now.date()
    start = datetime.combine(local_date, time.min, tzinfo=tz)
    next_start = datetime.combine(local_date + timedelta(days=1), time.min, tzinfo=tz)
    return local_date, start.astimezone(timezone.utc), next_start.astimezone(timezone.utc)


def _iso_utc(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _daily_limit_error(resets_at: str) -> HTTPException:
    return HTTPException(
        status_code=402,
        detail={
            "code": "commitment_daily_limit",
            "message": "Free plan allows three new commitments per calendar day. Upgrade for unlimited commitments.",
            "limit": FREE_DAILY_LIMIT,
            "remaining": 0,
            "resets_at": resets_at,
        },
    )


async def _count_existing_today(collection, user_id: str, start: datetime, end: datetime) -> int:
    """Count rollout-era records (both legacy ISO strings and BSON datetimes)."""
    query = {
        "user_id": user_id,
        "created_at": {"$gte": _iso_utc(start), "$lt": _iso_utc(end)},
    }
    string_count = await collection.count_documents(query)
    # Older integrations occasionally persisted native BSON datetimes.
    query["created_at"] = {"$gte": start, "$lt": end}
    datetime_count = await collection.count_documents(query)
    return string_count + datetime_count


async def _ensure_ledger(
    database,
    user_id: str,
    local_date: date,
    start: datetime,
    end: datetime,
) -> dict:
    """Initialize a daily ledger once, including all pre-rollout same-day rows."""
    collection = database[LEDGER_COLLECTION]
    ledger_id = f"{user_id}:{local_date.isoformat()}"
    existing = await collection.find_one({"_id": ledger_id})
    if existing:
        return existing

    baseline = await _count_existing_today(database.commitments, user_id, start, end)
    try:
        await collection.update_one(
            {"_id": ledger_id},
            {"$setOnInsert": {
                "_id": ledger_id,
                "user_id": user_id,
                "local_date": local_date.isoformat(),
                # Every writer reserves through this ledger before inserting,
                # so baseline rows and future commitment IDs are disjoint.
                "baseline_used": baseline,
                "commitment_ids": [],
                "reservations": [],
            }},
            upsert=True,
        )
    except DuplicateKeyError:
        # Another request initialized the same member/day concurrently.
        pass
    return await collection.find_one({"_id": ledger_id})


async def _usage(
    database,
    user_id: str,
    local_date: date,
    start: datetime,
    end: datetime,
) -> tuple[int, Optional[dict]]:
    ledger = await _ensure_ledger(database, user_id, local_date, start, end)
    reserved_used = (
        int(ledger.get("baseline_used", 0))
        + len(ledger.get("commitment_ids") or [])
        + len(ledger.get("reservations") or [])
    )
    documents_used = await _count_existing_today(database.commitments, user_id, start, end)
    # The document count captures pre-ledger writers, while the ledger preserves
    # reservations and creations if a commitment is later deleted.
    return max(reserved_used, documents_used), ledger


async def get_commitment_allowance(
    user: Dict[str, Any],
    database=None,
    *,
    now: Optional[datetime] = None,
) -> dict:
    if database is None:
        from db import db as database

    user_id = user["user_id"]
    tz_name, tz = _timezone(user)
    moment = now or datetime.now(timezone.utc)
    local_date, start, end = _day_bounds(moment, tz)
    used, _ledger = await _usage(database, user_id, local_date, start, end)
    is_pro = await has_pro_access(user, database)
    return {
        "is_pro": bool(is_pro),
        "limit": None if is_pro else FREE_DAILY_LIMIT,
        "used": used,
        "remaining": None if is_pro else max(0, FREE_DAILY_LIMIT - used),
        "timezone": tz_name,
        "resets_at": _iso_utc(end),
    }


def _ledger_id(user: Dict[str, Any], moment: datetime) -> str:
    _, tz = _timezone(user)
    local_date, _start, _end = _day_bounds(moment, tz)
    return f"{user['user_id']}:{local_date.isoformat()}"


def _reservation_for(ledger: dict, commitment_id: str) -> Optional[dict]:
    return next(
        (
            reservation
            for reservation in ledger.get("reservations") or []
            if reservation.get("commitment_id") == commitment_id
        ),
        None,
    )


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _created_on_member_day(
    user: Dict[str, Any],
    document: dict,
    moment: datetime,
) -> bool:
    created_at = document.get("created_at")
    if isinstance(created_at, str):
        try:
            created_at = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
        except ValueError:
            return True
    if not isinstance(created_at, datetime):
        return True
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    _, tz = _timezone(user)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return created_at.astimezone(tz).date() == moment.astimezone(tz).date()


async def _settle_existing_attempt(
    user: Dict[str, Any],
    commitment_id: str,
    database,
    moment: datetime,
    existing: dict,
    owner_token: Optional[str] = None,
) -> None:
    if _created_on_member_day(user, existing, moment):
        ledger_query = {
            "_id": _ledger_id(user, moment),
            "reservations.commitment_id": commitment_id,
        }
        if owner_token:
            await _mark_reservation_committed(
                user, commitment_id, database, moment, owner_token
            )
        elif await database[LEDGER_COLLECTION].find_one(ledger_query, {"_id": 1}):
            # A same-ID owner may have inserted before finalizing its
            # reservation. Settle that in-flight creation, but don't add an
            # unreserved legacy row on top of a ledger's baseline count.
            await _mark_reservation_committed(
                user, commitment_id, database, moment
            )
        return

    # Stable-ID retries across midnight are not new creations for the new day.
    # The existing document fences off any later insert with this same ID, so
    # any accidental new-day in-flight reservation can be safely removed.
    await database[LEDGER_COLLECTION].update_one(
        {
            "_id": _ledger_id(user, moment),
            "reservations.commitment_id": commitment_id,
        },
        {"$pull": {"reservations": {"commitment_id": commitment_id}}},
    )


async def _mark_reservation_committed(
    user: Dict[str, Any],
    commitment_id: str,
    database,
    moment: datetime,
    owner_token: Optional[str] = None,
) -> None:
    """Convert a successfully materialized reservation into a permanent slot."""
    query = {
        "_id": _ledger_id(user, moment),
        "reservations.commitment_id": commitment_id,
    }
    if owner_token:
        query["reservations"] = {
            "$elemMatch": {
                "commitment_id": commitment_id,
                "owner_token": owner_token,
            }
        }
    result = await database[LEDGER_COLLECTION].update_one(
        query,
        {
            "$addToSet": {"commitment_ids": commitment_id},
            "$pull": {"reservations": {"commitment_id": commitment_id}},
        },
    )
    if owner_token and not result.modified_count:
        # The lease may have been taken over after a long insert. The durable
        # commitment proves this ID consumed the slot; settle whichever owner
        # currently holds that same ID without touching other reservations.
        await database[LEDGER_COLLECTION].update_one(
            {
                "_id": _ledger_id(user, moment),
                "reservations.commitment_id": commitment_id,
            },
            {
                "$addToSet": {"commitment_ids": commitment_id},
                "$pull": {"reservations": {"commitment_id": commitment_id}},
            },
        )


async def reserve_commitment_creation(
    user: Dict[str, Any],
    commitment_id: str,
    database=None,
    *,
    now: Optional[datetime] = None,
) -> CommitmentReservation:
    """Reserve one slot and grant exactly one writer ownership of an ID.

    A duplicate request waits on the in-flight owner rather than sharing its
    reservation. Expired ownership can be reclaimed for the same ID without
    freeing its already-counted slot.
    """
    if database is None:
        from db import db as database

    is_pro = await has_pro_access(user, database)

    moment = now or datetime.now(timezone.utc)
    local_date, start, end = _day_bounds(moment, _timezone(user)[1])
    ledger_id = f"{user['user_id']}:{local_date.isoformat()}"
    ledger_collection = database[LEDGER_COLLECTION]
    ledger = await _ensure_ledger(database, user["user_id"], local_date, start, end)
    wait_deadline = asyncio.get_running_loop().time() + RESERVATION_WAIT_SECONDS
    owner_token = uuid.uuid4().hex

    while True:
        lease_now = datetime.now(timezone.utc)
        lease_until = lease_now + timedelta(seconds=RESERVATION_LEASE_SECONDS)
        ledger = await ledger_collection.find_one({"_id": ledger_id})
        if not ledger:
            ledger = await _ensure_ledger(database, user["user_id"], local_date, start, end)

        existing = await database.commitments.find_one(
            {
                "user_id": user["user_id"],
                "$or": [{"id": commitment_id}, {"commitment_id": commitment_id}],
            },
            {"_id": 0, "id": 1, "created_at": 1},
        )
        if existing:
            await _settle_existing_attempt(
                user, commitment_id, database, moment, existing
            )
            return CommitmentReservation(already_committed=True)

        if commitment_id in ledger.get("commitment_ids", []):
            # Paid recovery workflows may deliberately delete and recreate a
            # commitment with its original ID. The durable marker already
            # accounts for it, so permit that insert without another slot or
            # reservation. The deterministic document _id fences concurrent
            # restorations to one row. Free retries remain idempotent no-ops.
            if is_pro:
                return CommitmentReservation(pro_bypass=True)
            return CommitmentReservation(already_committed=True)

        reservation = _reservation_for(ledger, commitment_id)
        if reservation:
            expiry = reservation.get("lease_until")
            expired = (
                not isinstance(expiry, datetime)
                or _as_utc(expiry) <= lease_now
            )
            if expired:
                result = await ledger_collection.update_one(
                    {
                        "_id": ledger_id,
                        "reservations": {
                            "$elemMatch": {
                                "commitment_id": commitment_id,
                                "owner_token": reservation.get("owner_token"),
                                "$or": [
                                    {"lease_until": {"$lte": lease_now}},
                                    {"lease_until": {"$exists": False}},
                                ],
                            }
                        },
                    },
                    {
                        "$set": {
                            "reservations.$.owner_token": owner_token,
                            "reservations.$.lease_until": lease_until,
                            # Once another process may have outlived its lease,
                            # retain the slot on failure; an old insert may
                            # still complete after this recovery attempt starts.
                            "reservations.$.recovered": True,
                        }
                    },
                )
                if result.modified_count:
                    return CommitmentReservation(
                        owner_token=owner_token,
                        pro_bypass=is_pro,
                    )
                continue

            if asyncio.get_running_loop().time() >= wait_deadline:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "commitment_creation_in_progress",
                        "message": "A commitment with this ID is still being created. Retry shortly.",
                    },
                )
            await asyncio.sleep(0.01)
            continue

        reserve_filter = {
            "_id": ledger_id,
            "commitment_ids": {"$ne": commitment_id},
            "reservations.commitment_id": {"$ne": commitment_id},
        }
        if not is_pro:
            reserve_filter["$expr"] = {
                "$lt": [
                    {"$add": [
                        {"$ifNull": ["$baseline_used", 0]},
                        {"$size": {"$ifNull": ["$commitment_ids", []]}},
                        {"$size": {"$ifNull": ["$reservations", []]}},
                    ]},
                    FREE_DAILY_LIMIT,
                ]
            }
        result = await ledger_collection.find_one_and_update(
            reserve_filter,
            {"$push": {"reservations": {
                "commitment_id": commitment_id,
                "owner_token": owner_token,
                "lease_until": lease_until,
                "recovered": False,
            }}},
            return_document=True,
        )
        if result:
            return CommitmentReservation(owner_token=owner_token, pro_bypass=is_pro)

        ledger = await ledger_collection.find_one({"_id": ledger_id}) or {}
        if commitment_id in ledger.get("commitment_ids", []):
            return CommitmentReservation(already_committed=True)
        if _reservation_for(ledger, commitment_id):
            continue

        used = (
            int(ledger.get("baseline_used", 0))
            + len(ledger.get("commitment_ids") or [])
            + len(ledger.get("reservations") or [])
        )
        if not is_pro and used >= FREE_DAILY_LIMIT:
            raise _daily_limit_error(_iso_utc(end))


async def release_commitment_reservation(
    user: Dict[str, Any],
    commitment_id: str,
    owner_token: str,
    database=None,
    *,
    now: Optional[datetime] = None,
) -> bool:
    """Release only the current, unrecovered owner after a failed insert."""
    if database is None:
        from db import db as database
    moment = now or datetime.now(timezone.utc)
    return (await database[LEDGER_COLLECTION].update_one(
        {
            "_id": _ledger_id(user, moment),
            "reservations": {
                "$elemMatch": {
                    "commitment_id": commitment_id,
                    "owner_token": owner_token,
                    "recovered": {"$ne": True},
                }
            },
        },
        {
            "$pull": {
                "reservations": {
                    "commitment_id": commitment_id,
                    "owner_token": owner_token,
                }
            }
        },
    )).modified_count > 0


async def _owns_reservation(
    user: Dict[str, Any],
    commitment_id: str,
    owner_token: str,
    database,
    moment: datetime,
) -> bool:
    now = datetime.now(timezone.utc)
    return bool(await database[LEDGER_COLLECTION].find_one(
        {
            "_id": _ledger_id(user, moment),
            "reservations": {
                "$elemMatch": {
                    "commitment_id": commitment_id,
                    "owner_token": owner_token,
                    "lease_until": {"$gt": now},
                }
            },
        },
        {"_id": 1},
    ))


async def create_commitment(
    user: Dict[str, Any],
    document: Dict[str, Any],
    database=None,
    *,
    now: Optional[datetime] = None,
) -> bool:
    """Insert a new commitment after reserving quota; retries by ID are free.

    Creation timestamps are assigned here rather than accepted from a client.
    The slot remains consumed after insertion regardless of subsequent completion
    or deletion; a failed current-owner insert releases its reservation. A
    reservation recovered from an expired lease stays counted on failure,
    because the former owner may still complete an already-started insert.
    """
    if database is None:
        from db import db as database

    user_id = user["user_id"]
    doc = dict(document)
    from services.commitment_priority import normalize_priority
    doc["priority"] = normalize_priority(doc.get("priority"))
    doc["user_id"] = user_id
    if doc.get("imported_from_bulk"):
        await ensure_pro_access(user, database)
    commitment_id = doc.get("id") or doc.get("commitment_id")
    if not commitment_id:
        raise ValueError("Commitments require a stable id before creation")
    doc.setdefault("id", commitment_id)
    # A deterministic primary key makes same-ID retries idempotent even if a
    # deployment has not yet installed the legacy unique index on ``id``.
    doc.setdefault("_id", f"commitment:{user_id}:{commitment_id}")

    creation_time = now or datetime.now(timezone.utc)
    if creation_time.tzinfo is None:
        creation_time = creation_time.replace(tzinfo=timezone.utc)
    creation_time = creation_time.astimezone(timezone.utc)

    existing = await database.commitments.find_one(
        {"user_id": user_id, "$or": [{"id": commitment_id}, {"commitment_id": commitment_id}]},
        {"_id": 0, "id": 1, "created_at": 1},
    )
    if existing:
        await _settle_existing_attempt(
            user, commitment_id, database, creation_time, existing
        )
        return False

    created_at = creation_time.isoformat()
    doc["created_at"] = created_at
    doc["updated_at"] = created_at
    reservation_at = creation_time
    reservation = await reserve_commitment_creation(
        user, commitment_id, database, now=reservation_at
    )
    if reservation.already_committed:
        return False
    owner_token = reservation.owner_token
    if owner_token and not await _owns_reservation(
        user, commitment_id, owner_token, database, reservation_at
    ):
        # A stale owner was fenced out before touching the collection. Re-enter
        # the reservation protocol and either wait for the new owner or claim
        # its released slot; never insert with an obsolete token.
        return await create_commitment(user, document, database, now=reservation_at)

    try:
        await database.commitments.insert_one(doc)
    except Exception:
        existing = await database.commitments.find_one(
            {"user_id": user_id, "$or": [{"id": commitment_id}, {"commitment_id": commitment_id}]},
            {"_id": 0, "id": 1, "created_at": 1},
        )
        if existing:
            await _settle_existing_attempt(
                user,
                commitment_id,
                database,
                reservation_at,
                existing,
                owner_token,
            )
            return False
        if owner_token:
            await release_commitment_reservation(
                user,
                commitment_id,
                owner_token,
                database,
                now=reservation_at,
            )
        raise
    if owner_token:
        await _mark_reservation_committed(
            user, commitment_id, database, reservation_at, owner_token
        )
    return True
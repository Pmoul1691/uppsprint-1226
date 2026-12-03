"""Read-only Calendly synchronization. Persist only an explicit metadata allowlist."""
import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError


async def provider(path):
    process = await asyncio.create_subprocess_exec(
        "node", str(Path(__file__).resolve().parents[1] / "calendly_sdk_bridge.mjs"),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, _ = await asyncio.wait_for(
            process.communicate(json.dumps({"path": path}).encode()), 15,
        )
        if process.returncode:
            raise ValueError()
        return json.loads(stdout)
    except (ValueError, asyncio.TimeoutError, asyncio.CancelledError) as exc:
        if process.returncode is None:
            process.kill()
            await process.communicate()
        if isinstance(exc, asyncio.CancelledError):
            raise
        raise HTTPException(502, "Calendly could not be checked. Your last verified state is unchanged.") from None


def resource_path(uri, kind):
    if not isinstance(uri, str) or not re.fullmatch(
        rf"https://api\.calendly\.com/{kind}/[a-zA-Z0-9-]+", uri,
    ):
        raise HTTPException(502, "Calendly returned an invalid resource")
    return uri.removeprefix("https://api.calendly.com")


async def collection(path, params):
    rows, token = [], None
    for _ in range(20):
        data = await provider(path + "?" + urlencode({**params, **({"page_token": token} if token else {})}))
        rows.extend(data["collection"])
        token = data.get("pagination", {}).get("next_page_token")
        if not token:
            return rows
    raise HTTPException(502, "Calendly returned too many results. Try a narrower booking history.")


async def verify_owner(user, booking_url):
    host = (await provider("/users/me"))["resource"]
    if not user.get("email") or host.get("email", "").casefold() != user["email"].casefold():
        raise HTTPException(403, "The connected Calendly account must use your mentor account email")
    resource_path(host["uri"], "users")
    events = await collection("/event_types", {"user": host["uri"], "active": "true", "count": 100})
    event = next((e for e in events if e.get("scheduling_url", "").rstrip("/") == booking_url.rstrip("/")), None)
    # Dedicated, individually owned events only. Team/shared events need a separate authorization model.
    if not event or event.get("profile", {}).get("owner") != host["uri"] or event.get("kind") != "solo":
        raise HTTPException(403, "Use a dedicated one-to-one event owned by your connected Calendly account")
    resource_path(event["uri"], "event_types")
    return host["uri"], event["uri"]


def timestamp(value):
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            raise ValueError()
        return parsed.astimezone(timezone.utc).isoformat()
    except (AttributeError, TypeError, ValueError):
        raise HTTPException(502, "Calendly returned an invalid time") from None


async def sync_member(org_id, mentor_id, user, settings):
    from routes import coaching_week as week
    from routes.mentor_schedule import assigned

    auth = settings.get("calendly_sync") or {}
    if not auth.get("enabled") or auth.get("url") != settings.get("calendly_url"):
        raise HTTPException(409, "Your mentor has not authorized booking verification")
    host = (await provider("/users/me"))["resource"]
    if host.get("uri") != auth["user_uri"]:
        raise HTTPException(409, "Your mentor needs to reconnect their Calendly account")
    event_type = (await provider(resource_path(auth["event_type"], "event_types")))["resource"]
    if (event_type.get("profile", {}).get("owner") != auth["user_uri"]
            or event_type.get("scheduling_url", "").rstrip("/") != auth["url"].rstrip("/")):
        raise HTTPException(409, "Your mentor needs to verify their dedicated Calendly event again")
    current = datetime.now(timezone.utc)
    events = await collection("/scheduled_events", {
        "user": auth["user_uri"], "invitee_email": user["email"], "count": 100,
        "min_start_time": (current - timedelta(days=90)).isoformat(),
        "max_start_time": (current + timedelta(days=180)).isoformat(),
    })
    records = []
    for event in events:
        if event.get("event_type") != auth["event_type"] or not any(
            m.get("user") == auth["user_uri"] for m in event.get("event_memberships", [])
        ):
            continue
        path = resource_path(event["uri"], "scheduled_events")
        invitees = await collection(path + "/invitees", {"email": user["email"], "count": 100})
        for invitee in invitees:
            if (invitee.get("email", "").casefold() != user["email"].casefold()
                    or invitee.get("event") != event["uri"]
                    or invitee.get("status") not in {"active", "canceled"}
                    or event.get("status") not in {"active", "canceled"}):
                continue
            resource_path(invitee.get("uri"), r"scheduled_events/[a-zA-Z0-9-]+/invitees")
            canceled = invitee["status"] == "canceled" or event["status"] == "canceled"
            state = ("rescheduled" if invitee.get("rescheduled") or (not canceled and invitee.get("old_invitee"))
                     else "canceled" if canceled else "booked")
            invitee_version = timestamp(invitee["updated_at"])
            event_version = timestamp(event["updated_at"])
            records.append({
                "_id": week.stable_id("ma_", org_id, mentor_id, user["user_id"], auth["generation"], invitee["uri"]),
                "organization_id": org_id, "mentor_id": mentor_id, "member_id": user["user_id"],
                "generation": auth["generation"], "state": state, "previous_time": canceled and state == "rescheduled",
                "starts_at": timestamp(event["start_time"]), "ends_at": timestamp(event["end_time"]),
                "provider_updated_at": max(invitee_version, event_version),
                "invitee_version": invitee_version, "event_version": event_version,
                "verified_at": week.now(),
            })
    # A removed assignment or consent cannot publish an in-flight result.
    live = await week._db.mentor_settings.find_one({
        "_id": settings["_id"], "calendly_sync.enabled": True,
        "calendly_sync.generation": auth["generation"], "calendly_url": auth["url"],
    })
    if not live or not await assigned(org_id, mentor_id, user["user_id"]):
        raise HTTPException(403, "Active mentor authorization and assignment are required")
    for row in records:
        try:
            # Deterministic identity + provider version CAS: retries and older reads cannot regress state.
            await week._db.mentor_appointments.update_one(
                {"_id": row["_id"], "$and": [
                    {"$or": [{"invitee_version": {"$lte": row["invitee_version"]}},
                             {"invitee_version": {"$exists": False}}]},
                    {"$or": [{"event_version": {"$lte": row["event_version"]}},
                             {"event_version": {"$exists": False}}]},
                ]}, {"$set": {k: v for k, v in row.items() if k != "_id"}}, upsert=True,
            )
        except DuplicateKeyError:
            pass  # A newer snapshot already won.
    await week._db.mentor_sync_checks.update_one(
        {"_id": week.stable_id("mc_", org_id, mentor_id, user["user_id"], auth["generation"])},
        {"$set": {"verified_at": week.now(), "organization_id": org_id,
                  "mentor_id": mentor_id, "member_id": user["user_id"]}}, upsert=True,
    )

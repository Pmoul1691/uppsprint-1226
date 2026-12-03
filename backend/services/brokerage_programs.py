"""Brokerage configuration on the existing Partner Programs boundary."""
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

FULTON_GRACE_ID = "partner_org_fulton_grace"
# Pete's office hours. Python weekday numbers: Monday=0, Wednesday=2.
OFFICE_HOURS = {
    "days_of_week": [0, 2], "start_local_time": "08:30",
    "duration_minutes": 60, "timezone": "America/Chicago",
}
OFFICE_HOURS_NAME = "Pete's Office Hours"
FOCUS_ROOM_NAME = "Fulton Grace Focus"
_DAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"]


def _clock(value):
    return value.strftime("%I:%M").lstrip("0") if value.minute else value.strftime("%I").lstrip("0")


def schedule_label(recurrence):
    """Plain wording, e.g. "Mondays and Wednesdays, 8:30–9:30 AM Central"."""
    start = datetime.strptime(recurrence["start_local_time"], "%H:%M")
    end = start + timedelta(minutes=int(recurrence.get("duration_minutes") or 60))
    if start.strftime("%p") == end.strftime("%p"):
        times = f"{_clock(start)}–{_clock(end)} {end.strftime('%p')}"
    else:
        times = f"{_clock(start)} {start.strftime('%p')}–{_clock(end)} {end.strftime('%p')}"
    days = [_DAY_NAMES[d] for d in sorted(recurrence.get("days_of_week") or [])]
    if recurrence.get("kind") != "weekly" or not days:
        return f"{times} Central"
    named = days[0] if len(days) == 1 else ", ".join(days[:-1]) + " and " + days[-1]
    return f"{named}, {times} Central"


def office_hours_label():
    return "Office hours: " + schedule_label({"kind": "weekly", **OFFICE_HOURS})


async def bootstrap_fulton_grace(database):
    """Insert branding once; keep the designated owner and managed hours current."""
    now = datetime.now(timezone.utc).isoformat()
    await database.partner_organizations.update_one(
        {"slug": "fulton-grace"},
        {"$set": {"name": "Fulton Grace Focus", "office_hours_label": office_hours_label(),
                  "access_mode": "verified_email_domain", "monthly_codes_enabled": False},
         "$setOnInsert": {
            "organization_id": FULTON_GRACE_ID, "slug": "fulton-grace",
            "branding_mode": "white_label",
            "program_style": "brokerage", "logo_url": "/brands/fulton-grace-focus-logo.png",
            "primary_color": "#043B87",
            "labels": {"member": "Agent", "mentor": "Team Lead", "admin": "Leadership", "cohort": "Team"},
            "timezone": "America/Chicago", "status": "active",
            "complimentary_pro": True, "billing_method": "invoice",
            "invoice_seat_price_cents": 500, "contract_seats": 50,
            "member_email_domain": "fultongrace.com",
            "monthly_code_limits": {"member": 60, "mentor": 10, "admin": 5},
            "code_generations": {"member": 0, "mentor": 0, "admin": 0},
            "created_by": "system_bootstrap", "created_at": now, "updated_at": now,
        }}, upsert=True)
    # Move records still on the old built-in brokerage wordmark to the
    # Fulton Grace Focus logo. A custom uploaded logo is left alone.
    await database.partner_organizations.update_one(
        {"slug": "fulton-grace", "logo_url": "/brands/fulton-grace-logo.png"},
        {"$set": {"logo_url": "/brands/fulton-grace-focus-logo.png", "updated_at": now}})
    org = await database.partner_organizations.find_one({"slug": "fulton-grace"})
    if not org or org.get("status") != "active":
        return
    org_id = org["organization_id"]
    owner = await database.users.find_one(
        {"email": {"$regex": r"^peter@1691inc\.com$", "$options": "i"}},
        {"user_id": 1})
    owner_id = owner["user_id"] if owner else "fulton_grace_office_host"
    if owner:
        await database.partner_memberships.update_one(
            {"organization_id": org_id, "user_id": owner_id},
            {"$set": {"role": "admin", "status": "active", "updated_at": now},
             "$setOnInsert": {
                "organization_id": org_id, "user_id": owner_id,
                "source": "brokerage_owner", "joined_at": now,
            }}, upsert=True)
    await database.scheduled_rooms.update_one(
        {"id": "fulton-grace-office-hours", "schedule_user_edited": {"$ne": True}},
        {"$set": {"recurrence": {
            "kind": "weekly", **OFFICE_HOURS,
            "first_date": "2026-11-23", "end_date": "2036-11-23",
        }, "name": OFFICE_HOURS_NAME,
            "description": "Drop in with questions. Pete hosts on video."}, "$setOnInsert": {
            "id": "fulton-grace-office-hours", "organization_id": org_id,
            "fulton_room_kind": "office_hours",
            "owner_user_id": owner_id, "status": "active", "privacy": "private",
            "share_token": None, "invitees": [], "timed": True,
            "created_at": now, "updated_at": now,
        }}, upsert=not bool(await database.scheduled_rooms.find_one({"id": "fulton-grace-office-hours"})))
    if owner:
        await database.scheduled_rooms.update_one(
            {"id": "fulton-grace-office-hours", "owner_user_id": "fulton_grace_office_host"},
            {"$set": {"owner_user_id": owner_id}})
    await database.live_room_catalogue.update_one(
        {"key": "fulton-grace"},
        {"$set": {"name": FOCUS_ROOM_NAME}, "$setOnInsert": {
            "key": "fulton-grace",
            "organization_id": org_id, "always_open": True,
            "status": "active", "created_at": now,
        }}, upsert=True)


async def authorize_organization_room(database, room, user):
    """Organization-private Rooms never fall back to owner/invite/guest access."""
    org_id = room.get("organization_id")
    if not org_id:
        return
    if not user:
        raise HTTPException(404, "Room not found")
    if org_id == FULTON_GRACE_ID:
        from services.fulton_grace_access import allowed_user
        if not await allowed_user(database, user):
            raise HTTPException(404, "Room not found")
    org = await database.partner_organizations.find_one(
        {"organization_id": org_id, "status": "active"}, {"_id": 1})
    member = await database.partner_memberships.find_one(
        {"organization_id": org_id, "user_id": user["user_id"], "status": "active"},
        {"_id": 1})
    if not org or not member:
        raise HTTPException(404, "Room not found")
    if org_id == FULTON_GRACE_ID:
        from services.fulton_grace_rooms import authorize_private
        await authorize_private(room, user)

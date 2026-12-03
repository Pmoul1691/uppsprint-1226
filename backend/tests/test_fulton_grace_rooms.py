"""Real local HTTP checks for the Fulton Grace-only Room boundary."""
import hashlib
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

ORG = "partner_org_fulton_grace"
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
pytestmark = pytest.mark.usefixtures("local_test_server")


def call(method, path, uid, body=None, host=False):
    token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                       os.environ["JWT_SECRET"], algorithm="HS256")
    headers = {"Authorization": f"Bearer {token}"}
    if host:
        headers["X-Forwarded-Host"] = "fultongrace.upsprint.io"
    return requests.request(method, f"{BASE}/api/{path}", headers=headers, json=body, timeout=30)


@pytest.fixture
def members(db):
    prefix = "TEST_fg_rooms_" + uuid.uuid4().hex[:8]
    ids = {role: f"{prefix}_{role}" for role in ("leader", "agent", "invited", "other", "removed", "ordinary")}
    for role, uid in ids.items():
        email = f"{uid}@{'gmail.com' if role == 'ordinary' else 'fultongrace.com'}"
        db.users.insert_one({"user_id": uid, "name": role.title(), "email": email,
                             "subscription_tier": "pro", "subscription_status": "active"})
        if role != "ordinary":
            db.verified_login_emails.insert_one({
                "_id": uid, "user_id": uid, "email_hash": hashlib.sha256(email.lower().encode()).hexdigest(),
            })
            db.partner_memberships.insert_one({
                "organization_id": ORG, "user_id": uid,
                "role": "admin" if role == "leader" else "member",
                "status": "removed" if role == "removed" else "active",
            })
    yield ids
    for collection in ("users", "verified_login_emails", "partner_memberships", "presence"):
        db[collection].delete_many({"user_id": {"$in": list(ids.values())}})
    db.scheduled_rooms.delete_many({"owner_user_id": {"$in": list(ids.values())}})


def private_payload(ids):
    return {"name": "Agent follow-through", "kind": "private", "invited_user_ids": [ids["invited"]]}


def office_payload():
    return {"name": "Tuesday planning", "kind": "office_hours",
            "start_date": "2026-12-08", "start_time": "08:00", "weekly": True, "duration_minutes": 75}


def test_always_open_room_membership_and_catalogue(members):
    for role in ("leader", "agent", "invited"):
        response = call("GET", "live-rooms", members[role], host=True)
        assert response.status_code == 200, response.text
        assert [r["key"] for r in response.json()["rooms"]] == ["fulton-grace"]
    for role in ("removed", "ordinary"):
        response = call("GET", "live-rooms", members[role], host=True)
        assert response.json()["rooms"] == []
        # Authorization occurs before the (intentionally unavailable) video provider.
        assert call("POST", "live-rooms/fulton-grace/join", members[role], {}).status_code == 403
    normal = call("GET", "live-rooms", members["ordinary"])
    assert [r["key"] for r in normal.json()["rooms"]] == [
        "open-focus", "body-doubling", "deep-work", "creative", "admin", "study-hall",
    ]
    assert "fulton-grace" not in [r["key"] for r in normal.json()["rooms"]]
    assert call("POST", "live-rooms/open-focus/join", members["agent"], {}).status_code == 404


def test_private_room_invitation_privacy_and_removal(members, db):
    created = call("POST", "fulton-grace/rooms", members["agent"], private_payload(members))
    assert created.status_code == 200, created.text
    room = created.json()["room"]
    path = f"scheduled-rooms/public/{room['id']}"
    for role in ("agent", "invited"):
        assert call("GET", path, members[role]).status_code == 200
        listed = call("GET", "fulton-grace/rooms", members[role]).json()["rooms"]
        assert room["id"] in [r["id"] for r in listed]
    # Even Leadership cannot inspect a private Room without an invitation.
    for role in ("leader", "other", "removed", "ordinary"):
        assert call("GET", path, members[role]).status_code == 404
        assert call("POST", "scheduled-rooms/join", members[role],
                    {"scheduled_room_id": room["id"]}).status_code == 404
        assert room["id"] not in [r["id"] for r in call("GET", "fulton-grace/rooms", members[role]).json()["rooms"]]
    edited = {**private_payload(members), "name": "Renamed private Room", "invited_user_ids": []}
    assert call("PUT", f"fulton-grace/rooms/{room['id']}", members["agent"], edited).status_code == 200
    assert call("GET", path, members["invited"]).status_code == 404
    assert call("POST", f"scheduled-rooms/{room['id']}/invite", members["agent"],
                {"emails": ["outsider@example.com"]}).status_code == 403
    db.partner_memberships.update_one({"organization_id": ORG, "user_id": members["agent"]},
                                     {"$set": {"status": "removed"}})
    assert call("GET", path, members["agent"]).status_code == 404
    assert call("DELETE", f"fulton-grace/rooms/{room['id']}", members["agent"]).status_code == 404


def test_office_hours_permissions_and_owner_edit(members):
    payload = office_payload()
    assert call("POST", "fulton-grace/rooms", members["agent"], payload).status_code == 403
    created = call("POST", "fulton-grace/rooms", members["leader"], payload)
    assert created.status_code == 200, created.text
    room = created.json()["room"]
    for role in ("agent", "invited", "other"):
        assert call("GET", f"scheduled-rooms/public/{room['id']}", members[role]).status_code == 200
    for role in ("removed", "ordinary"):
        assert call("GET", f"scheduled-rooms/public/{room['id']}", members[role]).status_code == 404
        assert call("POST", "scheduled-rooms/join", members[role],
                    {"scheduled_room_id": room["id"]}).status_code == 404
    assert call("PUT", f"fulton-grace/rooms/{room['id']}", members["agent"], payload).status_code == 404
    assert call("PUT", f"fulton-grace/rooms/{room['id']}", members["leader"],
                {**payload, "start_time": "09:00"}).status_code == 200
    assert call("DELETE", f"fulton-grace/rooms/{room['id']}", members["leader"]).status_code == 200
    assert call("GET", f"scheduled-rooms/public/{room['id']}", members["agent"]).status_code == 404


def test_no_outside_invites_and_no_public_room_creation(members):
    assert call("POST", "fulton-grace/rooms", members["agent"],
                {**private_payload(members), "invited_user_ids": [members["ordinary"]]}).status_code == 404
    assert call("POST", "scheduled-rooms/instant", members["agent"], {"name": "Public Room"}).status_code == 403
    assert call("GET", "rooms/discover", members["agent"]).json()["rooms"] == []
    assert call("GET", "rooms/favorites", members["agent"]).json()["rooms"] == []
    assert call("GET", "sprint-days/today", members["agent"]).json()["next_room"] is None
    assert call("GET", "live-rooms/peek", members["agent"], host=True).json()["rooms"][0]["key"] == "fulton-grace"
    assert call("GET", "live-rooms/peek", members["ordinary"], host=True).json()["rooms"] == []


def test_host_isolation_and_main_site_multi_space_access(members, db):
    uid = members["agent"]
    db.partner_memberships.insert_one({
        "organization_id": "TEST_second_space", "user_id": uid, "status": "active", "role": "member",
    })
    assert call("GET", "fulton-grace/rooms", uid).json()["restricted"] is False
    assert call("GET", "fulton-grace/rooms", uid, host=True).json()["restricted"] is True
    assert "open-focus" in [r["key"] for r in call("GET", "live-rooms", uid).json()["rooms"]]
    assert [r["key"] for r in call("GET", "live-rooms", uid, host=True).json()["rooms"]] == ["fulton-grace"]


def test_private_room_does_not_leak_to_circle_board(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from unittest.mock import AsyncMock
    from services import circle_layer
    monkeypatch.setattr(circle_layer, "db", SimpleNamespace(scheduled_rooms=SimpleNamespace(
        find_one=AsyncMock(return_value={"owner_user_id": "owner", "invited_user_ids": ["invited"]}))))
    session = {"room_id": "fg-private-test", "user_id": "owner"}
    circle = {"sharing_policy": "intentions"}
    assert asyncio.run(circle_layer.visible(circle, "leadership", session)) is False
    assert asyncio.run(circle_layer.visible(circle, "owner", session)) is True
    assert asyncio.run(circle_layer.visible(circle, "invited", session)) is True


def test_team_room_is_visible_to_every_member_only(members):
    created = call("POST", "fulton-grace/rooms", members["agent"],
                   {"name": "Listing prep", "kind": "team",
                    "invited_user_ids": [members["invited"]]})
    assert created.status_code == 200, created.text
    room = created.json()["room"]
    assert room["fulton_room_kind"] == "team"
    # Team rooms are open to the whole brokerage, so no invite list is stored.
    assert room["invited_user_ids"] == []
    for role in ("leader", "agent", "invited", "other"):
        listed = call("GET", "fulton-grace/rooms", members[role], host=True).json()["rooms"]
        match = [r for r in listed if r["id"] == room["id"]]
        assert match and match[0]["kind"] == "team", role
        assert match[0]["open_now"] is True
        assert call("GET", f"scheduled-rooms/public/{room['id']}", members[role]).status_code == 200
    for role in ("removed", "ordinary"):
        assert call("GET", f"scheduled-rooms/public/{room['id']}", members[role]).status_code == 404
        assert call("POST", "scheduled-rooms/join", members[role],
                    {"scheduled_room_id": room["id"]}).status_code == 404
    # The room type is fixed once created.
    assert call("PUT", f"fulton-grace/rooms/{room['id']}", members["agent"],
                {"name": "Listing prep", "kind": "private"}).status_code == 422


def test_room_list_reports_schedule_wording_and_open_status(members):
    payload = {**office_payload(), "start_date": "2030-12-02", "start_time": "08:30",
               "duration_minutes": 60}
    created = call("POST", "fulton-grace/rooms", members["leader"], payload)
    assert created.status_code == 200, created.text
    listed = call("GET", "fulton-grace/rooms", members["agent"], host=True).json()["rooms"]
    room = next(r for r in listed if r["id"] == created.json()["room"]["id"])
    assert room["schedule_label"] == "Mondays, 8:30–9:30 AM Central"
    assert room["open_now"] is False
    assert room["next_occurrences"]


def test_managed_office_hours_match_petes_schedule():
    from services.brokerage_programs import OFFICE_HOURS, OFFICE_HOURS_NAME, office_hours_label
    assert OFFICE_HOURS == {"days_of_week": [0, 2], "start_local_time": "08:30",
                            "duration_minutes": 60, "timezone": "America/Chicago"}
    assert OFFICE_HOURS_NAME == "Pete's Office Hours"
    assert office_hours_label() == "Office hours: Mondays and Wednesdays, 8:30–9:30 AM Central"


def test_schedule_label_wording():
    from services.brokerage_programs import schedule_label
    assert schedule_label({"kind": "weekly", "days_of_week": [3], "start_local_time": "11:30",
                           "duration_minutes": 90}) == "Thursdays, 11:30 AM–1 PM Central"
    assert schedule_label({"kind": "once", "start_local_time": "13:00",
                           "duration_minutes": 60}) == "1–2 PM Central"


def test_group_list_on_fulton_grace_site_never_shows_other_groups(members, db):
    uid = members["agent"]
    db.partner_memberships.insert_one({
        "organization_id": "group_space_sober-founders", "user_id": uid,
        "status": "active", "role": "member",
    })
    try:
        response = call("GET", "group-spaces", uid, host=True)
        assert response.status_code == 200, response.text
        assert {s["space_id"] for s in response.json()["spaces"]} <= {ORG}
        assert response.json()["can_setup"] is False
    finally:
        db.partner_memberships.delete_many({"organization_id": "group_space_sober-founders", "user_id": uid})

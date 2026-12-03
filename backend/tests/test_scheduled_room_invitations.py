"""Local-only, no real email or calendar writes."""
import os
from datetime import datetime, timezone
from uuid import uuid4

import jwt
import pytest
import requests

from routes import scheduled_rooms as rooms


def test_tuesday_invitation_keeps_local_start_through_daylight_saving():
    room = {
        "id": "sched_example", "name": "Tuesday with Steve", "privacy": "private",
        "description": "Review this week's next steps",
        "recurrence": {
            "kind": "weekly", "days_of_week": [1], "start_local_time": "09:00",
            "timezone": "America/Chicago", "duration_minutes": 60,
            "first_date": "2099-03-03", "end_date": "2099-04-28",
        },
    }
    ics = rooms.build_ics(room, join_url="https://upsprint.io/join/sched_example", attendee_email="steve@example.com")
    assert "DTSTART;TZID=America/Chicago:20990303T090000" in ics
    assert "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=" in ics
    assert "BEGIN:VTIMEZONE" in ics
    assert "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:steve@example.com" in ics
    assert "LOCATION:https://upsprint.io/join/sched_example" in ics
    assert "END:VTIMEZONE" in ics


def test_delivery_counts_only_provider_accepted_invites(monkeypatch):
    room = {
        "id": "sched_email", "name": '<Room & "Friends">', "privacy": "private",
        "description": "<script>not markup</script>",
        "recurrence": {"kind": "once", "start_local_time": "09:00", "timezone": "UTC",
                       "duration_minutes": 60, "first_date": "2099-02-15"},
    }
    sends = []

    class FakeSender:
        def send_email(self, **kwargs):
            sends.append(kwargs)
            return {"status": "sent" if kwargs["to"][0].email == "steve@example.com" else "disabled"}

    monkeypatch.setattr(rooms, "BrevoEmailService", FakeSender)
    result = rooms.send_invite_emails(room, ["steve@example.com", "alex@example.com"], "Coach")
    assert result == {"sent": 1, "failed": 1}
    assert len(sends) == 2
    assert sends[0]["idempotency_key"] != sends[1]["idempotency_key"]
    assert "&lt;Room &amp; &quot;Friends&quot;&gt;" in sends[0]["html_content"]
    assert "&lt;script&gt;" in sends[0]["html_content"]
    assert sends[0]["attachments"][0]["name"].endswith(".ics")


@pytest.mark.asyncio
async def test_owner_adds_guest_to_existing_room_and_retry_never_sends_twice(db, monkeypatch):
    uid = "TEST_invite_" + uuid4().hex[:10]
    email = "host-" + uuid4().hex[:10] + "@example.com"
    guest = "steve@example.com"
    db.users.insert_one({
        "user_id": uid, "email": email, "name": "Host", "subscription_tier": "pro",
        "subscription_status": "active", "trial_expires_at": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    token = jwt.encode(
        {"user_id": uid, "email": email,
         "exp": int(datetime.now(timezone.utc).timestamp()) + 3600},
        os.environ["JWT_SECRET"], algorithm="HS256",
    )
    url = os.environ["REACT_APP_BACKEND_URL"] + "/api/scheduled-rooms"
    headers = {"Authorization": f"Bearer {token}"}
    response = requests.post(url, headers=headers, json={
        "name": "Tuesday follow-up", "privacy": "private",
        "recurrence": {"kind": "weekly", "days_of_week": [1], "start_local_time": "09:00",
                       "timezone": "America/Chicago", "duration_minutes": 60,
                       "first_date": "2099-01-01", "end_date": "2099-03-31"},
        "invitees": [],
    }, timeout=25)
    assert response.status_code == 200, response.text
    room_id = response.json()["scheduled_room"]["id"]
    try:
        hidden = requests.get(url + f"/{room_id}/ics", timeout=15)
        assert hidden.status_code == 404  # private calendar details are owner/invitee only
        owner_ics = requests.get(url + f"/{room_id}/ics", headers=headers, timeout=15)
        assert owner_ics.status_code == 200
        # The local harness has no email provider, so we must not claim a send.
        first = requests.post(url + f"/{room_id}/invite", headers=headers,
                              json={"emails": [guest]}, timeout=25)
        assert first.status_code == 200, first.text
        assert first.json()["sent"] == 0
        assert first.json()["failed"] == 1
        assert db.scheduled_rooms.find_one({"id": room_id})["invitees"][0]["email"] == guest
        assert db.scheduled_room_invite_deliveries.count_documents({"room_id": room_id}) == 1

        # Simulate a recovered provider on a retry. Only the owner can do this.
        calls = []
        def fake_send(room, recipients, owner_name):
            calls.extend(recipients)
            return {"sent": 1, "failed": 0}
        monkeypatch.setattr(rooms, "send_invite_emails", fake_send)
        room = await rooms.db.scheduled_rooms.find_one({"id": room_id}, {"_id": 0})
        retry = await rooms._deliver_room_invites(room, [guest], "Host")
        assert retry["sent"] == 1
        assert calls == [guest]
        again = await rooms._deliver_room_invites(room, [guest], "Host")
        assert again["already_invited"] == 1
        assert calls == [guest]
        assert len(db.scheduled_rooms.find_one({"id": room_id})["invitees"]) == 1

        bad = requests.post(url + f"/{room_id}/invite", headers=headers,
                            json={"emails": ["not an email"]}, timeout=15)
        assert bad.status_code == 422
        anonymous = requests.post(url + f"/{room_id}/invite",
                                  json={"emails": ["other@example.com"]}, timeout=15)
        assert anonymous.status_code == 401
    finally:
        db.users.delete_one({"user_id": uid})
        db.scheduled_rooms.delete_one({"id": room_id})
        db.sprints.delete_many({"room_id": room_id})
        db.scheduled_room_invite_deliveries.delete_many({"room_id": room_id})

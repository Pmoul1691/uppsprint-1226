"""Real disposable Mongo + isolated ASGI routes. Calendly is always mocked."""
import asyncio
from copy import deepcopy
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from motor.motor_asyncio import AsyncIOMotorClient

from routes import coaching_week as week, mentor_schedule as schedule
from services import mentor_calendly as provider
from test_coaching_week import pilot

HOST = "https://api.calendly.com/users/host"
TYPE = "https://api.calendly.com/event_types/mentor"
EVENT = "https://api.calendly.com/scheduled_events/first"
INVITEE = EVENT + "/invitees/member"
URL = "https://calendly.com/mentor/dedicated"
TIME = "2026-11-29T10:00:00+00:00"


def exercise(pilot, db, monkeypatch, scenario):
    async def run():
        mongo = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
        database = mongo[db.name]
        ids, org, _ = pilot
        async def user(request):
            return await database.users.find_one({"user_id": ids[request.headers["x-role"]]})
        async def no_admin(request):
            raise HTTPException(403)
        monkeypatch.setattr(week, "_db", database)
        monkeypatch.setattr(week, "_get_user", user)
        monkeypatch.setattr(week, "_verify_admin", no_admin)
        coach = await database.users.find_one({"user_id": ids["coach"]})
        member = await database.users.find_one({"user_id": ids["member"]})
        event = {"uri": EVENT, "event_type": TYPE, "event_memberships": [{"user": HOST}],
                 "status": "active", "start_time": TIME, "end_time": TIME, "updated_at": TIME,
                 "location": {"join_url": "https://private.example/join"}, "meeting_notes_plain": "PRIVATE"}
        invitee = {"uri": INVITEE, "event": EVENT, "email": member["email"],
                   "status": "active", "updated_at": TIME, "questions_and_answers": ["SECRET"],
                   "cancel_url": "https://private.example/cancel"}
        payload = {
            "host": {"uri": HOST, "email": coach["email"]},
            "type": {"uri": TYPE, "kind": "solo", "profile": {"owner": HOST}, "scheduling_url": URL},
            "events": [event], "invitees": [invitee],
        }
        async def read(path):
            if path == "/users/me":
                return {"resource": payload["host"]}
            if path.startswith("/event_types?"):
                return {"collection": [payload["type"]]}
            if path == "/event_types/mentor":
                return {"resource": payload["type"]}
            if path.startswith("/scheduled_events?"):
                return {"collection": deepcopy(payload["events"])}
            if "/invitees?" in path:
                return {"collection": deepcopy(payload["invitees"])}
            raise AssertionError(path)
        mocked = AsyncMock(side_effect=read)
        monkeypatch.setattr(provider, "provider", mocked)
        app = FastAPI()
        app.include_router(schedule.router)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            async def call(role, method, path, **kwargs):
                return await client.request(method, "/api/coaching-week/mentors" + path,
                                            headers={"x-role": role}, **kwargs)
            try:
                await scenario(call, database, ids, org, payload, mocked, member)
            finally:
                for name in ("mentor_settings", "mentor_appointments", "mentor_sync_checks",
                             "mentor_sync_locks", "mentor_participation"):
                    await database[name].delete_many({"organization_id": org})
                mongo.close()
    asyncio.run(run())


async def authorize(call):
    assert (await call("coach", "PUT", "/settings", json={"calendly_url": URL})).status_code == 200
    response = await call("coach", "POST", "/calendly/authorize")
    assert response.status_code == 200, response.text


def test_authorization_requires_mentor_identity_and_owned_dedicated_event(pilot, db, monkeypatch):
    async def scenario(call, database, ids, org, data, mocked, member):
        await call("coach", "PUT", "/settings", json={"calendly_url": URL})
        for role in ("member", "leader", "other", "outsider"):
            assert (await call(role, "POST", "/calendly/authorize")).status_code == 403
        original = data["host"]["email"]
        data["host"]["email"] = "someone-else@example.test"
        assert (await call("coach", "POST", "/calendly/authorize")).status_code == 403
        data["host"]["email"] = original
        data["type"]["profile"]["owner"] = "https://api.calendly.com/users/other"
        assert (await call("coach", "POST", "/calendly/authorize")).status_code == 403
        data["type"]["profile"]["owner"] = HOST
        data["type"]["scheduling_url"] = "https://calendly.com/mentor/research"
        assert (await call("coach", "POST", "/calendly/authorize")).status_code == 403
        mocked.reset_mock()
        assert (await call("member", "POST", f"/{ids['coach']}/sync")).status_code == 409
        mocked.assert_not_awaited()
    exercise(pilot, db, monkeypatch, scenario)


def test_verified_lifecycle_idempotency_privacy_and_revocation(pilot, db, monkeypatch):
    async def scenario(call, database, ids, org, data, mocked, member):
        await authorize(call)
        mentor_id = ids["coach"]
        await call("member", "POST", f"/{mentor_id}/booking")
        before = (await call("member", "GET", "/schedule")).json()["mentors"][0]
        assert before["requested"] and before["appointments"] == []
        response = await call("member", "POST", f"/{mentor_id}/sync")
        assert response.status_code == 200, response.text
        assert (await call("member", "POST", f"/{mentor_id}/sync")).status_code == 429
        config = await database.mentor_settings.find_one({"mentor_id": mentor_id})
        await provider.sync_member(org, mentor_id, member, config)
        assert await database.mentor_appointments.count_documents({}) == 1
        row = await database.mentor_appointments.find_one({})
        assert row["state"] == "booked"
        assert not any(s in str(row) for s in ("SECRET", "PRIVATE", "private.example", member["email"], "questions"))
        # A provider-confirmed reschedule changes the old appointment, not a browser click.
        data["invitees"][0].update(status="canceled", rescheduled=True, updated_at="2026-11-29T11:00:00Z")
        await provider.sync_member(org, mentor_id, member, config)
        states = (await call("member", "GET", "/schedule")).json()["mentors"][0]["appointments"]
        assert states[0]["state"] == "rescheduled" and states[0]["previous_time"]
        data["invitees"][0].update(status="active", rescheduled=False, old_invitee="old", updated_at="2026-11-29T12:00:00Z")
        await provider.sync_member(org, mentor_id, member, config)
        assert (await database.mentor_appointments.find_one({}))["state"] == "rescheduled"
        data["invitees"][0].update(status="canceled", rescheduled=False, updated_at="2026-11-29T13:00:00Z")
        await provider.sync_member(org, mentor_id, member, config)
        stale = deepcopy(data["invitees"][0])
        data["invitees"][0].update(status="active", updated_at=TIME)
        await provider.sync_member(org, mentor_id, member, config)
        assert (await database.mentor_appointments.find_one({}))["state"] == "canceled"
        data["invitees"][0] = stale
        leader = (await call("leader", "GET", "/schedule")).json()
        assert leader["participation"]["verified_bookings"] == {"booked": 0, "canceled": 1, "rescheduled": 0}
        assert not any(s in str(leader) for s in (TIME, member["email"], "SECRET", "PRIVATE", EVENT, URL))
        assert (await call("other", "GET", "/schedule")).json()["mentors"] == []
        await database.partner_assignments.update_many({"organization_id": org}, {"$set": {"status": "inactive"}})
        assert (await call("member", "GET", "/schedule")).json()["mentors"] == []
        assert (await call("other", "POST", f"/{mentor_id}/sync")).status_code == 403
        assert (await call("leader", "GET", "/schedule")).json()["participation"]["verified_bookings"]["canceled"] == 0
        await call("coach", "DELETE", "/calendly/authorize")
        mocked.reset_mock()
        assert (await call("member", "POST", f"/{mentor_id}/sync")).status_code == 403
        mocked.assert_not_awaited()
    exercise(pilot, db, monkeypatch, scenario)


def test_reschedule_pair_counts_the_new_appointment_only_and_retries_keep_it_unique(pilot, db, monkeypatch):
    async def scenario(call, database, ids, org, data, mocked, member):
        await authorize(call)
        data["invitees"][0].update(status="canceled", rescheduled=True,
                                   new_invitee="https://api.calendly.com/scheduled_events/second/invitees/member")
        second = deepcopy(data["events"][0])
        second.update(uri="https://api.calendly.com/scheduled_events/second",
                      start_time="2026-12-01T12:00:00Z", end_time="2026-12-01T13:00:00Z")
        data["events"].append(second)
        second_invitee = deepcopy(data["invitees"][0])
        second_invitee.update(uri=second["uri"] + "/invitees/member", event=second["uri"],
                               status="active", rescheduled=False, old_invitee=INVITEE, new_invitee=None)
        data["invitees"].append(second_invitee)
        config = await database.mentor_settings.find_one({"mentor_id": ids["coach"]})
        for _ in range(2):
            await provider.sync_member(org, ids["coach"], member, config)
        assert await database.mentor_appointments.count_documents({}) == 2
        totals = (await call("leader", "GET", "/schedule")).json()["participation"]["verified_bookings"]
        assert totals == {"booked": 0, "canceled": 0, "rescheduled": 1}
        data["invitees"][1].update(status="canceled", updated_at="2026-11-29T13:00:00Z")
        # Event and invitee versions must both be checked, not just max(version).
        data["events"][1]["updated_at"] = "2026-11-29T14:00:00Z"
        await provider.sync_member(org, ids["coach"], member, config)
        data["invitees"][1].update(status="active", updated_at=TIME)
        await provider.sync_member(org, ids["coach"], member, config)
        totals = (await call("leader", "GET", "/schedule")).json()["participation"]["verified_bookings"]
        assert totals == {"booked": 0, "canceled": 1, "rescheduled": 0}
        # Provider failure cannot turn a confirmed booking back into a request.
        checked = (await call("member", "GET", "/schedule")).json()["mentors"][0]["checked_at"]
        mocked.side_effect = HTTPException(502, "Calendly unavailable")
        response = await call("member", "POST", f"/{ids['coach']}/sync")
        assert response.status_code == 502
        mentor = (await call("member", "GET", "/schedule")).json()["mentors"][0]
        assert mentor["checked_at"] == checked and len(mentor["appointments"]) == 2
        await call("coach", "DELETE", "/calendly/authorize")
        mentor = (await call("member", "GET", "/schedule")).json()["mentors"][0]
        assert mentor["appointments"] == [] and not mentor["sync_enabled"]
    exercise(pilot, db, monkeypatch, scenario)


@pytest.mark.parametrize("invalid", ["host", "event_type", "invitee_email", "invitee_event", "revoke_inflight", "revoke_consent"])
def test_unowned_mismatched_and_revoked_results_never_publish(pilot, db, monkeypatch, invalid):
    async def scenario(call, database, ids, org, data, mocked, member):
        await authorize(call)
        if invalid == "host":
            data["events"][0]["event_memberships"] = [{"user": "other"}]
        elif invalid == "event_type":
            data["events"][0]["event_type"] = "other"
        elif invalid == "invitee_email":
            data["invitees"][0]["email"] = "other@example.test"
        elif invalid == "invitee_event":
            data["invitees"][0]["event"] = "other"
        else:
            original = mocked.side_effect
            async def revoke(path):
                result = await original(path)
                if "/invitees?" in path:
                    if invalid == "revoke_inflight":
                        await database.partner_assignments.update_many({"organization_id": org}, {"$set": {"status": "inactive"}})
                    else:
                        await call("coach", "DELETE", "/calendly/authorize")
                return result
            mocked.side_effect = revoke
        response = await call("member", "POST", f"/{ids['coach']}/sync")
        assert response.status_code == (403 if invalid.startswith("revoke") else 200), response.text
        assert await database.mentor_appointments.count_documents({}) == 0
    exercise(pilot, db, monkeypatch, scenario)

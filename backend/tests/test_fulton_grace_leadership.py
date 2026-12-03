"""Listed Fulton Grace agents become Leadership (and get email) once, in Fulton Grace only."""
import asyncio

from services.fulton_grace_access import LEADERSHIP, OWNER, leadership_email

ORG = "partner_org_fulton_grace"


def test_list_is_exact_fulton_grace_addresses():
    assert len(LEADERSHIP) == 7
    assert all(e == e.lower() and e.endswith("@fultongrace.com") for e in LEADERSHIP)
    assert leadership_email(" TJ@FultonGrace.com ")
    assert not leadership_email("tj@fultongrace.co")
    assert not leadership_email("jon.christens@fultongraace.com")
    assert not leadership_email(OWNER)


def test_admit_grants_leadership_once_and_never_revives_removed(db):
    from motor.motor_asyncio import AsyncIOMotorClient
    from services.brokerage_programs import bootstrap_fulton_grace
    from services.fulton_grace_access import record_verified_login, resolve_access
    name = db.name + "_fg_leaders"

    async def exercise():
        client = AsyncIOMotorClient("mongodb://127.0.0.1:27017")
        database = client[name]
        try:
            await bootstrap_fulton_grace(database)
            leader = {"user_id": "fg-leader", "email": "Kim@FultonGrace.com"}
            agent = {"user_id": "fg-agent", "email": "agent@fultongrace.com"}
            await database.users.insert_many([dict(leader), dict(agent)])
            await record_verified_login(database, leader, True)
            await record_verified_login(database, agent, True)
            role = lambda uid: database.partner_memberships.find_one(
                {"organization_id": ORG, "user_id": uid})
            assert (await role("fg-leader"))["role"] == "admin"
            assert (await role("fg-agent"))["role"] == "member"
            # Leadership also gets email (People) switched on; other agents do not.
            people = lambda uid: database.users.find_one({"user_id": uid})
            assert (await people("fg-leader")).get("enable_people") is True
            assert not (await people("fg-agent")).get("enable_people")
            # Switched on once: turning it off later sticks.
            await database.users.update_one({"user_id": "fg-leader"}, {"$set": {"enable_people": False}})
            await record_verified_login(database, leader, True)
            assert (await people("fg-leader")).get("enable_people") is False

            # A Leadership change made later in the app sticks.
            await database.partner_memberships.update_one(
                {"user_id": "fg-leader"}, {"$set": {"role": "mentor"}})
            await record_verified_login(database, leader, True)
            assert (await role("fg-leader"))["role"] == "mentor"

            # An agent who already joined before the list is promoted on next visit.
            joan = {"user_id": "fg-joan", "email": "joan@fultongrace.com"}
            await database.users.insert_one(dict(joan))
            await database.verified_login_emails.insert_one({"_id": "fg-joan", "email_hash": __import__(
                "hashlib").sha256(b"joan@fultongrace.com").hexdigest()})
            await database.partner_memberships.insert_one(
                {"_id": "fulton-domain:fg-joan", "organization_id": ORG, "user_id": "fg-joan",
                 "role": "member", "status": "active"})

            class Req:  # main-site request
                headers = {"host": "upsprint.io"}
            try:
                await resolve_access(database, dict(joan), Req())
            except Exception:
                pass  # Only the membership side effect matters here.
            assert (await role("fg-joan"))["role"] == "admin"
            assert (await people("fg-joan")).get("enable_people") is True

            # Removed access is never revived by the list.
            adam = {"user_id": "fg-adam", "email": "adam@fultongrace.com"}
            await database.users.insert_one(dict(adam))
            await database.partner_memberships.insert_one(
                {"_id": "fulton-domain:fg-adam", "organization_id": ORG, "user_id": "fg-adam",
                 "role": "member", "status": "removed"})
            await record_verified_login(database, adam, True)
            saved = await role("fg-adam")
            assert saved["status"] == "removed" and saved["role"] == "member"
            assert not (await people("fg-adam")).get("enable_people")

            # Leadership is scoped to Fulton Grace: no other org or platform admin flag.
            assert await database.partner_memberships.count_documents(
                {"user_id": "fg-leader", "organization_id": {"$ne": ORG}}) == 0
            assert not (await database.users.find_one({"user_id": "fg-leader"})).get("is_admin")
        finally:
            await client.drop_database(name)
            client.close()

    asyncio.run(exercise())

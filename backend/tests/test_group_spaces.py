"""HTTP coverage against the disposable, local-only test server."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import jwt
import pytest
import requests

pytestmark = pytest.mark.usefixtures("local_test_server")
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")


def headers(uid):
    token = jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                       os.environ["JWT_SECRET"], algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def api(path, uid=None, method="get", **kwargs):
    return getattr(requests, method)(BASE + "/api/group-spaces" + path,
                                    headers=headers(uid) if uid else {}, timeout=20, **kwargs)


@pytest.fixture
def group(db):
    prefix = "TEST_group_" + uuid.uuid4().hex[:10]
    people = {key: f"{prefix}_{key}" for key in ("admin", "leader", "one", "two", "outside")}
    db.users.insert_many([{
        "user_id": uid, "name": key.title(), "email": uid + "@example.com",
        "is_admin": key == "admin", "subscription_status": "active", "subscription_tier": "pro",
    } for key, uid in people.items()])
    spaces = [prefix + "_rg", prefix + "_sober"]
    db.partner_organizations.insert_many([
        {"organization_id": oid, "slug": oid.lower().replace("_", "-"), "name": label,
         "status": "active", "group_space_enabled": True, "timezone": "America/Chicago",
         "complimentary_pro": False}
        for oid, label in zip(spaces, ("Test RG", "Test Sober"))
    ])
    for oid, keys in zip(spaces, (("leader", "one", "two"), ("outside",))):
        db.partner_memberships.insert_many([{
            "organization_id": oid, "user_id": people[key], "status": "active",
            "role": "admin" if key == "leader" else "member",
        } for key in keys])
    ids = {key: f"{prefix}_c_{key}" for key in ("one", "two", "private", "outside")}
    db.commitments.insert_many([{
        "id": cid, "user_id": people["one" if key == "private" else key],
        "title": "Private action" if key == "private" else "Call " + key,
        "description": "PRIVATE NOTES", "completed": False, "created_at": datetime.now(timezone.utc).isoformat(),
    } for key, cid in ids.items()])
    yield people, spaces, ids
    db.group_space_commitments.delete_many({"space_id": {"$in": spaces}})
    db.commitments.delete_many({"user_id": {"$in": list(people.values())}})
    db.partner_code_redemptions.delete_many({"organization_id": {"$in": spaces}})
    db.partner_memberships.delete_many({"$or": [
        {"organization_id": {"$in": spaces}}, {"user_id": {"$in": list(people.values())}},
    ]})
    db.partner_organizations.delete_many({"organization_id": {"$in": spaces}})
    db.users.delete_many({"user_id": {"$in": list(people.values())}})


def week_start():
    today = datetime.now(ZoneInfo("America/Chicago")).date()
    return (today - timedelta(days=today.weekday())).isoformat()


@pytest.fixture
def sober_link_space(group, db):
    people, _, _ = group
    response = api("/setup", people["admin"], "post")
    assert response.status_code == 200, response.text
    org = db.partner_organizations.find_one({"slug": "sober-productivity-group"})
    return people, org["organization_id"]


def test_sober_link_join_requires_login_and_explicit_membership(sober_link_space, db):
    people, oid = sober_link_space
    assert api(f"/{oid}/join", method="post").status_code == 401
    assert api(f"/{oid}/week", people["one"]).status_code == 403
    assert oid not in [s["space_id"] for s in api("", people["one"]).json()["spaces"]]
    before = db.users.find_one({"user_id": people["one"]})
    response = api(f"/{oid}/join", people["one"], "post", json={"role": "admin"})
    assert response.status_code == 200, response.text
    membership = db.partner_memberships.find_one({"organization_id": oid, "user_id": people["one"]})
    assert membership["role"] == "member"
    assert membership["source"] == "group_space_link"
    week = api(f"/{oid}/week", people["one"]).json()
    assert week["is_member"] is True
    assert week["can_manage"] is False
    assert week["space"]["link_join_enabled"] is True
    assert all(not m["commitments"] for m in week["members"])
    after = db.users.find_one({"user_id": people["one"]})
    for field in ("subscription_status", "subscription_tier", "trial_expires_at", "partner_complimentary_grants"):
        assert before.get(field) == after.get(field)
    assert db.group_space_commitments.count_documents({"space_id": oid, "user_id": people["one"]}) == 0
    # Reload/list membership survives without a code.
    assert next(s for s in api("", people["one"]).json()["spaces"] if s["space_id"] == oid)["is_member"]
    assert api(f"/{oid}/invite", people["one"]).status_code == 403


def test_sober_join_retries_preserve_existing_roles(sober_link_space, db):
    people, oid = sober_link_space
    for role in ("member", "mentor", "admin"):
        db.partner_memberships.update_one(
            {"organization_id": oid, "user_id": people["one"]},
            {"$set": {"status": "active", "role": role}}, upsert=True)
        for _ in range(2):
            assert api(f"/{oid}/join", people["one"], "post").status_code == 200
        assert db.partner_memberships.find_one({"organization_id": oid, "user_id": people["one"]})["role"] == role
    assert db.partner_memberships.count_documents({"organization_id": oid, "user_id": people["one"]}) == 1


# Sober Founders members receive indefinite Pro without altering Stripe billing.
@pytest.mark.parametrize("paid", [False, True])
def test_sober_link_join_gives_free_pro_and_keeps_billing(sober_link_space, db, paid):
    people, oid = sober_link_space
    uid = people["one"]
    fields = {
        "subscription_status": "active" if paid else "expired",
        "subscription_tier": "pro",
        "trial_expires_at": "2020-01-01T00:00:00+00:00",
    }
    if paid:
        fields.update(stripe_subscription_id="sub_preserved_sober", stripe_customer_id="cus_preserved_sober")
    db.users.update_one({"user_id": uid}, {"$set": fields})
    before = db.users.find_one({"user_id": uid})
    assert api("", uid).status_code == 200
    for _ in range(2):
        joined = api(f"/{oid}/join", uid, "post")
        assert joined.status_code == 200, joined.text
    me = requests.get(BASE + "/api/auth/me", headers=headers(uid), timeout=20)
    assert me.status_code == 200, me.text
    assert me.json()["entitlements"]["pro"] is True
    assert me.json()["requires_checkout"] is False
    membership = db.partner_memberships.find_one({"organization_id": oid, "user_id": uid})
    assert membership["status"] == "active" and membership["source"] == "group_space_link"
    if paid:
        assert api(f"/{oid}/week", uid).json()["space"]["name"] == "Sober Founders"
    after = db.users.find_one({"user_id": uid})
    for field in ("subscription_status", "subscription_tier", "trial_expires_at",
                  "stripe_subscription_id", "stripe_customer_id", "partner_complimentary_grants"):
        assert after.get(field) == before.get(field)
    # Removing membership never changes the member's own billing entitlement.
    db.partner_memberships.update_one({"organization_id": oid, "user_id": uid},
                                     {"$set": {"status": "inactive"}})
    me = requests.get(BASE + "/api/auth/me", headers=headers(uid), timeout=20).json()
    assert me["entitlements"]["pro"] is paid
    assert api(f"/{oid}/join", uid, "post").status_code == 409


def test_sober_setup_fills_missing_defaults_but_keeps_admin_settings(sober_link_space, db):
    # D2: setup/startup only fills absent fields; it never overwrites an
    # administrator's change such as turning complimentary Pro off.
    people, oid = sober_link_space
    original = db.partner_organizations.find_one({"organization_id": oid})
    try:
        db.partner_organizations.update_one({"organization_id": oid}, {
            "$set": {"name": "Sober Productivity Group", "complimentary_pro": False},
            "$unset": {"logo_url": ""},
        })
        members = list(db.partner_memberships.find({"organization_id": oid}))
        assert api("/setup", people["admin"], "post").status_code == 200
        org = db.partner_organizations.find_one({"organization_id": oid})
        assert org["name"] == "Sober Productivity Group"
        assert org["complimentary_pro"] is False
        assert org["logo_url"] == "/brands/sober-founders.png"
        assert list(db.partner_memberships.find({"organization_id": oid})) == members
        assert db.partner_organizations.count_documents({"slug": "sober-productivity-group"}) == 1
    finally:
        db.partner_organizations.replace_one({"organization_id": oid}, original)


def test_sober_room_catalogue_and_join_are_membership_restricted(sober_link_space, db):
    people, oid = sober_link_space
    def rooms(uid):
        response = requests.get(BASE + "/api/live-rooms", headers=headers(uid), timeout=20)
        assert response.status_code == 200, response.text
        return {room["key"] for room in response.json()["rooms"]}
    assert "sober-founders" not in rooms(people["one"])
    assert api(f"/{oid}/join", people["one"], "post").status_code == 200
    assert "sober-founders" in rooms(people["one"])
    assert "sober-founders" not in rooms(people["two"])
    # Rejection must happen before any LiveKit token can be minted.
    response = requests.post(BASE + "/api/live-rooms/sober-founders/join",
                             headers=headers(people["two"]), json={"media": "audio", "commitments": ["Work"]}, timeout=20)
    assert response.status_code == 403
    db.partner_memberships.update_one({"organization_id": oid, "user_id": people["one"]},
                                     {"$set": {"status": "inactive"}})
    assert "sober-founders" not in rooms(people["one"])
    response = requests.post(BASE + "/api/live-rooms/sober-founders/join",
                             headers=headers(people["one"]), json={"media": "audio", "commitments": ["Work"]}, timeout=20)
    assert response.status_code == 403
    db.partner_memberships.update_one({"organization_id": oid, "user_id": people["one"]},
                                     {"$set": {"status": "active"}})
    db.partner_organizations.update_one({"organization_id": oid}, {"$set": {"status": "archived"}})
    try:
        assert "sober-founders" not in rooms(people["one"])
    finally:
        db.partner_organizations.update_one({"organization_id": oid}, {"$set": {"status": "active"}})


def test_sober_removed_members_cannot_rejoin_by_link(sober_link_space, db):
    people, oid = sober_link_space
    db.partner_memberships.insert_one({
        "organization_id": oid, "user_id": people["one"], "role": "member", "status": "inactive",
    })
    assert api(f"/{oid}/join", people["one"], "post").status_code == 409
    assert api(f"/{oid}/week", people["one"]).status_code == 403
    assert db.partner_memberships.find_one({"organization_id": oid, "user_id": people["one"]})["status"] == "inactive"


def test_sober_archived_or_disabled_space_cannot_be_joined(sober_link_space, db):
    people, oid = sober_link_space
    for field, value, original in (("status", "archived", "active"), ("group_space_enabled", False, True)):
        try:
            db.partner_organizations.update_one({"organization_id": oid}, {"$set": {field: value}})
            assert api(f"/{oid}/join", people["one"], "post").status_code == 404
        finally:
            db.partner_organizations.update_one({"organization_id": oid}, {"$set": {field: original}})
    assert db.partner_memberships.count_documents({"organization_id": oid, "user_id": people["one"]}) == 0


def test_sober_admin_invites_use_link_without_code(sober_link_space):
    people, oid = sober_link_space
    result = api(f"/{oid}/invite", people["admin"])
    assert result.status_code == 200, result.text
    assert result.json() == {"joining_method": "link", "join_path": f"/group-spaces/{oid}"}


def share(oid, cid, uid, shared=True, start=None):
    return api(f"/{oid}/commitments/{cid}", uid, "put",
               json={"shared": shared, "week_start": start or week_start()})


def test_only_members_see_space_and_private_actions_never_leak(group):
    people, (rg, sober), ids = group
    assert api("").status_code == 401
    listed = api("", people["one"]).json()
    assert [s["space_id"] for s in listed["spaces"]] == [rg]
    assert api(f"/{sober}/week", people["one"]).status_code == 403
    assert api(f"/{rg}/week", people["outside"]).status_code == 403
    assert share(rg, ids["one"], people["one"]).status_code == 200
    result = api(f"/{rg}/week", people["two"]).json()
    one = next(m for m in result["members"] if m["user_id"] == people["one"])
    assert [c["id"] for c in one["commitments"]] == [ids["one"]]
    assert "Private action" not in str(result)
    assert "PRIVATE NOTES" not in str(result)
    assert "@example.com" not in str(result)
    assert all(m["user_id"] != people["outside"] for m in result["members"])
    assert not next(m for m in result["members"] if m["is_self"])["commitments"]


def test_cannot_share_others_work_or_bypass_membership(group):
    people, (rg, sober), ids = group
    assert share(rg, ids["one"], people["two"]).status_code == 404
    assert share(sober, ids["one"], people["one"]).status_code == 403
    assert share(rg, ids["one"], people["admin"]).status_code == 403
    assert api(f"/{rg}/join", people["one"], "post").status_code == 403
    assert api("/setup", people["one"], "post").status_code == 403
    assert api(f"/{rg}/invite", people["one"]).status_code == 403


def test_current_status_comes_from_original_and_unshare_keeps_work(group, db):
    people, (rg, _), ids = group
    assert share(rg, ids["one"], people["one"]).status_code == 200
    completed = requests.put(BASE + f"/api/commitments/{ids['one']}",
                             headers=headers(people["one"]), json={"completed": True}, timeout=20)
    assert completed.status_code == 200, completed.text
    result = api(f"/{rg}/week", people["two"]).json()
    row = next(m for m in result["members"] if m["user_id"] == people["one"])["commitments"][0]
    assert row["completed"] is True
    assert share(rg, ids["one"], people["one"], False).status_code == 200
    assert db.commitments.find_one({"id": ids["one"]})["completed"] is True
    assert not next(m for m in api(f"/{rg}/week", people["two"]).json()["members"]
                    if m["user_id"] == people["one"])["commitments"]


def test_removal_and_archival_revoke_visibility(group, db):
    people, (rg, _), ids = group
    assert share(rg, ids["one"], people["one"]).status_code == 200
    db.partner_memberships.update_one({"organization_id": rg, "user_id": people["one"]},
                                      {"$set": {"status": "inactive"}})
    assert api(f"/{rg}/week", people["one"]).status_code == 403
    assert all(m["user_id"] != people["one"] for m in api(f"/{rg}/week", people["two"]).json()["members"])
    db.partner_organizations.update_one({"organization_id": rg}, {"$set": {"status": "archived"}})
    assert api(f"/{rg}/week", people["two"]).status_code == 404


def test_week_boundary_and_retries_are_scoped_and_idempotent(group, db):
    people, (rg, _), ids = group
    past = (datetime.fromisoformat(week_start()).date() - timedelta(days=7)).isoformat()
    assert share(rg, ids["one"], people["one"], start=past).status_code == 409
    assert api(f"/{rg}/week?week_start=not-a-date", people["one"]).status_code == 422
    tuesday = (datetime.fromisoformat(week_start()).date() + timedelta(days=1)).isoformat()
    assert api(f"/{rg}/week?week_start={tuesday}", people["one"]).status_code == 422
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(lambda _: share(rg, ids["one"], people["one"]), range(8)))
    assert all(r.status_code == 200 for r in responses)
    assert db.group_space_commitments.count_documents({"space_id": rg}) == 1
    previous = api(f"/{rg}/week?week_start={past}", people["two"]).json()
    assert all(not m["commitments"] for m in previous["members"])


def test_member_join_code_uses_existing_redemption_without_billing_change(group, db):
    people, (rg, _), _ = group
    invitation = api(f"/{rg}/invite", people["leader"])
    assert invitation.status_code == 200, invitation.text
    data = invitation.json()
    assert "admin" not in data["code"]
    assert set(data) == {"code", "expires_at", "remaining_uses", "join_path"}
    before = db.users.find_one({"user_id": people["outside"]})
    # Reusing a coaching organization must not grant complimentary billing just
    # because its pre-existing partner program is configured to do so.
    db.partner_organizations.update_one({"organization_id": rg}, {"$set": {"complimentary_pro": True}})
    joined = requests.post(BASE + "/api/partner-organizations/codes/redeem",
                           headers=headers(people["outside"]),
                           json={"code": data["code"], "membership_only": True}, timeout=20)
    assert joined.status_code == 200, joined.text
    assert api(f"/{rg}/week", people["outside"]).status_code == 200
    after = db.users.find_one({"user_id": people["outside"]})
    assert after["subscription_status"] == before["subscription_status"]
    assert after["subscription_tier"] == before["subscription_tier"]
    assert "partner_complimentary_grants" not in after


def test_setup_reuses_spaces_and_never_changes_billing_or_existing_roles(group, db):
    people, _, _ = group
    for _ in range(2):
        result = api("/setup", people["admin"], "post")
        assert result.status_code == 200, result.text
    for slug in ("rg-group", "sober-productivity-group"):
        assert db.partner_organizations.count_documents({"slug": slug}) == 1
        org = db.partner_organizations.find_one({"slug": slug})
        assert org["group_space_enabled"] is True
        assert org["complimentary_pro"] is (slug == "sober-productivity-group")
        if slug == "sober-productivity-group":
            assert org["name"] == "Sober Founders"
        assert db.partner_memberships.count_documents({
            "organization_id": org["organization_id"], "user_id": people["admin"],
        }) == 1
    assert "partner_complimentary_grants" not in db.users.find_one({"user_id": people["admin"]})


def test_pilot_organization_is_reused_without_replacing_its_members(group, db):
    people, (rg, _), _ = group
    original = db.coaching_week_settings.find_one({"_id": "rg-weekly-coaching-pilot"})
    before = list(db.partner_memberships.find({"organization_id": rg}, {"_id": 0}))
    db.coaching_week_settings.replace_one(
        {"_id": "rg-weekly-coaching-pilot"},
        {"_id": "rg-weekly-coaching-pilot", "organization_id": rg, "enabled": True}, upsert=True)
    try:
        assert api("/setup", people["admin"], "post").status_code == 200
        for member in before:
            assert db.partner_memberships.find_one({
                "organization_id": rg, "user_id": member["user_id"],
            })["role"] == member["role"]
        assert db.partner_organizations.find_one({"organization_id": rg})["name"] == "Test RG"
    finally:
        if original:
            db.coaching_week_settings.replace_one({"_id": original["_id"]}, original)
        else:
            db.coaching_week_settings.delete_one({"_id": "rg-weekly-coaching-pilot"})


def test_code_rotation_revokes_previous_code_and_group_join_rejects_privileged_codes(group):
    people, (rg, _), _ = group
    old = api(f"/{rg}/invite", people["leader"]).json()["code"]
    rotated = requests.post(BASE + f"/api/partner-organizations/{rg}/monthly-codes/member/rotate",
                            headers=headers(people["leader"]), timeout=20)
    assert rotated.status_code == 200, rotated.text
    rejected = requests.post(BASE + "/api/partner-organizations/codes/redeem",
                             headers=headers(people["outside"]),
                             json={"code": old, "membership_only": True}, timeout=20)
    assert rejected.status_code == 400
    codes = requests.get(BASE + f"/api/partner-organizations/{rg}/monthly-codes",
                         headers=headers(people["leader"]), timeout=20).json()["codes"]
    admin_code = next(c["code"] for c in codes if c["role"] == "admin")
    rejected = requests.post(BASE + "/api/partner-organizations/codes/redeem",
                             headers=headers(people["outside"]),
                             json={"code": admin_code, "membership_only": True}, timeout=20)
    assert rejected.status_code == 400

"""Account-owned layout choices and multi-Circle reads, using only local Mongo."""
import uuid
import os
from pathlib import Path
import subprocess
from datetime import datetime, timedelta, timezone
import jwt
import pytest
from test_sprint_days import people, call


def test_card_layout_is_account_owned_and_patches_do_not_replace_other_cards(people, db):
    users, _ = people
    uid, other = users["one"], users["two"]
    path = "/api/circle-layer/card-preferences"
    assert call(path, uid).json() == {"states": {}}
    assert call(path, uid, "patch", json={"states": {
        "circle:first": True, "group:private-one": True, "card:circle-join": True,
    }}).status_code == 200
    assert call(path, uid, "patch", json={"states": {"circle:second": False}}).status_code == 200
    # A fresh authenticated HTTP request has no browser/localStorage state.
    states = call(path, uid).json()["states"]
    assert states == {"circle:first": True, "circle:second": False,
                      "group:private-one": True, "card:circle-join": True}
    assert call(path, other).json() == {"states": {}}
    assert call(path, uid, "patch", json={"states": {"circle:first": False}}).status_code == 200
    assert call(path, uid).json()["states"]["group:private-one"] is True
    assert db.user_preferences.count_documents({"user_id": uid, "kind": "card_layout"}) == 4
    assert call(path, uid, "patch", json={"states": {"preferences.$bad": True}}).status_code == 422
    assert call(path, uid, "patch", json={"states": {"circle:first": {}}}).status_code == 422


def test_member_can_read_each_circle_but_not_another_members_circle(people, db):
    users, org = people
    uid = users["one"]
    # Provision the existing organization using its unchanged sharing policy.
    first = call("/api/circle-layer/me", uid).json()["circle"]
    cids = [first["circle_id"]]
    for index in range(2):
        cid = "layout_" + uuid.uuid4().hex
        cids.append(cid)
        db.circles.insert_one({"circle_id": cid, "name": f"Layout Circle {index}",
                               "status": "active", "sharing_policy": "intentions"})
        db.circle_memberships.insert_one({"circle_id": cid, "user_id": uid, "status": "active"})
    listed = call("/api/circle-layer/boards", uid)
    assert listed.status_code == 200
    assert set(cids) <= {c["circle_id"] for c in listed.json()["circles"]}
    for cid in cids:
        response = call(f"/api/circle-layer/me?circle_id={cid}", uid)
        assert response.status_code == 200
        assert response.json()["circle"]["circle_id"] == cid
    denied = call(f"/api/circle-layer/me?circle_id={cids[-1]}", users["two"])
    assert denied.status_code == 403
    # An organization membership is still required even with a Circle membership.
    db.partner_memberships.update_one({"organization_id": org, "user_id": uid},
                                     {"$set": {"status": "inactive"}})
    assert call(f"/api/circle-layer/me?circle_id={cids[0]}", uid).status_code == 403


@pytest.mark.parametrize("width", [1280, 375])
def test_browser_layout_with_database_persistence(people, db, width):
    """Opt-in full browser journey; each width gets isolated real account data."""
    if os.environ.get("RUN_CARD_LAYOUT_BROWSER") != "1":
        pytest.skip("Set RUN_CARD_LAYOUT_BROWSER=1 with the frontend running.")
    from test_sprint_days import BASE, start
    users, _ = people
    uid = users["outside"]
    for index in range(3):
        cid = f"layout_{uid}_{index}"
        oid = f"layout_org_{uid}_{index}" if index < 2 else None
        if oid:
            db.partner_organizations.insert_one({"organization_id": oid, "slug": oid, "name": f"Layout private group {index}", "status": "active"})
            db.partner_memberships.insert_one({"organization_id": oid, "user_id": uid, "status": "active"})
        db.circles.insert_one({"circle_id": cid, "name": ["Layout Circle One", "Layout Circle Two", "Layout Circle Three"][index],
            "organization_id": oid, "status": "active", "kind": "circle",
            "layer_managed": True, "sharing_policy": "intentions", "invite_code": uuid.uuid4().hex})
        db.circle_memberships.insert_one({"circle_id": cid, "user_id": uid, "status": "active", "joined_at": "2026-01-01"})
    session = start(uid)
    assert session.status_code == 200, session.text
    env = {**os.environ, "CARD_LAYOUT_TEST_API_URL": BASE,
           "CARD_LAYOUT_TEST_TOKEN": jwt.encode({"user_id": uid, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
                                               os.environ["JWT_SECRET"], algorithm="HS256")}
    # Chromium's Nix wrapper supplies the runtime libraries.
    import shutil
    env["PLAYWRIGHT_CHROMIUM_PATH"] = shutil.which("chromium") or ""
    result = subprocess.run(["npx", "playwright", "test", "--config=playwright.auth.config.js",
                             "app-entry-routes.spec.js", "--grep", f"Member card layout:.*at {width}px"],
                            cwd=Path(__file__).resolve().parents[2] / "frontend",
                            env=env, capture_output=True, text=True, timeout=240)
    assert result.returncode == 0, result.stdout + result.stderr

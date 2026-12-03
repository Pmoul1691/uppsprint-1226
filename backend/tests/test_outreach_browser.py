"""Opt-in compiled-app journeys backed by real disposable local API/data."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import requests

import pytest

ROOT = Path(__file__).resolve().parents[2]
EMAILS = [f"outreach_preview_{n}@fultongrace.com" for n in range(4)]
pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_OUTREACH_BROWSER") != "1", reason="Opt-in compiled-browser journey")


@pytest.fixture(scope="module", autouse=True)
def preview_configuration():
    # db itself depends on server startup, so configure before requesting db.
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("OUTREACH_NOTES_MODE", "allowlist")
        patch.setenv("OUTREACH_NOTES_EMAILS", ",".join(EMAILS))
        patch.setenv("MEET_ROOM_LAYOUT_MODE", "allowlist")
        patch.setenv("MEET_ROOM_LAYOUT_EMAILS", ",".join(EMAILS))
        yield


@pytest.mark.parametrize("site,width,index", [
    ("upsprint", 1280, 0), ("upsprint", 390, 1),
    ("fultongrace", 1280, 2), ("fultongrace", 390, 3)])
def test_outreach_notes_real_persistence(site, width, index, request, monkeypatch):
    base = request.getfixturevalue("local_test_server")
    db = request.getfixturevalue("db")
    local_member_factory = request.getfixturevalue("local_member_factory")
    member = local_member_factory(email=EMAILS[index], enable_people=True,
                                  timezone="America/Chicago", name="Outreach preview member")
    outsider = local_member_factory(email=f"outreach_off_{index}@fultongrace.com", enable_people=True)
    flags = requests.get(base + "/api/me/features", headers=member["headers"], timeout=10)
    assert flags.status_code == 200
    assert flags.json()["features"]["outreach_notes"] is True
    assert flags.json()["features"]["meet_room_layout"] is True
    uid = member["user_id"]
    for user in (member, outsider):
        db.sprint_logs.insert_one({"user_id": user["user_id"], "completed": True,
            "duration_minutes": 30, "date": "2026-11-29", "created_at": "2026-11-29T18:00:00+00:00"})
    contacts = [{"user_id": uid, "id": f"{uid}_contact_{n}", "name": f"Contact {n:02}",
                 "company": "Example Realty", "email": f"contact{n}@example.test",
                 "phone": "+15555550100", "tags": ["Demo"], "notes": "Legacy contact note"}
                for n in range(24)]
    db.contacts.insert_many(contacts)
    db.commitments.insert_one({"user_id": uid, "id": uid + "_commit", "title": "Prepare the CMA",
        "description": "Legacy Commitment note", "completed": False, "priority": "medium",
        "google_sync_excluded": True, "created_at": "2026-11-28T12:00:00+00:00"})
    db.sprint_reflections.insert_one({"user_id": uid, "reflection_id": uid + "_reflection",
        "completion_event_id": uid + "_event", "text": "Legacy Sprint reflection",
        "created_at": "2026-11-29T18:00:00+00:00"})
    db.room_session_notes.insert_one({"user_id": uid, "id": uid + "_room_note",
        "text": "Legacy private Room note", "created_at": "2026-11-30T18:00:00+00:00"})
    if site == "fultongrace":
        for user in (member, outsider):
            db.verified_login_emails.insert_one({"_id": user["user_id"], "user_id": user["user_id"],
                "email_hash": hashlib.sha256(user["email"].encode()).hexdigest()})
            db.partner_memberships.insert_one({"organization_id": "partner_org_fulton_grace",
                "user_id": user["user_id"], "role": "member", "status": "active"})
    config = {"backend": base, "site": site, "width": width,
              "origin": f"https://{'fultongrace.' if site == 'fultongrace' else ''}upsprint.io",
              "chromium": shutil.which("chromium"), "token": member["token"],
              "outsiderToken": outsider["token"], "firstContact": contacts[0]["id"]}
    result = subprocess.run(["node", "frontend/tests/authenticated/outreach-browser.cjs"],
        input=json.dumps(config), cwd=ROOT, capture_output=True, text=True, timeout=240)
    assert result.returncode == 0, result.stdout + result.stderr
    assert db.contact_activities.count_documents({"user_id": uid, "outreach_done": True}) == 1
    assert db.contacts.find_one({"id": contacts[0]["id"]})["notes"] == "Legacy contact note"

"""Regression contracts for focus-safe member messaging."""
import time
import uuid
import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests

BASE_URL = __import__("os").environ["REACT_APP_BACKEND_URL"].rstrip("/")
JWT_SECRET = __import__("os").environ["JWT_SECRET"]
pytestmark = pytest.mark.usefixtures("local_test_server")


def _user(db, name):
    uid = f"TEST_msg_{uuid.uuid4().hex[:10]}"
    db.users.insert_one({"user_id": uid, "name": name, "email": f"{uid}@example.com",
                         "phone": "+15550000000"})
    return uid


def _headers(uid):
    token = jwt.encode({"user_id": uid, "exp": int(time.time()) + 3600},
                       JWT_SECRET, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def test_focus_queues_until_authoritative_recovery(db):
    sender, recipient = _user(db, "Sender"), _user(db, "Recipient")
    try:
        now = datetime.now(timezone.utc).isoformat()
        db.sprints.insert_one({"sprint_id": "spr_" + uuid.uuid4().hex,
            "owner_user_id": recipient, "status": "live", "started_at": now,
            "focus_duration_min": 60, "created_at": now})
        created = requests.post(f"{BASE_URL}/api/member-messages/conversations",
            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()
        cid = created["conversation_id"]
        sent = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
            json={"content": "Heads down note"}, headers=_headers(sender))
        assert sent.status_code == 200 and sent.json()["message"]["delivery_state"] == "queued"
        hidden = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
            headers=_headers(recipient)).json()
        assert hidden["messages"] == []
        assert hidden["focus_held"] is True
        # A completed focus interval is recovery; this is server-derived, not
        # supplied in the request.
        db.sprints.update_one({"owner_user_id": recipient},
                              {"$set": {"started_at": "2020-01-01T00:00:00+00:00"}})
        released = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
            headers=_headers(recipient)).json()
        assert [m["content"] for m in released["messages"]] == ["Heads down note"]
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprints.delete_many({"owner_user_id": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_direct_read_cannot_bypass_focus_for_previously_released_message(db):
    sender, recipient = _user(db, "Read Sender"), _user(db, "Read Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        assert requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                             json={"content": "already delivered"}, headers=_headers(sender)).status_code == 200
        now = datetime.now(timezone.utc).isoformat()
        db.sprints.insert_one({"sprint_id": "spr_" + uuid.uuid4().hex, "owner_user_id": recipient,
                               "status": "live", "started_at": now, "focus_duration_min": 60})
        response = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                headers=_headers(recipient))
        assert response.status_code == 200
        assert response.json()["focus_held"] is True and response.json()["messages"] == []
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprints.delete_many({"owner_user_id": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_elapsed_unified_sprint_does_not_mask_another_active_room(db):
    sender, recipient = _user(db, "Multi Source Sender"), _user(db, "Multi Source Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        db.sprints.insert_one({"sprint_id": "spr_" + uuid.uuid4().hex, "owner_user_id": recipient,
                               "status": "live", "started_at": "2020-01-01T00:00:00+00:00",
                               "focus_duration_min": 60})
        db.scheduled_rooms.insert_one({"id": "room_" + uuid.uuid4().hex, "status": "active",
                                       "participants": [{"user_id": recipient}]})
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                 json={"content": "still focusing elsewhere"}, headers=_headers(sender))
        assert response.status_code == 200
        assert response.json()["message"]["delivery_state"] == "queued"
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprints.delete_many({"owner_user_id": recipient})
        db.scheduled_rooms.delete_many({"participants.user_id": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_current_sprint_room_is_not_crowded_out_by_old_memberships(db):
    sender, recipient = _user(db, "Many Rooms Sender"), _user(db, "Many Rooms Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        for day in range(25):
            db.sprint_rooms.insert_one({"joined_user_ids": [recipient], "phase": "focus",
                                        "sprint_slot": 1, "date": f"2020-01-{day + 1:02d}"})
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        db.sprint_rooms.insert_one({"joined_user_ids": [recipient], "phase": "focus",
                                    "date": today})
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                 json={"content": "today still counts"}, headers=_headers(sender))
        assert response.status_code == 200
        assert response.json()["message"]["delivery_state"] == "queued"
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprint_rooms.delete_many({"joined_user_ids": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_sprint_room_participation_holds_messages(db):
    sender, recipient = _user(db, "Room Sender"), _user(db, "Room Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        db.sprint_rooms.insert_one({"joined_user_ids": [recipient], "phase": "focus"})
        first = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                              json={"content": "sprint room"}, headers=_headers(sender))
        assert first.json()["message"]["delivery_state"] == "queued"
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprint_rooms.delete_many({"joined_user_ids": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_stale_sprint_room_phase_from_finished_date_does_not_hold(db):
    sender, recipient = _user(db, "Stale Sender"), _user(db, "Stale Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        # ``phase`` is join-time data. A well-formed finished date is
        # authoritative evidence that this stale focus value is no longer live.
        db.sprint_rooms.insert_one({"joined_user_ids": [recipient], "phase": "focus",
                                    "sprint_slot": 1, "date": "2020-01-01"})
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                 json={"content": "after recovery"}, headers=_headers(sender))
        assert response.status_code == 200
        assert response.json()["message"]["delivery_state"] == "released"
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.sprint_rooms.delete_many({"joined_user_ids": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_historical_live_room_join_without_current_participant_does_not_hold(db):
    sender, recipient = _user(db, "History Sender"), _user(db, "History Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        db.live_room_joins.insert_one({"user_id": recipient, "room_key": "focus-lounge",
                                       "joined_at": "2020-01-01T00:00:00+00:00"})
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                 json={"content": "not currently there"}, headers=_headers(sender))
        assert response.status_code == 200
        assert response.json()["message"]["delivery_state"] == "released"
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.live_room_joins.delete_many({"user_id": recipient})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_muted_conversation_keeps_messages_but_hides_unread_alert(db):
    sender, recipient = _user(db, "Muted Sender"), _user(db, "Muted Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        assert requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/mute",
                             headers=_headers(recipient)).status_code == 200
        assert requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                             json={"content": "keep this"}, headers=_headers(sender)).status_code == 200
        conversations = requests.get(f"{BASE_URL}/api/member-messages/conversations",
                                     headers=_headers(recipient)).json()["conversations"]
        assert next(row for row in conversations if row["conversation_id"] == cid)["unread_count"] == 0
        messages = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                headers=_headers(recipient)).json()["messages"]
        assert [message["content"] for message in messages] == ["keep this"]
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_member_message_preference_persists_and_blocks_new_sends(db):
    sender, recipient = _user(db, "Preference Sender"), _user(db, "Preference Recipient")
    try:
        saved = requests.put(f"{BASE_URL}/api/notifications/preferences",
                             json={"member_messages": False}, headers=_headers(recipient))
        assert saved.status_code == 200
        prefs = requests.get(f"{BASE_URL}/api/notifications/preferences", headers=_headers(recipient))
        assert prefs.json()["preferences"]["member_messages"] is False
        blocked = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                                json={"recipient_user_id": recipient}, headers=_headers(sender))
        assert blocked.status_code == 403
        assert "not accepting" in blocked.json()["detail"]
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_private_member_favorites_add_list_remove_and_rejections(db):
    caller, target, other = _user(db, "Favorite Caller"), _user(db, "Favorite Target"), _user(db, "Favorite Other")
    try:
        add = requests.post(f"{BASE_URL}/api/member-messages/favorites/{target}", headers=_headers(caller))
        assert add.status_code == 200
        assert add.json()["is_favorite"] is True
        assert "email" not in add.json() and "phone" not in add.json()
        # Add and remove are deliberately idempotent.
        assert requests.post(f"{BASE_URL}/api/member-messages/favorites/{target}",
                             headers=_headers(caller)).status_code == 200
        listed = requests.get(f"{BASE_URL}/api/member-messages/favorites", headers=_headers(caller))
        assert [member["user_id"] for member in listed.json()["members"]] == [target]
        assert requests.get(f"{BASE_URL}/api/member-messages/favorites", headers=_headers(other)).json()["members"] == []
        assert requests.post(f"{BASE_URL}/api/member-messages/favorites/{caller}",
                             headers=_headers(caller)).status_code == 422
        assert requests.post(f"{BASE_URL}/api/member-messages/favorites/missing-user",
                             headers=_headers(caller)).status_code == 404
        assert requests.delete(f"{BASE_URL}/api/member-messages/favorites/{target}",
                               headers=_headers(caller)).json()["is_favorite"] is False
        assert requests.delete(f"{BASE_URL}/api/member-messages/favorites/{target}",
                               headers=_headers(caller)).status_code == 200
    finally:
        db.users.delete_many({"user_id": {"$in": [caller, target, other]}})
        db.member_favorites.delete_many({"user_id": {"$in": [caller, target, other]}})


def test_favorites_are_first_in_directory_and_conversations(db):
    caller = _user(db, "Sort Caller")
    favorite = _user(db, "Alpha Favorite")
    ordinary = _user(db, "Zulu Ordinary")
    try:
        assert requests.post(f"{BASE_URL}/api/member-messages/favorites/{favorite}",
                             headers=_headers(caller)).status_code == 200
        # Use the shared test prefix via user ids rather than exposing contacts.
        directory = requests.get(f"{BASE_URL}/api/member-messages/directory?q=TEST",
                                 headers=_headers(caller)).json()["members"]
        assert next(member for member in directory if member["user_id"] == favorite)["is_favorite"] is True
        assert directory[0]["user_id"] == favorite
        favorite_cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                                     json={"recipient_user_id": favorite}, headers=_headers(caller)).json()["conversation_id"]
        ordinary_cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                                     json={"recipient_user_id": ordinary}, headers=_headers(caller)).json()["conversation_id"]
        requests.post(f"{BASE_URL}/api/member-messages/conversations/{favorite_cid}/messages",
                      json={"content": "favorite"}, headers=_headers(caller))
        requests.post(f"{BASE_URL}/api/member-messages/conversations/{ordinary_cid}/messages",
                      json={"content": "ordinary"}, headers=_headers(caller))
        rows = requests.get(f"{BASE_URL}/api/member-messages/conversations",
                            headers=_headers(caller)).json()["conversations"]
        assert rows[0]["conversation_id"] == favorite_cid and rows[0]["is_favorite"] is True
    finally:
        db.users.delete_many({"user_id": {"$in": [caller, favorite, ordinary]}})
        db.member_favorites.delete_many({"user_id": {"$in": [caller, favorite, ordinary]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": caller}, {"recipient_user_id": caller}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [caller, favorite, ordinary]}})


def test_directory_never_discloses_contact_fields(db):
    caller, target = _user(db, "Directory Caller"), _user(db, "Private Target")
    try:
        response = requests.get(f"{BASE_URL}/api/member-messages/directory?q=Private",
                                headers=_headers(caller))
        assert response.status_code == 200
        row = next(member for member in response.json()["members"] if member["user_id"] == target)
        assert "email" not in row and "phone" not in row
    finally:
        db.users.delete_many({"user_id": {"$in": [caller, target]}})


def test_conversation_participant_authorization_and_mute_state(db):
    sender, recipient, stranger = _user(db, "Auth Sender"), _user(db, "Auth Recipient"), _user(db, "Auth Stranger")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        assert requests.post(
            f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
            json={"content": "hello"}, headers=_headers(stranger),
        ).status_code == 404
        muted = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/mute",
                              headers=_headers(recipient))
        assert muted.status_code == 200 and muted.json() == {"muted": True}
        unmuted = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/unmute",
                                headers=_headers(recipient))
        assert unmuted.status_code == 200 and unmuted.json() == {"muted": False}
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient, stranger]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient, stranger]}})


def test_blocks_are_idempotent_private_and_neutral_in_both_directions(db):
    caller, target, stranger = _user(db, "Block Caller"), _user(db, "Block Target"), _user(db, "Block Stranger")
    try:
        added = requests.post(f"{BASE_URL}/api/member-messages/blocks/{target}", headers=_headers(caller))
        assert added.status_code == 200 and added.json()["is_blocked"] is True
        assert requests.post(f"{BASE_URL}/api/member-messages/blocks/{target}",
                             headers=_headers(caller)).status_code == 200
        assert requests.post(f"{BASE_URL}/api/member-messages/blocks/{caller}",
                             headers=_headers(caller)).status_code == 422
        assert requests.post(f"{BASE_URL}/api/member-messages/blocks/no-such-user",
                             headers=_headers(caller)).status_code == 404
        listed = requests.get(f"{BASE_URL}/api/member-messages/blocks", headers=_headers(caller))
        assert [member["user_id"] for member in listed.json()["members"]] == [target]
        assert "email" not in listed.json()["members"][0]
        start = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                              json={"recipient_user_id": target}, headers=_headers(caller))
        assert start.status_code == 403 and start.json()["code"] == "messaging_unavailable"
        # The reverse direction has the same neutral response and directory
        # privacy, without indicating which side created the block.
        reverse = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                               json={"recipient_user_id": caller}, headers=_headers(target))
        assert reverse.status_code == 403 and reverse.json()["code"] == "messaging_unavailable"
        directory = requests.get(f"{BASE_URL}/api/member-messages/directory?q=TEST",
                                 headers=_headers(caller)).json()["members"]
        assert target not in [member["user_id"] for member in directory]
    finally:
        db.users.delete_many({"user_id": {"$in": [caller, target, stranger]}})
        db.member_blocks.delete_many({"$or": [{"blocker_user_id": caller}, {"blocked_user_id": caller}]})


def test_blocked_queued_delivery_stays_hidden_after_unblock(db):
    sender, recipient = _user(db, "Queue Block Sender"), _user(db, "Queue Block Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        now = datetime.now(timezone.utc).isoformat()
        db.member_messages.insert_one({"message_id": "queued_" + uuid.uuid4().hex,
            "conversation_id": cid, "sender_user_id": sender, "recipient_user_id": recipient,
            "content": "never release", "created_at": now, "delivery_state": "queued",
            "read_at": None})
        assert requests.post(f"{BASE_URL}/api/member-messages/blocks/{sender}",
                             headers=_headers(recipient)).status_code == 200
        assert db.member_messages.find_one({"conversation_id": cid})["delivery_state"] == "blocked"
        assert requests.delete(f"{BASE_URL}/api/member-messages/blocks/{sender}",
                               headers=_headers(recipient)).status_code == 200
        messages = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                headers=_headers(recipient)).json()["messages"]
        assert not any(message["content"] == "never release" for message in messages)
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_blocks.delete_many({"$or": [{"blocker_user_id": sender}, {"blocked_user_id": sender}]})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_report_evidence_is_safe_deduplicated_and_rate_limited(db):
    reporter, target, stranger = _user(db, "Report Reporter"), _user(db, "Report Target"), _user(db, "Report Stranger")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": target}, headers=_headers(reporter)).json()["conversation_id"]
        for index in range(25):
            db.member_messages.insert_one({"message_id": f"evidence_{uuid.uuid4().hex}",
                "conversation_id": cid, "sender_user_id": reporter, "recipient_user_id": target,
                "content": f"message {index}", "created_at": (datetime.now(timezone.utc)).isoformat(),
                "delivery_state": "released", "read_at": None})
        unauthorized = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/report",
                                     json={"reason": "spam"}, headers=_headers(stranger))
        assert unauthorized.status_code == 404
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/report",
                                 json={"reason": "spam", "details": "Repeated unwanted messages"},
                                 headers=_headers(reporter))
        assert response.status_code == 200
        duplicate = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/report",
                                  json={"reason": "spam"}, headers=_headers(reporter))
        assert duplicate.json()["report_id"] == response.json()["report_id"]
        report = db.member_message_reports.find_one({"report_id": response.json()["report_id"]})
        assert len(report["evidence"]) == 20
        assert all(set(message) <= {"message_id", "sender_user_id", "content", "created_at"}
                   for message in report["evidence"])
        assert "email" not in str(report["evidence"])
    finally:
        db.users.delete_many({"user_id": {"$in": [reporter, target, stranger]}})
        db.member_message_reports.delete_many({"reporter_user_id": reporter})
        db.member_messages.delete_many({"$or": [{"sender_user_id": reporter}, {"recipient_user_id": target}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [reporter, target, stranger]}})


def test_duplicate_normalized_message_returns_retry_after_envelope(db):
    sender, recipient = _user(db, "Duplicate Sender"), _user(db, "Duplicate Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        assert requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                             json={"content": "  Same   message  "}, headers=_headers(sender)).status_code == 200
        response = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                 json={"content": "same message"}, headers=_headers(sender))
        assert response.status_code == 429
        assert response.headers["Retry-After"]
        assert response.json()["code"] == "rate_limited"
        assert response.json()["retry_after_seconds"] > 0
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_rate_limits.delete_many({"owner_user_id": sender})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_pair_send_limit_returns_stable_429_and_retry_after(db):
    sender, recipient = _user(db, "Limit Sender"), _user(db, "Limit Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        for index in range(10):
            response = requests.post(
                f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                json={"content": f"unique limit message {index}"},
                headers=_headers(sender),
            )
            assert response.status_code == 200
        limited = requests.post(
            f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
            json={"content": "unique limit message 10"}, headers=_headers(sender),
        )
        assert limited.status_code == 429
        assert limited.headers.get("Retry-After")
        assert limited.json()["code"] == "rate_limited"
        assert limited.json()["retry_after_seconds"] > 0
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_rate_limits.delete_many({"$or": [
            {"owner_user_id": sender}, {"key": {"$regex": sender}},
        ]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_releasing_claim_block_wins_and_stale_claim_recovers(db):
    sender, recipient = _user(db, "Claim Sender"), _user(db, "Claim Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        old = (datetime.now(timezone.utc) - __import__("datetime").timedelta(minutes=5)).isoformat()
        db.member_messages.insert_one({"message_id": "claim_" + uuid.uuid4().hex,
            "conversation_id": cid, "sender_user_id": sender, "recipient_user_id": recipient,
            "content": "claimed", "created_at": old, "delivery_state": "releasing",
            "release_claim_token": "old-token", "release_claimed_at": old, "read_at": None})
        assert requests.post(f"{BASE_URL}/api/member-messages/blocks/{sender}",
                             headers=_headers(recipient)).status_code == 200
        assert db.member_messages.find_one({"conversation_id": cid})["delivery_state"] == "blocked"
        assert requests.delete(f"{BASE_URL}/api/member-messages/blocks/{sender}",
                               headers=_headers(recipient)).status_code == 200
        assert requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                            headers=_headers(recipient)).json()["messages"] == []
        db.member_messages.insert_one({"message_id": "stale_" + uuid.uuid4().hex,
            "conversation_id": cid, "sender_user_id": sender, "recipient_user_id": recipient,
            "content": "stale claim", "created_at": old, "delivery_state": "releasing",
            "release_claim_token": "stale-token", "release_claimed_at": old, "read_at": None})
        # The stale claim is reclaimed and released only after recovery.
        messages = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                                headers=_headers(recipient)).json()["messages"]
        assert [message["content"] for message in messages] == ["stale claim"]
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_blocks.delete_many({"$or": [{"blocker_user_id": sender}, {"blocked_user_id": sender}]})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_releasing_state_is_invisible_to_inbox_unread_and_thread(db):
    sender, recipient = _user(db, "Invisible Sender"), _user(db, "Invisible Recipient")
    try:
        cid = requests.post(f"{BASE_URL}/api/member-messages/conversations",
                            json={"recipient_user_id": recipient}, headers=_headers(sender)).json()["conversation_id"]
        db.member_messages.insert_one({"message_id": "invisible_" + uuid.uuid4().hex,
            "conversation_id": cid, "sender_user_id": sender, "recipient_user_id": recipient,
            "content": "not visible while claiming", "created_at": datetime.now(timezone.utc).isoformat(),
            "delivery_state": "releasing", "release_claim_token": "held",
            "release_claimed_at": datetime.now(timezone.utc).isoformat(), "read_at": None})
        inbox = requests.get(f"{BASE_URL}/api/member-messages/conversations",
                             headers=_headers(recipient)).json()["conversations"]
        assert cid not in [row["conversation_id"] for row in inbox]
        thread = requests.get(f"{BASE_URL}/api/member-messages/conversations/{cid}/messages",
                              headers=_headers(recipient)).json()["messages"]
        assert thread == [] or all(message["delivery_state"] != "releasing" for message in thread)
        marked = requests.post(f"{BASE_URL}/api/member-messages/conversations/{cid}/read",
                               headers=_headers(recipient))
        assert marked.status_code == 200
        assert db.member_messages.find_one({"conversation_id": cid})["read_at"] is None
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_messages.delete_many({"$or": [{"sender_user_id": sender}, {"recipient_user_id": recipient}]})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})


def test_start_block_wins_inside_pair_lease_and_rolls_back_quota(db):
    sender, recipient = _user(db, "Start Race Sender"), _user(db, "Start Race Recipient")
    pair_key = hashlib.sha256(":".join(sorted((sender, recipient))).encode()).hexdigest()
    try:
        # Hold the pair lease so the request completes its fast precheck and
        # quota reservation, then install the block before allowing acquisition.
        db.member_message_pair_locks.insert_one({
            "pair_key": pair_key, "owner_token": "test-holder",
            "participant_ids": sorted((sender, recipient)),
            "locked_until": datetime.now(timezone.utc) + timedelta(seconds=1),
        })
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(
                requests.post, f"{BASE_URL}/api/member-messages/conversations",
                json={"recipient_user_id": recipient}, headers=_headers(sender),
            )
            reservation_seen = False
            deadline = time.time() + 0.5
            while time.time() < deadline:
                if db.member_message_rate_limits.find_one({"key": {"$regex": f"start:u:{sender}"}}):
                    reservation_seen = True
                    break
                time.sleep(0.001)
            db.member_blocks.insert_one({"blocker_user_id": recipient, "blocked_user_id": sender,
                                         "created_at": datetime.now(timezone.utc).isoformat()})
            db.member_message_pair_locks.update_one(
                {"pair_key": pair_key}, {"$set": {"locked_until": datetime.now(timezone.utc)}}
            )
            response = pending.result(timeout=5)
        assert reservation_seen, "request never reached quota reservation before the block interleaving"
        assert response.status_code == 403
        assert response.json()["code"] == "messaging_unavailable"
        assert db.member_message_conversations.find_one({"participant_ids": {"$all": [sender, recipient]}}) is None
        quota = db.member_message_rate_limits.find_one({"key": {"$regex": f"start:u:{sender}"}})
        assert quota is None or quota.get("count", 0) == 0
    finally:
        db.users.delete_many({"user_id": {"$in": [sender, recipient]}})
        db.member_blocks.delete_many({"$or": [{"blocker_user_id": sender}, {"blocked_user_id": sender}]})
        db.member_message_pair_locks.delete_many({"pair_key": pair_key})
        db.member_message_rate_limits.delete_many({"owner_user_id": sender})
        db.member_message_conversations.delete_many({"participant_ids": {"$in": [sender, recipient]}})
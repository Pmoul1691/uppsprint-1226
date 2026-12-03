"""Unit tests for the opt-in end-of-day SMS accountability check-in.

Pure-function coverage (no DB / no network): reply parsing, message
composition, and the invariant that the reply grammar can never collide with
the reserved STOP/START/HELP keywords (so opt-out always wins).
"""
import asyncio
from datetime import datetime, timezone

from pymongo.errors import DuplicateKeyError

from routes.sms import _HELP_WORDS, _START_WORDS, _STOP_WORDS
from sms_checkin import _DONE_WORDS, _NOT_WORDS, _parse_reply, build_checkin_message


def test_parse_reply_all_done_words():
    for w in ["DONE", "done", " Done ", "d", "Y", "yep", "all", "finished"]:
        action, idx = _parse_reply(w, 3)
        assert action == "all", w
        assert idx == []


def test_parse_reply_not_done_words():
    for w in ["N", "no", "Nope", "not yet", "none"]:
        action, _ = _parse_reply(w, 3)
        assert action == "not", w


def test_parse_reply_numeric_selection():
    assert _parse_reply("1", 3) == ("select", [1])
    assert _parse_reply("1,3", 3) == ("select", [1, 3])
    assert _parse_reply("2 3", 3) == ("select", [2, 3])
    assert _parse_reply("3,1,1", 3) == ("select", [1, 3])  # dedupe + sort


def test_parse_reply_out_of_range_and_unknown():
    assert _parse_reply("5", 3)[0] == "unknown"
    assert _parse_reply("13", 3)[0] == "unknown"  # 13 > 3, not "1 and 3"
    assert _parse_reply("maybe later", 3)[0] == "unknown"
    assert _parse_reply("", 3)[0] == "unknown"


def test_parse_reply_keeps_only_in_range_numbers():
    assert _parse_reply("2,9", 3) == ("select", [2])


def test_reserved_keywords_never_collide_with_reply_grammar():
    reserved = _STOP_WORDS | _START_WORDS | _HELP_WORDS
    assert not (_DONE_WORDS & reserved), _DONE_WORDS & reserved
    assert not (_NOT_WORDS & reserved), _NOT_WORDS & reserved
    # YES must remain a START (re-subscribe) word, never a check-in "done" word.
    assert "YES" in _START_WORDS
    assert "YES" not in _DONE_WORDS


def test_build_checkin_message_multi():
    user = {"name": "Jordan Lee", "email": "j@x.com"}
    commits = [{"title": "Ship report"}, {"title": "Call client"}, {"title": "Review PR"}]
    msg = build_checkin_message(user, commits)
    assert msg.startswith("Evening check-in, Jordan.")
    assert "1. Ship report" in msg
    assert "2. Call client" in msg
    assert "3. Review PR" in msg
    assert "e.g. 1,3" in msg
    assert "Reply STOP to opt out." in msg


def test_build_checkin_message_single_uses_singular_copy():
    user = {"email": "solo@x.com"}
    msg = build_checkin_message(user, [{"title": "One thing"}])
    assert "1. One thing" in msg
    assert "DONE if you got it" in msg
    assert "1,3" not in msg  # no numbered hint for a single item
    assert msg.startswith("Evening check-in, solo.")  # falls back to email local-part


# --- DB-backed reply consumption (in-memory fake db, no network) -------------
def _match(doc, query):
    for k, v in query.items():
        if isinstance(v, dict):
            if "$in" in v and doc.get(k) not in v["$in"]:
                return False
            if "$gte" in v and not (doc.get(k) is not None and doc.get(k) >= v["$gte"]):
                return False
            if "$ne" in v and doc.get(k) == v["$ne"]:
                return False
        elif doc.get(k) != v:
            return False
    return True


class _Find:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, n):
        return list(self._docs)[:n]


class _Users:
    def __init__(self, users):
        self._users = users

    def find(self, query, proj=None):
        return _Find([u for u in self._users if _match(u, query)])


class _ReminderLog:
    def __init__(self, docs):
        self.docs = docs

    async def find_one(self, query, sort=None):
        cands = [d for d in self.docs if _match(d, query)]
        if sort:
            key, direction = sort[0]
            cands.sort(key=lambda d: d.get(key), reverse=(direction == -1))
        return dict(cands[0]) if cands else None

    async def find_one_and_update(self, query, update):
        for d in self.docs:
            if _match(d, query):
                before = dict(d)
                d.update(update.get("$set", {}))
                return before  # pymongo default returns the pre-update doc
        return None


class _Inbound:
    def __init__(self):
        self.sids = set()

    async def insert_one(self, doc):
        sid = doc.get("message_sid")
        if sid in self.sids:
            raise DuplicateKeyError("dup")
        self.sids.add(sid)


class _Commitments:
    def __init__(self, docs):
        self.docs = docs

    async def update_one(self, query, update):
        class _R:
            modified_count = 0

        r = _R()
        for d in self.docs:
            if _match(d, query):
                d.update(update.get("$set", {}))
                r.modified_count = 1
                break
        return r


class _FakeDB:
    def __init__(self, users, reminders, commits):
        self.users = _Users(users)
        self.sms_reminder_log = _ReminderLog(reminders)
        self.sms_inbound_events = _Inbound()
        self.commitments = _Commitments(commits)


def _setup(monkeypatch):
    import sms_checkin as mod

    now = datetime.now(timezone.utc)
    reminders = [
        {
            "_id": "r1",
            "kind": "evening_checkin",
            "user_id": "u1",
            "reserved_at": now,
            "reply_status": "pending",
            "commitment_ids": ["c1", "c2"],
        }
    ]
    commits = [
        {"id": "c1", "user_id": "u1", "completed": False},
        {"id": "c2", "user_id": "u1", "completed": False},
    ]
    users = [{"user_id": "u1", "phone": "+15551234567"}]
    monkeypatch.setattr(mod, "db", _FakeDB(users, reminders, commits))
    return mod, reminders, commits


def test_second_distinct_reply_does_not_reprocess_consumed_checkin(monkeypatch):
    mod, reminders, commits = _setup(monkeypatch)

    first = asyncio.run(mod.apply_checkin_reply("+15551234567", "DONE", "SID1"))
    assert first is not None
    assert reminders[0]["reply_status"] == "done"
    assert all(c["completed"] for c in commits)

    # Pretend the commitments got re-opened; a *second distinct* reply (new sid)
    # must NOT consume the already-answered check-in again.
    for c in commits:
        c["completed"] = False
    second = asyncio.run(mod.apply_checkin_reply("+15551234567", "1", "SID2"))
    assert second is None
    assert all(not c["completed"] for c in commits)  # left untouched


def test_same_sid_twilio_retry_is_idempotent(monkeypatch):
    mod, reminders, commits = _setup(monkeypatch)

    first = asyncio.run(mod.apply_checkin_reply("+15551234567", "1", "SIDX"))
    assert first is not None
    assert reminders[0]["reply_status"] == "partial"
    assert commits[0]["completed"] is True and commits[1]["completed"] is False

    # Force the check-in back to pending to isolate the MessageSid guard, then
    # replay the SAME inbound message: the duplicate sid must short-circuit it.
    reminders[0]["reply_status"] = "pending"
    commits[0]["completed"] = False
    retry = asyncio.run(mod.apply_checkin_reply("+15551234567", "1", "SIDX"))
    assert retry is None
    assert commits[0]["completed"] is False  # not re-applied
    assert reminders[0]["reply_status"] == "pending"  # not claimed


def test_unknown_reply_leaves_checkin_pending_for_followup(monkeypatch):
    mod, reminders, commits = _setup(monkeypatch)

    help_msg = asyncio.run(mod.apply_checkin_reply("+15551234567", "maybe later", "SIDA"))
    assert help_msg is not None
    assert reminders[0]["reply_status"] == "pending"  # not consumed

    # A valid follow-up reply still works afterward.
    done = asyncio.run(mod.apply_checkin_reply("+15551234567", "DONE", "SIDB"))
    assert done is not None
    assert reminders[0]["reply_status"] == "done"
    assert all(c["completed"] for c in commits)

from __future__ import annotations

from copy import deepcopy
from datetime import date
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from routes import experiences as route


pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _active_program_date(monkeypatch):
    class ProgramDate(date):
        @classmethod
        def today(cls):
            return cls(2026, 9, 7)

    # The fixture program runs September 1–30. Its enrollment tests must not
    # start failing as the real calendar advances beyond that window.
    monkeypatch.setattr(route, "date", ProgramDate)


def _matches(doc, query):
    for key, value in query.items():
        if key == "$or":
            if not any(_matches(doc, part) for part in value):
                return False
            continue
        actual = doc.get(key)
        if isinstance(value, dict):
            for op, operand in value.items():
                if op == "$ne" and actual == operand:
                    return False
                if op == "$in" and actual not in operand:
                    return False
                if op == "$nin" and actual in operand:
                    return False
                if op == "$exists" and ((key in doc) is not operand):
                    return False
        elif actual != value:
            return False
    return True


class _Cursor:
    def __init__(self, docs):
        self.docs = [deepcopy(doc) for doc in docs]

    def sort(self, *_args, **_kwargs):
        return self

    async def to_list(self, length=None):
        return self.docs[:length] if length else self.docs


class _Collection:
    def __init__(self, docs=None):
        self.docs = [deepcopy(doc) for doc in (docs or [])]

    async def find_one(self, query, _projection=None):
        return next((deepcopy(doc) for doc in self.docs if _matches(doc, query)), None)

    def find(self, query, _projection=None):
        return _Cursor([doc for doc in self.docs if _matches(doc, query)])

    async def insert_one(self, doc):
        self.docs.append(deepcopy(doc))
        return SimpleNamespace(inserted_id=doc.get("experience_id"))

    async def update_one(self, query, update, upsert=False):
        for doc in self.docs:
            if _matches(doc, query):
                before = deepcopy(doc)
                doc.update(deepcopy(update.get("$set", {})))
                return SimpleNamespace(
                    matched_count=1,
                    modified_count=int(before != doc),
                    upserted_id=None,
                )
        if upsert:
            inserted = {
                key: deepcopy(value)
                for key, value in query.items()
                if not key.startswith("$") and not isinstance(value, dict)
            }
            inserted.update(deepcopy(update.get("$setOnInsert", {})))
            inserted.update(deepcopy(update.get("$set", {})))
            self.docs.append(inserted)
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id="new")
        return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)

    async def count_documents(self, query):
        return sum(1 for doc in self.docs if _matches(doc, query))


def _team():
    return {
        "team_id": "team-1",
        "team_name": "North Star Realty",
        "team_lead_user_id": "admin",
        "member_user_ids": ["admin", "member"],
        "status": "active",
    }


def _user(user_id="admin"):
    return {"user_id": user_id, "team_id": "team-1", "name": user_id.title()}


def _db(experiences=None, enrollments=None, plans=None):
    return SimpleNamespace(
        teams=_Collection([_team()]),
        partner_experiences=_Collection(experiences),
        experience_enrollments=_Collection(enrollments),
        sprint_plans=_Collection(plans),
        operating_plans=_Collection(),
        sprint_rooms=_Collection(),
    )


def _payload(**overrides):
    data = {
        "title": "Thirty-Day Prospecting Sprint",
        "summary": "Build a repeatable prospecting rhythm with your team.",
        "description": "Run focused outreach blocks, compare notes, and keep going.",
        "audience": "Agents building a reliable pipeline",
        "start_date": "2026-09-01",
        "end_date": "2026-09-30",
        "destination_type": "sprint_rooms",
        "destination_id": None,
        "accent": "ember",
    }
    data.update(overrides)
    return route.ExperienceCreate(**data)


async def _as(monkeypatch, user):
    async def auth(_request):
        return user

    monkeypatch.setattr(route, "_get_user", auth)


async def test_admin_can_create_publish_and_member_can_see(monkeypatch):
    fake_db = _db()
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))

    created = await route.create_experience(_payload(), object())
    experience_id = created["experience"]["experience_id"]
    assert created["experience"]["status"] == "draft"
    assert created["experience"]["is_admin"] is True

    published = await route.publish_experience(experience_id, object())
    assert published["experience"]["status"] == "published"

    await _as(monkeypatch, _user("member"))
    listing = await route.list_experiences(object())
    assert [item["experience_id"] for item in listing["experiences"]] == [experience_id]
    assert listing["team"]["is_admin"] is False


async def test_member_cannot_manage_or_see_draft(monkeypatch):
    fake_db = _db()
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))
    created = await route.create_experience(_payload(), object())
    experience_id = created["experience"]["experience_id"]

    await _as(monkeypatch, _user("member"))
    with pytest.raises(HTTPException) as create_error:
        await route.create_experience(_payload(title="Member draft"), object())
    assert create_error.value.status_code == 403

    listing = await route.list_experiences(object())
    assert listing["experiences"] == []
    with pytest.raises(HTTPException) as detail_error:
        await route.get_experience(experience_id, object())
    assert detail_error.value.status_code == 404


async def test_join_is_idempotent_and_leave_preserves_history(monkeypatch):
    fake_db = _db()
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))
    created = await route.create_experience(_payload(), object())
    experience_id = created["experience"]["experience_id"]
    await route.publish_experience(experience_id, object())

    await _as(monkeypatch, _user("member"))
    first = await route.join_experience(experience_id, object())
    second = await route.join_experience(experience_id, object())
    assert first["experience"]["enrollment_status"] == "active"
    assert second["experience"]["participant_count"] == 1
    assert len(fake_db.experience_enrollments.docs) == 1

    left = await route.leave_experience(experience_id, object())
    assert left["experience"]["enrollment_status"] == "withdrawn"
    assert left["experience"]["participant_count"] == 0
    assert len(fake_db.experience_enrollments.docs) == 1


async def test_specific_resource_ids_are_rejected_until_deep_links_are_supported(monkeypatch):
    fake_db = _db(plans=[{"plan_id": "plan-1", "user_id": "admin"}])
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))
    with pytest.raises(HTTPException) as error:
        await route.create_experience(
            _payload(destination_type="sprint_plans", destination_id="plan-1"),
            object(),
        )
    assert error.value.status_code == 422
    assert "not available yet" in error.value.detail


async def test_archived_experience_disappears_but_enrollment_remains(monkeypatch):
    fake_db = _db()
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))
    created = await route.create_experience(_payload(), object())
    experience_id = created["experience"]["experience_id"]
    await route.publish_experience(experience_id, object())

    await _as(monkeypatch, _user("member"))
    await route.join_experience(experience_id, object())
    await _as(monkeypatch, _user("admin"))
    await route.archive_experience(experience_id, object())

    listing = await route.list_experiences(object())
    assert listing["experiences"] == []
    assert len(fake_db.experience_enrollments.docs) == 1


async def test_config_gates_navigation_to_valid_team_members(monkeypatch):
    fake_db = _db()
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("admin"))
    admin_config = await route.experience_config(object())
    assert admin_config == {
        "enabled": True,
        "is_admin": True,
        "team_name": "North Star Realty",
    }

    await _as(monkeypatch, {"user_id": "solo", "team_id": None})
    solo_config = await route.experience_config(object())
    assert solo_config == {"enabled": False, "is_admin": False}


async def test_experiences_are_strictly_isolated_by_team(monkeypatch):
    foreign_team = {
        "team_id": "team-2",
        "team_name": "Other Team",
        "team_lead_user_id": "other-admin",
        "member_user_ids": ["other-admin"],
        "status": "active",
    }
    foreign_experience = {
        "experience_id": "foreign-exp",
        "team_id": "team-2",
        "team_name": "Other Team",
        "title": "Private program",
        "summary": "Only for the other team.",
        "status": "published",
        "destination_type": "none",
        "accent": "ember",
    }
    fake_db = _db(experiences=[foreign_experience])
    fake_db.teams.docs.append(foreign_team)
    monkeypatch.setattr(route, "db", fake_db)
    await _as(monkeypatch, _user("member"))

    listing = await route.list_experiences(object())
    assert listing["experiences"] == []
    with pytest.raises(HTTPException) as error:
        await route.get_experience("foreign-exp", object())
    assert error.value.status_code == 404
from types import SimpleNamespace

import pytest

import server


class FakeCollection:
    def __init__(self, document=None, modified_count=1):
        self.document = document
        self.modified_count = modified_count
        self.updates = []
        self.inserts = []

    async def find_one(self, *_args, **_kwargs):
        return dict(self.document) if self.document else None

    async def update_one(self, query, update):
        self.updates.append((query, update))
        return SimpleNamespace(
            modified_count=self.modified_count,
            matched_count=self.modified_count,
        )

    async def insert_one(self, document):
        self.inserts.append(document)


def fake_db(user):
    return SimpleNamespace(
        users=FakeCollection(user),
        subscription_history=FakeCollection(),
    )


@pytest.fixture
def access_mocks(monkeypatch):
    sent = []

    async def verify_admin(_request):
        return {"email": "owner@example.com"}

    async def send_email(user, access_kind, _event_id):
        sent.append((user["user_id"], access_kind))
        return "sent"

    monkeypatch.setattr(server, "verify_admin", verify_admin)
    monkeypatch.setattr(server, "_send_access_activation_email", send_email)
    return sent


@pytest.mark.asyncio
async def test_admin_activation_sends_access_email(monkeypatch, access_mocks):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_admin": False,
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_user_admin(
        "member-1", server.AccessToggleUpdate(enabled=True), object()
    )

    assert result["is_admin"] is True
    assert db.users.updates[0][1]["$set"]["is_admin"] is True
    assert access_mocks == [("member-1", "admin")]


@pytest.mark.asyncio
async def test_coaching_activation_does_not_change_subscription(monkeypatch, access_mocks):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "coaching_status": "inactive",
        "subscription_tier": "pro",
        "stripe_subscription_id": "sub_paid",
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_coaching_client(
        "member-1", server.AccessToggleUpdate(enabled=True), object()
    )

    update = db.users.updates[0][1]["$set"]
    assert result["is_coaching_client"] is True
    assert update["coaching_status"] == "active"
    assert "subscription_tier" not in update
    assert access_mocks == [("member-1", "coaching_client")]


@pytest.mark.asyncio
async def test_revoking_complimentary_pro_returns_unpaid_member_to_free(
    monkeypatch, access_mocks
):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_permanent_pro": True,
        "subscription_tier": "pro",
        "subscription_status": "active",
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_permanent_pro(
        "member-1", server.AccessToggleUpdate(enabled=False), object()
    )

    update = db.users.updates[0][1]["$set"]
    assert result["is_permanent_pro"] is False
    assert update["subscription_tier"] == "free"
    assert update["subscription_status"] == "inactive"
    assert access_mocks == []


@pytest.mark.asyncio
async def test_revoking_complimentary_marker_preserves_active_paid_pro(
    monkeypatch, access_mocks
):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_permanent_pro": True,
        "subscription_tier": "pro",
        "subscription_status": "active",
        "stripe_subscription_id": "sub_paid",
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_permanent_pro(
        "member-1", server.AccessToggleUpdate(enabled=False), object()
    )

    update = db.users.updates[0][1]["$set"]
    assert result["subscription_tier"] == "pro"
    assert "subscription_tier" not in update
    assert "subscription_status" not in update
    assert access_mocks == []


@pytest.mark.asyncio
async def test_legacy_permanent_pro_marker_can_be_revoked(monkeypatch, access_mocks):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_permanent_member": True,
        "subscription_tier": "pro",
        "subscription_status": "active",
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_permanent_pro(
        "member-1", server.AccessToggleUpdate(enabled=False), object()
    )

    update = db.users.updates[0][1]["$set"]
    assert result["is_permanent_pro"] is False
    assert update["is_permanent_member"] is False
    assert update["subscription_tier"] == "free"


@pytest.mark.asyncio
async def test_access_cas_conflict_is_reported(monkeypatch, access_mocks):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_admin": False,
    })
    db.users.modified_count = 0
    monkeypatch.setattr(server, "db", db)

    with pytest.raises(server.HTTPException) as exc:
        await server.toggle_user_admin(
            "member-1", server.AccessToggleUpdate(enabled=True), object()
        )

    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_failed_access_email_retries_same_activation_event(
    monkeypatch, access_mocks
):
    db = fake_db({
        "user_id": "member-1",
        "email": "member@example.com",
        "is_admin": True,
        "admin_access_activation_event_id": "event-1",
        "admin_access_email_status": "error",
    })
    monkeypatch.setattr(server, "db", db)

    result = await server.toggle_user_admin(
        "member-1", server.AccessToggleUpdate(enabled=True), object()
    )

    assert result["is_admin"] is True
    assert result["email_status"] == "sent"
    assert access_mocks == [("member-1", "admin")]
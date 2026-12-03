import pytest
from datetime import datetime, timedelta, timezone
from pydantic import ValidationError

from routes.profile_completion import (
    CAMPAIGN_KEY,
    ProfileCompletionUpdate,
    _campaign_html,
    _campaign_text,
    _google_prompt,
    _missing,
    _suppressed,
    create_google_link_intent,
)


def test_profile_completion_requires_all_four_fields():
    fields = {
        "first_name": "Maya",
        "last_name": "",
        "timezone": "America/Chicago",
        "occupation": None,
    }
    assert _missing(fields) == ["last_name", "occupation"]


def test_profile_completion_payload_trims_and_requires_values():
    body = ProfileCompletionUpdate(
        first_name=" Maya ",
        last_name=" Chen ",
        timezone=" America/Chicago ",
        occupation=" Designer ",
    )
    assert body.model_dump() == {
        "first_name": "Maya",
        "last_name": "Chen",
        "timezone": "America/Chicago",
        "occupation": "Designer",
    }
    with pytest.raises(ValidationError):
        ProfileCompletionUpdate(
            first_name=" ",
            last_name="Chen",
            timezone="America/Chicago",
            occupation="Designer",
        )


@pytest.mark.parametrize("field", [
    {"email_bounced": True},
    {"unsubscribed": "2026-09-01"},
    {"email_status": "complained"},
    {"notifications": {"campaigns": False}},
])
def test_profile_campaign_honors_explicit_email_suppression(field):
    assert _suppressed(field) is True


def test_profile_campaign_copy_is_personalized_and_escaped():
    rendered = _campaign_html("<Maya>")
    assert "Hi &lt;Maya&gt;" in rendered
    assert "turn your priorities into clear Commitments" in rendered
    assert "https://upsprint.io/app?complete-profile=1" in rendered
    assert "sign in securely" in rendered
    assert "Hi Maya" in _campaign_text("Maya")
    assert CAMPAIGN_KEY == "initial-profile-completion-2026"


@pytest.mark.asyncio
async def test_google_prompt_targets_magic_link_members_without_tokens(monkeypatch):
    class Tokens:
        async def find_one(self, *_args, **_kwargs):
            return None

    class Db:
        google_tokens = Tokens()

    monkeypatch.setattr("routes.profile_completion._db", Db())
    assert await _google_prompt({
        "user_id": "user_1",
        "auth_type": "magic_link",
    }) == {"eligible": True, "connected": False}
    assert (await _google_prompt({
        "user_id": "user_1",
        "auth_type": "magic_link",
        "google_refresh_token": "present",
    }))["connected"] is True


@pytest.mark.asyncio
async def test_google_prompt_uses_valid_user_token_when_token_doc_is_stale(monkeypatch):
    class Tokens:
        async def find_one(self, *_args, **_kwargs):
            return {
                "access_token": "stale",
                "expires_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
            }

    class Db:
        google_tokens = Tokens()

    monkeypatch.setattr("routes.profile_completion._db", Db())
    result = await _google_prompt({
        "user_id": "user_1",
        "auth_type": "magic_link",
        "google_access_token": "current",
        "google_token_expires_at": (
            datetime.now(timezone.utc) + timedelta(hours=1)
        ).isoformat(),
    })
    assert result["connected"] is True


@pytest.mark.asyncio
async def test_google_link_intent_is_bound_to_authenticated_member(monkeypatch):
    inserted = []

    class Tokens:
        async def find_one(self, *_args, **_kwargs):
            return None

    class Intents:
        async def insert_one(self, document):
            inserted.append(document)

    class Db:
        google_tokens = Tokens()
        google_link_intents = Intents()

    async def get_user(_request):
        return {
            "user_id": "user_magic",
            "email": "maya@example.com",
            "auth_type": "magic_link",
        }

    monkeypatch.setattr("routes.profile_completion._db", Db())
    monkeypatch.setattr("routes.profile_completion._get_user", get_user)
    result = await create_google_link_intent(object())
    assert result["oauth_url"].startswith("/api/oauth/start/google?link_intent=")
    assert inserted[0]["user_id"] == "user_magic"
    assert inserted[0]["email"] == "maya@example.com"
    assert inserted[0]["used"] is False
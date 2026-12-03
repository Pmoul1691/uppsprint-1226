import pytest
from models.schemas import CommitmentCreate, CommitmentUpdate


@pytest.mark.asyncio
@pytest.mark.parametrize("original, expected", [("peak", "High"), ("medium", "Med"), ("low", "Low"), (None, "Med")])
async def test_shared_creator_canonicalizes_non_schema_writers(monkeypatch, original, expected):
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from services import commitment_allowance

    database = MagicMock()
    database.commitments.find_one = AsyncMock(return_value=None)
    database.commitments.insert_one = AsyncMock()
    monkeypatch.setattr(commitment_allowance, "reserve_commitment_creation",
                        AsyncMock(return_value=SimpleNamespace(already_committed=False, owner_token=None)))
    document = {"id": "priority-case", "title": "Follow up", "priority": original}
    assert await commitment_allowance.create_commitment({"user_id": "member"}, document, database)
    assert database.commitments.insert_one.call_args.args[0]["priority"] == expected
    assert document["priority"] == original

@pytest.mark.parametrize("old,new", [("peak", "High"), ("high", "High"), ("medium", "Med"), ("low", "Low"), ("Med", "Med")])
def test_priority_normalized_at_write_boundary(old, new):
    assert CommitmentCreate(title="Next action", priority=old).priority == new
    assert CommitmentUpdate(priority=old).priority == new

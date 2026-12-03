"""Incomplete legacy rows cannot break discovery or expose managed Circles."""
import pytest
from fastapi.testclient import TestClient


@pytest.mark.parametrize("path", ["/api/circles/discover", "/api/circles/public"])
def test_directory_skips_incomplete_rows(db, local_member_factory, path):
    from server import app
    from uuid import uuid4

    owner = local_member_factory()
    viewer = local_member_factory()
    prefix = f"directory_{uuid4().hex}"
    valid = {
        "circle_id": prefix, "name": "Public test Circle",
        "owner_id": owner["user_id"], "is_public": True, "max_members": 5,
    }
    records = [
        valid,
        {**valid, "circle_id": prefix + "_missing_owner", "owner_id": None},
        {**valid, "circle_id": prefix + "_missing_name", "name": None},
        {**valid, "circle_id": prefix + "_bad_capacity", "max_members": None},
        {**valid, "circle_id": prefix + "_managed", "layer_managed": True, "is_public": False},
    ]
    db.circles.insert_many(records)
    try:
        with TestClient(app, raise_server_exceptions=True) as client:
            response = client.get(path, headers=viewer["headers"])
        assert response.status_code == 200, response.text
        ids = {circle["circle_id"] for circle in response.json()}
        assert prefix in ids
        assert not any(prefix + suffix in ids for suffix in (
            "_missing_owner", "_missing_name", "_bad_capacity", "_managed",
        ))
        assert "invite_code" not in response.text
    finally:
        db.circles.delete_many({"circle_id": {"$in": [row["circle_id"] for row in records]}})

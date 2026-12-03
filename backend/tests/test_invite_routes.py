"""Circle invitation HTTP contracts using disposable members, never mongosh."""
import os
from uuid import uuid4

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"]


@pytest.fixture
def circle(local_member_factory, db):
    owner = local_member_factory(name="Invite owner")
    circle_id = f"invite_circle_{uuid4().hex}"
    code = uuid4().hex
    db.circles.insert_one({
        "circle_id": circle_id, "owner_id": owner["user_id"],
        "name": "Local invitation Circle", "description": "Local invitation test",
        "invite_code": code, "circle_type": "accountability",
        "max_members": 8, "is_public": True,
    })
    db.circle_memberships.insert_one({
        "membership_id": uuid4().hex, "circle_id": circle_id,
        "user_id": owner["user_id"], "role": "owner", "status": "active",
    })
    return {"id": circle_id, "code": code, "owner": owner}


@pytest.mark.parametrize("field,expected", [
    ("name", "Local invitation Circle"),
    ("description", "Local invitation test"),
    ("circle_type", "accountability"),
    ("owner_name", "Invite owner"),
    ("member_count", 1), ("max_members", 8), ("spots_available", 7),
])
def test_public_invitation_metadata(circle, field, expected):
    response = requests.get(
        f"{BASE_URL}/api/circles/invite/{circle['code']}", timeout=10,
    )
    assert response.status_code == 200
    assert response.json()[field] == expected
    assert "email" not in response.json()


def test_invalid_invitation_returns_404(local_test_server):
    response = requests.get(
        f"{BASE_URL}/api/circles/invite/unknown-{uuid4().hex}", timeout=10,
    )
    assert response.status_code == 404


def test_empty_invitation_is_rejected(local_test_server):
    response = requests.get(
        f"{BASE_URL}/api/circles/invite/", timeout=10, allow_redirects=True,
    )
    assert response.status_code in (401, 404, 405)


@pytest.mark.parametrize("operation", ["invite-link", "join"])
def test_private_invitation_operations_require_auth(circle, operation):
    if operation == "join":
        response = requests.post(
            f"{BASE_URL}/api/circles/join-via-link/{circle['code']}", timeout=10,
        )
    else:
        response = requests.get(
            f"{BASE_URL}/api/circles/{circle['id']}/invite-link", timeout=10,
        )
    assert response.status_code == 401


def test_only_owner_can_get_invitation_link(circle, local_member_factory):
    url = f"{BASE_URL}/api/circles/{circle['id']}/invite-link"
    response = requests.get(url, headers=circle["owner"]["headers"], timeout=10)
    assert response.status_code == 200
    assert response.json()["invite_code"] == circle["code"]
    assert response.json()["invite_link"].endswith(f"/join/{circle['code']}")
    other = local_member_factory()
    assert requests.get(url, headers=other["headers"], timeout=10).status_code == 403


def test_invitation_link_uses_current_preview_host(circle):
    headers = {
        **circle["owner"]["headers"],
        "X-Forwarded-Host": "preview.example.invalid",
        "X-Forwarded-Proto": "https",
    }
    response = requests.get(
        f"{BASE_URL}/api/circles/{circle['id']}/invite-link",
        headers=headers, timeout=10,
    )
    assert response.status_code == 200
    assert response.json()["invite_link"] == (
        f"https://preview.example.invalid/join/{circle['code']}"
    )


def test_signed_in_member_cannot_join_unknown_invitation(local_member_factory):
    response = requests.post(
        f"{BASE_URL}/api/circles/join-via-link/unknown-{uuid4().hex}",
        headers=local_member_factory()["headers"], timeout=10,
    )
    assert response.status_code == 404


def test_signed_in_invitation_join_persists_membership(circle, local_member_factory, db):
    member = local_member_factory()
    url = f"{BASE_URL}/api/circles/join-via-link/{circle['code']}"
    response = requests.post(url, headers=member["headers"], timeout=10)
    assert response.status_code == 200
    assert response.json()["circle_id"] == circle["id"]
    query = {"circle_id": circle["id"], "user_id": member["user_id"], "status": "active"}
    assert db.circle_memberships.count_documents(query) == 1
    assert requests.post(url, headers=member["headers"], timeout=10).status_code == 400
    assert db.circle_memberships.count_documents(query) == 1

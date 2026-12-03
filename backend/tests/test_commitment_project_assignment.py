"""
Test the project_id set / clear / omit contract for PUT /api/commitments/{id}.

The handler (update_commitment in server_legacy_routes.py) distinguishes three
cases via Pydantic model_fields_set:

  1. project_id present and non-null  → stored via $set
  2. project_id present and null      → removed via $unset  (explicit clear)
  3. project_id absent from payload   → existing value left untouched

These tests pin that contract so a refactor can't silently regress case 2.
Assertions inspect the raw Mongo document (not just the HTTP response) so that
a bug that returns the old value in the response but fails to $unset in the DB
is still caught.

Harness: local mongod, test server on port 8001 (see conftest.py).
Run with:
    cd backend && env -u MONGO_URL python -m pytest tests/test_commitment_project_assignment.py -q
"""
import uuid
import os

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


# ---------------------------------------------------------------------------
# Module-scoped helpers
# ---------------------------------------------------------------------------

def _register_user(db):
    """Seed a disposable authenticated member for assignment contracts."""
    from http_members import LocalMembers
    member = LocalMembers(db).create(name="Project Test User")
    return member["user_id"], member["headers"]


def _create_commitment(auth_headers, project_id=None):
    """Create a commitment, optionally with an initial project_id.
    Returns the commitment id string.
    """
    body = {
        "title": f"proj-test-{uuid.uuid4().hex[:6]}",
        "priority": "medium",
    }
    if project_id is not None:
        body["project_id"] = project_id
    resp = requests.post(f"{BASE_URL}/api/commitments", json=body, headers=auth_headers)
    assert resp.status_code in (200, 201), f"create failed: {resp.text}"
    return resp.json()["id"]


def _get_raw_doc(db, commitment_id):
    """Fetch the raw Mongo document (no _id) for the given commitment."""
    doc = db.commitments.find_one({"id": commitment_id}, {"_id": 0})
    assert doc is not None, f"commitment {commitment_id} not found in DB"
    return doc


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class TestCommitmentProjectAssignment:
    """Pin the project_id set/clear/omit contract of PUT /api/commitments/{id}."""

    def test_set_project_id_stores_value(self, db):
        """PUT with a non-null project_id must persist it in the document."""
        _, headers = _register_user(db)
        commitment_id = _create_commitment(headers)
        project_id = f"proj_{uuid.uuid4().hex[:8]}"

        resp = requests.put(
            f"{BASE_URL}/api/commitments/{commitment_id}",
            json={"project_id": project_id},
            headers=headers,
        )
        assert resp.status_code == 200, f"PUT failed: {resp.text}"

        doc = _get_raw_doc(db, commitment_id)
        assert doc.get("project_id") == project_id, (
            f"Expected project_id={project_id!r} in DB doc, got {doc.get('project_id')!r}"
        )

    def test_explicit_null_project_id_removes_field(self, db):
        """PUT with explicit project_id: null must $unset the field (not just set it to None)."""
        _, headers = _register_user(db)
        project_id = f"proj_{uuid.uuid4().hex[:8]}"
        commitment_id = _create_commitment(headers, project_id=project_id)

        # Confirm it was stored
        doc_before = _get_raw_doc(db, commitment_id)
        assert doc_before.get("project_id") == project_id, (
            "Pre-condition: project_id should be set before the clear"
        )

        # Send explicit null — JSON: {"project_id": null}
        resp = requests.put(
            f"{BASE_URL}/api/commitments/{commitment_id}",
            json={"project_id": None},
            headers=headers,
        )
        assert resp.status_code == 200, f"PUT (clear) failed: {resp.text}"

        doc_after = _get_raw_doc(db, commitment_id)
        # The field must be ABSENT, not just None — $unset removes it entirely.
        assert "project_id" not in doc_after, (
            f"project_id should be absent after explicit-null clear, "
            f"but doc still contains project_id={doc_after.get('project_id')!r}"
        )

    def test_omit_project_id_leaves_existing_value_untouched(self, db):
        """PUT that omits project_id entirely must not disturb an existing project_id."""
        _, headers = _register_user(db)
        project_id = f"proj_{uuid.uuid4().hex[:8]}"
        commitment_id = _create_commitment(headers, project_id=project_id)

        # Confirm it was stored
        doc_before = _get_raw_doc(db, commitment_id)
        assert doc_before.get("project_id") == project_id, (
            "Pre-condition: project_id should be set before the rename"
        )

        # PUT omits project_id — only a rename is sent
        resp = requests.put(
            f"{BASE_URL}/api/commitments/{commitment_id}",
            json={"title": "renamed title"},
            headers=headers,
        )
        assert resp.status_code == 200, f"PUT (rename) failed: {resp.text}"

        doc_after = _get_raw_doc(db, commitment_id)
        assert doc_after.get("project_id") == project_id, (
            f"project_id should be unchanged after a rename-only PUT, "
            f"got {doc_after.get('project_id')!r}"
        )
        assert doc_after.get("title") == "renamed title", "title should have been updated"

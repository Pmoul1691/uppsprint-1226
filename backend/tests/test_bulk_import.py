"""
Tests for Bulk Import Feature (CSV/XLSX to Commitments)
Endpoints tested:
- GET /api/commitments/import/template - Download CSV template
- POST /api/commitments/import/preview - Preview/validate uploaded file
- POST /api/commitments/import/execute - Execute import
"""

import pytest
import requests
import os
import io
import uuid
import jwt
from datetime import datetime, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL').rstrip('/')

# Test CSV content - valid rows
VALID_CSV = """title,description,priority,sprint_slot,estimated_minutes,deadline,recurrence,assignee,custom_field
"TEST_Task 1","Test description 1",High,1,30,2026-03-20,daily,"john@test.com","Project: Alpha"
"TEST_Task 2","Test description 2",Med,2,45,2026-03-25,weekly,"","Category: Sales"
"TEST_Task 3","Quick task",Low,3,15,,none,"",""
"""

# Test CSV with invalid rows
INVALID_CSV = """title,description,priority,sprint_slot,estimated_minutes,deadline,recurrence,assignee,custom_field
"","Missing title is invalid",High,1,30,2026-03-20,daily,"",""
"TEST_Valid Task","This row is valid",Med,2,45,2026-03-25,weekly,"",""
"TEST_Invalid Sprint","Testing",High,99,30,2026-03-20,none,"",""
"TEST_Invalid Priority","Testing",InvalidPriority,1,30,2026-03-20,none,"",""
"""

class TestBulkImportTemplate:
    """Test CSV template download endpoint"""
    
    def test_template_download_returns_csv(self):
        """GET /api/commitments/import/template should return downloadable CSV"""
        response = requests.get(f"{BASE_URL}/api/commitments/import/template")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        # Check content type is CSV
        content_type = response.headers.get('content-type', '')
        assert 'csv' in content_type.lower() or 'text' in content_type.lower(), \
            f"Expected CSV content type, got {content_type}"
        
        # Check content disposition for filename
        content_disposition = response.headers.get('content-disposition', '')
        assert 'attachment' in content_disposition.lower(), \
            f"Expected attachment disposition, got {content_disposition}"
        assert 'ultradia_import_template.csv' in content_disposition, \
            f"Expected template filename in disposition, got {content_disposition}"
        
        # Verify CSV content has expected headers
        csv_content = response.text
        expected_headers = ['title', 'description', 'priority', 'sprint_slot', 
                           'estimated_minutes', 'deadline', 'recurrence', 'assignee', 'custom_field']
        for header in expected_headers:
            assert header in csv_content.lower(), f"Missing expected header: {header}"
        
        print(f"✅ Template download successful - {len(csv_content)} bytes")
    
    def test_template_no_auth_required(self):
        """Template endpoint should work without authentication"""
        response = requests.get(f"{BASE_URL}/api/commitments/import/template")
        assert response.status_code == 200, "Template should be accessible without auth"
        print("✅ Template accessible without auth")


class TestBulkImportPreview:
    """Test CSV/XLSX preview and validation endpoint"""
    
    @pytest.fixture(autouse=True)
    def setup(self, api_client, auth_token):
        self.client = api_client
        self.token = auth_token
        if not self.token:
            pytest.skip("Authentication required for preview tests")
    
    def test_preview_valid_csv(self, api_client, auth_token):
        """POST /api/commitments/import/preview with valid CSV should return preview"""
        files = {'file': ('test_import.csv', io.BytesIO(VALID_CSV.encode('utf-8')), 'text/csv')}
        headers = {'Authorization': f'Bearer {auth_token}'}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/preview",
            files=files,
            headers=headers
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert 'total_rows' in data, "Response missing total_rows"
        assert 'valid_rows' in data, "Response missing valid_rows"
        assert 'invalid_rows' in data, "Response missing invalid_rows"
        assert 'rows' in data, "Response missing rows"
        
        # All 3 rows should be valid
        assert data['total_rows'] == 3, f"Expected 3 total rows, got {data['total_rows']}"
        assert data['valid_rows'] == 3, f"Expected 3 valid rows, got {data['valid_rows']}"
        assert data['invalid_rows'] == 0, f"Expected 0 invalid rows, got {data['invalid_rows']}"
        
        # Check row data structure
        first_row = data['rows'][0]
        assert first_row['title'] == 'TEST_Task 1', f"Unexpected title: {first_row['title']}"
        assert first_row['is_valid'] == True, "First row should be valid"
        assert first_row['priority'] == 'High', f"Unexpected priority: {first_row['priority']}"
        assert first_row['sprint_slot'] == 1, f"Unexpected sprint_slot: {first_row['sprint_slot']}"
        assert first_row['recurrence'] == 'daily', f"Unexpected recurrence: {first_row['recurrence']}"
        
        print(f"✅ Preview valid CSV: {data['valid_rows']} valid, {data['invalid_rows']} invalid")
    
    def test_preview_mixed_csv(self, api_client, auth_token):
        """POST /api/commitments/import/preview with mixed valid/invalid rows"""
        files = {'file': ('test_mixed.csv', io.BytesIO(INVALID_CSV.encode('utf-8')), 'text/csv')}
        headers = {'Authorization': f'Bearer {auth_token}'}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/preview",
            files=files,
            headers=headers
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert data['total_rows'] == 4, f"Expected 4 total rows, got {data['total_rows']}"
        
        # Check that invalid rows are identified
        invalid_count = data['invalid_rows']
        assert invalid_count >= 1, f"Expected at least 1 invalid row, got {invalid_count}"
        
        # First row (missing title) should be invalid
        first_row = data['rows'][0]
        assert first_row['is_valid'] == False, "First row should be invalid (missing title)"
        assert len(first_row['errors']) > 0, "Invalid row should have errors"
        
        print(f"✅ Preview mixed CSV: {data['valid_rows']} valid, {data['invalid_rows']} invalid")
        for row in data['rows']:
            if not row['is_valid']:
                print(f"  Row {row['row_number']}: {row['errors']}")
    
    def test_preview_requires_auth(self):
        """POST /api/commitments/import/preview should require auth"""
        files = {'file': ('test.csv', io.BytesIO(VALID_CSV.encode('utf-8')), 'text/csv')}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/preview",
            files=files
        )
        
        assert response.status_code == 401, f"Expected 401 without auth, got {response.status_code}"
        print("✅ Preview requires authentication")


class TestBulkImportExecute:
    """Test bulk import execution endpoint"""
    
    def test_execute_creates_commitments(self, api_client, auth_token, cleanup_test_commitments):
        """POST /api/commitments/import/execute should create commitments"""
        if not auth_token:
            pytest.skip("Authentication required for execute tests")
        
        files = {'file': ('test_import.csv', io.BytesIO(VALID_CSV.encode('utf-8')), 'text/csv')}
        headers = {'Authorization': f'Bearer {auth_token}'}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/execute",
            files=files,
            headers=headers
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert 'imported_count' in data, "Response missing imported_count"
        assert 'skipped_count' in data, "Response missing skipped_count"
        assert 'synced_to_google' in data, "Response missing synced_to_google"
        assert 'imported_ids' in data, "Response missing imported_ids"
        assert 'skipped_rows' in data, "Response missing skipped_rows"
        
        # Should import all 3 valid rows
        assert data['imported_count'] == 3, f"Expected 3 imported, got {data['imported_count']}"
        assert len(data['imported_ids']) == 3, f"Expected 3 IDs, got {len(data['imported_ids'])}"
        assert data['skipped_count'] == 0, f"Expected 0 skipped, got {data['skipped_count']}"
        
        print(f"✅ Execute imported {data['imported_count']} tasks, synced {data['synced_to_google']} to Google")
        
        # Verify tasks were created by fetching them
        get_response = requests.get(
            f"{BASE_URL}/api/commitments",
            headers=headers
        )
        assert get_response.status_code == 200, "Failed to fetch commitments"
        
        commitments = get_response.json()
        imported_titles = [c['title'] for c in commitments if c['title'].startswith('TEST_')]
        assert len(imported_titles) >= 3, f"Expected at least 3 TEST_ commitments, found {len(imported_titles)}"
        
        print(f"✅ Verified {len(imported_titles)} imported commitments in database")
    
    def test_execute_skips_invalid_rows(self, api_client, auth_token, cleanup_test_commitments):
        """Execute should skip invalid rows and report them"""
        if not auth_token:
            pytest.skip("Authentication required")
        
        files = {'file': ('test_mixed.csv', io.BytesIO(INVALID_CSV.encode('utf-8')), 'text/csv')}
        headers = {'Authorization': f'Bearer {auth_token}'}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/execute",
            files=files,
            headers=headers
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        
        # First row has no title so should be skipped
        assert data['skipped_count'] >= 1, f"Expected at least 1 skipped, got {data['skipped_count']}"
        assert len(data['skipped_rows']) >= 1, "Expected skipped_rows details"
        
        # Check skipped row has reason
        skipped = data['skipped_rows'][0]
        assert 'row' in skipped, "Skipped row missing row number"
        assert 'reason' in skipped, "Skipped row missing reason"
        
        print(f"✅ Execute skipped {data['skipped_count']} invalid rows")
        for skip in data['skipped_rows']:
            print(f"  Row {skip['row']}: {skip['reason']}")

    def test_execute_retries_with_stable_ids_and_rejects_key_reuse(self, api_client, auth_token, cleanup_test_commitments, db):
        """A keyed retry resumes existing rows; a changed upload cannot reuse its key."""
        if not auth_token:
            pytest.skip("Authentication required")

        key = f"bulk-import-{uuid.uuid4().hex}"
        headers = {'Authorization': f'Bearer {auth_token}'}
        content = VALID_CSV.encode('utf-8')

        def execute(upload, operation_key):
            return requests.post(
                f"{BASE_URL}/api/commitments/import/execute",
                files={'file': ('test_import.csv', io.BytesIO(upload), 'text/csv')},
                data={'idempotency_key': operation_key},
                headers=headers,
            )

        first = execute(content, key)
        assert first.status_code == 200, first.text
        first_result = first.json()
        assert first_result['imported_count'] == 3

        retry = execute(content, key)
        assert retry.status_code == 200, retry.text
        retry_result = retry.json()
        assert retry_result['imported_ids'] == first_result['imported_ids']
        assert db.commitments.count_documents({
            "id": {"$in": first_result['imported_ids']},
        }) == 3

        changed_content = VALID_CSV.replace("Test description 1", "Changed payload").encode('utf-8')
        mismatch = execute(changed_content, key)
        assert mismatch.status_code == 409, mismatch.text
    
    def test_execute_requires_auth(self, local_test_server):
        """POST /api/commitments/import/execute should require auth"""
        files = {'file': ('test.csv', io.BytesIO(VALID_CSV.encode('utf-8')), 'text/csv')}
        
        response = requests.post(
            f"{BASE_URL}/api/commitments/import/execute",
            files=files
        )
        
        assert response.status_code == 401, f"Expected 401 without auth, got {response.status_code}"
        print("✅ Execute requires authentication")


# Pytest fixtures
@pytest.fixture(scope="session")
def api_client():
    """Create requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


@pytest.fixture(scope="module")
def auth_token(api_client, db):
    """Get authentication token by registering a test user"""
    unique_id = uuid.uuid4().hex[:8]
    test_email = f"test_bulk_{unique_id}@test.com"
    test_password = "TestPass123!"
    
    # Register user
    register_response = api_client.post(
        f"{BASE_URL}/api/auth/register",
        json={
            "email": test_email,
            "password": test_password,
            "name": "Test Bulk Import User"
        }
    )
    
    if register_response.status_code == 200:
        token = register_response.json().get("token")
        _upgrade_import_test_user(db, token)
        print(f"✅ Test user registered: {test_email}")
        return token
    elif register_response.status_code == 400 and "already registered" in register_response.text.lower():
        # Login instead
        login_response = api_client.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": test_email, "password": test_password}
        )
        if login_response.status_code == 200:
            token = login_response.json().get("token")
            _upgrade_import_test_user(db, token)
            return token
    
    print(f"⚠️ Auth setup failed: {register_response.status_code} - {register_response.text}")
    return None


def _upgrade_import_test_user(db, token):
    payload = jwt.decode(token, options={"verify_signature": False})
    db.users.update_one(
        {"user_id": payload["user_id"]},
        {"$set": {"subscription_tier": "pro", "subscription_status": "active"}},
    )


@pytest.fixture
def cleanup_test_commitments(api_client, auth_token):
    """Cleanup TEST_ prefixed commitments after test"""
    yield
    
    if not auth_token:
        return
    
    headers = {'Authorization': f'Bearer {auth_token}'}
    
    # Get all commitments
    response = api_client.get(f"{BASE_URL}/api/commitments", headers=headers)
    if response.status_code != 200:
        return
    
    commitments = response.json()
    
    # Delete TEST_ prefixed ones
    deleted = 0
    for c in commitments:
        if c.get('title', '').startswith('TEST_'):
            del_response = requests.delete(
                f"{BASE_URL}/api/commitments/{c['id']}",
                headers=headers
            )
            if del_response.status_code in [200, 204]:
                deleted += 1
    
    if deleted > 0:
        print(f"🧹 Cleaned up {deleted} test commitments")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

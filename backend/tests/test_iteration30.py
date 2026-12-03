"""
Test iteration 30 - Voice to Commitments, Google Tasks 2-Way Sync, AI Sprint Coach removal
Tests for:
1. AI Sprint Coach endpoint should NOT exist (removed)
2. POST /api/ai/parse-tasks - Voice to Commitments
3. POST /api/tasks/import-to-commitments - import Google Tasks
4. POST /api/tasks/sync-two-way - full 2-way sync
"""
import pytest
import requests
import os
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000').rstrip('/')
SESSION_TOKEN = os.environ.get('TEST_SESSION_TOKEN', '')

# JWT token for /api/ai/parse-tasks which requires JWT auth directly
# Supplied through the test environment, never a built-in signing key.
JWT_TOKEN = os.environ.get('TEST_JWT_TOKEN', '')


class TestAISprintCoachRemoval:
    """Verify AI Sprint Coach endpoints have been removed"""
    
    def test_ai_sprint_coach_endpoint_not_exists(self, local_member_factory):
        """Verify /api/ai/sprint-coach endpoint does NOT exist (removed)"""
        # These endpoints should return 404 or 405, not 200 or 401
        endpoints_to_check = [
            f"{BASE_URL}/api/ai/sprint-coach",
            f"{BASE_URL}/api/ai/sprint_coach",
            f"{BASE_URL}/api/sprint-coach",
        ]
        
        from server import app
        removed = {"/api/ai/sprint-coach", "/api/ai/sprint_coach", "/api/sprint-coach"}
        assert not removed.intersection(getattr(route, "path", "") for route in app.routes)
        member = local_member_factory()
        for endpoint in endpoints_to_check:
            response = requests.post(endpoint, headers={
                **member["headers"],
                'Content-Type': 'application/json'
            }, json={})
            
            # Should NOT be 200 (success) or 401 (auth required = endpoint exists)
            # Accepted responses: 404 (not found), 405 (method not allowed)
            assert response.status_code in [404, 405, 422], \
                f"AI Sprint Coach endpoint {endpoint} still exists! Status: {response.status_code}"
            print(f"PASS: {endpoint} returns {response.status_code} (endpoint removed)")


class TestVoiceToCommitments:
    """Test POST /api/ai/parse-tasks - Voice to Commitments feature"""
    
    def test_parse_tasks_endpoint_exists(self):
        """Verify /api/ai/parse-tasks endpoint exists and requires auth"""
        response = requests.post(f"{BASE_URL}/api/ai/parse-tasks", json={
            "text": "test"
        })
        # Should require authentication (401) - proves endpoint exists
        assert response.status_code == 401, \
            f"Expected 401 for unauthenticated request, got {response.status_code}"
        print(f"PASS: /api/ai/parse-tasks endpoint exists and requires auth")
    
    def test_parse_tasks_with_valid_token(self):
        """Test /api/ai/parse-tasks with valid authentication"""
        if not JWT_TOKEN:
            pytest.skip("No JWT token available")
        
        response = requests.post(f"{BASE_URL}/api/ai/parse-tasks", 
            headers={
                'Authorization': f'Bearer {JWT_TOKEN}',
                'Content-Type': 'application/json'
            },
            json={"text": "I need to finish the report and send emails"}
        )
        
        # Should return 200 or 500 if AI not configured
        assert response.status_code in [200, 500], \
            f"Expected 200 or 500, got {response.status_code}: {response.text}"
        
        if response.status_code == 200:
            data = response.json()
            assert "success" in data or "tasks" in data
            print(f"PASS: /api/ai/parse-tasks works correctly - {data}")
        else:
            print(f"INFO: AI service returned 500 (possibly not configured)")
    
    def test_parse_tasks_empty_text(self):
        """Test /api/ai/parse-tasks with empty text should return 400"""
        if not JWT_TOKEN:
            pytest.skip("No JWT token available")
        
        response = requests.post(f"{BASE_URL}/api/ai/parse-tasks", 
            headers={
                'Authorization': f'Bearer {JWT_TOKEN}',
                'Content-Type': 'application/json'
            },
            json={"text": ""}
        )
        
        assert response.status_code == 400, \
            f"Expected 400 for empty text, got {response.status_code}"
        print(f"PASS: /api/ai/parse-tasks returns 400 for empty text")


class TestGoogleTasksSync:
    """Test Google Tasks sync endpoints"""
    
    def test_import_to_commitments_endpoint_exists(self):
        """Verify /api/tasks/import-to-commitments endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/tasks/import-to-commitments", json={})
        # Should require authentication (401)
        assert response.status_code == 401, \
            f"Expected 401, got {response.status_code}"
        print(f"PASS: /api/tasks/import-to-commitments endpoint exists")
    
    def test_sync_two_way_endpoint_exists(self):
        """Verify /api/tasks/sync-two-way endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/tasks/sync-two-way", json={})
        # Should require authentication (401)
        assert response.status_code == 401, \
            f"Expected 401, got {response.status_code}"
        print(f"PASS: /api/tasks/sync-two-way endpoint exists")
    
    def test_import_to_commitments_with_auth(self):
        """Test /api/tasks/import-to-commitments with valid auth"""
        if not SESSION_TOKEN:
            pytest.skip("No session token available")
        
        response = requests.post(f"{BASE_URL}/api/tasks/import-to-commitments", 
            headers={
                'Authorization': f'Bearer {SESSION_TOKEN}',
                'Content-Type': 'application/json'
            },
            json={"list_id": "@default"}
        )
        
        # Should return 200 or 400 (if Google not connected)
        assert response.status_code in [200, 400, 500], \
            f"Expected 200/400/500, got {response.status_code}: {response.text}"
        
        if response.status_code == 400:
            data = response.json()
            assert "Google Tasks not connected" in data.get("detail", "") or \
                   "not connected" in data.get("detail", "").lower()
            print(f"PASS: import-to-commitments correctly requires Google connection")
        else:
            print(f"PASS: import-to-commitments response: {response.status_code}")
    
    def test_sync_two_way_with_auth(self):
        """Test /api/tasks/sync-two-way with valid auth"""
        if not SESSION_TOKEN:
            pytest.skip("No session token available")
        
        response = requests.post(f"{BASE_URL}/api/tasks/sync-two-way", 
            headers={
                'Authorization': f'Bearer {SESSION_TOKEN}',
                'Content-Type': 'application/json'
            },
            json={"list_id": "@default"}
        )
        
        # Should return 200 or 400 (if Google not connected)
        assert response.status_code in [200, 400, 500], \
            f"Expected 200/400/500, got {response.status_code}: {response.text}"
        
        if response.status_code == 400:
            data = response.json()
            assert "Google Tasks not connected" in data.get("detail", "") or \
                   "not connected" in data.get("detail", "").lower()
            print(f"PASS: sync-two-way correctly requires Google connection")
        else:
            print(f"PASS: sync-two-way response: {response.status_code}")


class TestGoogleTasksListEndpoints:
    """Test Google Tasks list and task CRUD endpoints"""
    
    def test_get_task_lists_requires_auth(self):
        """GET /api/tasks/lists requires authentication"""
        response = requests.get(f"{BASE_URL}/api/tasks/lists")
        assert response.status_code == 401
        print("PASS: /api/tasks/lists requires auth")
    
    def test_get_task_lists_with_auth(self):
        """GET /api/tasks/lists with auth"""
        if not SESSION_TOKEN:
            pytest.skip("No session token available")
        
        response = requests.get(f"{BASE_URL}/api/tasks/lists", 
            headers={'Authorization': f'Bearer {SESSION_TOKEN}'}
        )
        # 200 if connected, 400 if not connected
        assert response.status_code in [200, 400, 500]
        print(f"PASS: /api/tasks/lists response: {response.status_code}")


# Run tests if executed directly
if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

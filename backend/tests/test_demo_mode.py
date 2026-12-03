"""
Demo Mode Feature Tests
Tests for GET /api/demo/status, POST /api/demo/generate, POST /api/demo/clear
"""
import pytest
import requests
import jwt
import os
from datetime import datetime, timedelta, timezone

# Get API URL from environment
BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# JWT configuration from test_credentials.md
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
TEST_USER_ID = "user_e6920b76e381"
TEST_EMAIL = "peter@1691inc.com"


def generate_jwt_token(user_id=TEST_USER_ID, email=TEST_EMAIL):
    """Generate a valid JWT token for testing"""
    token_data = {
        "user_id": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=7)
    }
    return jwt.encode(token_data, JWT_SECRET, algorithm=JWT_ALGORITHM)


@pytest.fixture
def auth_headers():
    """Fixture to provide authenticated headers"""
    token = generate_jwt_token()
    return {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }


class TestDemoModeStatus:
    """Tests for GET /api/demo/status endpoint"""
    
    def test_demo_status_returns_200(self, auth_headers):
        """Test that demo status endpoint returns 200 for authenticated user"""
        response = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
    def test_demo_status_returns_demo_mode_field(self, auth_headers):
        """Test that demo status response contains demo_mode boolean field"""
        response = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()
        assert "demo_mode" in data, "Response should contain 'demo_mode' field"
        assert isinstance(data["demo_mode"], bool), "demo_mode should be a boolean"
        
    def test_demo_status_requires_auth(self):
        """Test that demo status endpoint requires authentication"""
        response = requests.get(f"{BASE_URL}/api/demo/status")
        assert response.status_code in [401, 403], f"Expected 401/403 without auth, got {response.status_code}"


class TestDemoModeGenerate:
    """Tests for POST /api/demo/generate endpoint"""
    
    def test_generate_demo_returns_200(self, auth_headers):
        """Test that generate demo endpoint returns 200"""
        response = requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
    def test_generate_demo_returns_success_and_stats(self, auth_headers):
        """Test that generate demo returns success flag and stats"""
        response = requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()
        
        # Check success flag
        assert data.get("success") == True, "Response should have success=True"
        assert data.get("demo_mode") == True, "Response should have demo_mode=True"
        
        # Check stats structure
        assert "stats" in data, "Response should contain 'stats' field"
        stats = data["stats"]
        assert "sprints" in stats, "Stats should contain 'sprints'"
        assert "tasks_completed" in stats, "Stats should contain 'tasks_completed'"
        assert "max_streak" in stats, "Stats should contain 'max_streak'"
        
    def test_generate_demo_creates_sprint_logs(self, auth_headers):
        """Test that generate demo creates sprint logs with is_demo flag"""
        # Generate demo data
        response = requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()
        
        # Verify sprints were created
        assert data["stats"]["sprints"] > 0, "Should create sprint logs"
        
    def test_generate_demo_sets_user_demo_mode_true(self, auth_headers):
        """Test that generate demo sets user.demo_mode to true"""
        # Generate demo data
        response = requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        assert response.status_code == 200
        
        # Check demo status
        status_response = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert status_response.status_code == 200
        assert status_response.json()["demo_mode"] == True, "User demo_mode should be True after generate"
        
    def test_generate_demo_requires_auth(self):
        """Test that generate demo endpoint requires authentication"""
        response = requests.post(f"{BASE_URL}/api/demo/generate")
        assert response.status_code in [401, 403], f"Expected 401/403 without auth, got {response.status_code}"


class TestDemoModeClear:
    """Tests for POST /api/demo/clear endpoint"""
    
    def test_clear_demo_returns_200(self, auth_headers):
        """Test that clear demo endpoint returns 200"""
        # First ensure demo mode is active
        requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        
        # Clear demo data
        response = requests.post(f"{BASE_URL}/api/demo/clear", headers=auth_headers)
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
    def test_clear_demo_returns_success_and_cleared_counts(self, auth_headers):
        """Test that clear demo returns success flag and cleared counts"""
        # First generate demo data
        requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        
        # Clear demo data
        response = requests.post(f"{BASE_URL}/api/demo/clear", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()
        
        # Check response structure
        assert data.get("success") == True, "Response should have success=True"
        assert data.get("demo_mode") == False, "Response should have demo_mode=False"
        assert "cleared" in data, "Response should contain 'cleared' field"
        
        cleared = data["cleared"]
        assert "sprints" in cleared, "Cleared should contain 'sprints' count"
        assert "commitments" in cleared, "Cleared should contain 'commitments' count"
        assert "activity_logs" in cleared, "Cleared should contain 'activity_logs' count"
        
    def test_clear_demo_sets_user_demo_mode_false(self, auth_headers):
        """Test that clear demo sets user.demo_mode to false"""
        # First generate demo data
        requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        
        # Clear demo data
        response = requests.post(f"{BASE_URL}/api/demo/clear", headers=auth_headers)
        assert response.status_code == 200
        
        # Check demo status
        status_response = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert status_response.status_code == 200
        assert status_response.json()["demo_mode"] == False, "User demo_mode should be False after clear"
        
    def test_clear_demo_requires_auth(self):
        """Test that clear demo endpoint requires authentication"""
        response = requests.post(f"{BASE_URL}/api/demo/clear")
        assert response.status_code in [401, 403], f"Expected 401/403 without auth, got {response.status_code}"


class TestDemoModeFullCycle:
    """Integration tests for full demo mode cycle"""
    
    def test_full_demo_cycle(self, auth_headers):
        """Test complete cycle: check status -> generate -> verify -> clear -> verify"""
        # Step 1: Check initial status
        status1 = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert status1.status_code == 200
        initial_demo_mode = status1.json()["demo_mode"]
        print(f"Initial demo_mode: {initial_demo_mode}")
        
        # Step 2: Generate demo data
        generate_response = requests.post(f"{BASE_URL}/api/demo/generate", headers=auth_headers)
        assert generate_response.status_code == 200
        gen_data = generate_response.json()
        assert gen_data["success"] == True
        assert gen_data["demo_mode"] == True
        print(f"Generated: {gen_data['stats']['sprints']} sprints, {gen_data['stats']['tasks_completed']} tasks")
        
        # Step 3: Verify demo mode is active
        status2 = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert status2.status_code == 200
        assert status2.json()["demo_mode"] == True, "Demo mode should be active after generate"
        
        # Step 4: Clear demo data
        clear_response = requests.post(f"{BASE_URL}/api/demo/clear", headers=auth_headers)
        assert clear_response.status_code == 200
        clear_data = clear_response.json()
        assert clear_data["success"] == True
        assert clear_data["demo_mode"] == False
        print(f"Cleared: {clear_data['cleared']['sprints']} sprints, {clear_data['cleared']['commitments']} commitments")
        
        # Step 5: Verify demo mode is inactive
        status3 = requests.get(f"{BASE_URL}/api/demo/status", headers=auth_headers)
        assert status3.status_code == 200
        assert status3.json()["demo_mode"] == False, "Demo mode should be inactive after clear"
        
        print("Full demo cycle completed successfully!")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])

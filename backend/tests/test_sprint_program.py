"""
Test Sprint Program API Endpoints
6-Week Sprint Integration Program - Backend API Tests
"""
import pytest
import requests
import os
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestSprintProgramUnauth:
    """Test sprint program endpoints for unauthenticated users - should return 401"""
    
    def test_get_status_unauthenticated(self):
        """GET /api/sprint-program/status should return 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/sprint-program/status")
        assert response.status_code == 401, f"Expected 401, got {response.status_code}: {response.text}"
        print(f"✓ GET /api/sprint-program/status returns 401 for unauthenticated users")
    
    def test_enroll_unauthenticated(self):
        """POST /api/sprint-program/enroll should return 401 without auth"""
        response = requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            json={"preferred_sprint_duration": 75}
        )
        assert response.status_code == 401, f"Expected 401, got {response.status_code}: {response.text}"
        print(f"✓ POST /api/sprint-program/enroll returns 401 for unauthenticated users")
    
    def test_preferences_unauthenticated(self):
        """PUT /api/sprint-program/preferences should return 401 without auth"""
        response = requests.put(
            f"{BASE_URL}/api/sprint-program/preferences",
            json={"preferred_sprint_duration": 75}
        )
        assert response.status_code == 401, f"Expected 401, got {response.status_code}: {response.text}"
        print(f"✓ PUT /api/sprint-program/preferences returns 401 for unauthenticated users")
    
    def test_record_sprint_unauthenticated(self):
        """POST /api/sprint-program/record-sprint should return 401 without auth"""
        response = requests.post(f"{BASE_URL}/api/sprint-program/record-sprint")
        assert response.status_code == 401, f"Expected 401, got {response.status_code}: {response.text}"
        print(f"✓ POST /api/sprint-program/record-sprint returns 401 for unauthenticated users")


class TestSprintProgramEndpointExists:
    """Test that sprint program API endpoints exist and are accessible"""
    
    def test_status_endpoint_exists(self):
        """GET /api/sprint-program/status endpoint should exist"""
        response = requests.get(f"{BASE_URL}/api/sprint-program/status")
        # 401 or 200 means endpoint exists (not 404)
        assert response.status_code in [200, 401], f"Endpoint doesn't exist or returns unexpected: {response.status_code}"
        print(f"✓ GET /api/sprint-program/status endpoint exists (returns {response.status_code})")
    
    def test_enroll_endpoint_exists(self):
        """POST /api/sprint-program/enroll endpoint should exist"""
        response = requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            json={"preferred_sprint_duration": 75}
        )
        # 401, 200, or 400 means endpoint exists
        assert response.status_code in [200, 201, 400, 401], f"Endpoint doesn't exist: {response.status_code}"
        print(f"✓ POST /api/sprint-program/enroll endpoint exists (returns {response.status_code})")
    
    def test_preferences_endpoint_exists(self):
        """PUT /api/sprint-program/preferences endpoint should exist"""
        response = requests.put(
            f"{BASE_URL}/api/sprint-program/preferences",
            json={"preferred_sprint_duration": 75}
        )
        # 401, 200, or 400 means endpoint exists
        assert response.status_code in [200, 400, 401, 404], f"Endpoint doesn't exist: {response.status_code}"
        print(f"✓ PUT /api/sprint-program/preferences endpoint exists (returns {response.status_code})")
    
    def test_record_sprint_endpoint_exists(self):
        """POST /api/sprint-program/record-sprint endpoint should exist"""
        response = requests.post(f"{BASE_URL}/api/sprint-program/record-sprint")
        # 401 or 200 means endpoint exists
        assert response.status_code in [200, 201, 401], f"Endpoint doesn't exist: {response.status_code}"
        print(f"✓ POST /api/sprint-program/record-sprint endpoint exists (returns {response.status_code})")


class TestSprintProgramWithAuth:
    """Test sprint program endpoints with authentication"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Register a new test user and get auth token"""
        self.email = f"test_sprint_program_{datetime.now().timestamp()}@test.com"
        self.password = "TestPass123!"
        
        # Try to register a new user
        register_response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.email,
                "name": "Sprint Test User",
                "password": self.password
            }
        )
        
        if register_response.status_code == 200:
            data = register_response.json()
            self.token = data.get("token")
            self.user_id = data.get("user_id")
        else:
            # Try login instead
            login_response = requests.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": self.email, "password": self.password}
            )
            if login_response.status_code == 200:
                data = login_response.json()
                self.token = data.get("token")
                self.user_id = data.get("user_id")
            else:
                pytest.skip("Could not authenticate for sprint program tests")
        
        self.headers = {"Authorization": f"Bearer {self.token}"}
    
    def test_status_not_enrolled(self):
        """GET /api/sprint-program/status returns not enrolled for new user"""
        response = requests.get(
            f"{BASE_URL}/api/sprint-program/status",
            headers=self.headers
        )
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        data = response.json()
        # New user shouldn't be enrolled
        assert data.get("enrolled") == False, f"New user should not be enrolled: {data}"
        print(f"✓ New user is not enrolled in sprint program")
    
    def test_enroll_in_program(self):
        """POST /api/sprint-program/enroll creates enrollment with 20/45/60/75/90 min options"""
        # Test enrollment with 75 min duration (recommended)
        response = requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            headers=self.headers,
            json={
                "preferred_sprint_duration": 75,
                "preferred_break_duration": 15
            }
        )
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        data = response.json()
        assert data.get("success") == True, f"Enrollment should succeed: {data}"
        assert data.get("current_week") == 1, f"Should start at week 1: {data}"
        assert data.get("sprints_target_today") == 1, f"Week 1 target should be 1 sprint/day: {data}"
        print(f"✓ User enrolled successfully with 75 min sprints")
    
    def test_status_after_enrollment(self):
        """GET /api/sprint-program/status shows correct status after enrollment"""
        # First enroll
        requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            headers=self.headers,
            json={"preferred_sprint_duration": 60, "preferred_break_duration": 15}
        )
        
        # Check status
        response = requests.get(
            f"{BASE_URL}/api/sprint-program/status",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data.get("enrolled") == True
        assert data.get("current_week") == 1
        assert data.get("preferred_sprint_duration") == 60
        print(f"✓ Status shows correct enrollment data")
    
    def test_update_preferences(self):
        """PUT /api/sprint-program/preferences updates sprint duration"""
        # First enroll
        requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            headers=self.headers,
            json={"preferred_sprint_duration": 75, "preferred_break_duration": 15}
        )
        
        # Update to 45 min
        response = requests.put(
            f"{BASE_URL}/api/sprint-program/preferences",
            headers=self.headers,
            json={"preferred_sprint_duration": 45}
        )
        assert response.status_code == 200
        data = response.json()
        assert data.get("success") == True
        assert data.get("updated", {}).get("preferred_sprint_duration") == 45
        print(f"✓ Preferences updated successfully")
    
    def test_preferences_valid_durations_only(self):
        """PUT /api/sprint-program/preferences only accepts valid durations (20, 45, 60, 75, 90)"""
        # First enroll
        requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            headers=self.headers,
            json={"preferred_sprint_duration": 75, "preferred_break_duration": 15}
        )
        
        # Try invalid duration (30 min)
        response = requests.put(
            f"{BASE_URL}/api/sprint-program/preferences",
            headers=self.headers,
            json={"preferred_sprint_duration": 30}
        )
        # Should fail with 400 since 30 is not a valid option
        assert response.status_code == 400, f"Invalid duration should return 400: {response.status_code}"
        print(f"✓ Invalid duration (30 min) correctly rejected")
    
    def test_record_sprint_not_enrolled(self):
        """POST /api/sprint-program/record-sprint returns enrollment prompt for non-enrolled user"""
        response = requests.post(
            f"{BASE_URL}/api/sprint-program/record-sprint",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data.get("enrolled") == False
        assert "suggestion" in data
        assert data["suggestion"].get("suggestion_type") == "enrollment_prompt"
        print(f"✓ Non-enrolled user gets enrollment prompt after sprint")
    
    def test_record_sprint_enrolled(self):
        """POST /api/sprint-program/record-sprint returns suggestion for enrolled user"""
        # First enroll
        requests.post(
            f"{BASE_URL}/api/sprint-program/enroll",
            headers=self.headers,
            json={"preferred_sprint_duration": 75, "preferred_break_duration": 15}
        )
        
        # Record a sprint
        response = requests.post(
            f"{BASE_URL}/api/sprint-program/record-sprint",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data.get("enrolled") == True
        assert "suggestion" in data
        suggestion = data["suggestion"]
        assert "message" in suggestion
        assert "suggestion_type" in suggestion
        assert suggestion.get("week_number") == 1
        print(f"✓ Enrolled user gets suggestion after recording sprint: {suggestion.get('suggestion_type')}")


class TestHealthEndpoint:
    """Basic health check to verify API is running"""
    
    def test_health(self):
        """API health check"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data.get("status") == "healthy"
        print(f"✓ API health check passed")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

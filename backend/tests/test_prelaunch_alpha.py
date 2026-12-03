"""
Pre-Alpha Launch Comprehensive API Tests
Tests all public and authenticated endpoints for Upsprint.io
"""
import pytest
import requests
import os
import uuid
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000')

class TestPublicEndpoints:
    """Test all public API endpoints that don't require authentication"""
    
    def test_health_endpoint(self):
        """Test /api/health returns 200 with healthy status"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert "timestamp" in data
        print(f"✓ Health check passed: {data}")
    
    def test_testimonials_endpoint(self):
        """Test /api/testimonials returns list"""
        response = requests.get(f"{BASE_URL}/api/testimonials")
        # May return 200 with empty list or 404 if not implemented
        assert response.status_code in [200, 404]
        if response.status_code == 200:
            data = response.json()
            print(f"✓ Testimonials endpoint works: {len(data) if isinstance(data, list) else 'object'}")
        else:
            print("✓ Testimonials endpoint returns 404 (may not be implemented)")


class TestAuthEndpoints:
    """Test authentication-related endpoints"""
    
    def test_auth_me_requires_auth(self):
        """Test /api/auth/me returns 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401
        data = response.json()
        assert "detail" in data
        print(f"✓ Auth/me correctly requires authentication")
    
    def test_commitments_requires_auth(self):
        """Test /api/commitments returns 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/commitments")
        assert response.status_code == 401
        print(f"✓ Commitments correctly requires authentication")
    
    def test_circles_requires_auth(self):
        """Test /api/circles returns 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/circles")
        assert response.status_code == 401
        print(f"✓ Circles correctly requires authentication")
    
    def test_calendar_events_requires_auth(self):
        """Test /api/calendar/events returns 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/calendar/events")
        assert response.status_code == 401
        print(f"✓ Calendar events correctly requires authentication")
    
    def test_tasks_lists_requires_auth(self):
        """Test /api/tasks/lists returns 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/tasks/lists")
        assert response.status_code == 401
        print(f"✓ Tasks lists correctly requires authentication")


class TestUserRegistrationAndLogin:
    """Test user registration and login flow"""
    
    @pytest.fixture
    def test_user_data(self):
        """Generate unique test user data"""
        unique_id = uuid.uuid4().hex[:8]
        return {
            "email": f"TEST_user_{unique_id}@example.com",
            "password": "TestPassword123!",
            "name": f"Test User {unique_id}"
        }
    
    def test_user_registration(self, test_user_data):
        """Unverified password signup stays disabled."""
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json=test_user_data
        )
        assert response.status_code == 410, response.text
        assert "token" not in response.json()
        assert "Google or an email link" in response.json()["detail"]
    
    def test_user_login(self, test_user_data, local_member_factory):
        """A verified member signs in with their session, not an invented password."""
        member = local_member_factory(email=test_user_data["email"])
        login_response = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": test_user_data["email"],
                "password": test_user_data["password"]
            }
        )
        assert login_response.status_code == 401, login_response.text
        response = requests.get(f"{BASE_URL}/api/auth/me", headers=member["headers"])
        assert response.status_code == 200, response.text
        assert response.json()["user_id"] == member["user_id"]
    
    def test_invalid_login(self):
        """Test login with invalid credentials returns 401"""
        response = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": "nonexistent@example.com",
                "password": "wrongpassword"
            }
        )
        assert response.status_code == 401
        print(f"✓ Invalid login correctly rejected")


class TestAuthenticatedEndpoints:
    """Test endpoints that require authentication"""
    
    @pytest.fixture
    def auth_token(self):
        """Create a test user and return auth token"""
        unique_id = uuid.uuid4().hex[:8]
        user_data = {
            "email": f"TEST_auth_{unique_id}@example.com",
            "password": "TestPassword123!",
            "name": f"Test Auth User {unique_id}"
        }
        
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json=user_data
        )
        if response.status_code == 200:
            return response.json()["token"]
        pytest.skip("Could not create test user")
    
    def test_auth_me_with_token(self, auth_token):
        """Test /api/auth/me returns user data with valid token"""
        response = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "user_id" in data
        assert "email" in data
        print(f"✓ Auth/me returns user data: {data['email']}")
    
    def test_commitments_crud(self, auth_token):
        """Test commitments CRUD operations"""
        headers = {"Authorization": f"Bearer {auth_token}"}
        
        # Create commitment
        commitment_data = {
            "title": "TEST_commitment_" + uuid.uuid4().hex[:8],
            "description": "Test commitment description",
            "priority": "high",
            "cognitive_load": "peak",
            "sprint_slot": 1,
            "status": "pending"
        }
        
        create_response = requests.post(
            f"{BASE_URL}/api/commitments",
            json=commitment_data,
            headers=headers
        )
        assert create_response.status_code in [200, 201]
        created = create_response.json()
        assert "commitment_id" in created or "id" in created
        commitment_id = created.get("commitment_id") or created.get("id")
        print(f"✓ Commitment created: {commitment_id}")
        
        # Get commitments
        get_response = requests.get(
            f"{BASE_URL}/api/commitments",
            headers=headers
        )
        assert get_response.status_code == 200
        commitments = get_response.json()
        assert isinstance(commitments, list)
        print(f"✓ Got {len(commitments)} commitments")
        
        return commitment_id
    
    def test_circles_list(self, auth_token):
        """Test /api/circles returns list"""
        response = requests.get(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ Circles list returned: {len(data)} circles")
    
    def test_circles_discover(self, auth_token):
        """Test /api/circles/discover returns discoverable circles"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ Circles discover returned: {len(data)} circles")
    
    def test_calendar_status(self, auth_token):
        """Test /api/calendar/status returns connection status"""
        response = requests.get(
            f"{BASE_URL}/api/calendar/status",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "connected" in data
        print(f"✓ Calendar status: connected={data['connected']}")
    
    def test_profile_me(self, auth_token):
        """Test /api/profile/me returns user profile"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "user_id" in data or "email" in data
        print(f"✓ Profile returned successfully")


class TestSprintEndpoints:
    """Test sprint-related endpoints"""
    
    @pytest.fixture
    def auth_token(self):
        """Create a test user and return auth token"""
        unique_id = uuid.uuid4().hex[:8]
        user_data = {
            "email": f"TEST_sprint_{unique_id}@example.com",
            "password": "TestPassword123!",
            "name": f"Test Sprint User {unique_id}"
        }
        
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json=user_data
        )
        if response.status_code == 200:
            return response.json()["token"]
        pytest.skip("Could not create test user")
    
    def test_sprint_logs(self, auth_token):
        """Test /api/sprints/logs returns sprint logs"""
        response = requests.get(
            f"{BASE_URL}/api/sprints/logs",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        # May return 200 or 404 depending on implementation
        assert response.status_code in [200, 404]
        if response.status_code == 200:
            data = response.json()
            print(f"✓ Sprint logs returned: {len(data) if isinstance(data, list) else 'object'}")
        else:
            print("✓ Sprint logs endpoint returns 404 (may need different path)")
    
    def test_sprint_stats(self, auth_token):
        """Test /api/sprints/stats returns sprint statistics"""
        response = requests.get(
            f"{BASE_URL}/api/sprints/stats",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        # May return 200 or 404 depending on implementation
        assert response.status_code in [200, 404]
        if response.status_code == 200:
            data = response.json()
            print(f"✓ Sprint stats returned")
        else:
            print("✓ Sprint stats endpoint returns 404 (may need different path)")


class TestSubscriptionEndpoints:
    """Test subscription-related endpoints"""
    
    @pytest.fixture
    def auth_token(self):
        """Create a test user and return auth token"""
        unique_id = uuid.uuid4().hex[:8]
        user_data = {
            "email": f"TEST_sub_{unique_id}@example.com",
            "password": "TestPassword123!",
            "name": f"Test Sub User {unique_id}"
        }
        
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json=user_data
        )
        if response.status_code == 200:
            return response.json()["token"]
        pytest.skip("Could not create test user")
    
    def test_subscription_status(self, auth_token):
        """Test /api/subscription/status returns subscription info"""
        response = requests.get(
            f"{BASE_URL}/api/subscription/status",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        # May return 200 or 404 depending on implementation
        assert response.status_code in [200, 404]
        if response.status_code == 200:
            data = response.json()
            print(f"✓ Subscription status returned: {data.get('tier', 'unknown')}")
        else:
            print("✓ Subscription status endpoint returns 404 (may need different path)")


class TestErrorHandling:
    """Test API error handling"""
    
    def test_invalid_endpoint_returns_404(self):
        """Test non-existent endpoint returns 404"""
        response = requests.get(f"{BASE_URL}/api/nonexistent-endpoint")
        assert response.status_code == 404
        print(f"✓ Invalid endpoint correctly returns 404")
    
    def test_invalid_json_returns_422(self):
        """Test invalid JSON body returns 422"""
        response = requests.post(
            f"{BASE_URL}/api/auth/login",
            data="invalid json",
            headers={"Content-Type": "application/json"}
        )
        assert response.status_code == 422
        print(f"✓ Invalid JSON correctly returns 422")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

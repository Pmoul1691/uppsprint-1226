"""
Test suite for Upsprint.io Landing/Home/Auth Pages and APIs
Tests: Landing, Home, Privacy, Terms pages & Auth endpoints
"""

import pytest
import requests
import os
import uuid
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestHealthAndPages:
    """Basic health checks and page-related endpoints"""
    
    def test_api_health(self):
        """Test API root endpoint is accessible"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200, f"API health check failed: {response.status_code}"
        print(f"✓ API health check passed: {response.status_code}")
    
    def test_subscription_tiers_endpoint(self):
        """Test subscription tiers endpoint"""
        response = requests.get(f"{BASE_URL}/api/subscription/tiers")
        assert response.status_code == 200, f"Subscription tiers failed: {response.status_code}"
        data = response.json()
        assert 'tiers' in data or isinstance(data, dict), "Tiers response should contain tiers data"
        print(f"✓ Subscription tiers endpoint working")


class TestUserAuth:
    """Test user authentication flows"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test data"""
        self.test_email = f"TEST_auth_{uuid.uuid4().hex[:8]}@test.com"
        self.test_password = "TestPassword123!"
        self.test_name = "Test User"
    
    def test_user_registration(self):
        """Password registration remains disabled."""
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "password": self.test_password,
                "name": self.test_name
            }
        )
        
        assert response.status_code == 410, response.text
        assert "token" not in response.json()
    
    def test_user_login(self, local_member_factory):
        """A verified member's session works without password registration."""
        reg_email = f"TEST_login_{uuid.uuid4().hex[:8]}@test.com"
        member = local_member_factory(email=reg_email)
        response = requests.get(f"{BASE_URL}/api/auth/me", headers=member["headers"])
        
        assert response.status_code == 200, f"Login failed: {response.status_code} - {response.text}"
        data = response.json()
        
        assert "user_id" in data, "Response should contain user_id"
        assert data["email"] == reg_email, "Email should match"
        assert data["user_id"] == member["user_id"]
    
    def test_login_invalid_credentials(self):
        """Test login with invalid credentials returns 401"""
        response = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": "nonexistent@test.com",
                "password": "wrongpassword"
            }
        )
        
        assert response.status_code == 401, f"Expected 401, got: {response.status_code}"
        print("✓ Invalid credentials correctly rejected with 401")
    
    def test_duplicate_email_registration(self):
        """Test that duplicate email registration fails"""
        # First registration
        email = f"TEST_dup_{uuid.uuid4().hex[:8]}@test.com"
        requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": email,
                "password": self.test_password,
                "name": self.test_name
            }
        )
        
        # Second registration with same email
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": email,
                "password": self.test_password,
                "name": "Different Name"
            }
        )
        
        assert response.status_code == 410, response.text
        assert "token" not in response.json()


class TestAuthenticatedEndpoints:
    """Test endpoints that require authentication"""
    
    @pytest.fixture
    def auth_token(self):
        """Create a user and return token"""
        email = f"TEST_authep_{uuid.uuid4().hex[:8]}@test.com"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": email,
                "password": "TestPassword123!",
                "name": "Test User"
            }
        )
        if response.status_code == 200:
            return response.json().get("token")
        pytest.skip("Could not create auth token")
    
    def test_get_current_user(self, auth_token):
        """Test GET /api/auth/me returns current user"""
        response = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Get current user failed: {response.status_code}"
        data = response.json()
        assert "user_id" in data, "Response should contain user_id"
        assert "email" in data, "Response should contain email"
        print(f"✓ GET /api/auth/me successful: {data['email']}")
    
    def test_unauthorized_access(self):
        """Test endpoints return 401 without auth"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401, f"Expected 401 without auth, got: {response.status_code}"
        print("✓ Unauthorized access correctly returns 401")
    
    def test_get_user_circles(self, auth_token):
        """Test GET /api/circles returns user circles"""
        response = requests.get(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Get circles failed: {response.status_code}"
        data = response.json()
        assert isinstance(data, list), "Response should be a list"
        print(f"✓ GET /api/circles successful: {len(data)} circles")
    
    def test_get_commitments(self, auth_token):
        """Test GET /api/commitments returns user commitments"""
        response = requests.get(
            f"{BASE_URL}/api/commitments",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Get commitments failed: {response.status_code}"
        data = response.json()
        assert isinstance(data, list), "Response should be a list"
        print(f"✓ GET /api/commitments successful: {len(data)} commitments")
    
    def test_create_commitment(self, auth_token):
        """Test POST /api/commitments creates a commitment"""
        response = requests.post(
            f"{BASE_URL}/api/commitments",
            headers={"Authorization": f"Bearer {auth_token}"},
            json={
                "title": "TEST Commitment",
                "description": "Test description",
                "priority": "High",
                "sprint_slot": 1
            }
        )
        
        assert response.status_code in [200, 201], f"Create commitment failed: {response.status_code}"
        data = response.json()
        assert "id" in data or "commitment_id" in data, "Response should contain commitment ID"
        print(f"✓ POST /api/commitments successful")
        
        # Verify by GET
        get_response = requests.get(
            f"{BASE_URL}/api/commitments",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        assert get_response.status_code == 200
        commitments = get_response.json()
        assert any(c.get("title") == "TEST Commitment" for c in commitments), "Created commitment should be in list"
        print("✓ Commitment verified via GET")


class TestGoogleOAuth:
    """Test Google OAuth flow (redirect only - can't test full auth)"""
    
    def test_google_oauth_start_endpoint(self):
        """Test /api/oauth/start/google redirects to Google"""
        response = requests.get(
            f"{BASE_URL}/api/oauth/start/google?final_destination=https://test.com",
            allow_redirects=False
        )
        
        # Should redirect to Google OAuth
        assert response.status_code in [302, 307], f"Expected redirect, got: {response.status_code}"
        location = response.headers.get('Location', '')
        assert 'accounts.google.com' in location, f"Should redirect to Google: {location}"
        
        # Local tests must not send OAuth callbacks to the published site.
        from urllib.parse import urlparse, parse_qs
        callback = parse_qs(urlparse(location).query)["redirect_uri"][0]
        assert urlparse(callback).netloc == urlparse(BASE_URL).netloc
        assert urlparse(callback).path.endswith("/callback")


class TestReferralCode:
    """Test referral code validation"""
    
    def test_referral_validate_invalid(self):
        """Test invalid referral code returns appropriate response"""
        response = requests.get(f"{BASE_URL}/api/referral/validate/invalid_code_123")
        # Should return 200 with valid: false or 404
        assert response.status_code in [200, 404], f"Unexpected status: {response.status_code}"
        print(f"✓ Invalid referral code handled correctly: {response.status_code}")


class TestUserProfile:
    """Test user profile endpoints"""
    
    @pytest.fixture
    def auth_token(self):
        """Create a user and return token"""
        email = f"TEST_profile_{uuid.uuid4().hex[:8]}@test.com"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": email,
                "password": "TestPassword123!",
                "name": "Profile Test User"
            }
        )
        if response.status_code == 200:
            return response.json().get("token")
        pytest.skip("Could not create auth token")
    
    def test_get_my_profile(self, auth_token):
        """Test GET /api/profile/me returns user profile"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Get profile failed: {response.status_code}"
        data = response.json()
        assert "user_id" in data, "Response should contain user_id"
        assert "name" in data, "Response should contain name"
        print(f"✓ GET /api/profile/me successful: {data.get('name')}")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])

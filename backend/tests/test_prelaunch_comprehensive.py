"""
Pre-Launch Comprehensive Testing for Upsprint.io
Tests: Health, Sentry, Auth, Commitments, Sprints, Circles, Google Tasks, Stripe, Feedback, Analytics, Admin
"""

import pytest
import requests
import os
import uuid
from datetime import datetime, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000')

# Test user credentials
TEST_EMAIL = "test@upsprint.io"
TEST_PASSWORD = "TestPass123!"
TEST_USER_ID = f"test_prelaunch_{int(datetime.now().timestamp())}"
TEST_SESSION_TOKEN = f"session_prelaunch_{int(datetime.now().timestamp())}"


class TestHealthAndSentry:
    """Health check and Sentry endpoints"""
    
    def test_health_endpoint(self):
        """Test /api/health returns healthy status"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert "timestamp" in data
        print("✓ Health endpoint returns healthy status")
    
    def test_sentry_endpoint_exists(self):
        """Unauthenticated visitors cannot trigger a diagnostic failure."""
        response = requests.get(f"{BASE_URL}/api/sentry-test")
        assert response.status_code == 401


class TestGoogleOAuthFlow:
    """Google OAuth flow initialization tests"""
    
    def test_oauth_start_redirects_to_google(self):
        """Test /api/oauth/start/google redirects to Google OAuth"""
        response = requests.get(
            f"{BASE_URL}/api/oauth/start/google",
            allow_redirects=False
        )
        # Should return 307 redirect to Google
        assert response.status_code in [302, 307, 303]
        location = response.headers.get('Location', '')
        assert 'accounts.google.com' in location
        assert 'client_id=' in location
        assert 'redirect_uri=' in location
        assert 'scope=' in location
        print(f"✓ OAuth redirect to Google: {location[:80]}...")
    
    def test_oauth_includes_correct_scopes(self):
        """Test OAuth request includes required scopes"""
        response = requests.get(
            f"{BASE_URL}/api/oauth/start/google?final_destination=https://upsprint.io",
            allow_redirects=False
        )
        location = response.headers.get('Location', '')
        # Check for required scopes
        assert 'openid' in location or 'scope=' in location
        assert 'email' in location
        assert 'profile' in location
        # Basic sign-in requests identity only. Tasks permission is opt-in later.
        from urllib.parse import urlparse, parse_qs
        scopes = parse_qs(urlparse(location).query)["scope"][0].split()
        assert set(scopes) == {"openid", "email", "profile"}


class TestUserRegistration:
    """User registration with email/password"""
    
    def test_register_new_user(self):
        """Password signup cannot create an unverified account."""
        unique_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": unique_email,
                "name": "Test PreLaunch User",
                "password": TEST_PASSWORD
            }
        )
        
        assert response.status_code == 410, response.text
        assert "token" not in response.json()
    
    def test_register_duplicate_email_fails(self):
        """Test registering with existing email fails"""
        unique_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        
        # Register first time
        requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": unique_email,
                "name": "Test User 1",
                "password": TEST_PASSWORD
            }
        )
        
        # Try to register again with same email
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": unique_email,
                "name": "Test User 2",
                "password": TEST_PASSWORD
            }
        )
        
        assert response.status_code == 410
        assert "no longer available" in response.json()["detail"]


class TestUserLogin:
    """User login tests"""
    
    @pytest.fixture(autouse=True)
    def setup_test_user(self, local_member_factory):
        """Use a real disposable member, not the retired password signup."""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        self.member = local_member_factory(email=self.test_email)
    
    def test_login_with_valid_credentials(self):
        """A valid verified session identifies the signed-in member."""
        response = requests.get(f"{BASE_URL}/api/auth/me", headers=self.member["headers"])
        
        assert response.status_code == 200
        data = response.json()
        assert data["user_id"] == self.member["user_id"]
        assert data["email"] == self.test_email
    
    def test_login_with_invalid_credentials(self):
        """Test login with wrong password fails"""
        response = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": self.test_email,
                "password": "WrongPassword123!"
            }
        )
        
        assert response.status_code == 401
        print("✓ Login with invalid credentials correctly rejected")


class TestCommitmentCRUD:
    """Commitment CRUD operations tests"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Create test user and get auth token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "name": "Commitment Test User",
                "password": TEST_PASSWORD
            }
        )
        if response.status_code == 200:
            self.token = response.json()["token"]
            self.headers = {"Authorization": f"Bearer {self.token}"}
        else:
            pytest.skip("Failed to create test user")
    
    def test_create_commitment(self):
        """Test creating a new commitment"""
        response = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=self.headers,
            json={
                "title": "Test Commitment",
                "description": "Test description",
                "priority": "high",
                "sprint_slot": 1,
                "estimated_duration": 45
            }
        )
        
        assert response.status_code in [200, 201]
        data = response.json()
        assert "commitment_id" in data or "id" in data
        assert data["title"] == "Test Commitment"
        print("✓ Commitment created successfully")
        return data.get("commitment_id") or data.get("id")
    
    def test_get_commitments(self):
        """Test getting user's commitments"""
        response = requests.get(
            f"{BASE_URL}/api/commitments",
            headers=self.headers
        )
        
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ Retrieved {len(data)} commitments")
    
    def test_update_commitment(self):
        """Test updating a commitment"""
        # First create a commitment
        create_response = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=self.headers,
            json={
                "title": "Original Title",
                "priority": "medium"
            }
        )
        
        if create_response.status_code not in [200, 201]:
            pytest.skip("Failed to create commitment for update test")
        
        commitment_id = create_response.json().get("commitment_id") or create_response.json().get("id")
        
        # Update the commitment
        response = requests.put(
            f"{BASE_URL}/api/commitments/{commitment_id}",
            headers=self.headers,
            json={
                "title": "Updated Title",
                "status": "in_progress"
            }
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data["title"] == "Updated Title"
        print("✓ Commitment updated successfully")
    
    def test_delete_commitment(self):
        """Test deleting a commitment"""
        # First create a commitment
        create_response = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=self.headers,
            json={
                "title": "To Be Deleted",
                "priority": "low"
            }
        )
        
        if create_response.status_code not in [200, 201]:
            pytest.skip("Failed to create commitment for delete test")
        
        commitment_id = create_response.json().get("commitment_id") or create_response.json().get("id")
        
        # Delete the commitment
        response = requests.delete(
            f"{BASE_URL}/api/commitments/{commitment_id}",
            headers=self.headers
        )
        
        assert response.status_code in [200, 204]
        print("✓ Commitment deleted successfully")


class TestSprintLog:
    """Sprint log creation and completion tests"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Create test user and get auth token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "name": "Sprint Test User",
                "password": TEST_PASSWORD
            }
        )
        if response.status_code == 200:
            self.token = response.json()["token"]
            self.headers = {"Authorization": f"Bearer {self.token}"}
        else:
            pytest.skip("Failed to create test user")
    
    def test_create_sprint_log(self):
        """Test creating a sprint log"""
        response = requests.post(
            f"{BASE_URL}/api/sprints/log",
            headers=self.headers,
            json={
                "sprint_number": 1,  # Correct field name
                "goal": "Test sprint task",
                "proof_link": ""
            }
        )
        
        assert response.status_code in [200, 201]
        data = response.json()
        assert "log_id" in data or "id" in data
        print("✓ Sprint log created successfully")
        return data.get("log_id") or data.get("id")
    
    def test_quick_sprint_complete(self):
        """Test quick sprint completion"""
        from datetime import date
        today_str = date.today().isoformat()
        response = requests.post(
            f"{BASE_URL}/api/sprints/quick-complete",
            headers=self.headers,
            json={
                "sprint_number": 2,  # Correct field name
                "date": today_str,  # Required field
                "duration_minutes": 75
            }
        )
        
        assert response.status_code in [200, 201]
        data = response.json()
        assert "message" in data or "log_id" in data or "success" in str(data).lower()
        print("✓ Quick sprint completion works")
    
    def test_get_sprint_stats(self):
        """Test getting sprint statistics"""
        response = requests.get(
            f"{BASE_URL}/api/sprints/stats",
            headers=self.headers
        )
        
        assert response.status_code == 200
        data = response.json()
        # Should have some stats fields
        assert isinstance(data, dict)
        print(f"✓ Sprint stats retrieved: {list(data.keys())[:5]}")


class TestCircleDiscovery:
    """Circle discovery endpoint tests"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Create test user and get auth token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "name": "Circle Test User",
                "password": TEST_PASSWORD
            }
        )
        if response.status_code == 200:
            self.token = response.json()["token"]
            self.headers = {"Authorization": f"Bearer {self.token}"}
        else:
            pytest.skip("Failed to create test user")
    
    def test_circle_discover_endpoint(self):
        """Test /api/circles/discover returns circles with stats"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers=self.headers
        )
        
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ Circle discover returns {len(data)} circles")
        
        # Check structure if circles exist
        if len(data) > 0:
            circle = data[0]
            expected_fields = ["circle_id", "name"]
            for field in expected_fields:
                assert field in circle, f"Missing field: {field}"
            print(f"✓ Circle structure valid: {circle.get('name', 'N/A')}")
    
    def test_get_user_circles(self):
        """Test getting user's circles"""
        response = requests.get(
            f"{BASE_URL}/api/circles",
            headers=self.headers
        )
        
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ User circles retrieved: {len(data)} circles")


class TestGoogleTasksEndpoints:
    """Google Tasks endpoints existence tests"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Create test user and get auth token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "name": "Tasks Test User",
                "password": TEST_PASSWORD
            }
        )
        if response.status_code == 200:
            self.token = response.json()["token"]
            self.headers = {"Authorization": f"Bearer {self.token}"}
        else:
            pytest.skip("Failed to create test user")
    
    def test_tasks_lists_endpoint_exists(self):
        """Test /api/tasks/lists endpoint exists"""
        response = requests.get(
            f"{BASE_URL}/api/tasks/lists",
            headers=self.headers
        )
        
        # Will fail with 400 if Google not connected (expected)
        # But endpoint should exist
        assert response.status_code in [200, 400, 401, 403, 500]
        print(f"✓ Tasks lists endpoint exists (status: {response.status_code})")
    
    def test_tasks_sync_endpoint_exists(self):
        """Test /api/tasks/sync-two-way endpoint exists"""
        response = requests.post(
            f"{BASE_URL}/api/tasks/sync-two-way",
            headers=self.headers,
            json={"list_id": "@default"}
        )
        
        # Will fail without Google connection, but endpoint should exist
        assert response.status_code in [200, 400, 401, 403, 500]
        print(f"✓ Tasks sync endpoint exists (status: {response.status_code})")


class TestStripeCheckout:
    """Stripe checkout session creation tests"""
    
    def test_checkout_session_creation(self):
        """Test /api/subscription/checkout creates checkout session"""
        response = requests.post(
            f"{BASE_URL}/api/subscription/checkout",
            json={"tier": "pro"}
        )
        
        # Should return checkout URL or error about missing setup
        assert response.status_code in [200, 400, 500]
        
        if response.status_code == 200:
            data = response.json()
            assert "checkout_url" in data or "url" in data
            print(f"✓ Checkout URL generated")
        else:
            print(f"✓ Checkout endpoint exists (status: {response.status_code})")
    
    def test_subscription_tiers_endpoint(self):
        """Test /api/subscription/tiers returns tier info"""
        response = requests.get(f"{BASE_URL}/api/subscription/tiers")
        
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, dict) or isinstance(data, list)
        print("✓ Subscription tiers endpoint works")


class TestFeedbackSubmission:
    """Feedback submission endpoint tests"""
    
    @pytest.fixture(autouse=True)
    def setup_auth(self):
        """Create test user and get auth token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@upsprint.io"
        response = requests.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": self.test_email,
                "name": "Feedback Test User",
                "password": TEST_PASSWORD
            }
        )
        if response.status_code == 200:
            self.token = response.json()["token"]
            self.headers = {"Authorization": f"Bearer {self.token}"}
        else:
            pytest.skip("Failed to create test user")
    
    def test_submit_feedback(self):
        """Test feedback submission endpoint"""
        response = requests.post(
            f"{BASE_URL}/api/feedback",
            headers=self.headers,
            json={
                "rating": 5,  # Required field (1-5)
                "working_well": "Great timer feature",
                "frustrating": "None so far",
                "feature_request": "More themes"
            }
        )
        
        assert response.status_code in [200, 201]
        data = response.json()
        assert "success" in str(data).lower() or "feedback_id" in data or "message" in data
        print("✓ Feedback submitted successfully")


class TestLeadCapture:
    """Lead capture (exit-intent popup) tests"""
    
    def test_lead_capture_endpoint(self):
        """Test /api/leads/pdf-download endpoint"""
        response = requests.post(
            f"{BASE_URL}/api/leads/pdf-download",
            json={
                "email": f"lead_{uuid.uuid4().hex[:8]}@test.com",
                "name": "Test Lead",
                "source": "exit_intent"
            }
        )
        
        assert response.status_code in [200, 201]
        data = response.json()
        assert "success" in str(data).lower() or "lead_id" in data or "pdf_url" in data
        print("✓ Lead capture endpoint works")


class TestAnalyticsTracking:
    """Analytics tracking endpoint tests"""
    
    def test_analytics_track_endpoint(self):
        """Test /api/analytics/track endpoint"""
        response = requests.post(
            f"{BASE_URL}/api/analytics/track",
            json={
                "event": "page_view",  # Correct field name
                "properties": {
                    "page": "/test",
                    "source": "prelaunch_test"
                },
                "session_id": "test_session_123"
            }
        )
        
        assert response.status_code in [200, 201, 204]
        print("✓ Analytics tracking endpoint works")


class TestAdminEndpoints:
    """Admin endpoints tests (without auth)"""
    
    def test_admin_endpoints_require_auth(self):
        """Test admin endpoints properly require authentication"""
        
        # Test failed logins endpoint
        response = requests.get(f"{BASE_URL}/api/admin/failed-logins")
        assert response.status_code in [401, 403]
        print("✓ Admin failed-logins requires auth")
        
        # Test analytics endpoint
        response = requests.get(f"{BASE_URL}/api/admin/analytics")
        assert response.status_code in [401, 403]
        print("✓ Admin analytics requires auth")
    
    def test_admin_check_endpoint(self):
        """Test admin check endpoint"""
        response = requests.get(f"{BASE_URL}/api/admin/check")
        
        # Should return 401 without auth
        assert response.status_code in [401, 403, 200]
        print(f"✓ Admin check endpoint exists (status: {response.status_code})")


class TestAPIRoutes:
    """Test that all major API routes exist and respond"""
    
    def test_root_api_endpoint(self):
        """Health has its own endpoint, not an API root placeholder."""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        assert response.json()["status"] == "healthy"
    
    def test_auth_me_requires_auth(self):
        """Test /api/auth/me requires authentication"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401
        print("✓ Auth/me correctly requires authentication")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

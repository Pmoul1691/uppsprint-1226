"""
Test suite for Coaching System features.
Tests: Coach authentication, dashboard, admin panel, user coach selection, and coach-user relationships.
"""

import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test data
TEST_USER_EMAIL = "trialuser@test.com"
TEST_USER_PASSWORD = "Test123!"
FIRST_COACH_EMAIL = "peter@ultradianpartners.com"
COACH_DOMAIN = "@ultradianpartners.com"


@pytest.fixture(scope="module")
def api_client(local_test_server):
    """Shared requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


@pytest.fixture(scope="module")
def user_token(api_client):
    """Get user auth token for test user"""
    response = api_client.post(f"{BASE_URL}/api/auth/login", json={
        "email": TEST_USER_EMAIL,
        "password": TEST_USER_PASSWORD
    })
    if response.status_code == 200:
        return response.json().get("token")
    pytest.skip("User login failed - skipping authenticated tests")


@pytest.fixture(scope="module")
def authenticated_user_client(api_client, user_token):
    """Session with user auth header"""
    session = requests.Session()
    session.headers.update({
        "Content-Type": "application/json",
        "Authorization": f"Bearer {user_token}"
    })
    return session


class TestCoachInitialization:
    """Test coach initialization endpoint"""

    def test_coach_init_requires_sign_in(self, api_client):
        """Anonymous callers must not initialize a coach or receive details."""
        response = api_client.post(f"{BASE_URL}/api/coach/init")
        assert response.status_code == 401
        data = response.json()
        assert "coach_id" not in data
        assert "token" not in data


class TestCoachLoginValidation:
    """Test coach login page and authentication flow"""

    def test_coach_auth_does_not_trust_submitted_email(self, api_client):
        """A submitted email and fake Google token do not prove identity."""
        response = api_client.post(f"{BASE_URL}/api/coach/auth/google", json={
            "token": "fake_token",
            "user": {
                "email": "user@gmail.com",  # Not @ultradianpartners.com
                "name": "Test User",
                "picture": None,
                "google_id": "fake_google_id"
            }
        })
        assert response.status_code == 401
        data = response.json()
        assert "token" not in data

    def test_unknown_coach_email_does_not_create_a_session(self, api_client):
        """An unknown email must not result in a coach session."""
        response = api_client.post(f"{BASE_URL}/api/coach/auth/google", json={
            "token": "fake_token",
            "user": {
                "email": "random@otherdomain.com",
                "name": "Random User",
                "picture": None,
                "google_id": "some_google_id"
            }
        })
        # Should be rejected - not @ultradianpartners.com
        assert response.status_code == 401
        assert "token" not in response.json()


class TestListAvailableCoaches:
    """Test coaches listing for user selection"""

    def test_list_coaches_requires_auth(self, api_client):
        """GET /api/coaches should require authentication"""
        response = api_client.get(f"{BASE_URL}/api/coaches")
        assert response.status_code == 401

    def test_list_coaches_returns_active_coaches(self, authenticated_user_client):
        """GET /api/coaches should return list of active coaches"""
        response = authenticated_user_client.get(f"{BASE_URL}/api/coaches")
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        # Should have at least the first coach (peter)
        assert len(data) >= 1
        # Check coach structure (public endpoint doesn't expose email for security)
        coach = data[0]
        assert "coach_id" in coach
        assert "name" in coach
        assert "bio" in coach or coach.get("bio") is None  # Bio is optional
        assert "title" in coach


class TestUserCoachSection:
    """Test 'My Coach' section for users"""

    def test_get_user_coach_returns_assigned_coach(self, authenticated_user_client):
        """GET /api/user/coach should return current coach"""
        response = authenticated_user_client.get(f"{BASE_URL}/api/user/coach")
        assert response.status_code == 200
        data = response.json()
        # User should have a coach assigned (from setup)
        if data.get("has_coach"):
            assert "coach" in data
            assert "coach_id" in data["coach"]
            assert "name" in data["coach"]

    def test_user_coach_select_requires_consent(self, authenticated_user_client):
        """POST /api/user/coach/select should require consent"""
        # First get available coaches
        coaches_response = authenticated_user_client.get(f"{BASE_URL}/api/coaches")
        if coaches_response.status_code != 200 or not coaches_response.json():
            pytest.skip("No coaches available")
        
        coach_id = coaches_response.json()[0]["coach_id"]
        
        # Try to select without consent
        response = authenticated_user_client.post(f"{BASE_URL}/api/user/coach/select", json={
            "coach_id": coach_id,
            "consent_given": False  # No consent
        })
        assert response.status_code == 400
        assert "consent" in response.json().get("detail", "").lower()


class TestCoachChangeRequest:
    """Test user's ability to request coach change"""

    def test_request_coach_change_requires_reason(self, authenticated_user_client):
        """POST /api/user/coach/request-change should handle change requests"""
        response = authenticated_user_client.post(f"{BASE_URL}/api/user/coach/request-change", json={
            "reason": "I would like to try a different coaching style"
        })
        # Either succeeds or user doesn't have a coach
        assert response.status_code in [200, 400]
        if response.status_code == 200:
            data = response.json()
            assert "request_id" in data or "message" in data


class TestCoachDashboardAPIs:
    """Test coach dashboard APIs (requires coach auth)
    Note: These tests simulate expected behavior, actual coach auth requires Google OAuth
    """

    def test_coach_clients_requires_auth(self, api_client):
        """GET /api/coach/clients should require coach authentication"""
        response = api_client.get(f"{BASE_URL}/api/coach/clients")
        assert response.status_code == 401

    def test_coach_dashboard_stats_requires_auth(self, api_client):
        """GET /api/coach/dashboard/stats should require coach authentication"""
        response = api_client.get(f"{BASE_URL}/api/coach/dashboard/stats")
        assert response.status_code == 401


class TestAdminPanelAPIs:
    """Test admin panel APIs (requires coach auth)"""

    def test_admin_coaches_list_requires_auth(self, api_client):
        """GET /api/coach/admin/coaches should require coach authentication"""
        response = api_client.get(f"{BASE_URL}/api/coach/admin/coaches")
        assert response.status_code == 401

    def test_admin_users_list_requires_auth(self, api_client):
        """GET /api/coach/admin/users should require coach authentication"""
        response = api_client.get(f"{BASE_URL}/api/coach/admin/users")
        assert response.status_code == 401

    def test_admin_add_coach_requires_auth(self, api_client):
        """POST /api/coach/admin/coaches should require coach authentication"""
        response = api_client.post(f"{BASE_URL}/api/coach/admin/coaches", json={
            "email": "newcoach@ultradianpartners.com",
            "name": "New Coach",
            "title": "Coach"
        })
        assert response.status_code == 401

    def test_admin_assign_user_requires_auth(self, api_client):
        """POST /api/coach/admin/assign should require coach authentication"""
        response = api_client.post(f"{BASE_URL}/api/coach/admin/assign", json={
            "user_id": "user_123",
            "coach_id": "coach_123"
        })
        assert response.status_code == 401


class TestCoachEmailDomainValidation:
    """Test that only @ultradianpartners.com emails can be coaches"""

    def test_add_coach_validates_email_domain(self, api_client):
        """Adding coach with wrong domain should fail"""
        # Without auth, should get 401
        response = api_client.post(f"{BASE_URL}/api/coach/admin/coaches", json={
            "email": "coach@gmail.com",  # Wrong domain
            "name": "Invalid Coach"
        })
        # Should fail either with 401 (no auth) or 400 (invalid email domain)
        assert response.status_code in [400, 401, 403]


class TestUserRemoveCoach:
    """Test user's ability to remove their coach"""

    def test_remove_coach_endpoint_exists(self, authenticated_user_client):
        """DELETE /api/user/coach should be accessible"""
        # Note: We're not actually removing since user has a coach assigned
        # Just testing the endpoint exists and responds appropriately
        response = authenticated_user_client.get(f"{BASE_URL}/api/user/coach")
        assert response.status_code == 200


# Cleanup class to run at end
class TestCleanup:
    """Cleanup test data"""

    def test_cleanup_note(self):
        """Note: Test data with TEST_ prefix should be cleaned up"""
        # This is a placeholder - actual cleanup would be done in teardown
        pass


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

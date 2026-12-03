"""
Alpha Launch Verification Tests - Upsprint.io
Tests critical backend API endpoints for pre-alpha verification
Generated: 2026-03-03
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000')

# Fresh test credentials
TEST_USER_ID = "test_launch_verify_1772550824287"
TEST_SESSION_TOKEN = "session_launch_verify_1772550824287"


@pytest.fixture
def auth_headers():
    """Auth headers for authenticated requests"""
    return {
        "Authorization": f"Bearer {TEST_SESSION_TOKEN}",
        "Content-Type": "application/json"
    }


class TestHealthEndpoint:
    """Backend health check endpoint"""
    
    def test_health_endpoint(self):
        """GET /api/health - health check"""
        res = requests.get(f"{BASE_URL}/api/health", timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert data.get("status") == "healthy"
        print(f"✓ Health check: {data}")


class TestAuthEndpoints:
    """Authentication endpoints verification"""
    
    def test_auth_me_without_token(self):
        """GET /api/auth/me - should return 401 without auth"""
        res = requests.get(f"{BASE_URL}/api/auth/me", timeout=10)
        assert res.status_code == 401
        print("✓ Auth protected endpoint returns 401 without token")
    
    def test_auth_me_with_token(self, auth_headers):
        """GET /api/auth/me - should return user with valid token"""
        res = requests.get(f"{BASE_URL}/api/auth/me", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert "user_id" in data
        assert data["user_id"] == TEST_USER_ID
        print(f"✓ Auth me returns user: {data.get('name')}")


class TestGoogleOAuth:
    """Google OAuth login flow initiates correctly"""
    
    def test_oauth_start_redirects(self):
        """GET /api/oauth/start/google - should redirect to Google"""
        res = requests.get(
            f"{BASE_URL}/api/oauth/start/google?final_destination=http://localhost:8000",
            allow_redirects=False,
            timeout=10
        )
        assert res.status_code in [302, 307]
        location = res.headers.get('location', '')
        assert 'accounts.google.com' in location
        print(f"✓ OAuth redirects to Google: {location[:80]}...")
    
    def test_oauth_callback_exists(self):
        """GET /api/auth/google/callback - endpoint exists"""
        res = requests.get(
            f"{BASE_URL}/api/auth/google/callback",
            allow_redirects=False,
            timeout=10
        )
        # Will error without code, but should NOT be 404
        assert res.status_code != 404
        print(f"✓ OAuth callback endpoint exists (status={res.status_code})")


class TestCommitmentsAPI:
    """Commitments API endpoints"""
    
    def test_get_commitments(self, auth_headers):
        """GET /api/commitments - list commitments"""
        res = requests.get(f"{BASE_URL}/api/commitments", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"✓ GET /api/commitments: {len(data)} items")
    
    def test_create_commitment(self, auth_headers):
        """POST /api/commitments - create commitment"""
        commitment_data = {
            "title": "TEST_Launch_Commitment",
            "description": "Test commitment for launch verification",
            "priority": "high",
            "sprint_slot": 1
        }
        res = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=auth_headers,
            json=commitment_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        data = res.json()
        assert "commitment_id" in data or "id" in data
        created_id = data.get('commitment_id') or data.get('id')
        print(f"✓ POST /api/commitments: created {created_id}")


class TestCirclesAPI:
    """Circles API endpoints"""
    
    def test_get_circles(self, auth_headers):
        """GET /api/circles - list circles"""
        res = requests.get(f"{BASE_URL}/api/circles", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"✓ GET /api/circles: {len(data)} circles")
    
    def test_discover_circles(self, auth_headers):
        """GET /api/circles/discover - discover public circles"""
        res = requests.get(f"{BASE_URL}/api/circles/discover", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"✓ GET /api/circles/discover: {len(data)} public circles")


class TestSprintsAPI:
    """Sprints API endpoints"""
    
    def test_log_sprint(self, auth_headers):
        """POST /api/sprints/log - log a sprint"""
        sprint_data = {
            "sprint_number": 1,
            "goal": "Test sprint for launch verification"
        }
        res = requests.post(
            f"{BASE_URL}/api/sprints/log",
            headers=auth_headers,
            json=sprint_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        data = res.json()
        assert "log_id" in data
        print(f"✓ POST /api/sprints/log: created {data.get('log_id')}")
    
    def test_sprint_stats(self, auth_headers):
        """GET /api/sprints/stats - get stats"""
        res = requests.get(f"{BASE_URL}/api/sprints/stats", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        print(f"✓ GET /api/sprints/stats: status={res.status_code}")


class TestFeedAPI:
    """Feed API endpoints"""
    
    def test_get_feed(self, auth_headers):
        """GET /api/feed - get circle feed"""
        res = requests.get(f"{BASE_URL}/api/feed", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert "items" in data
        print(f"✓ GET /api/feed: {len(data.get('items', []))} items")


class TestProfileAPI:
    """Profile API endpoints"""
    
    def test_get_profile(self, auth_headers):
        """GET /api/profile/me - get user profile"""
        res = requests.get(f"{BASE_URL}/api/profile/me", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        data = res.json()
        assert "user_id" in data or "name" in data
        print(f"✓ GET /api/profile/me: {data.get('name', 'N/A')}")


class TestFocusPresence:
    """Focus presence endpoint"""
    
    def test_focus_presence(self, auth_headers):
        """GET /api/circles/focus-presence - who's focusing"""
        res = requests.get(f"{BASE_URL}/api/circles/focus-presence", headers=auth_headers, timeout=10)
        assert res.status_code == 200
        print(f"✓ GET /api/circles/focus-presence: status={res.status_code}")


# Session-scoped cleanup fixture
@pytest.fixture(scope="session", autouse=True)
def cleanup_test_data():
    """Clean up test data after all tests"""
    yield
    # NOTE: cleanup disabled to preserve test session for debug
    # Can manually clean with: db.users.deleteMany({user_id: /test_launch_verify_/})

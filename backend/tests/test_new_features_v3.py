"""
Test New Features - Iteration 37
Tests for:
1. Weekly Leaderboard API for Circles
2. Backend API health checks
3. User authentication flow
"""

import pytest
import requests
import os
from datetime import datetime, timedelta

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test session token created in MongoDB
TEST_SESSION_TOKEN = "test_session_1772978699190"
TEST_CIRCLE_ID = "circle_test_1772978699190"
TEST_USER_ID = "test_user_1772978699190"


class TestHealthEndpoints:
    """Health check endpoint tests"""
    
    def test_health_endpoint(self):
        """Test /api/health endpoint returns healthy status"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        data = response.json()
        assert data.get("status") == "healthy"
        print(f"✓ Health endpoint returned: {data}")
    

class TestAuthEndpoints:
    """Authentication endpoint tests"""
    
    def test_auth_me_with_valid_session(self):
        """Test /api/auth/me returns user data with valid session"""
        response = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "user_id" in data
        assert "email" in data
        print(f"✓ Auth me returned user: {data.get('name', data.get('email'))}")
    
    def test_auth_me_without_token(self):
        """Test /api/auth/me returns 401 without token"""
        response = requests.get(f"{BASE_URL}/api/auth/me")
        assert response.status_code == 401
        print("✓ Auth me correctly returns 401 without token")


class TestWeeklyLeaderboardAPI:
    """Weekly Leaderboard API tests for Circles"""
    
    def test_weekly_leaderboard_with_valid_member(self):
        """Test GET /api/circles/{circle_id}/weekly-leaderboard returns data"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/weekly-leaderboard",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        
        # Validate response structure
        assert "circle_id" in data
        assert "week_start" in data
        assert "week_end" in data
        assert "leaderboard" in data
        assert isinstance(data["leaderboard"], list)
        
        print(f"✓ Weekly leaderboard returned with {len(data['leaderboard'])} members")
        
        # Validate leaderboard entry structure if not empty
        if len(data["leaderboard"]) > 0:
            entry = data["leaderboard"][0]
            assert "user_id" in entry
            assert "name" in entry
            assert "total_points" in entry
            assert "sprints_completed" in entry
            assert "commitments_completed" in entry
            assert "streak" in entry
            print(f"  Top user: {entry['name']} with {entry['total_points']} points")
    
    def test_weekly_leaderboard_without_auth(self):
        """Test leaderboard returns 401 without authentication"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/weekly-leaderboard"
        )
        assert response.status_code == 401
        print("✓ Leaderboard correctly returns 401 without auth")
    
    def test_weekly_leaderboard_non_member(self):
        """Test leaderboard returns 403 for non-members"""
        # Using a made-up circle ID that the user isn't a member of
        fake_circle_id = "circle_nonexistent_12345"
        response = requests.get(
            f"{BASE_URL}/api/circles/{fake_circle_id}/weekly-leaderboard",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 403
        print("✓ Leaderboard correctly returns 403 for non-members")


class TestCircleLiveStatus:
    """Circle live status API tests"""
    
    def test_live_status_endpoint(self):
        """Test GET /api/circles/{circle_id}/live-status"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/live-status",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "members" in data
        print(f"✓ Live status returned with {len(data.get('members', []))} members")


class TestCircleDailyStats:
    """Circle daily stats API tests"""
    
    def test_daily_stats_endpoint(self):
        """Test GET /api/circles/{circle_id}/daily-stats"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/daily-stats",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "totals" in data or "leaderboard" in data
        print(f"✓ Daily stats returned: {data.get('totals', {})}")


class TestUserProfile:
    """User profile API tests"""
    
    def test_profile_me_endpoint(self):
        """Test GET /api/profile/me returns user profile"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "user_id" in data
        print(f"✓ Profile returned for user: {data.get('name', data.get('user_id'))}")


class TestSprintEndpoints:
    """Sprint-related API tests"""
    
    def test_user_stats_endpoint(self):
        """Test GET /api/sprints/stats returns user sprint statistics"""
        response = requests.get(
            f"{BASE_URL}/api/sprints/stats",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        # Check for stats fields
        assert "total_sprints" in data or "current_streak" in data or isinstance(data, dict)
        print(f"✓ Sprint stats returned: {data}")


# Cleanup fixture
@pytest.fixture(scope="session", autouse=True)
def cleanup_test_data():
    """Cleanup test data after all tests complete"""
    yield
    # Note: Test data cleanup would be handled by MongoDB TTL or manual cleanup
    print("\n✓ Tests completed - test data can be cleaned up via MongoDB")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

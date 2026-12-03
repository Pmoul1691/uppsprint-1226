"""
Test Suite for New Features: Assessment Quiz and Execution Comparison
- POST /api/assessment/save - Save assessment quiz results
- GET /api/assessment/results - Get user's assessment results
- GET /api/stats/community-comparison - Community-wide anonymous stats
- GET /api/stats/circle-comparison - Circle member stats with names
"""
import pytest
import requests
import os
import uuid
from datetime import datetime, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test credentials - will be created in fixtures
TEST_EMAIL = f"test_assessment_{uuid.uuid4().hex[:8]}@example.com"
TEST_PASSWORD = "TestPassword123!"
TEST_NAME = "Assessment Test User"


class TestSetup:
    """Setup fixtures and helpers for tests"""
    
    @pytest.fixture(scope="class")
    def session(self):
        """Create a requests session"""
        return requests.Session()
    
    @pytest.fixture(scope="class")
    def auth_token(self, session):
        """Create test user and get auth token"""
        # Register new user
        register_response = session.post(
            f"{BASE_URL}/api/auth/register",
            json={
                "email": TEST_EMAIL,
                "password": TEST_PASSWORD,
                "name": TEST_NAME
            }
        )
        
        if register_response.status_code == 200:
            return register_response.json().get("token")
        elif register_response.status_code == 400:
            # User exists, try login
            login_response = session.post(
                f"{BASE_URL}/api/auth/login",
                json={
                    "email": TEST_EMAIL,
                    "password": TEST_PASSWORD
                }
            )
            if login_response.status_code == 200:
                return login_response.json().get("token")
        
        pytest.skip(f"Failed to get auth token: {register_response.text}")


class TestAssessmentSave(TestSetup):
    """Tests for POST /api/assessment/save"""
    
    def test_save_assessment_requires_auth(self, session):
        """Saving assessment should require authentication"""
        response = session.post(
            f"{BASE_URL}/api/assessment/save",
            json={
                "answers": {1: 3, 2: 4},
                "scores": {"focus": 3, "execution": 4},
                "profile_type": "Team Player"
            }
        )
        assert response.status_code == 401, f"Expected 401, got {response.status_code}"
    
    def test_save_assessment_success(self, session, auth_token):
        """Authenticated user can save assessment results"""
        assessment_data = {
            "answers": {
                "1": 4, "2": 3, "3": 4, "4": 4, "5": 3, "6": 4, "7": 5
            },
            "scores": {
                "focus": 8,
                "execution": 3,
                "accountability": 7,
                "transparency": 9
            },
            "profile_type": "Transparent Leader",
            "completed_at": datetime.now(timezone.utc).isoformat()
        }
        
        response = session.post(
            f"{BASE_URL}/api/assessment/save",
            json=assessment_data,
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        data = response.json()
        assert data.get("success") is True
        assert data.get("profile_type") == "Transparent Leader"
    
    def test_save_assessment_updates_existing(self, session, auth_token):
        """Saving assessment again should update existing record"""
        assessment_data = {
            "answers": {
                "1": 5, "2": 5, "3": 5, "4": 5, "5": 5, "6": 5, "7": 5
            },
            "scores": {
                "focus": 10,
                "execution": 5,
                "accountability": 10,
                "transparency": 10
            },
            "profile_type": "Elite Executor",
            "completed_at": datetime.now(timezone.utc).isoformat()
        }
        
        response = session.post(
            f"{BASE_URL}/api/assessment/save",
            json=assessment_data,
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("profile_type") == "Elite Executor"


class TestAssessmentResults(TestSetup):
    """Tests for GET /api/assessment/results"""
    
    def test_get_results_requires_auth(self, session):
        """Getting assessment results should require authentication"""
        response = session.get(f"{BASE_URL}/api/assessment/results")
        assert response.status_code == 401
    
    def test_get_results_success(self, session, auth_token):
        """Authenticated user can get their assessment results"""
        response = session.get(
            f"{BASE_URL}/api/assessment/results",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        # If user has completed assessment
        if data.get("has_completed"):
            assert "profile_type" in data
            assert "answers" in data
            assert "scores" in data
        else:
            # New user with no assessment
            assert data.get("has_completed") is False
    
    def test_results_has_correct_structure(self, session, auth_token):
        """Results should have proper structure when assessment exists"""
        # First save an assessment
        session.post(
            f"{BASE_URL}/api/assessment/save",
            json={
                "answers": {"1": 3, "2": 3, "3": 3, "4": 3, "5": 3, "6": 3, "7": 3},
                "scores": {"focus": 6, "execution": 3, "accountability": 6, "transparency": 6},
                "profile_type": "Team Player"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        # Then get results
        response = session.get(
            f"{BASE_URL}/api/assessment/results",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("has_completed") is True
        assert "profile_type" in data
        assert "user_id" in data


class TestCommunityComparison(TestSetup):
    """Tests for GET /api/stats/community-comparison"""
    
    def test_community_comparison_requires_auth(self, session):
        """Community comparison should require authentication"""
        response = session.get(f"{BASE_URL}/api/stats/community-comparison")
        assert response.status_code == 401
    
    def test_community_comparison_returns_stats(self, session, auth_token):
        """Should return community stats and user rank"""
        response = session.get(
            f"{BASE_URL}/api/stats/community-comparison",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        # Check community_stats structure
        assert "community_stats" in data
        stats = data["community_stats"]
        assert "total_users" in stats
        assert "avg_completion_rate" in stats
        assert "avg_streak" in stats
        assert "max_streak" in stats
        assert "avg_weekly_sprints" in stats
        assert "max_weekly_sprints" in stats
        assert "total_sprints_today" in stats
    
    def test_community_comparison_has_user_rank(self, session, auth_token):
        """Should return user's rank information"""
        response = session.get(
            f"{BASE_URL}/api/stats/community-comparison",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert "user_rank" in data
        if data["user_rank"]:
            rank = data["user_rank"]
            assert "percentile" in rank
            assert "completion_rate" in rank
            assert "current_streak" in rank
            assert "weekly_sprints" in rank
    
    def test_community_stats_values_are_valid(self, session, auth_token):
        """Stats values should be within valid ranges"""
        response = session.get(
            f"{BASE_URL}/api/stats/community-comparison",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        data = response.json()
        stats = data["community_stats"]
        
        # total_users should be non-negative
        assert stats["total_users"] >= 0
        # avg_completion_rate should be 0-100
        assert 0 <= stats["avg_completion_rate"] <= 100
        # avg_streak should be non-negative
        assert stats["avg_streak"] >= 0


class TestCircleComparison(TestSetup):
    """Tests for GET /api/stats/circle-comparison"""
    
    def test_circle_comparison_requires_auth(self, session):
        """Circle comparison should require authentication"""
        response = session.get(f"{BASE_URL}/api/stats/circle-comparison")
        assert response.status_code == 401
    
    def test_circle_comparison_returns_circles(self, session, auth_token):
        """Should return circles array (may be empty if user has no circles)"""
        response = session.get(
            f"{BASE_URL}/api/stats/circle-comparison",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        assert "circles" in data
        assert isinstance(data["circles"], list)
    
    def test_circle_members_have_required_fields(self, session, auth_token):
        """If user has circles, members should have all required fields"""
        response = session.get(
            f"{BASE_URL}/api/stats/circle-comparison",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        # If user has circles with members, verify structure
        for circle in data.get("circles", []):
            assert "circle_id" in circle
            assert "circle_name" in circle
            assert "members" in circle
            
            for member in circle.get("members", []):
                # Circle comparison shows names (unlike anonymous community)
                assert "user_id" in member
                assert "name" in member
                assert "current_streak" in member
                assert "completion_rate" in member
                assert "sprints_this_week" in member


class TestHealthAndConnectivity:
    """Basic connectivity tests"""
    
    def test_api_is_reachable(self):
        """Backend API should be reachable"""
        response = requests.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
    
    def test_base_url_configured(self):
        """BASE_URL should be configured"""
        assert BASE_URL, "REACT_APP_BACKEND_URL must be set"
        assert BASE_URL.startswith("http"), "BASE_URL must be a valid URL"


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

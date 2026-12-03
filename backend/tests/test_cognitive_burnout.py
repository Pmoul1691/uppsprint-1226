"""
Test suite for Cognitive Dashboard API endpoints
Includes Burnout Risk feature testing

Testing endpoints:
- GET /api/cognitive/status
- GET /api/cognitive/burnout-risk
- GET /api/cognitive/weekly-report
- GET /api/cognitive/task-suggestions
- GET /api/cognitive/recovery
- POST /api/cognitive/energy
"""

import pytest
import requests
import os
from datetime import datetime, timezone
import uuid

# Get base URL from environment
BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')
pytestmark = pytest.mark.usefixtures("local_test_server")


@pytest.fixture(scope="module")
def test_user(local_member_factory):
    return local_member_factory(name="Burnout test member")


@pytest.fixture
def auth_headers(test_user):
    """Get authorization headers"""
    return {"Authorization": f"Bearer {test_user['session_token']}"}


class TestCognitiveStatus:
    """Tests for GET /api/cognitive/status endpoint"""
    
    def test_cognitive_status_requires_auth(self):
        """Test that cognitive status requires authentication"""
        response = requests.get(f"{BASE_URL}/api/cognitive/status")
        assert response.status_code == 401
    
    def test_cognitive_status_returns_valid_structure(self, auth_headers):
        """Test cognitive status returns proper data structure"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/status",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify required fields exist
        assert "energy" in data
        assert "cognitive_budget" in data
        assert "sprints" in data
        assert "context_switches" in data
        assert "recovery" in data
        
        # Verify energy structure
        energy = data["energy"]
        assert "level" in energy
        assert "score" in energy
        assert 0 <= energy["score"] <= 100
        # The clock changes the score. Validate every legitimate band, including
        # the 60-79 range that older tests omitted and only hit at certain hours.
        expected = next(label for minimum, label in (
            (80, "high"), (60, "medium-high"), (40, "medium"),
            (25, "low"), (0, "depleted"),
        ) if energy["score"] >= minimum)
        assert energy["level"] == expected
        
        # Verify cognitive budget structure
        budget = data["cognitive_budget"]
        assert "deep_work_total_minutes" in budget
        assert "deep_work_used_minutes" in budget
        assert "deep_work_remaining_minutes" in budget
        assert "total_focus_minutes" in budget
        
        # Verify sprints structure
        sprints = data["sprints"]
        assert "completed_today" in sprints
        assert "current_sprint" in sprints
        assert "current_sprint_info" in sprints


class TestBurnoutRisk:
    """Tests for GET /api/cognitive/burnout-risk endpoint - the main feature being tested"""
    
    def test_burnout_risk_requires_auth(self):
        """Test that burnout risk requires authentication"""
        response = requests.get(f"{BASE_URL}/api/cognitive/burnout-risk")
        assert response.status_code == 401
    
    def test_burnout_risk_returns_valid_structure(self, auth_headers):
        """Test burnout risk returns proper data structure with all required fields"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify required fields from BurnoutIndicator model
        assert "risk_level" in data, "Missing risk_level field"
        assert "risk_score" in data, "Missing risk_score field"
        assert "indicators" in data, "Missing indicators field"
        assert "recommendations" in data, "Missing recommendations field"
        assert "should_alert" in data, "Missing should_alert field"
    
    def test_burnout_risk_level_is_valid(self, auth_headers):
        """Test risk level is one of the valid values"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        valid_levels = ["low", "moderate", "high", "critical"]
        assert data["risk_level"] in valid_levels, f"Invalid risk level: {data['risk_level']}"
    
    def test_burnout_risk_score_is_valid(self, auth_headers):
        """Test risk score is within valid range 0-100"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        assert 0 <= data["risk_score"] <= 100, f"Risk score {data['risk_score']} out of range"
    
    def test_burnout_indicators_is_list(self, auth_headers):
        """Test indicators is a list (can be empty for new users)"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        assert isinstance(data["indicators"], list), "Indicators should be a list"
    
    def test_burnout_recommendations_is_list(self, auth_headers):
        """Test recommendations is a list with at least one item"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        assert isinstance(data["recommendations"], list), "Recommendations should be a list"
        assert len(data["recommendations"]) > 0, "Recommendations should have at least one item"
    
    def test_burnout_should_alert_is_boolean(self, auth_headers):
        """Test should_alert is a boolean"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        assert isinstance(data["should_alert"], bool), "should_alert should be boolean"
    
    def test_new_user_has_low_burnout_risk(self, auth_headers):
        """Test that a new user with no data has low burnout risk"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/burnout-risk",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        # New users should have low risk
        assert data["risk_level"] == "low", f"New user should have low risk, got {data['risk_level']}"
        assert data["risk_score"] == 0, f"New user should have 0 risk score, got {data['risk_score']}"


class TestWeeklyReport:
    """Tests for GET /api/cognitive/weekly-report endpoint"""
    
    def test_weekly_report_requires_auth(self):
        """Test that weekly report requires authentication"""
        response = requests.get(f"{BASE_URL}/api/cognitive/weekly-report")
        assert response.status_code == 401
    
    def test_weekly_report_returns_valid_structure(self, auth_headers, test_user):
        """Test weekly report returns proper data structure"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/weekly-report",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify required fields from WeeklyReport model
        assert "user_id" in data
        assert "week_start" in data
        assert "week_end" in data
        assert "total_deep_work_hours" in data
        assert "total_focus_hours" in data
        assert "average_energy" in data
        assert "sprints_completed" in data
        assert "peak_performance_hours" in data
        assert "most_productive_days" in data
        assert "cognitive_load_distribution" in data
        assert "insights" in data
        assert "recommendations" in data
        
        # Verify user_id matches
        assert data["user_id"] == test_user["user_id"]
        
        # Verify data types
        assert isinstance(data["total_deep_work_hours"], (int, float))
        assert isinstance(data["total_focus_hours"], (int, float))
        assert isinstance(data["sprints_completed"], int)
        assert isinstance(data["peak_performance_hours"], list)
        assert isinstance(data["most_productive_days"], list)
        assert isinstance(data["cognitive_load_distribution"], dict)
        assert isinstance(data["insights"], list)
        assert isinstance(data["recommendations"], list)


class TestRecovery:
    """Tests for GET /api/cognitive/recovery endpoint"""
    
    def test_recovery_requires_auth(self):
        """Test that recovery recommendations require authentication"""
        response = requests.get(f"{BASE_URL}/api/cognitive/recovery")
        assert response.status_code == 401
    
    def test_recovery_returns_valid_structure(self, auth_headers):
        """Test recovery returns proper data structure"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/recovery",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify required fields
        assert "current_energy" in data
        assert "hours_worked" in data
        assert "recommendations" in data
        
        # Verify recommendations structure
        assert isinstance(data["recommendations"], list)
        for rec in data["recommendations"]:
            assert "type" in rec
            assert "activity" in rec
            assert "duration_minutes" in rec
            assert "reason" in rec


class TestTaskSuggestions:
    """Tests for GET /api/cognitive/task-suggestions endpoint"""
    
    def test_task_suggestions_requires_auth(self):
        """Test that task suggestions require authentication"""
        response = requests.get(f"{BASE_URL}/api/cognitive/task-suggestions")
        assert response.status_code == 401
    
    def test_task_suggestions_returns_valid_structure(self, auth_headers):
        """Test task suggestions returns proper data structure"""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/task-suggestions",
            headers=auth_headers
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify required fields
        assert "suggestions" in data
        assert "current_energy" in data
        assert "current_sprint" in data
        
        # Verify suggestions is a list
        assert isinstance(data["suggestions"], list)


class TestEnergyUpdate:
    """Tests for POST /api/cognitive/energy endpoint"""
    
    def test_energy_update_requires_auth(self):
        """Test that energy update requires authentication"""
        response = requests.post(
            f"{BASE_URL}/api/cognitive/energy",
            json={"energy_level": 70}
        )
        assert response.status_code == 401
    
    def test_energy_update_success(self, auth_headers):
        """Test energy update works correctly"""
        response = requests.post(
            f"{BASE_URL}/api/cognitive/energy",
            headers=auth_headers,
            json={"energy_level": 85, "source": "manual"}
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # Verify response structure - API returns {success: true, energy: {...}}
        assert "success" in data
        assert data["success"] == True
        assert "energy" in data
        
        energy = data["energy"]
        assert "level" in energy
        assert "score" in energy
        assert energy["score"] == 85
        assert energy["level"] == "high"  # 85 should be "high"


class TestLoadTypes:
    """Tests for GET /api/cognitive/load-types endpoint - public endpoint"""
    
    def test_load_types_requires_auth(self):
        response = requests.get(f"{BASE_URL}/api/cognitive/load-types")
        assert response.status_code == 401

    def test_load_types_for_signed_in_member(self, auth_headers):
        """Metadata is available inside the authenticated product."""
        response = requests.get(
            f"{BASE_URL}/api/cognitive/load-types", headers=auth_headers,
        )
        assert response.status_code == 200
        
        data = response.json()
        
        # API returns {load_types: {...}, sprint_schedule: {...}}
        assert "load_types" in data
        assert "sprint_schedule" in data
        
        load_types = data["load_types"]
        
        # Verify load types structure
        assert "deep" in load_types
        assert "moderate" in load_types
        assert "light" in load_types
        assert "recovery" in load_types
        
        # Verify each type has required fields
        for load_type, info in load_types.items():
            assert "name" in info
            assert "description" in info
            assert "energy_cost" in info
            assert "optimal_sprints" in info


if __name__ == "__main__":
    pytest.main([__file__, "-v"])

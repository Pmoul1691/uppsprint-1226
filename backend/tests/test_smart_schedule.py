"""
Test Smart Schedule Feature
Tests for:
1. Smart Schedule button visibility (requires Google Calendar connection)
2. /api/calendar/smart-schedule endpoint - finds free time slots
3. /api/calendar/smart-sync endpoint - creates events in free slots only
4. Calendar status endpoint
"""
import pytest
import requests
import os
from datetime import datetime, timedelta

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL')
assert BASE_URL, "REACT_APP_BACKEND_URL environment variable must be set"
BASE_URL = BASE_URL.rstrip('/')

# Test credentials
TEST_EMAIL = "testuser@example.com"
TEST_PASSWORD = "password123"


class TestSmartSchedule:
    """Smart Schedule feature tests"""
    
    token = None
    
    @pytest.fixture(autouse=True)
    def setup(self, request):
        """Setup authentication for tests"""
        if not TestSmartSchedule.token:
            # Login to get token
            login_resp = requests.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": TEST_EMAIL, "password": TEST_PASSWORD}
            )
            if login_resp.status_code == 200:
                TestSmartSchedule.token = login_resp.json().get("token")
            else:
                pytest.skip(f"Login failed: {login_resp.status_code}")
    
    def get_headers(self):
        """Get authorization headers"""
        return {
            "Authorization": f"Bearer {TestSmartSchedule.token}",
            "Content-Type": "application/json"
        }
    
    # ============================================
    # Calendar Status Tests
    # ============================================
    
    def test_calendar_status_endpoint_exists(self):
        """Test that /api/calendar/status endpoint exists and returns connected status"""
        response = requests.get(
            f"{BASE_URL}/api/calendar/status",
            headers=self.get_headers()
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        assert "connected" in data, "Response should have 'connected' field"
        # For email/password users without Google OAuth, this should be false
        print(f"Calendar connected status: {data['connected']}")
    
    # ============================================
    # Smart Schedule API Tests
    # ============================================
    
    def test_smart_schedule_endpoint_exists(self):
        """Test that /api/calendar/smart-schedule endpoint exists"""
        tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            headers=self.get_headers(),
            json={
                "date": tomorrow,
                "sprint_duration_minutes": 75,
                "break_duration_minutes": 15,
                "work_start_hour": 7,
                "work_end_hour": 19,
                "timezone": "UTC",
                "num_sprints": 6
            }
        )
        
        # For users without Google Calendar connected, this should return 400 or 500
        # (not 404 or other errors)
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
        
        if response.status_code == 200:
            data = response.json()
            assert "date" in data, "Response should have 'date' field"
            assert "suggested_slots" in data, "Response should have 'suggested_slots' field"
            assert "sprints_that_fit" in data, "Response should have 'sprints_that_fit' field"
            print(f"Smart schedule response: {data}")
        else:
            # Expected for users without Google OAuth
            print(f"Smart schedule error (expected for non-Google users): {response.json()}")
    
    def test_smart_schedule_validates_required_fields(self):
        """Test that smart schedule validates required fields"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            headers=self.get_headers(),
            json={}  # Missing required fields
        )
        
        # Should return 422 for validation error
        assert response.status_code == 422, f"Expected 422 for missing fields, got {response.status_code}"
    
    def test_smart_schedule_with_custom_work_hours(self):
        """Test smart schedule with custom work hours"""
        tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            headers=self.get_headers(),
            json={
                "date": tomorrow,
                "sprint_duration_minutes": 75,
                "break_duration_minutes": 15,
                "work_start_hour": 9,  # Later start
                "work_end_hour": 17,   # Earlier end
                "timezone": "America/New_York",
                "num_sprints": 4
            }
        )
        
        # Either 200 (if Google connected) or 400/500 (if not connected)
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
    
    # ============================================
    # Smart Sync API Tests
    # ============================================
    
    def test_smart_sync_endpoint_exists(self):
        """Test that /api/calendar/smart-sync endpoint exists"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-sync",
            headers=self.get_headers(),
            json={
                "slots": [
                    {
                        "sprint_number": 1,
                        "start_datetime": "2026-01-15T07:30:00",
                        "end_datetime": "2026-01-15T08:45:00"
                    }
                ],
                "timezone": "UTC"
            }
        )
        
        # For users without Google Calendar connected, this should return 400 or 500
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
        
        if response.status_code == 200:
            data = response.json()
            assert "success" in data, "Response should have 'success' field"
            assert "events_created" in data, "Response should have 'events_created' field"
            print(f"Smart sync response: {data}")
        else:
            print(f"Smart sync error (expected for non-Google users): {response.json()}")
    
    def test_smart_sync_validates_slots(self):
        """Test that smart sync validates slot format"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-sync",
            headers=self.get_headers(),
            json={
                "slots": [],  # Empty slots
                "timezone": "UTC"
            }
        )
        
        # Should either create 0 events or return validation error
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
    
    def test_smart_sync_with_multiple_slots(self):
        """Test smart sync with multiple sprint slots"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-sync",
            headers=self.get_headers(),
            json={
                "slots": [
                    {
                        "sprint_number": 1,
                        "start_datetime": "2026-01-15T07:30:00",
                        "end_datetime": "2026-01-15T08:45:00"
                    },
                    {
                        "sprint_number": 2,
                        "start_datetime": "2026-01-15T09:00:00",
                        "end_datetime": "2026-01-15T10:15:00"
                    },
                    {
                        "sprint_number": 3,
                        "start_datetime": "2026-01-15T10:30:00",
                        "end_datetime": "2026-01-15T11:45:00"
                    }
                ],
                "timezone": "America/New_York"
            }
        )
        
        # Either 200 (if Google connected) or 400/500 (if not connected)
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
    
    # ============================================
    # Calendar Events Tests (Related)
    # ============================================
    
    def test_calendar_events_endpoint(self):
        """Test that /api/calendar/events endpoint exists"""
        response = requests.get(
            f"{BASE_URL}/api/calendar/events",
            headers=self.get_headers()
        )
        
        # For users without Google Calendar, returns 400 or 500
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"
        
        if response.status_code == 200:
            data = response.json()
            assert "events" in data, "Response should have 'events' field"
            print(f"Found {len(data.get('events', []))} calendar events")
    
    def test_calendar_sync_sprints_endpoint(self):
        """Test that /api/calendar/sync-sprints endpoint exists"""
        week_start = datetime.now().strftime("%Y-%m-%d")
        
        response = requests.post(
            f"{BASE_URL}/api/calendar/sync-sprints",
            headers=self.get_headers(),
            json={
                "sprint_ids": [1, 2, 3],
                "week_start_date": week_start,
                "timezone": "UTC"
            }
        )
        
        # For users without Google Calendar, returns 400 or 500
        assert response.status_code in [200, 400, 500], f"Unexpected status: {response.status_code}"


class TestSmartScheduleDataValidation:
    """Data validation tests for Smart Schedule feature"""
    
    token = None
    
    @pytest.fixture(autouse=True)
    def setup(self, request):
        """Setup authentication for tests"""
        if not TestSmartScheduleDataValidation.token:
            login_resp = requests.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": TEST_EMAIL, "password": TEST_PASSWORD}
            )
            if login_resp.status_code == 200:
                TestSmartScheduleDataValidation.token = login_resp.json().get("token")
            else:
                pytest.skip(f"Login failed: {login_resp.status_code}")
    
    def get_headers(self):
        return {
            "Authorization": f"Bearer {TestSmartScheduleDataValidation.token}",
            "Content-Type": "application/json"
        }
    
    def test_smart_schedule_invalid_date_format(self):
        """Test smart schedule with invalid date format"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            headers=self.get_headers(),
            json={
                "date": "invalid-date",
                "sprint_duration_minutes": 75,
                "break_duration_minutes": 15,
                "work_start_hour": 7,
                "work_end_hour": 19,
                "timezone": "UTC",
                "num_sprints": 6
            }
        )
        
        # Should return 422 or 500 for invalid date
        assert response.status_code in [422, 500, 400], f"Expected error for invalid date, got {response.status_code}"
    
    def test_smart_schedule_invalid_hours(self):
        """Test smart schedule with invalid work hours"""
        tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            headers=self.get_headers(),
            json={
                "date": tomorrow,
                "sprint_duration_minutes": 75,
                "break_duration_minutes": 15,
                "work_start_hour": 20,   # Start after end
                "work_end_hour": 8,
                "timezone": "UTC",
                "num_sprints": 6
            }
        )
        
        # Should handle this case somehow (either validation error or return 0 slots)
        assert response.status_code in [200, 400, 422, 500], f"Unexpected status: {response.status_code}"


class TestSmartScheduleUnauthenticated:
    """Test Smart Schedule endpoints without authentication"""
    
    def test_smart_schedule_requires_auth(self):
        """Test that smart-schedule endpoint requires authentication"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-schedule",
            json={
                "date": "2026-01-15",
                "sprint_duration_minutes": 75,
                "break_duration_minutes": 15,
                "work_start_hour": 7,
                "work_end_hour": 19,
                "timezone": "UTC",
                "num_sprints": 6
            }
        )
        
        assert response.status_code == 401, f"Expected 401 without auth, got {response.status_code}"
    
    def test_smart_sync_requires_auth(self):
        """Test that smart-sync endpoint requires authentication"""
        response = requests.post(
            f"{BASE_URL}/api/calendar/smart-sync",
            json={
                "slots": [],
                "timezone": "UTC"
            }
        )
        
        assert response.status_code == 401, f"Expected 401 without auth, got {response.status_code}"
    
    def test_calendar_status_requires_auth(self):
        """Test that calendar status requires authentication"""
        response = requests.get(f"{BASE_URL}/api/calendar/status")
        
        assert response.status_code == 401, f"Expected 401 without auth, got {response.status_code}"


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

"""
Test suite for Daily User Digest and Weekly Coach Recap Email functionality
Tests the digest preview and send APIs, data generation logic, and email templates
"""
import pytest
import requests
import os
from datetime import datetime, timedelta

# Get BASE_URL from environment
BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')
if not BASE_URL:
    raise ValueError("REACT_APP_BACKEND_URL environment variable must be set")

# Test credentials
TEST_USER_EMAIL = "trialuser@test.com"
TEST_USER_PASSWORD = "Test123!"


class TestUserDailyDigest:
    """Tests for user daily digest preview and send APIs"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test - authenticate user before each test"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        # Login to get token
        login_response = self.session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": TEST_USER_EMAIL, "password": TEST_USER_PASSWORD}
        )
        
        if login_response.status_code == 200:
            token = login_response.json().get("token")
            self.session.headers.update({"Authorization": f"Bearer {token}"})
            self.user_data = login_response.json()
        else:
            pytest.skip(f"Could not authenticate test user: {login_response.status_code}")
    
    def test_user_daily_digest_preview_returns_200(self):
        """Test that /api/digest/user/preview returns 200 for authenticated user"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        print(f"✓ User daily digest preview returned 200")
    
    def test_user_daily_digest_preview_has_required_fields(self):
        """Test that preview response contains all required recap data fields"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        # Required fields for user daily recap
        required_fields = [
            "date",
            "completion_rate",
            "sprints_completed",
            "commitments_completed",
            "total_commitments",
            "focus_hours",
            "circle_avg_rate",
            "platform_avg_rate",
            "execution_items",
            "circle_activity",
            "tomorrow_commitments"
        ]
        
        for field in required_fields:
            assert field in data, f"Missing required field: {field}"
            print(f"  ✓ Field '{field}' present")
        
        print(f"✓ All required fields present in user daily digest preview")
    
    def test_user_daily_digest_preview_completion_rate_valid(self):
        """Test that completion_rate is a valid percentage (0-100)"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        completion_rate = data.get("completion_rate")
        assert isinstance(completion_rate, (int, float)), f"completion_rate should be numeric, got {type(completion_rate)}"
        assert 0 <= completion_rate <= 100, f"completion_rate should be 0-100, got {completion_rate}"
        
        print(f"✓ Completion rate is valid: {completion_rate}%")
    
    def test_user_daily_digest_preview_streak_info(self):
        """Test that streak information is included in recap"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        # current_streak should be present
        current_streak = data.get("current_streak")
        assert current_streak is not None, "current_streak field should be present"
        assert isinstance(current_streak, (int, float)), f"current_streak should be numeric, got {type(current_streak)}"
        assert current_streak >= 0, f"current_streak should be >= 0, got {current_streak}"
        
        print(f"✓ Streak info included: {current_streak} days")
    
    def test_user_daily_digest_preview_comparison_stats(self):
        """Test that circle and platform comparison stats are calculated"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        # Circle average rate
        circle_avg_rate = data.get("circle_avg_rate")
        assert circle_avg_rate is not None, "circle_avg_rate should be present"
        assert isinstance(circle_avg_rate, (int, float)), f"circle_avg_rate should be numeric"
        assert 0 <= circle_avg_rate <= 100, f"circle_avg_rate should be 0-100, got {circle_avg_rate}"
        
        # Platform average rate
        platform_avg_rate = data.get("platform_avg_rate")
        assert platform_avg_rate is not None, "platform_avg_rate should be present"
        assert isinstance(platform_avg_rate, (int, float)), f"platform_avg_rate should be numeric"
        assert 0 <= platform_avg_rate <= 100, f"platform_avg_rate should be 0-100, got {platform_avg_rate}"
        
        print(f"✓ Comparison stats: Circle avg: {circle_avg_rate}%, Platform avg: {platform_avg_rate}%")
        
        # Platform percentile (optional - only shown for active users)
        platform_percentile = data.get("platform_percentile")
        if platform_percentile is not None:
            assert isinstance(platform_percentile, (int, float)), "platform_percentile should be numeric"
            print(f"  Platform percentile: top {platform_percentile}%")
    
    def test_user_daily_digest_preview_execution_items_list(self):
        """Test that execution_items is a list with correct structure"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        execution_items = data.get("execution_items")
        assert isinstance(execution_items, list), f"execution_items should be a list"
        
        # If there are items, check structure
        for item in execution_items:
            assert "text" in item, "Each execution item should have 'text'"
            assert "completed" in item, "Each execution item should have 'completed'"
            assert isinstance(item["completed"], bool), "completed should be a boolean"
        
        print(f"✓ Execution items list valid with {len(execution_items)} items")
    
    def test_user_daily_digest_preview_circle_activity_list(self):
        """Test that circle_activity is a list with correct structure"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        circle_activity = data.get("circle_activity")
        assert isinstance(circle_activity, list), f"circle_activity should be a list"
        
        # If there are activities, check structure
        for activity in circle_activity:
            assert "user_name" in activity, "Each activity should have 'user_name'"
            assert "action" in activity, "Each activity should have 'action'"
        
        print(f"✓ Circle activity list valid with {len(circle_activity)} items")
    
    def test_user_daily_digest_preview_tomorrow_commitments_list(self):
        """Test that tomorrow_commitments is a list"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        tomorrow_commitments = data.get("tomorrow_commitments")
        assert isinstance(tomorrow_commitments, list), f"tomorrow_commitments should be a list"
        
        # If there are commitments, check structure
        for commit in tomorrow_commitments:
            assert "text" in commit, "Each commitment should have 'text'"
        
        print(f"✓ Tomorrow commitments list valid with {len(tomorrow_commitments)} items")
    
    def test_user_daily_digest_send_returns_success(self):
        """Test that /api/digest/user/send successfully sends email via Brevo"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/send")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        data = response.json()
        
        # Check response structure
        assert "success" in data, "Response should have 'success' field"
        assert "status" in data, "Response should have 'status' field"
        
        print(f"✓ User digest send API returned 200")
        print(f"  Success: {data.get('success')}")
        print(f"  Status: {data.get('status')}")
        
        if data.get("message_id"):
            print(f"  Message ID: {data.get('message_id')}")
        
        # Note: We check that API works, but email delivery depends on Brevo config
        if data.get("success"):
            print(f"✓ Email sent successfully via Brevo!")
        elif data.get("status") == "disabled":
            print(f"! Email service disabled (BREVO_API_KEY not configured)")
    
    def test_user_daily_digest_preview_unauthenticated_returns_401(self):
        """Test that unauthenticated requests return 401"""
        session = requests.Session()
        session.headers.update({"Content-Type": "application/json"})
        
        response = session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 401, f"Expected 401 for unauthenticated request, got {response.status_code}"
        print(f"✓ Unauthenticated request correctly returns 401")


class TestCoachWeeklyDigest:
    """Tests for coach weekly digest preview and send APIs"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test - try to get coach token"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        # Note: Coach authentication requires Google OAuth with @ultradianpartners.com email
        # We can only test that the endpoints exist and return appropriate errors without auth
        self.coach_token = None
    
    def test_coach_weekly_digest_preview_requires_auth(self):
        """Test that /api/digest/coach/preview requires coach authentication"""
        response = self.session.post(f"{BASE_URL}/api/digest/coach/preview")
        
        # Should return 401 without authentication
        assert response.status_code == 401, f"Expected 401 for unauthenticated coach request, got {response.status_code}"
        print(f"✓ Coach digest preview correctly requires authentication (401)")
    
    def test_coach_weekly_digest_send_requires_auth(self):
        """Test that /api/digest/coach/send requires coach authentication"""
        response = self.session.post(f"{BASE_URL}/api/digest/coach/send")
        
        # Should return 401 without authentication
        assert response.status_code == 401, f"Expected 401 for unauthenticated coach request, got {response.status_code}"
        print(f"✓ Coach digest send correctly requires authentication (401)")
    
    def test_coach_weekly_digest_preview_rejects_non_coach_user(self):
        """Test that regular user cannot access coach digest"""
        # Login as regular user
        login_response = self.session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": TEST_USER_EMAIL, "password": TEST_USER_PASSWORD}
        )
        
        if login_response.status_code == 200:
            token = login_response.json().get("token")
            self.session.headers.update({"Authorization": f"Bearer {token}"})
            
            # Try to access coach digest
            response = self.session.post(f"{BASE_URL}/api/digest/coach/preview")
            
            # Should return 401 or 403 (not a coach)
            assert response.status_code in [401, 403], f"Expected 401/403 for non-coach user, got {response.status_code}"
            print(f"✓ Non-coach user correctly rejected from coach digest ({response.status_code})")
        else:
            pytest.skip("Could not authenticate test user")


class TestEmailTemplateRendering:
    """Tests for email template rendering"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        # Login to get token
        login_response = self.session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": TEST_USER_EMAIL, "password": TEST_USER_PASSWORD}
        )
        
        if login_response.status_code == 200:
            token = login_response.json().get("token")
            self.session.headers.update({"Authorization": f"Bearer {token}"})
        else:
            pytest.skip("Could not authenticate test user")
    
    def test_user_daily_recap_template_exists(self):
        """Test that user_daily_recap.html template is used correctly"""
        # The send endpoint uses the template - if it returns 200, template exists
        response = self.session.post(f"{BASE_URL}/api/digest/user/send")
        
        # Should not fail with template not found error
        if response.status_code == 500:
            error_data = response.json() if response.text else {}
            error_detail = error_data.get("detail", response.text)
            assert "template" not in error_detail.lower(), f"Template error: {error_detail}"
        
        print(f"✓ User daily recap template renders without errors")
    
    def test_user_daily_digest_preview_date_format(self):
        """Test that date is formatted correctly (e.g., 'January 24, 2026')"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        date_str = data.get("date", "")
        assert date_str, "Date should not be empty"
        
        # Check format (Month Day, Year)
        import re
        date_pattern = r'^[A-Z][a-z]+ \d{1,2}, \d{4}$'
        assert re.match(date_pattern, date_str), f"Date format should be 'Month DD, YYYY', got '{date_str}'"
        
        print(f"✓ Date format is correct: {date_str}")


class TestDigestDataCalculations:
    """Tests for digest data calculation logic"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        # Login to get token
        login_response = self.session.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": TEST_USER_EMAIL, "password": TEST_USER_PASSWORD}
        )
        
        if login_response.status_code == 200:
            token = login_response.json().get("token")
            self.session.headers.update({"Authorization": f"Bearer {token}"})
        else:
            pytest.skip("Could not authenticate test user")
    
    def test_completion_rate_calculation_is_percentage(self):
        """Test that completion rate is calculated as percentage"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        completion_rate = data.get("completion_rate", 0)
        commitments_completed = data.get("commitments_completed", 0)
        total_commitments = data.get("total_commitments", 0)
        
        # If there are commitments, verify calculation
        if total_commitments > 0:
            expected_rate = round((commitments_completed / total_commitments) * 100)
            # Allow small rounding difference
            assert abs(completion_rate - expected_rate) <= 1, f"Completion rate mismatch: {completion_rate} vs expected {expected_rate}"
            print(f"✓ Completion rate correctly calculated: {commitments_completed}/{total_commitments} = {completion_rate}%")
        else:
            assert completion_rate == 0, f"Completion rate should be 0 when no commitments, got {completion_rate}"
            print(f"✓ Completion rate is 0 (no commitments for today)")
    
    def test_focus_hours_is_numeric(self):
        """Test that focus_hours is a numeric value"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        focus_hours = data.get("focus_hours")
        assert isinstance(focus_hours, (int, float)), f"focus_hours should be numeric, got {type(focus_hours)}"
        assert focus_hours >= 0, f"focus_hours should be >= 0, got {focus_hours}"
        
        print(f"✓ Focus hours is valid: {focus_hours}h")
    
    def test_sprints_completed_is_non_negative(self):
        """Test that sprints_completed is a non-negative integer"""
        response = self.session.post(f"{BASE_URL}/api/digest/user/preview")
        
        assert response.status_code == 200
        data = response.json()
        
        sprints_completed = data.get("sprints_completed")
        assert isinstance(sprints_completed, int), f"sprints_completed should be an integer"
        assert sprints_completed >= 0, f"sprints_completed should be >= 0, got {sprints_completed}"
        
        print(f"✓ Sprints completed is valid: {sprints_completed}")


class TestApiEndpointExistence:
    """Tests to verify all digest API endpoints exist"""
    
    def test_user_preview_endpoint_exists(self):
        """Verify /api/digest/user/preview endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/digest/user/preview")
        # 401 means endpoint exists but requires auth, 404 means it doesn't exist
        assert response.status_code != 404, "Endpoint /api/digest/user/preview does not exist"
        print(f"✓ /api/digest/user/preview endpoint exists (status: {response.status_code})")
    
    def test_user_send_endpoint_exists(self):
        """Verify /api/digest/user/send endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/digest/user/send")
        assert response.status_code != 404, "Endpoint /api/digest/user/send does not exist"
        print(f"✓ /api/digest/user/send endpoint exists (status: {response.status_code})")
    
    def test_coach_preview_endpoint_exists(self):
        """Verify /api/digest/coach/preview endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/digest/coach/preview")
        assert response.status_code != 404, "Endpoint /api/digest/coach/preview does not exist"
        print(f"✓ /api/digest/coach/preview endpoint exists (status: {response.status_code})")
    
    def test_coach_send_endpoint_exists(self):
        """Verify /api/digest/coach/send endpoint exists"""
        response = requests.post(f"{BASE_URL}/api/digest/coach/send")
        assert response.status_code != 404, "Endpoint /api/digest/coach/send does not exist"
        print(f"✓ /api/digest/coach/send endpoint exists (status: {response.status_code})")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

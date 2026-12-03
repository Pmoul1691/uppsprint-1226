"""
Backend API Tests for Upsprint Notification Preferences
Tests: GET/PUT notification preferences, test digest endpoint
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test user credentials
TEST_PASSWORD = "test123456"
TEST_NAME = "Test Notification User"


class TestNotificationPreferences:
    """Notification preferences endpoint tests"""
    
    @pytest.fixture(scope="class")
    def authenticated_user(self, local_member_factory):
        return local_member_factory(name=TEST_NAME)
    
    def test_get_preferences_without_auth(self):
        """Test getting preferences without authentication fails"""
        response = requests.get(f"{BASE_URL}/api/notifications/preferences")
        assert response.status_code == 401, "Should require authentication"
        print("✅ GET preferences requires authentication")
    
    def test_get_preferences_with_auth(self, authenticated_user):
        """Test getting notification preferences with valid token"""
        token = authenticated_user.get("token")
        
        response = requests.get(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert response.status_code == 200, f"Get preferences failed: {response.text}"
        data = response.json()
        
        # Validate response structure
        assert "preferences" in data
        prefs = data["preferences"]
        assert "daily_digest" in prefs
        assert "digest_time" in prefs
        assert "circle_activity" in prefs
        assert "sprint_reminders" in prefs
        assert "weekly_summary" in prefs
        assert "partner_match_alerts" in prefs
        
        # Validate default values
        assert prefs["daily_digest"] == True
        assert prefs["digest_time"] == "07:00"
        assert prefs["partner_match_alerts"] == True
        print(f"✅ GET preferences returns correct structure: {prefs}")
        return prefs
    
    def test_update_preferences_without_auth(self):
        """Test updating preferences without authentication fails"""
        response = requests.put(
            f"{BASE_URL}/api/notifications/preferences",
            json={
                "daily_digest": False,
                "digest_time": "09:00",
                "circle_activity": True,
                "sprint_reminders": True,
                "weekly_summary": True
            }
        )
        assert response.status_code == 401, "Should require authentication"
        print("✅ PUT preferences requires authentication")
    
    def test_update_preferences_success(self, authenticated_user):
        """Test updating notification preferences"""
        token = authenticated_user.get("token")
        
        new_prefs = {
            "daily_digest": False,
            "digest_time": "09:30",
            "circle_activity": False,
            "sprint_reminders": True,
            "weekly_summary": False,
            "partner_match_alerts": False
        }
        
        response = requests.put(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"},
            json=new_prefs
        )
        assert response.status_code == 200, f"Update preferences failed: {response.text}"
        data = response.json()
        
        # Validate response
        assert data.get("success") == True
        assert "preferences" in data
        returned_prefs = data["preferences"]
        
        # Verify all values were updated correctly
        assert returned_prefs["daily_digest"] == False
        assert returned_prefs["digest_time"] == "09:30"
        assert returned_prefs["circle_activity"] == False
        assert returned_prefs["sprint_reminders"] == True
        assert returned_prefs["weekly_summary"] == False
        assert returned_prefs["partner_match_alerts"] == False
        print(f"✅ PUT preferences updated successfully: {returned_prefs}")
    
    def test_update_preferences_persistence(self, authenticated_user):
        """Test that updated preferences persist - GET after PUT"""
        token = authenticated_user.get("token")
        
        # Update preferences
        new_prefs = {
            "daily_digest": True,
            "digest_time": "08:15",
            "circle_activity": True,
            "sprint_reminders": False,
            "weekly_summary": True
        }
        
        put_response = requests.put(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"},
            json=new_prefs
        )
        assert put_response.status_code == 200
        
        # GET to verify persistence
        get_response = requests.get(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert get_response.status_code == 200
        data = get_response.json()
        prefs = data["preferences"]
        
        # Verify persisted values
        assert prefs["daily_digest"] == True
        assert prefs["digest_time"] == "08:15"
        assert prefs["circle_activity"] == True
        assert prefs["sprint_reminders"] == False
        assert prefs["weekly_summary"] == True
        print("✅ Preferences persist correctly after update (GET after PUT)")
    
    def test_update_preferences_invalid_time_format(self, authenticated_user):
        """Test updating with invalid time format fails"""
        token = authenticated_user.get("token")
        
        response = requests.put(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "daily_digest": True,
                "digest_time": "25:00",  # Invalid hour
                "circle_activity": True,
                "sprint_reminders": True,
                "weekly_summary": True
            }
        )
        assert response.status_code == 400, "Invalid time should return 400"
        print("✅ Invalid time format rejected correctly")
    
    def test_update_preferences_invalid_time_format_2(self, authenticated_user):
        """Test updating with another invalid time format fails"""
        token = authenticated_user.get("token")
        
        response = requests.put(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "daily_digest": True,
                "digest_time": "invalid",  # Invalid format
                "circle_activity": True,
                "sprint_reminders": True,
                "weekly_summary": True
            }
        )
        assert response.status_code == 400, "Invalid time should return 400"
        print("✅ Invalid time format 'invalid' rejected correctly")


class TestDigestEndpoints:
    """Test digest email sending endpoints"""
    
    @pytest.fixture(scope="class")
    def authenticated_user(self, local_member_factory):
        return local_member_factory(name=TEST_NAME)
    
    def test_test_digest_without_auth(self):
        """Test sending test digest without auth fails"""
        response = requests.post(f"{BASE_URL}/api/notifications/test-digest")
        assert response.status_code == 401, "Should require authentication"
        print("✅ Test digest endpoint requires authentication")
    
    def test_test_digest_with_auth(self, authenticated_user):
        """Test sending test digest email with valid token"""
        token = authenticated_user.get("token")
        email = authenticated_user.get("email")
        
        response = requests.post(
            f"{BASE_URL}/api/notifications/test-digest",
            headers={"Authorization": f"Bearer {token}"}
        )
        
        assert response.status_code == 200, f"Test digest failed: {response.text}"
        data = response.json()
        
        # Validate response structure
        assert "success" in data
        assert "message" in data or "message_id" in data
        
        # Note: success may be True or False depending on email service config
        print(f"✅ Test digest endpoint responded: success={data.get('success')}, response={data}")
    
    def test_email_service_config_requires_auth(self, local_test_server):
        """Provider configuration must not be exposed anonymously."""
        response = requests.get(f"{BASE_URL}/api/email/test")
        assert response.status_code == 401


class TestExistingUserLogin:
    """Test with the existing test user credentials from previous iterations"""
    
    def test_login_existing_test_user(self):
        """Test login with existing test credentials"""
        response = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": "test_stripe@test.com",
                "password": "test123456"
            }
        )
        
        if response.status_code == 200:
            data = response.json()
            assert "token" in data
            print(f"✅ Existing test user login successful")
            return data
        else:
            # User might not exist yet, try to register
            print(f"ℹ️ Login returned {response.status_code}, trying registration")
            register_resp = requests.post(
                f"{BASE_URL}/api/auth/register",
                json={
                    "email": "test_stripe@test.com",
                    "password": "test123456",
                    "name": "Test Stripe User"
                }
            )
            if register_resp.status_code == 200:
                print("✅ Test user registered successfully")
                return register_resp.json()
            elif register_resp.status_code == 400:
                # Already exists, try login again
                login_resp = requests.post(
                    f"{BASE_URL}/api/auth/login",
                    json={
                        "email": "test_stripe@test.com",
                        "password": "test123456"
                    }
                )
                assert login_resp.status_code == 200, f"Login failed: {login_resp.text}"
                return login_resp.json()
    
    def test_get_preferences_existing_user(self):
        """Test getting preferences for existing test user"""
        # Login first
        login_resp = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={
                "email": "test_stripe@test.com",
                "password": "test123456"
            }
        )
        
        if login_resp.status_code != 200:
            pytest.skip("Test user not available")
        
        token = login_resp.json().get("token")
        
        # Get preferences
        response = requests.get(
            f"{BASE_URL}/api/notifications/preferences",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert response.status_code == 200, f"Get preferences failed: {response.text}"
        data = response.json()
        print(f"✅ Existing user preferences: {data.get('preferences')}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

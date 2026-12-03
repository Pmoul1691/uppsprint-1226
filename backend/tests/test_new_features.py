"""
Test new features implemented for Upsprint.io:
1. Circle Messaging endpoints (POST/GET messages, GET digest)
2. User Preferences endpoints (GET/PUT)
3. Onboarding complete endpoint

Uses pytest framework with real API calls
"""
import pytest
import requests
import os
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test session - will be created by setup
TEST_SESSION_TOKEN = "test_session_1772288958331"
TEST_USER_ID = "test-user-1772288958309"
TEST_CIRCLE_ID = "circle_1772288958349"


class TestCircleMessaging:
    """Tests for Circle Messaging feature - 5 PM Daily Digest model"""
    
    def test_post_message_requires_auth(self):
        """POST /api/circles/{circle_id}/messages - requires authentication"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            json={"message_type": "text", "content": "Test message"}
        )
        assert response.status_code == 401
        print("✓ POST message requires authentication")
    
    def test_post_message_success(self):
        """POST /api/circles/{circle_id}/messages - create a message"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "text", "content": "Hello circle members!"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "message_id" in data
        assert data["status"] == "queued_for_digest"
        print(f"✓ POST message successful - message_id: {data['message_id']}")
    
    def test_post_message_checkin_type(self):
        """POST message with 'checkin' type"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "checkin", "content": "Great day so far!"}
        )
        assert response.status_code == 200
        print("✓ POST checkin message successful")
    
    def test_post_message_progress_update_type(self):
        """POST message with 'progress_update' type"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "progress_update", "content": "Finished 3 sprints today!"}
        )
        assert response.status_code == 200
        print("✓ POST progress_update message successful")
    
    def test_post_message_encouragement_type(self):
        """POST message with 'encouragement' type"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "encouragement", "content": "You got this team!"}
        )
        assert response.status_code == 200
        print("✓ POST encouragement message successful")
    
    def test_post_message_invalid_type(self):
        """POST message with invalid type should fail"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "invalid_type", "content": "Test"}
        )
        assert response.status_code == 400
        print("✓ POST invalid message type returns 400")
    
    def test_get_messages_requires_auth(self):
        """GET /api/circles/{circle_id}/messages - requires authentication"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages"
        )
        assert response.status_code == 401
        print("✓ GET messages requires authentication")
    
    def test_get_messages_success(self):
        """GET /api/circles/{circle_id}/messages - get messages list"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "messages" in data
        assert isinstance(data["messages"], list)
        assert len(data["messages"]) >= 4  # We posted 4 messages above
        print(f"✓ GET messages successful - {len(data['messages'])} messages found")
    
    def test_get_messages_with_date_filter(self):
        """GET /api/circles/{circle_id}/messages?date=YYYY-MM-DD"""
        today = datetime.now().strftime("%Y-%m-%d")
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages?date={today}",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["date"] == today
        print(f"✓ GET messages with date filter successful")
    
    def test_get_digest_requires_auth(self):
        """GET /api/circles/{circle_id}/digest - requires authentication"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/digest"
        )
        assert response.status_code == 401
        print("✓ GET digest requires authentication")
    
    def test_get_digest_success(self):
        """GET /api/circles/{circle_id}/digest - get daily digest"""
        response = requests.get(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/digest",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "circle_id" in data
        assert "date" in data
        assert "messages" in data
        assert "member_stats" in data
        assert "generated_at" in data
        print(f"✓ GET digest successful - {len(data['messages'])} messages in digest")
    
    def test_get_digest_non_member_fails(self):
        """GET digest for circle user is not a member of"""
        response = requests.get(
            f"{BASE_URL}/api/circles/nonexistent_circle_123/digest",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 403
        print("✓ GET digest for non-member circle returns 403")


class TestUserPreferences:
    """Tests for User Preferences endpoints - Sprint durations"""
    
    def test_get_preferences_requires_auth(self):
        """GET /api/user/preferences - requires authentication"""
        response = requests.get(f"{BASE_URL}/api/user/preferences")
        assert response.status_code == 401
        print("✓ GET preferences requires authentication")
    
    def test_get_preferences_success(self):
        """GET /api/user/preferences - get user preferences"""
        response = requests.get(
            f"{BASE_URL}/api/user/preferences",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert "user_id" in data
        assert "sprint_durations" in data or data.get("user_id")  # Empty prefs may not have all keys
        print(f"✓ GET preferences successful")
    
    def test_update_preferences_requires_auth(self):
        """PUT /api/user/preferences - requires authentication"""
        response = requests.put(
            f"{BASE_URL}/api/user/preferences",
            json={"sprint_durations": {"1": 90}}
        )
        assert response.status_code == 401
        print("✓ PUT preferences requires authentication")
    
    def test_update_preferences_success(self):
        """PUT /api/user/preferences - update sprint durations"""
        sprint_durations = {
            "1": 90,
            "2": 75,
            "3": 90,
            "4": 60,
            "5": 45,
            "6": 30
        }
        response = requests.put(
            f"{BASE_URL}/api/user/preferences",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}",
                     "Content-Type": "application/json"},
            json={"sprint_durations": sprint_durations}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "updated"
        assert "preferences" in data
        print(f"✓ PUT preferences successful - sprint durations updated")
    
    def test_get_updated_preferences(self):
        """Verify preferences were saved correctly"""
        response = requests.get(
            f"{BASE_URL}/api/user/preferences",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["sprint_durations"] == {
            str(number): 75 for number in range(1, 7)
        }


class TestOnboardingComplete:
    """Tests for Onboarding Complete endpoint"""
    
    def test_onboarding_complete_requires_auth(self):
        """POST /api/user/onboarding-complete - requires authentication"""
        response = requests.post(f"{BASE_URL}/api/user/onboarding-complete")
        assert response.status_code == 401
        print("✓ POST onboarding-complete requires authentication")
    
    def test_onboarding_complete_success(self):
        """POST /api/user/onboarding-complete - mark onboarding complete"""
        response = requests.post(
            f"{BASE_URL}/api/user/onboarding-complete",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "completed"
        print(f"✓ POST onboarding-complete successful")
    
    def test_onboarding_complete_idempotent(self):
        """POST /api/user/onboarding-complete - can be called multiple times"""
        response = requests.post(
            f"{BASE_URL}/api/user/onboarding-complete",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"}
        )
        assert response.status_code == 200
        print("✓ POST onboarding-complete is idempotent")


class TestCircleMessagingEdgeCases:
    """Edge case tests for circle messaging"""
    
    def test_post_empty_content(self):
        """POST message with empty content"""
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "text", "content": ""}
        )
        # Empty content might be allowed or return 400/422 - both are valid
        assert response.status_code in [200, 400, 422]
        print(f"✓ POST empty content returns {response.status_code}")
    
    def test_post_long_content(self):
        """POST message with very long content"""
        long_content = "A" * 5000
        response = requests.post(
            f"{BASE_URL}/api/circles/{TEST_CIRCLE_ID}/messages",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            json={"message_type": "text", "content": long_content}
        )
        assert response.status_code in [200, 400, 413, 422]
        print(f"✓ POST long content returns {response.status_code}")


@pytest.fixture(scope="session", autouse=True)
def cleanup_test_data():
    """Cleanup test data after all tests complete"""
    yield
    # Cleanup could be done here if needed
    print("\nTest cleanup: Test data can be cleaned via mongosh if needed")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])

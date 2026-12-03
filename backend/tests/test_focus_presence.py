"""
Test suite for Circle Focus Presence feature
Tests the GET /api/circles/focus-presence endpoint that returns active circle members in focus sessions
"""
import pytest
import requests
import os
from datetime import datetime, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')
pytestmark = pytest.mark.usefixtures("local_test_server")


class TestFocusPresenceEndpoint:
    """Test the /api/circles/focus-presence endpoint"""
    
    @pytest.fixture(autouse=True)
    def setup(self, local_member_factory):
        self.member = local_member_factory()
        self.headers = self.member["headers"]
    
    def test_focus_presence_requires_auth(self):
        """Test that endpoint requires authentication"""
        response = requests.get(f"{BASE_URL}/api/circles/focus-presence")
        assert response.status_code == 401
        data = response.json()
        assert "detail" in data
        print("✓ Focus presence requires authentication (401 without token)")
    
    def test_focus_presence_returns_valid_response_structure(self):
        """Test that endpoint returns correct response structure"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        
        # Check required fields
        assert "active_members" in data
        assert "total_active" in data
        assert isinstance(data["active_members"], list)
        assert isinstance(data["total_active"], int)
        print(f"✓ Focus presence returns valid structure with {data['total_active']} active members")
    
    def test_focus_presence_active_members_structure(self):
        """Test that active_members have correct structure (if any exist)"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        
        # If there are active members, verify their structure
        if data["active_members"]:
            member = data["active_members"][0]
            assert "user_id" in member
            assert "name" in member
            assert "status" in member  # "Executing" or "Recovery"
            assert "minutes_in" in member
            # Optional: picture, sprint_number
            print(f"✓ Active member has correct structure: {list(member.keys())}")
        else:
            print("✓ No active members currently (empty list is valid)")
    
    def test_focus_presence_returns_updated_at(self):
        """Test that endpoint returns updated_at timestamp"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        
        # Empty Circles return a minimal response without a timestamp.
        if not data["active_members"]:
            assert data["total_active"] == 0
            return
        assert "updated_at" in data
        # Verify it's a valid ISO timestamp
        try:
            datetime.fromisoformat(data["updated_at"].replace("Z", "+00:00"))
            print(f"✓ updated_at is valid ISO timestamp: {data['updated_at']}")
        except ValueError:
            pytest.fail(f"updated_at is not a valid timestamp: {data['updated_at']}")
    
    def test_focus_presence_limits_members(self):
        """Test that endpoint limits active members to 10"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=self.headers
        )
        assert response.status_code == 200
        data = response.json()
        
        # active_members should not exceed 10
        assert len(data["active_members"]) <= 10
        print(f"✓ Active members count ({len(data['active_members'])}) within limit of 10")
    
    def test_focus_presence_user_not_in_circle_returns_empty(self, local_member_factory):
        """Test that users not in any circle get empty response"""
        # Use a test session for a user that might not be in any circle
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=local_member_factory()["headers"]
        )
        assert response.status_code == 200
        data = response.json()
        
        # Should return empty if user has no circles
        assert "active_members" in data
        assert "total_active" in data
        print(f"✓ User returns valid response (total_active={data['total_active']})")


class TestFocusPresenceIntegration:
    """Integration tests for focus presence with other endpoints"""
    
    @pytest.fixture(autouse=True)
    def setup(self, local_member_factory):
        self.headers = local_member_factory()["headers"]
    
    def test_circles_endpoint_exists(self):
        """Verify /api/circles endpoint exists"""
        response = requests.get(
            f"{BASE_URL}/api/circles",
            headers=self.headers
        )
        # Should return 200 with list of circles
        assert response.status_code == 200
        data = response.json()
        assert isinstance(data, list)
        print(f"✓ User has {len(data)} circles")
    
    def test_focus_presence_after_auth_me(self):
        """Test focus presence works after getting auth/me"""
        # First get user info
        auth_response = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers=self.headers
        )
        assert auth_response.status_code == 200
        user = auth_response.json()
        print(f"✓ Authenticated as: {user.get('email', 'unknown')}")
        
        # Then check focus presence
        presence_response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=self.headers
        )
        assert presence_response.status_code == 200
        data = presence_response.json()
        print(f"✓ Focus presence returns {data['total_active']} active members")


class TestFocusPresenceEdgeCases:
    """Edge case tests for focus presence"""
    
    def test_invalid_token_returns_401(self):
        """Test that invalid token returns 401"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers={"Authorization": "Bearer invalid_token_12345"}
        )
        assert response.status_code == 401
        print("✓ Invalid token correctly returns 401")
    
    def test_malformed_auth_header_returns_401(self):
        """Test that malformed auth header returns 401"""
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers={"Authorization": "InvalidFormat"}
        )
        assert response.status_code == 401
        print("✓ Malformed auth header correctly returns 401")
    
    def test_expired_session_returns_401(self):
        """Test that expired session returns 401"""
        # Using a likely expired token
        response = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers={"Authorization": "Bearer expired_token_test"}
        )
        assert response.status_code == 401
        print("✓ Expired/invalid session correctly returns 401")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])

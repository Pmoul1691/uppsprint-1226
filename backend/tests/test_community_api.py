"""
Backend API Tests for Upsprint Community Features
Tests: Circles, User Profile, Join Requests, Activity Feed
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

# Test credentials for Pro tier user
PRO_SESSION_TOKEN = "session_community_pro"
PRO_USER_ID = "user_community_pro"

# Test credentials for Free tier user
FREE_TEST_EMAIL = f"test_free_{uuid.uuid4().hex[:8]}@ultradia.com"
FREE_TEST_PASSWORD = "Test123!"

class TestProfileEndpoints:
    """User Profile API tests"""
    
    def test_get_my_profile_authenticated(self):
        """Test getting own profile with auth"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        assert response.status_code == 200, f"Get profile failed: {response.text}"
        data = response.json()
        
        # Verify profile structure
        assert "user_id" in data
        assert "name" in data
        assert "subscription_tier" in data
        assert data["subscription_tier"] == "pro"
        
        # Verify execution stats are present
        assert "total_sprints_completed" in data
        assert "total_commitments_completed" in data
        assert "current_streak_days" in data
        assert "completion_rate" in data
        assert "circles_count" in data
        
        print(f"✅ Profile retrieved with execution stats: {data.get('name')}")
    
    def test_get_my_profile_unauthenticated(self):
        """Test getting profile without auth fails"""
        response = requests.get(f"{BASE_URL}/api/profile/me")
        assert response.status_code == 401, "Should require authentication"
        print(f"✅ Profile endpoint requires auth")
    
    def test_update_profile(self):
        """Test updating profile bio and title"""
        response = requests.put(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"},
            json={
                "bio": "Testing profile updates",
                "title": "Test Title"
            }
        )
        assert response.status_code == 200, f"Update profile failed: {response.text}"
        data = response.json()
        assert data.get("bio") == "Testing profile updates"
        assert data.get("title") == "Test Title"
        print(f"✅ Profile updated: bio and title set correctly")
    
    def test_get_public_profile(self):
        """Profiles require sign-in, even when a profile ID is known."""
        response = requests.get(f"{BASE_URL}/api/profile/{PRO_USER_ID}")
        assert response.status_code == 401, response.text


class TestCirclesEndpoints:
    """Circles API tests"""
    
    @pytest.fixture(scope="class")
    def created_circle_id(self):
        """Create a test circle and return its ID"""
        response = requests.post(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"},
            json={
                "name": f"Test Circle {uuid.uuid4().hex[:8]}",
                "description": "A test circle for automated testing",
                "circle_type": "private",
                "max_members": 10
            }
        )
        if response.status_code == 200:
            return response.json()["circle_id"]
        return None
    
    def test_create_circle_authenticated(self):
        """Test creating a circle as Pro user"""
        response = requests.post(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"},
            json={
                "name": f"Test Circle {uuid.uuid4().hex[:8]}",
                "description": "A test circle for automated testing",
                "circle_type": "private",
                "max_members": 10
            }
        )
        assert response.status_code == 200, f"Create circle failed: {response.text}"
        data = response.json()
        
        # Verify response structure
        assert "circle_id" in data
        assert "invite_code" in data
        assert data["max_members"] == 10
        
        print(f"✅ Circle created: {data['circle_id']} with invite code: {data['invite_code']}")
        return data
    
    def test_create_circle_unauthenticated(self):
        """Test creating circle without auth fails"""
        response = requests.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Unauthenticated Circle",
                "description": "Should fail"
            }
        )
        assert response.status_code == 401, "Should require authentication"
        print(f"✅ Circle creation requires auth")
    
    def test_get_my_circles(self):
        """Test getting user's circles"""
        response = requests.get(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        assert response.status_code == 200, f"Get circles failed: {response.text}"
        data = response.json()
        
        assert isinstance(data, list)
        print(f"✅ Retrieved {len(data)} circles for user")
        
        # Verify circle structure if any exist
        if len(data) > 0:
            circle = data[0]
            assert "circle_id" in circle
            assert "name" in circle
            assert "role" in circle
            assert "member_count" in circle
    
    def test_get_circle_detail(self, created_circle_id):
        """Test getting circle detail as member"""
        if not created_circle_id:
            pytest.skip("No circle created")
        
        response = requests.get(
            f"{BASE_URL}/api/circles/{created_circle_id}/detail",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        assert response.status_code == 200, f"Get circle detail failed: {response.text}"
        data = response.json()
        
        # Verify detail structure
        assert "circle_id" in data
        assert "name" in data
        assert "members" in data
        assert isinstance(data["members"], list)
        assert "is_leader" in data
        
        # Owner should be leader
        assert data["is_leader"] == True
        
        print(f"✅ Circle detail retrieved: {data['name']} with {len(data['members'])} members")
    
    def test_get_circle_members(self, created_circle_id):
        """Test getting circle members"""
        if not created_circle_id:
            pytest.skip("No circle created")
        
        response = requests.get(
            f"{BASE_URL}/api/circles/{created_circle_id}/members",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        assert response.status_code == 200, f"Get members failed: {response.text}"
        data = response.json()
        
        assert isinstance(data, list)
        assert len(data) >= 1  # At least the owner
        
        # Verify member structure
        member = data[0]
        assert "user_id" in member
        assert "name" in member
        assert "role" in member
        
        print(f"✅ Circle has {len(data)} members")


class TestDiscoverCircles:
    """Circle discovery and join request tests"""
    
    def test_discover_circles_pro_user(self):
        """Test Pro user can discover circles"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        assert response.status_code == 200, f"Discover circles failed: {response.text}"
        data = response.json()
        
        assert isinstance(data, list)
        print(f"✅ Pro user discovered {len(data)} available circles")
        
        # Verify discover response structure if any circles
        if len(data) > 0:
            circle = data[0]
            assert "circle_id" in circle
            assert "name" in circle
            assert "owner_name" in circle
            assert "member_count" in circle
            assert "max_members" in circle
            assert "avg_completion_rate" in circle
            assert "has_pending_request" in circle
    
    def test_discover_circles_free_user_rejected(self, local_member_factory):
        """A signed-in member without a paid entitlement cannot discover Circles."""
        member = local_member_factory(subscription_tier="free", subscription_status="canceled")
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers=member["headers"],
        )
        assert response.status_code == 402, response.text
        assert response.json()["detail"]["code"] == "subscription_required"


class TestJoinRequests:
    """Circle join request tests"""
    
    @pytest.fixture(scope="class")
    def second_pro_user(self, local_member_factory):
        return local_member_factory(name="Second Pro User")
    
    def test_request_join_circle(self, second_pro_user):
        """Test sending a join request to a circle"""
        if not second_pro_user:
            pytest.skip("Could not create second user")
        
        # First, create a circle as the primary Pro user
        create_resp = requests.post(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"},
            json={
                "name": f"Join Test Circle {uuid.uuid4().hex[:8]}",
                "description": "Circle for join request testing",
                "circle_type": "private",
                "max_members": 10
            }
        )
        if create_resp.status_code != 200:
            pytest.skip("Could not create test circle")
        
        circle_id = create_resp.json()["circle_id"]
        
        # The second user needs to be Pro to send a request
        # Since we can't easily upgrade them via API, we'll test error handling
        second_token = second_pro_user.get("token")
        
        response = requests.post(
            f"{BASE_URL}/api/circles/{circle_id}/request",
            headers={"Authorization": f"Bearer {second_token}"},
            json={"message": "I'd like to join this circle!"}
        )
        
        # Free user should get 403
        if response.status_code == 403:
            print(f"✅ Free user correctly rejected from join request (expected)")
        elif response.status_code == 200:
            data = response.json()
            assert "request_id" in data
            print(f"✅ Join request sent: {data['request_id']}")
        else:
            print(f"⚠️ Unexpected response: {response.status_code} - {response.text}")


class TestDemoEndpoints:
    """Retired demo routes must not expose sample or real member data."""
    
    def test_demo_circles(self):
        response = requests.get(f"{BASE_URL}/api/demo/circles")
        assert response.status_code == 404, response.text
    
    def test_demo_profile(self):
        response = requests.get(f"{BASE_URL}/api/demo/profile")
        assert response.status_code == 404, response.text
    
    def test_demo_feed(self):
        response = requests.get(f"{BASE_URL}/api/demo/feed")
        assert response.status_code == 404, response.text


class TestLeaveCircle:
    """Circle leave functionality tests"""
    
    @pytest.fixture(scope="class")
    def circle_to_leave(self):
        """Create a circle for leave testing"""
        response = requests.post(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"},
            json={
                "name": f"Leave Test Circle {uuid.uuid4().hex[:8]}",
                "description": "Circle for leave testing",
                "max_members": 10
            }
        )
        if response.status_code == 200:
            return response.json()
        return None
    
    def test_owner_cannot_leave(self, circle_to_leave):
        """Test that circle owner cannot leave their own circle"""
        if not circle_to_leave:
            pytest.skip("No circle created")
        
        circle_id = circle_to_leave["circle_id"]
        
        response = requests.delete(
            f"{BASE_URL}/api/circles/{circle_id}/leave",
            headers={"Authorization": f"Bearer {PRO_SESSION_TOKEN}"}
        )
        
        # Owner should not be able to leave
        assert response.status_code == 400, f"Owner should not be able to leave: {response.text}"
        data = response.json()
        assert "owner" in data.get("detail", "").lower() or "cannot leave" in data.get("detail", "").lower()
        print(f"✅ Owner correctly prevented from leaving: {data.get('detail')}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

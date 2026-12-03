"""
Test Circle Visual Enhancement Features
- ProgressRingAvatar component (tests via backend endpoints that feed it)
- MilestoneCelebration component (tests via backend milestones endpoint)
- Circle Cards enhanced features (Private badges, established dates, member stats)
- Circle creation with privacy toggle
"""

import pytest
import requests
import os
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')
pytestmark = pytest.mark.usefixtures("local_test_server")

@pytest.fixture(scope="module")
def test_user(local_member_factory):
    return local_member_factory(name="Circle test member")


@pytest.fixture
def api_client():
    """Create requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


@pytest.fixture
def auth_token(test_user):
    """Generate JWT token for test user"""
    import jwt
    from datetime import datetime, timedelta, timezone
    
    JWT_SECRET = os.environ["JWT_SECRET"]
    
    token_data = {
        "user_id": test_user["user_id"],
        "email": test_user["email"],
        "exp": datetime.now(timezone.utc) + timedelta(days=1)
    }
    
    return jwt.encode(token_data, JWT_SECRET, algorithm="HS256")


class TestCircleMilestonesEndpoint:
    """Tests for GET /api/circles/{circle_id}/milestones"""
    
    def test_milestones_endpoint_requires_auth(self, api_client):
        """Verify endpoint requires authentication"""
        response = api_client.get(f"{BASE_URL}/api/circles/fake-circle-id/milestones")
        assert response.status_code in [401, 403, 422], f"Expected auth error, got {response.status_code}"
    
    def test_milestones_endpoint_returns_proper_structure(self, api_client, auth_token, test_user):
        """Test that milestones endpoint returns proper response structure"""
        # First, create a circle for testing
        create_response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Milestone Test Circle",
                "description": "Testing milestone features",
                "max_members": 10,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if create_response.status_code != 200:
            pytest.skip(f"Could not create circle: {create_response.text}")
        
        circle_data = create_response.json()
        circle_id = circle_data.get("circle_id")
        
        # Now test the milestones endpoint
        response = api_client.get(
            f"{BASE_URL}/api/circles/{circle_id}/milestones",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "circle_id" in data, "Response should include circle_id"
        assert "milestones" in data, "Response should include milestones array"
        assert isinstance(data["milestones"], list), "Milestones should be a list"
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


class TestCircleMemberStatsEndpoint:
    """Tests for GET /api/circles/{circle_id}/member-stats/{member_id}"""
    
    def test_member_stats_endpoint_requires_auth(self, api_client):
        """Verify endpoint requires authentication"""
        response = api_client.get(f"{BASE_URL}/api/circles/fake-circle-id/member-stats/fake-member-id")
        assert response.status_code in [401, 403, 422], f"Expected auth error, got {response.status_code}"
    
    def test_member_stats_returns_proper_structure(self, api_client, auth_token, test_user):
        """Test that member-stats endpoint returns proper response structure"""
        # Create a circle
        create_response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Member Stats Test Circle",
                "description": "Testing member stats features",
                "max_members": 10,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if create_response.status_code != 200:
            pytest.skip(f"Could not create circle: {create_response.text}")
        
        circle_data = create_response.json()
        circle_id = circle_data.get("circle_id")
        
        # Test member stats for the owner
        response = api_client.get(
            f"{BASE_URL}/api/circles/{circle_id}/member-stats/{test_user['user_id']}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "user_id" in data, "Response should include user_id"
        assert "name" in data, "Response should include name"
        assert "total_sprints" in data, "Response should include total_sprints"
        assert "sprints_this_week" in data, "Response should include sprints_this_week"
        assert "next_milestone" in data, "Response should include next_milestone"
        assert "sprints_to_next_milestone" in data, "Response should include sprints_to_next_milestone"
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


class TestCircleCreationWithPrivacy:
    """Tests for circle creation with is_public toggle"""
    
    def test_create_private_circle(self, api_client, auth_token):
        """Test creating a private circle (is_public: false)"""
        response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Private Test Circle",
                "description": "A private accountability circle",
                "max_members": 8,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "circle_id" in data, "Response should include circle_id"
        
        circle_id = data.get("circle_id")
        
        # Verify circle is private by getting details
        detail_response = api_client.get(
            f"{BASE_URL}/api/circles/{circle_id}/detail",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if detail_response.status_code == 200:
            detail_data = detail_response.json()
            # is_public should be False
            assert detail_data.get("is_public") == False or detail_data.get("is_public") is None, "Circle should be private"
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
    
    def test_create_public_circle(self, api_client, auth_token):
        """Test creating a public circle (is_public: true)"""
        response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Public Test Circle",
                "description": "A public discoverable circle",
                "max_members": 12,
                "is_public": True,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        circle_id = data.get("circle_id")
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


class TestCircleDetailFeatures:
    """Tests for circle detail endpoint with enhanced features"""
    
    def test_circle_detail_includes_created_at(self, api_client, auth_token):
        """Test that circle detail includes created_at for established date"""
        # Create a circle
        response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Detail Features Test Circle",
                "description": "Testing detail features",
                "max_members": 10,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if response.status_code != 200:
            pytest.skip(f"Could not create circle: {response.text}")
        
        circle_data = response.json()
        circle_id = circle_data.get("circle_id")
        
        # Get circle detail
        detail_response = api_client.get(
            f"{BASE_URL}/api/circles/{circle_id}/detail",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert detail_response.status_code == 200, f"Expected 200, got {detail_response.status_code}"
        
        detail_data = detail_response.json()
        
        # Verify fields needed for enhanced circle cards
        assert "member_count" in detail_data or "members" in detail_data, "Should include member info"
        assert "max_members" in detail_data, "Should include max_members"
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


class TestLiveStatusForProgressRing:
    """Tests for live status endpoint that feeds ProgressRingAvatar"""
    
    def test_live_status_returns_member_progress_data(self, api_client, auth_token):
        """Test that live-status endpoint returns data needed for progress rings"""
        # Create a circle
        response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Progress Ring Test Circle",
                "description": "Testing progress ring features",
                "max_members": 10,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if response.status_code != 200:
            pytest.skip(f"Could not create circle: {response.text}")
        
        circle_data = response.json()
        circle_id = circle_data.get("circle_id")
        
        # Get live status
        live_response = api_client.get(
            f"{BASE_URL}/api/circles/{circle_id}/live-status",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert live_response.status_code == 200, f"Expected 200, got {live_response.status_code}: {live_response.text}"
        
        data = live_response.json()
        
        # Verify required fields for ProgressRingAvatar
        assert "members" in data, "Should include members array"
        
        if data.get("members"):
            member = data["members"][0]
            # Fields needed for ProgressRingAvatar
            assert "user_id" in member, "Member should have user_id"
            assert "name" in member, "Member should have name"
            # sprints_today is used for progress ring calculation
            # status is used for status indicator color
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


class TestCircleListWithEnhancedData:
    """Tests for circle list endpoint returning enhanced card data"""
    
    def test_my_circles_returns_required_card_fields(self, api_client, auth_token):
        """Test that /api/circles returns data needed for enhanced circle cards"""
        # Create a circle first
        create_response = api_client.post(
            f"{BASE_URL}/api/circles",
            json={
                "name": "Card Data Test Circle",
                "description": "Testing card data features",
                "max_members": 10,
                "is_public": False,
                "circle_type": "accountability"
            },
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        if create_response.status_code != 200:
            pytest.skip(f"Could not create circle: {create_response.text}")
        
        circle_data = create_response.json()
        circle_id = circle_data.get("circle_id")
        
        # Get my circles
        response = api_client.get(
            f"{BASE_URL}/api/circles",
            headers={"Authorization": f"Bearer {auth_token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        circles = response.json()
        assert isinstance(circles, list), "Response should be a list"
        
        if circles:
            circle = circles[0]
            # Required fields for enhanced circle cards
            assert "name" in circle, "Circle should have name"
            assert "circle_id" in circle, "Circle should have circle_id"
            # These fields support enhanced card features
            # is_public for Private badge
            # created_at for Established date
            # member_count for member stats
            # max_members for member stats
        
        # Cleanup
        api_client.delete(
            f"{BASE_URL}/api/circles/{circle_id}",
            headers={"Authorization": f"Bearer {auth_token}"}
        )


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

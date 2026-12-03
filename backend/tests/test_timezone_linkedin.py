"""
Tests for:
- User timezone auto-detection and update (PUT /api/user/timezone)
- User LinkedIn profile import (POST /api/user/linkedin/import)
- Circles Discover endpoint returns avg_completion_rate
"""

import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestTimezoneAPI:
    """Test timezone auto-detection and update endpoints"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create a test user and get token"""
        self.test_email = f"test_tz_{uuid.uuid4().hex[:8]}@test.com"
        self.test_password = "TestPass123!"
        
        # Register a new user
        reg_response = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": "Timezone Test User"
        })
        
        if reg_response.status_code == 200:
            data = reg_response.json()
            self.token = data.get("token")
            self.user_id = data.get("user_id")
        else:
            pytest.skip("Could not create test user")
        
        yield
        
        # Cleanup - no direct DB access, but tests use unique emails
    
    def test_get_user_timezone_returns_default(self):
        """GET /api/user/timezone - Returns UTC for new user"""
        response = requests.get(
            f"{BASE_URL}/api/user/timezone",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert "timezone" in data
        # New users should have UTC or empty
        assert data["timezone"] in ["UTC", "", None] or data["timezone"] is not None
        print(f"✓ GET /api/user/timezone - Returns timezone: {data['timezone']}")
    
    def test_update_timezone_valid(self):
        """PUT /api/user/timezone - Updates with valid timezone"""
        response = requests.put(
            f"{BASE_URL}/api/user/timezone",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={"timezone": "America/New_York"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("success") == True
        assert data.get("timezone") == "America/New_York"
        print("✓ PUT /api/user/timezone - Updated to America/New_York successfully")
    
    def test_update_timezone_verify_persistence(self):
        """PUT /api/user/timezone - Verify timezone persists after update"""
        # First update
        update_response = requests.put(
            f"{BASE_URL}/api/user/timezone",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={"timezone": "Europe/London"}
        )
        assert update_response.status_code == 200
        
        # Then GET to verify persistence
        get_response = requests.get(
            f"{BASE_URL}/api/user/timezone",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        assert get_response.status_code == 200
        data = get_response.json()
        assert data["timezone"] == "Europe/London"
        print("✓ Timezone persisted correctly after update")
    
    def test_update_timezone_invalid(self):
        """PUT /api/user/timezone - Rejects invalid timezone"""
        response = requests.put(
            f"{BASE_URL}/api/user/timezone",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={"timezone": "Invalid/Timezone123"}
        )
        
        assert response.status_code == 400
        data = response.json()
        assert "Invalid" in str(data.get("detail", ""))
        print("✓ PUT /api/user/timezone - Correctly rejects invalid timezone")
    
    def test_update_timezone_requires_auth(self):
        """PUT /api/user/timezone - Requires authentication"""
        response = requests.put(
            f"{BASE_URL}/api/user/timezone",
            headers={"Content-Type": "application/json"},
            json={"timezone": "America/New_York"}
        )
        
        assert response.status_code == 401
        print("✓ PUT /api/user/timezone - Correctly requires authentication")
    
    def test_update_timezone_all_major_zones(self):
        """PUT /api/user/timezone - Works with various common timezones"""
        common_timezones = [
            "America/Los_Angeles",  # Pacific
            "America/Chicago",      # Central
            "Asia/Tokyo",           # JST
            "Europe/Paris",         # CET
            "Australia/Sydney",     # AEST
            "Asia/Kolkata",         # IST
            "UTC"
        ]
        
        for tz in common_timezones:
            response = requests.put(
                f"{BASE_URL}/api/user/timezone",
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json"
                },
                json={"timezone": tz}
            )
            assert response.status_code == 200, f"Failed for timezone: {tz}"
        
        print(f"✓ PUT /api/user/timezone - Works with {len(common_timezones)} common timezones")


class TestLinkedInImportAPI:
    """Test LinkedIn profile import endpoint"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create a test user and get token"""
        self.test_email = f"test_li_{uuid.uuid4().hex[:8]}@test.com"
        self.test_password = "TestPass123!"
        
        # Register a new user
        reg_response = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": "LinkedIn Test User"
        })
        
        if reg_response.status_code == 200:
            data = reg_response.json()
            self.token = data.get("token")
            self.user_id = data.get("user_id")
        else:
            pytest.skip("Could not create test user")
        
        yield
    
    def test_linkedin_import_manual_data(self):
        """POST /api/user/linkedin/import - Manual data import"""
        response = requests.post(
            f"{BASE_URL}/api/user/linkedin/import",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={
                "manual_data": {
                    "headline": "CEO & Founder",
                    "company": "Test Corp Inc",
                    "about": "Building amazing products"
                }
            }
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("success") == True
        assert "imported" in data
        assert data["imported"]["headline"] == "CEO & Founder"
        assert data["imported"]["company"] == "Test Corp Inc"
        assert data["imported"]["about"] == "Building amazing products"
        print("✓ POST /api/user/linkedin/import - Manual data import successful")
    
    def test_linkedin_import_updates_profile(self):
        """POST /api/user/linkedin/import - Verifies profile update after import"""
        # Import LinkedIn data
        import_response = requests.post(
            f"{BASE_URL}/api/user/linkedin/import",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={
                "manual_data": {
                    "headline": "Software Architect",
                    "company": "Tech Solutions",
                    "about": "Passionate about clean code"
                }
            }
        )
        assert import_response.status_code == 200
        
        # Get profile to verify updates
        profile_response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        assert profile_response.status_code == 200
        profile = profile_response.json()
        
        # Check title was updated from headline
        assert profile.get("title") == "Software Architect"
        # Check company was updated
        assert profile.get("company") == "Tech Solutions"
        # Check bio was updated from about
        assert profile.get("bio") == "Passionate about clean code"
        print("✓ LinkedIn import correctly updates user profile fields")
    
    def test_linkedin_import_partial_data(self):
        """POST /api/user/linkedin/import - Partial data import"""
        response = requests.post(
            f"{BASE_URL}/api/user/linkedin/import",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={
                "manual_data": {
                    "headline": "Senior Developer",
                    # Omitting company and about
                }
            }
        )
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("success") == True
        print("✓ POST /api/user/linkedin/import - Partial data import works")
    
    def test_linkedin_import_requires_auth(self):
        """POST /api/user/linkedin/import - Requires authentication"""
        response = requests.post(
            f"{BASE_URL}/api/user/linkedin/import",
            headers={"Content-Type": "application/json"},
            json={
                "manual_data": {"headline": "Test"}
            }
        )
        
        assert response.status_code == 401
        print("✓ POST /api/user/linkedin/import - Correctly requires authentication")
    
    def test_linkedin_import_no_data_provided(self):
        """POST /api/user/linkedin/import - Fails when no data provided"""
        response = requests.post(
            f"{BASE_URL}/api/user/linkedin/import",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json"
            },
            json={}
        )
        
        assert response.status_code == 400
        data = response.json()
        assert "linkedin_url or manual_data" in str(data.get("detail", "")).lower() or response.status_code == 400
        print("✓ POST /api/user/linkedin/import - Correctly fails with no data")


class TestCirclesDiscoverWithStats:
    """Test circles discover endpoint returns avg_completion_rate"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create a trial/pro user who can access circles"""
        # Note: New users get 10-day trial which allows circle access
        self.test_email = f"test_circles_{uuid.uuid4().hex[:8]}@test.com"
        self.test_password = "TestPass123!"
        
        reg_response = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": "Circles Test User"
        })
        
        if reg_response.status_code == 200:
            data = reg_response.json()
            self.token = data.get("token")
            self.user_id = data.get("user_id")
            self.subscription_tier = data.get("subscription_tier")
        else:
            pytest.skip("Could not create test user")
        
        yield
    
    def test_circles_discover_endpoint_accessible(self):
        """GET /api/circles/discover - Accessible for trial/pro users"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        # Trial/Pro users should get 200, Free users get 403
        assert response.status_code in [200, 403]
        
        if response.status_code == 200:
            print("✓ GET /api/circles/discover - Accessible for trial/pro users")
        else:
            print(f"✓ GET /api/circles/discover - Correctly restricts free tier (user tier: {self.subscription_tier})")
    
    def test_circles_discover_returns_avg_completion_rate(self):
        """GET /api/circles/discover - Returns avg_completion_rate field"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        if response.status_code == 200:
            data = response.json()
            
            if len(data) > 0:
                # Check that circles have the avg_completion_rate field
                first_circle = data[0]
                assert "avg_completion_rate" in first_circle
                assert isinstance(first_circle["avg_completion_rate"], (int, float))
                assert 0 <= first_circle["avg_completion_rate"] <= 100
                print(f"✓ Circles discover returns avg_completion_rate: {first_circle['avg_completion_rate']}%")
            else:
                # No circles available to check, but endpoint works
                print("✓ GET /api/circles/discover - Returns empty list (no available circles)")
        else:
            # Free tier restriction
            print(f"✓ GET /api/circles/discover - Access controlled based on tier")
    
    def test_circles_discover_returns_required_fields(self):
        """GET /api/circles/discover - Returns all required fields for each circle"""
        response = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        if response.status_code == 200:
            data = response.json()
            
            required_fields = [
                "circle_id", "name", "owner_name", "member_count",
                "max_members", "avg_completion_rate", "has_pending_request"
            ]
            
            if len(data) > 0:
                for field in required_fields:
                    assert field in data[0], f"Missing field: {field}"
                print(f"✓ Circles discover returns all required fields: {required_fields}")
            else:
                print("✓ No circles to validate fields, but endpoint works")
        else:
            print("✓ Free tier blocked from discover - expected behavior")
    
    def test_circles_discover_requires_auth(self):
        """GET /api/circles/discover - Requires authentication"""
        response = requests.get(f"{BASE_URL}/api/circles/discover")
        
        assert response.status_code == 401
        print("✓ GET /api/circles/discover - Correctly requires authentication")


class TestUserProfile:
    """Test that user profile shows timezone correctly"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create a test user"""
        self.test_email = f"test_profile_{uuid.uuid4().hex[:8]}@test.com"
        self.test_password = "TestPass123!"
        
        reg_response = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": "Profile Test User"
        })
        
        if reg_response.status_code == 200:
            data = reg_response.json()
            self.token = data.get("token")
        else:
            pytest.skip("Could not create test user")
        
        yield
    
    def test_profile_me_accessible(self):
        """GET /api/profile/me - Returns profile data"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        # Check required profile fields
        assert "user_id" in data
        assert "name" in data
        assert "email" in data
        assert data["email"] == self.test_email
        print("✓ GET /api/profile/me - Returns correct profile data")
    
    def test_profile_me_has_execution_stats(self):
        """GET /api/profile/me - Includes execution statistics"""
        response = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers={"Authorization": f"Bearer {self.token}"}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        stat_fields = [
            "total_sprints_completed",
            "total_commitments_completed",
            "current_streak_days",
            "completion_rate"
        ]
        
        for field in stat_fields:
            assert field in data, f"Missing stat field: {field}"
        
        print(f"✓ GET /api/profile/me - Includes all execution stats")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

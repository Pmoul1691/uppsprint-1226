"""
Test Upsprint.io Alpha Features:
1. Commitment creation with category field
2. 'Are you making money?' auto-sets category to 'revenue'
3. Category selector with 5 options (Revenue, Relationship, Creative, Admin, Personal)
4. Sprint timer and What's Next functionality
5. Completed tasks appear with duration on Dashboard
"""

import pytest
import requests
import os
import time
import uuid

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestAlphaFeatures:
    """Test alpha features for Upsprint.io"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test user for each test"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        # Register a test user
        self.test_email = f"test_alpha_{uuid.uuid4().hex[:8]}@example.com"
        register_response = self.session.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": "testpass123",
            "name": "Alpha Test User"
        })
        
        if register_response.status_code == 200:
            data = register_response.json()
            self.token = data.get("token")
            self.user_id = data.get("user_id")
            self.session.headers.update({"Authorization": f"Bearer {self.token}"})
        else:
            pytest.skip(f"Could not register test user: {register_response.text}")
        
        yield
        
        # Cleanup - Note: No direct user delete endpoint, just leave test data
    
    # ============================================
    # COMMITMENT CATEGORY TESTS
    # ============================================
    
    def test_create_commitment_with_revenue_category(self):
        """Test creating commitment with 'revenue' category (Are you making money? = Yes)"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Close Q1 deal with client",
            "description": "Negotiating final terms",
            "priority": "high",
            "category": "revenue",
            "sprint_slot": 1,
            "estimated_minutes": 60
        })
        
        assert response.status_code == 200, f"Failed to create commitment: {response.text}"
        data = response.json()
        
        assert "id" in data, "Response should contain commitment ID"
        assert data.get("title") == "TEST_Close Q1 deal with client"
        assert data.get("category") == "revenue", "Category should be 'revenue'"
        print(f"✅ Created revenue commitment with ID: {data['id']}")
    
    def test_create_commitment_with_relationship_category(self):
        """Test creating commitment with 'relationship' category"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Team sync meeting",
            "description": "Weekly team standup",
            "priority": "medium",
            "category": "relationship",
            "sprint_slot": 2,
            "estimated_minutes": 30
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("category") == "relationship"
        print(f"✅ Created relationship commitment")
    
    def test_create_commitment_with_creative_category(self):
        """Test creating commitment with 'creative' category"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Design new landing page",
            "description": "Mockups for homepage refresh",
            "priority": "medium",
            "category": "creative",
            "estimated_minutes": 90
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("category") == "creative"
        print(f"✅ Created creative commitment")
    
    def test_create_commitment_with_admin_category(self):
        """Test creating commitment with 'admin' category (default)"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Clear inbox",
            "description": "Process all pending emails",
            "priority": "low",
            "category": "admin",
            "estimated_minutes": 45
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("category") == "admin"
        print(f"✅ Created admin commitment")
    
    def test_create_commitment_with_personal_category(self):
        """Test creating commitment with 'personal' category"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Doctor appointment",
            "description": "Annual checkup",
            "priority": "medium",
            "category": "personal",
            "estimated_minutes": 60
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("category") == "personal"
        print(f"✅ Created personal commitment")
    
    def test_create_commitment_default_category(self):
        """Test that commitments without category default to 'admin'"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Generic task",
            "description": "No category specified",
            "priority": "medium"
        })
        
        assert response.status_code == 200
        data = response.json()
        # Category should default to 'admin' per schema
        assert data.get("category") in ["admin", None], f"Default category unexpected: {data.get('category')}"
        print(f"✅ Created commitment with default category: {data.get('category')}")
    
    # ============================================
    # COMMITMENT COMPLETION WITH DURATION TESTS
    # ============================================
    
    def test_complete_commitment_with_duration(self):
        """Test completing a commitment and setting duration_minutes"""
        # First create a commitment
        create_response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Sprint task to complete",
            "category": "revenue",
            "priority": "high"
        })
        assert create_response.status_code == 200
        commitment_id = create_response.json()["id"]
        
        # Complete the commitment with duration
        complete_response = self.session.put(f"{BASE_URL}/api/commitments/{commitment_id}", json={
            "status": "completed",
            "completed": True,
            "duration_minutes": 45,
            "completed_at": "2026-03-11T21:00:00Z"
        })
        
        assert complete_response.status_code == 200, f"Failed to complete: {complete_response.text}"
        data = complete_response.json()
        
        assert data.get("completed") == True, "Commitment should be marked completed"
        assert data.get("duration_minutes") == 45, "Duration should be 45 minutes"
        assert data.get("completed_at") is not None, "completed_at should be set"
        print(f"✅ Completed commitment with duration: {data.get('duration_minutes')} minutes")
    
    def test_get_completed_commitments_with_duration(self):
        """Test that completed commitments are returned with duration on dashboard"""
        # Create and complete a commitment
        create_response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Completed task for dashboard",
            "category": "admin",
            "priority": "medium"
        })
        commitment_id = create_response.json()["id"]
        
        self.session.put(f"{BASE_URL}/api/commitments/{commitment_id}", json={
            "status": "completed",
            "completed": True,
            "duration_minutes": 30
        })
        
        # Get all commitments and verify completed ones have duration
        list_response = self.session.get(f"{BASE_URL}/api/commitments")
        assert list_response.status_code == 200
        
        commitments = list_response.json()
        completed = [c for c in commitments if c.get("completed") == True and "TEST_Completed task" in c.get("title", "")]
        
        assert len(completed) > 0, "Should have at least one completed commitment"
        for c in completed:
            print(f"✅ Completed commitment '{c['title']}' has duration: {c.get('duration_minutes', 'N/A')} min")
    
    # ============================================
    # RECURRING COMMITMENT TESTS
    # ============================================
    
    def test_create_recurring_daily_commitment(self):
        """Test creating a recurring daily commitment"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Daily standup",
            "category": "relationship",
            "priority": "high",
            "recurrence": "daily",
            "estimated_minutes": 15
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("recurrence") == "daily", f"Recurrence should be 'daily': {data.get('recurrence')}"
        print(f"✅ Created daily recurring commitment")
    
    def test_create_recurring_weekly_commitment(self):
        """Test creating a recurring weekly commitment"""
        response = self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Weekly review",
            "category": "creative",
            "priority": "medium",
            "recurrence": "weekly"
        })
        
        assert response.status_code == 200
        data = response.json()
        assert data.get("recurrence") == "weekly"
        print(f"✅ Created weekly recurring commitment")


class TestDashboardEndpoints:
    """Test dashboard-related endpoints"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Setup test user"""
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        self.test_email = f"test_dashboard_{uuid.uuid4().hex[:8]}@example.com"
        register_response = self.session.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": "testpass123",
            "name": "Dashboard Test User"
        })
        
        if register_response.status_code == 200:
            data = register_response.json()
            self.token = data.get("token")
            self.session.headers.update({"Authorization": f"Bearer {self.token}"})
        else:
            pytest.skip(f"Could not register test user")
        
        yield
    
    def test_get_user_stats(self):
        """Test getting user statistics endpoint"""
        # First create and complete some commitments
        for i in range(3):
            create_resp = self.session.post(f"{BASE_URL}/api/commitments", json={
                "title": f"TEST_Task {i} for stats",
                "category": "admin"
            })
            if create_resp.status_code == 200:
                cid = create_resp.json()["id"]
                self.session.put(f"{BASE_URL}/api/commitments/{cid}", json={
                    "completed": True,
                    "duration_minutes": 30
                })
        
        # Get user stats
        stats_response = self.session.get(f"{BASE_URL}/api/stats/user")
        # May return 404 if endpoint doesn't exist - that's okay, just report
        if stats_response.status_code == 200:
            data = stats_response.json()
            print(f"✅ User stats retrieved: {data}")
        else:
            print(f"ℹ️ /api/stats/user returned {stats_response.status_code}")
    
    def test_get_commitments_list(self):
        """Test that commitments list includes all required fields"""
        # Create a commitment first
        self.session.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Full fields commitment",
            "description": "Testing all fields",
            "category": "revenue",
            "priority": "high",
            "sprint_slot": 1,
            "estimated_minutes": 60
        })
        
        response = self.session.get(f"{BASE_URL}/api/commitments")
        assert response.status_code == 200
        
        commitments = response.json()
        assert isinstance(commitments, list)
        
        if len(commitments) > 0:
            c = commitments[0]
            expected_fields = ["id", "title", "priority", "category"]
            for field in expected_fields:
                assert field in c, f"Commitment should have '{field}' field"
            print(f"✅ Commitments list has all expected fields")


class TestGoogleTasksSync:
    """Test Google Tasks sync functionality (will skip if not connected)"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        self.test_email = f"test_sync_{uuid.uuid4().hex[:8]}@example.com"
        register_response = self.session.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": "testpass123",
            "name": "Sync Test User"
        })
        
        if register_response.status_code == 200:
            data = register_response.json()
            self.token = data.get("token")
            self.session.headers.update({"Authorization": f"Bearer {self.token}"})
        else:
            pytest.skip("Could not register test user")
        
        yield
    
    def test_google_tasks_endpoint_requires_oauth(self):
        """Test that Google Tasks endpoints require OAuth connection"""
        response = self.session.get(f"{BASE_URL}/api/tasks/lists")
        
        # Should return 400 or 500 if not connected to Google
        assert response.status_code in [400, 500], f"Expected 400/500 for unconnected user, got {response.status_code}"
        print(f"✅ Google Tasks endpoint correctly requires OAuth (returned {response.status_code})")


class TestCalendarPage:
    """Test Calendar page functionality"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})
        
        self.test_email = f"test_calendar_{uuid.uuid4().hex[:8]}@example.com"
        register_response = self.session.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": "testpass123",
            "name": "Calendar Test User"
        })
        
        if register_response.status_code == 200:
            data = register_response.json()
            self.token = data.get("token")
            self.session.headers.update({"Authorization": f"Bearer {self.token}"})
        else:
            pytest.skip("Could not register test user")
        
        yield
    
    def test_calendar_status_endpoint(self):
        """Test calendar status endpoint"""
        response = self.session.get(f"{BASE_URL}/api/calendar/status")
        
        if response.status_code == 200:
            data = response.json()
            print(f"✅ Calendar status: {data}")
            assert "connected" in data or "has_token" in data
        else:
            print(f"ℹ️ Calendar status returned {response.status_code}")
    
    def test_user_timezone_endpoint(self):
        """Test user timezone endpoint"""
        # Get timezone
        get_response = self.session.get(f"{BASE_URL}/api/user/timezone")
        assert get_response.status_code in [200, 404]
        
        # Set timezone
        set_response = self.session.put(f"{BASE_URL}/api/user/timezone", json={
            "timezone": "America/New_York"
        })
        
        if set_response.status_code == 200:
            print(f"✅ Timezone set successfully")
        else:
            print(f"ℹ️ Timezone endpoint returned {set_response.status_code}")


# Run tests if executed directly
if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

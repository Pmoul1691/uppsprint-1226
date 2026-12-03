"""
Test P0 Bug Fix: What's Next button completing commitments
Test P1 Feature: Recurring commitments

Tests verify:
1. PUT /api/commitments/{id} correctly updates completed status, duration_minutes, completed_at
2. Completed commitments should have the correct fields persisted in DB
3. POST /api/commitments should accept recurrence field
4. When recurring commitment is completed, a new instance should be created
"""

import pytest
import requests
import os
import uuid
from datetime import datetime

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

class TestCommitmentPersistence:
    """Test P0 fix: Commitments are correctly saved and updated"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create test user and get token"""
        self.test_email = f"test_{uuid.uuid4().hex[:8]}@example.com"
        self.test_password = "TestPassword123!"
        self.test_name = "Test User P0P1"
        
        # Register test user
        register_res = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": self.test_name
        })
        
        if register_res.status_code == 200:
            self.token = register_res.json().get("token")
        elif register_res.status_code == 400:
            # User might already exist, try login
            login_res = requests.post(f"{BASE_URL}/api/auth/login", json={
                "email": self.test_email,
                "password": self.test_password
            })
            if login_res.status_code == 200:
                self.token = login_res.json().get("token")
            else:
                pytest.skip(f"Could not create or login test user: {login_res.text}")
        else:
            pytest.skip(f"Could not create test user: {register_res.text}")
        
        self.headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json"
        }
        
        # Clean up test data
        yield
        
        # Cleanup: delete all test commitments
        try:
            commitments = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers).json()
            if isinstance(commitments, list):
                for c in commitments:
                    if c.get("title", "").startswith("TEST_"):
                        requests.delete(f"{BASE_URL}/api/commitments/{c.get('id')}", headers=self.headers)
        except:
            pass

    def test_create_commitment_returns_uuid_id(self):
        """Test that creating a commitment returns a proper UUID id (not commitment_id)"""
        payload = {
            "title": "TEST_Commitment_UUID_Check",
            "description": "Testing UUID generation",
            "priority": "High",
            "cognitive_load": "peak",
            "sprint_slot": 1,
            "estimated_minutes": 45
        }
        
        response = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=self.headers)
        assert response.status_code == 200, f"Failed to create commitment: {response.text}"
        
        data = response.json()
        # Verify 'id' field exists and is a UUID format
        assert "id" in data, "Response should contain 'id' field"
        assert len(data["id"]) == 36, f"ID should be a UUID (36 chars), got: {data['id']}"
        assert "-" in data["id"], f"ID should be UUID format with dashes: {data['id']}"
        
        print(f"Created commitment with UUID id: {data['id']}")
        
        # Store for cleanup
        self.commitment_id = data["id"]
        
    def test_update_commitment_sets_completed_fields(self):
        """P0 Test: PUT /api/commitments/{id} correctly sets completed, duration_minutes, completed_at"""
        # Create a commitment first
        create_payload = {
            "title": "TEST_Complete_Me",
            "description": "Test completion fields",
            "priority": "Med",
            "sprint_slot": 2
        }
        
        create_res = requests.post(f"{BASE_URL}/api/commitments", json=create_payload, headers=self.headers)
        assert create_res.status_code == 200, f"Failed to create: {create_res.text}"
        commitment_id = create_res.json()["id"]
        
        # Now mark it as completed with duration
        update_payload = {
            "status": "completed",
            "completed": True,
            "duration_minutes": 55,
            "completed_at": datetime.utcnow().isoformat() + "Z"
        }
        
        update_res = requests.put(f"{BASE_URL}/api/commitments/{commitment_id}", 
                                   json=update_payload, headers=self.headers)
        assert update_res.status_code == 200, f"Failed to update commitment: {update_res.text}"
        
        # Verify the response contains the updated fields
        updated = update_res.json()
        assert updated.get("completed") == True, f"completed should be True, got: {updated.get('completed')}"
        assert updated.get("duration_minutes") == 55, f"duration_minutes should be 55, got: {updated.get('duration_minutes')}"
        assert updated.get("completed_at") is not None, "completed_at should be set"
        
        print(f"Commitment updated successfully: completed={updated.get('completed')}, duration={updated.get('duration_minutes')}min")
        
    def test_get_commitment_after_completion(self):
        """P0 Test: Verify completed commitment is returned with correct fields when fetched"""
        # Create and complete a commitment
        create_res = requests.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_Verify_Persistence",
            "priority": "High",
            "sprint_slot": 1
        }, headers=self.headers)
        assert create_res.status_code == 200
        commitment_id = create_res.json()["id"]
        
        # Complete it
        update_res = requests.put(f"{BASE_URL}/api/commitments/{commitment_id}", json={
            "completed": True,
            "duration_minutes": 45,
            "completed_at": datetime.utcnow().isoformat() + "Z"
        }, headers=self.headers)
        assert update_res.status_code == 200
        
        # Fetch all commitments and verify the completed one is there
        get_res = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers)
        assert get_res.status_code == 200
        
        commitments = get_res.json()
        assert isinstance(commitments, list), "Should return a list of commitments"
        
        # Find our completed commitment
        found = None
        for c in commitments:
            if c.get("id") == commitment_id:
                found = c
                break
        
        assert found is not None, f"Commitment {commitment_id} should be in the list"
        assert found.get("completed") == True, "Commitment should be marked as completed"
        assert found.get("duration_minutes") == 45, f"duration_minutes should be 45, got {found.get('duration_minutes')}"
        
        print(f"Verified completed commitment persisted: id={commitment_id}, completed={found.get('completed')}, duration={found.get('duration_minutes')}")


class TestRecurringCommitments:
    """Test P1 feature: Recurring commitments"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create test user and get token"""
        self.test_email = f"test_recurring_{uuid.uuid4().hex[:8]}@example.com"
        self.test_password = "TestPassword123!"
        self.test_name = "Test User Recurring"
        
        # Register test user
        register_res = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": self.test_name
        })
        
        if register_res.status_code == 200:
            self.token = register_res.json().get("token")
        elif register_res.status_code == 400:
            login_res = requests.post(f"{BASE_URL}/api/auth/login", json={
                "email": self.test_email,
                "password": self.test_password
            })
            if login_res.status_code == 200:
                self.token = login_res.json().get("token")
            else:
                pytest.skip(f"Could not login: {login_res.text}")
        else:
            pytest.skip(f"Could not create test user: {register_res.text}")
        
        self.headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json"
        }
        
        yield
        
        # Cleanup
        try:
            commitments = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers).json()
            if isinstance(commitments, list):
                for c in commitments:
                    if c.get("title", "").startswith("TEST_"):
                        requests.delete(f"{BASE_URL}/api/commitments/{c.get('id')}", headers=self.headers)
        except:
            pass

    def test_create_commitment_with_recurrence(self):
        """P1 Test: POST /api/commitments should accept recurrence field"""
        payload = {
            "title": "TEST_Daily_Standup",
            "description": "Daily standup meeting",
            "priority": "High",
            "sprint_slot": 1,
            "recurrence": "daily"
        }
        
        response = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=self.headers)
        assert response.status_code == 200, f"Failed to create recurring commitment: {response.text}"
        
        data = response.json()
        assert data.get("recurrence") == "daily", f"recurrence should be 'daily', got: {data.get('recurrence')}"
        assert "id" in data, "Response should contain id"
        
        self.recurring_commitment_id = data["id"]
        print(f"Created recurring commitment: id={data['id']}, recurrence={data.get('recurrence')}")

    def test_create_weekly_recurring_commitment(self):
        """P1 Test: Can create weekly recurring commitment"""
        payload = {
            "title": "TEST_Weekly_Review",
            "description": "Weekly progress review",
            "priority": "Med",
            "sprint_slot": 3,
            "recurrence": "weekly"
        }
        
        response = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=self.headers)
        assert response.status_code == 200, f"Failed: {response.text}"
        
        data = response.json()
        assert data.get("recurrence") == "weekly", f"Expected 'weekly', got: {data.get('recurrence')}"
        print(f"Created weekly recurring commitment: id={data['id']}")

    def test_create_monthly_recurring_commitment(self):
        """P1 Test: Can create monthly recurring commitment"""
        payload = {
            "title": "TEST_Monthly_Goals",
            "description": "Monthly goal review",
            "priority": "High",
            "sprint_slot": 2,
            "recurrence": "monthly"
        }
        
        response = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=self.headers)
        assert response.status_code == 200, f"Failed: {response.text}"
        
        data = response.json()
        assert data.get("recurrence") == "monthly", f"Expected 'monthly', got: {data.get('recurrence')}"
        print(f"Created monthly recurring commitment: id={data['id']}")

    def test_completing_recurring_creates_next_instance(self):
        """P1 Test: When recurring commitment is completed, a new instance should be created"""
        # Create a daily recurring commitment
        create_payload = {
            "title": "TEST_RecurringComplete",
            "description": "Testing next instance creation",
            "priority": "Med",
            "sprint_slot": 1,
            "recurrence": "daily"
        }
        
        create_res = requests.post(f"{BASE_URL}/api/commitments", json=create_payload, headers=self.headers)
        assert create_res.status_code == 200, f"Failed to create: {create_res.text}"
        
        original_id = create_res.json()["id"]
        print(f"Created recurring commitment: {original_id}")
        
        # Get current count of commitments
        before_res = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers)
        assert before_res.status_code == 200
        before_count = len([c for c in before_res.json() if c.get("title", "").startswith("TEST_RecurringComplete")])
        print(f"Commitments with this title before completion: {before_count}")
        
        # Complete the commitment
        update_res = requests.put(f"{BASE_URL}/api/commitments/{original_id}", json={
            "completed": True,
            "duration_minutes": 30,
            "completed_at": datetime.utcnow().isoformat() + "Z"
        }, headers=self.headers)
        
        assert update_res.status_code == 200, f"Failed to complete: {update_res.text}"
        print(f"Completed recurring commitment: {original_id}")
        
        # Verify a new instance was created
        after_res = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers)
        assert after_res.status_code == 200
        
        all_commitments = after_res.json()
        matching_commitments = [c for c in all_commitments if c.get("title") == "TEST_RecurringComplete"]
        
        after_count = len(matching_commitments)
        print(f"Commitments with this title after completion: {after_count}")
        
        # Should have one more commitment (the new recurring instance)
        assert after_count == before_count + 1, f"Expected {before_count + 1} matching commitments, got {after_count}"
        
        # Verify the new instance has correct properties
        new_instances = [c for c in matching_commitments if c.get("id") != original_id and c.get("completed") == False]
        assert len(new_instances) >= 1, "Should have at least one new uncompleted instance"
        
        new_instance = new_instances[0]
        assert new_instance.get("recurrence") == "daily", f"New instance should have recurrence='daily', got: {new_instance.get('recurrence')}"
        assert new_instance.get("parent_commitment_id") == original_id or new_instance.get("parent_commitment_id") is not None, \
            "New instance should reference the parent commitment"
        
        print(f"New recurring instance created: id={new_instance['id']}, parent={new_instance.get('parent_commitment_id')}")


class TestCommitmentIDField:
    """Test that commitment IDs are correctly handled"""
    
    @pytest.fixture(autouse=True)
    def setup(self):
        """Create test user"""
        self.test_email = f"test_id_{uuid.uuid4().hex[:8]}@example.com"
        self.test_password = "TestPassword123!"
        
        register_res = requests.post(f"{BASE_URL}/api/auth/register", json={
            "email": self.test_email,
            "password": self.test_password,
            "name": "Test User ID"
        })
        
        if register_res.status_code == 200:
            self.token = register_res.json().get("token")
        else:
            pytest.skip(f"Could not create test user: {register_res.text}")
        
        self.headers = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json"
        }
        
        yield
        
        try:
            commitments = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers).json()
            if isinstance(commitments, list):
                for c in commitments:
                    requests.delete(f"{BASE_URL}/api/commitments/{c.get('id')}", headers=self.headers)
        except:
            pass

    def test_commitment_uses_id_not_commitment_id(self):
        """Verify API returns 'id' field not 'commitment_id'"""
        # Create a commitment
        res = requests.post(f"{BASE_URL}/api/commitments", json={
            "title": "TEST_ID_Field_Check",
            "priority": "Low"
        }, headers=self.headers)
        
        assert res.status_code == 200
        data = res.json()
        
        # Should have 'id' field
        assert "id" in data, f"Response should have 'id' field, got keys: {list(data.keys())}"
        
        # 'commitment_id' should NOT be the primary identifier
        # (it's fine if it exists as alias, but 'id' should be primary)
        commitment_id = data["id"]
        
        # Verify we can use this ID to fetch/update the commitment
        get_res = requests.get(f"{BASE_URL}/api/commitments", headers=self.headers)
        assert get_res.status_code == 200
        
        found = False
        for c in get_res.json():
            if c.get("id") == commitment_id:
                found = True
                break
        
        assert found, f"Created commitment {commitment_id} should be in list"
        print(f"Verified commitment ID field: {commitment_id}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

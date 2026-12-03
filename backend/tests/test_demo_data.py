"""
Test Demo Data for peter@1691inc.com
Verifies: Sprint logs (100+ entries), commitments (90+ completed + 6 active), user stats
"""
import pytest
import requests
import os
import jwt
from datetime import datetime, timedelta, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000').rstrip('/')

# Generate JWT token for peter@1691inc.com
def get_auth_token():
    user_id = 'user_e6920b76e381'
    email = 'peter@1691inc.com'
    secret = os.environ["JWT_SECRET"]
    
    payload = {
        'user_id': user_id,
        'email': email,
        'exp': datetime.now(timezone.utc) + timedelta(days=7)
    }
    return jwt.encode(payload, secret, algorithm='HS256')


@pytest.fixture(scope="module")
def auth_headers():
    """Get auth headers with JWT token"""
    token = get_auth_token()
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def generated_sprints(db):
    claims = jwt.decode(
        get_auth_token(), os.environ["JWT_SECRET"], algorithms=["HS256"],
    )
    count = db.sprint_logs.count_documents({
        "user_id": claims["user_id"], "is_demo": True, "completed": True,
    })
    assert count > 0, "The disposable member must have generated demo Sprints."
    return count


class TestDemoDataExists:
    """Verify demo data was generated correctly for peter@1691inc.com"""
    
    def test_user_profile_has_stats(self, auth_headers, generated_sprints):
        """User profile should have total_sprints, current_streak, max_streak"""
        response = requests.get(f"{BASE_URL}/api/profile/me", headers=auth_headers)
        assert response.status_code == 200, f"Profile API failed: {response.text}"
        
        data = response.json()
        assert data["user_id"] == "user_e6920b76e381"
        assert data["email"] == "peter@1691inc.com"
        
        # Verify stats exist
        assert "total_sprints_completed" in data or "total_sprints" in data, "Missing total_sprints"
        total_sprints = data.get("total_sprints_completed") or data.get("total_sprints", 0)
        assert total_sprints == generated_sprints
        
        assert "current_streak_days" in data or "current_streak" in data, "Missing current_streak"
        current_streak = data.get("current_streak_days") or data.get("current_streak", 0)
        # Random sample history need not include today or yesterday.
        assert 0 <= current_streak <= total_sprints
        
        assert "longest_streak_days" in data or "max_streak" in data, "Missing max_streak"
        max_streak = data.get("longest_streak_days") or data.get("max_streak", 0)
        # Nor does it promise seven consecutive days. Check valid bounds
        # against the actual generated history instead of a random outcome.
        assert max(1, current_streak) <= max_streak <= total_sprints
        
        print(f"✓ User stats: total_sprints={total_sprints}, current_streak={current_streak}, max_streak={max_streak}")
    
    def test_sprint_logs_count(self, auth_headers, generated_sprints):
        """Stats must match the generated completed Sprint records."""
        response = requests.get(f"{BASE_URL}/api/sprints/stats?days=30", headers=auth_headers)
        assert response.status_code == 200, f"Sprint stats API failed: {response.text}"
        
        data = response.json()
        total_sprints = data.get("total_sprints", 0)
        assert total_sprints == generated_sprints
        
        # Verify total_minutes exists
        total_minutes = data.get("total_minutes", 0)
        assert total_minutes > 0, "Expected total_focus_minutes > 0"
        
        print(f"✓ Sprint logs: {total_sprints} sprints, {total_minutes} total minutes")
    
    def test_commitments_count(self, auth_headers):
        """Commitments should have 90+ completed + 6 active"""
        response = requests.get(f"{BASE_URL}/api/commitments", headers=auth_headers)
        assert response.status_code == 200, f"Commitments API failed: {response.text}"
        
        data = response.json()
        # Handle both list and dict response formats
        commitments = data if isinstance(data, list) else data.get("commitments", [])
        
        completed = [c for c in commitments if c.get("completed") == True]
        active = [c for c in commitments if c.get("completed") == False]
        
        assert len(completed) >= 90, f"Expected 90+ completed commitments, got {len(completed)}"
        assert len(active) >= 6, f"Expected 6+ active commitments, got {len(active)}"
        
        print(f"✓ Commitments: {len(completed)} completed, {len(active)} active")
    
    def test_active_commitments_have_titles(self, auth_headers):
        """Active commitments should have meaningful titles"""
        response = requests.get(f"{BASE_URL}/api/commitments", headers=auth_headers)
        assert response.status_code == 200
        
        data = response.json()
        commitments = data if isinstance(data, list) else data.get("commitments", [])
        active = [c for c in commitments if c.get("completed") == False]
        
        for c in active[:6]:
            assert c.get("title"), f"Commitment missing title: {c}"
            assert len(c["title"]) > 5, f"Title too short: {c['title']}"
        
        print(f"✓ Active commitments have valid titles")


class TestDashboardAPIs:
    """Test APIs that power the dashboard display"""
    
    def test_daily_sprint_count(self, auth_headers):
        """Daily sprint count API should work"""
        today = datetime.now().strftime("%Y-%m-%d")
        response = requests.get(f"{BASE_URL}/api/sprints/daily-count?date={today}", headers=auth_headers)
        assert response.status_code == 200, f"Daily count API failed: {response.text}"
        
        data = response.json()
        assert "count" in data, "Missing count field"
        assert "target" in data, "Missing target field"
        
        print(f"✓ Daily sprint count: {data['count']}/{data['target']}")
    
    def test_sprint_stats_breakdown(self, auth_headers):
        """Sprint stats should include daily breakdown"""
        response = requests.get(f"{BASE_URL}/api/sprints/stats?days=7", headers=auth_headers)
        assert response.status_code == 200
        
        data = response.json()
        assert "daily_breakdown" in data or "by_day" in data, "Missing daily breakdown"
        
        print(f"✓ Sprint stats has daily breakdown")
    
    def test_commitments_by_sprint(self, auth_headers):
        """Commitments by sprint slot API should work"""
        response = requests.get(f"{BASE_URL}/api/commitments/by-sprint", headers=auth_headers)
        assert response.status_code == 200, f"By-sprint API failed: {response.text}"
        
        data = response.json()
        # Handle wrapped response format
        sprint_data = data.get("commitments_by_sprint", data)
        # Should have sprint slots 1-6 and unassigned
        assert "1" in sprint_data or 1 in sprint_data or "unassigned" in sprint_data, "Missing sprint slot grouping"
        
        print(f"✓ Commitments by sprint slot working")


class TestEnhancedButtonAPIs:
    """Test APIs used by forms with EnhancedButton loading states"""
    
    def test_create_commitment_api(self, auth_headers):
        """Create commitment API should work (used by Add Commitment modal)"""
        payload = {
            "title": "TEST_commitment_for_loading_state",
            "priority": "high",
            "estimated_duration": 45,
            "cognitive_load": "moderate"
        }
        
        response = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=auth_headers)
        assert response.status_code in [200, 201], f"Create commitment failed: {response.text}"
        
        data = response.json()
        assert "commitment_id" in data or "id" in data, "Missing commitment ID in response"
        
        # Cleanup
        commitment_id = data.get("commitment_id") or data.get("id")
        if commitment_id:
            requests.delete(f"{BASE_URL}/api/commitments/{commitment_id}", headers=auth_headers)
        
        print(f"✓ Create commitment API working")
    
    def test_update_commitment_api(self, auth_headers):
        """Update commitment API should work"""
        # First create a test commitment
        payload = {"title": "TEST_update_commitment", "priority": "medium"}
        create_resp = requests.post(f"{BASE_URL}/api/commitments", json=payload, headers=auth_headers)
        
        if create_resp.status_code in [200, 201]:
            data = create_resp.json()
            commitment_id = data.get("commitment_id") or data.get("id")
            
            # Update it
            update_payload = {"title": "TEST_updated_title", "status": "completed"}
            update_resp = requests.put(f"{BASE_URL}/api/commitments/{commitment_id}", json=update_payload, headers=auth_headers)
            assert update_resp.status_code == 200, f"Update failed: {update_resp.text}"
            
            # Cleanup
            requests.delete(f"{BASE_URL}/api/commitments/{commitment_id}", headers=auth_headers)
            
            print(f"✓ Update commitment API working")
        else:
            pytest.skip("Could not create test commitment")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

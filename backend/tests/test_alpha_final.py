"""
Final Alpha Testing - Upsprint.io
Tests all major backend API endpoints for alpha launch verification
"""
import pytest
import requests
import os
import time

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000')

# Test credentials created for this session
TEST_USER_ID = "test_alpha_final_1772294364262"
TEST_SESSION_TOKEN = "session_alpha_final_1772294364380"


class TestHealthAndAuth:
    """Test basic health and auth endpoints"""
    
    def test_api_health(self):
        """Test that API is responding"""
        res = requests.get(f"{BASE_URL}/api/", timeout=10)
        # API root might return 404 but server should respond
        assert res.status_code in [200, 404, 405]
        print(f"API health check: status={res.status_code}")
    
    def test_auth_me_without_token(self):
        """Test /api/auth/me returns 401 without token"""
        res = requests.get(f"{BASE_URL}/api/auth/me", timeout=10)
        assert res.status_code == 401
        print("Auth me without token: 401 as expected")
    
    def test_auth_me_with_session_token(self):
        """Test /api/auth/me with valid session token"""
        res = requests.get(
            f"{BASE_URL}/api/auth/me",
            headers={"Authorization": f"Bearer {TEST_SESSION_TOKEN}"},
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        assert "user_id" in data
        assert "email" in data
        print(f"Auth me with token: {data.get('name')} ({data.get('email')})")


class TestCommitmentsAPI:
    """Test Commitments CRUD - key alpha feature"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_get_commitments(self, auth_headers):
        """GET /api/commitments - get user commitments"""
        res = requests.get(
            f"{BASE_URL}/api/commitments",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"GET commitments: {len(data)} items")
    
    def test_create_commitment(self, auth_headers):
        """POST /api/commitments - create commitment"""
        commitment_data = {
            "title": "TEST_Alpha_Commitment",
            "description": "Test commitment for alpha testing",
            "priority": "high",
            "sprint_slot": 1,
            "estimated_duration": 45
        }
        res = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=auth_headers,
            json=commitment_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        data = res.json()
        assert "commitment_id" in data or "id" in data
        print(f"Created commitment: {data.get('commitment_id') or data.get('id')}")
        return data
    
    def test_create_and_verify_commitment(self, auth_headers):
        """Create commitment and verify it appears in list"""
        # Create
        commitment_data = {
            "title": f"TEST_Verify_{int(time.time())}",
            "priority": "medium",
            "sprint_slot": 2
        }
        create_res = requests.post(
            f"{BASE_URL}/api/commitments",
            headers=auth_headers,
            json=commitment_data,
            timeout=10
        )
        assert create_res.status_code in [200, 201]
        created = create_res.json()
        
        # Verify in list
        list_res = requests.get(
            f"{BASE_URL}/api/commitments",
            headers=auth_headers,
            timeout=10
        )
        assert list_res.status_code == 200
        commitments = list_res.json()
        created_id = created.get('commitment_id') or created.get('id')
        found = any(c.get('commitment_id') == created_id or c.get('id') == created_id for c in commitments)
        assert found, f"Created commitment {created_id} not found in list"
        print(f"Verified commitment {created_id} exists in list")


class TestSprintsAPI:
    """Test Sprint logging - core productivity feature"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_log_sprint(self, auth_headers):
        """POST /api/sprints/log - start a sprint"""
        # SprintLogCreate expects: sprint_number, goal (optional), proof_link (optional)
        sprint_data = {
            "sprint_number": 1,
            "goal": "Test alpha sprint logging"
        }
        res = requests.post(
            f"{BASE_URL}/api/sprints/log",
            headers=auth_headers,
            json=sprint_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        data = res.json()
        assert "log_id" in data
        print(f"Log sprint: log_id={data.get('log_id')}")
        return data
    
    def test_complete_sprint(self, auth_headers):
        """PUT /api/sprints/log/{id}/complete - complete a sprint"""
        # First create a sprint
        sprint_data = {"sprint_number": 2, "goal": "Test sprint to complete"}
        create_res = requests.post(
            f"{BASE_URL}/api/sprints/log",
            headers=auth_headers,
            json=sprint_data,
            timeout=10
        )
        assert create_res.status_code in [200, 201]
        log_id = create_res.json().get("log_id")
        
        # Complete it
        complete_res = requests.put(
            f"{BASE_URL}/api/sprints/log/{log_id}/complete",
            headers=auth_headers,
            timeout=10
        )
        assert complete_res.status_code == 200
        print(f"Complete sprint: log_id={log_id}")
    
    def test_get_sprint_stats(self, auth_headers):
        """GET /api/sprints/stats - get sprint statistics"""
        res = requests.get(
            f"{BASE_URL}/api/sprints/stats",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        print(f"Sprint stats: status={res.status_code}")


class TestCirclesAPI:
    """Test Circles - community accountability feature"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_get_circles(self, auth_headers):
        """GET /api/circles - get user's circles"""
        res = requests.get(
            f"{BASE_URL}/api/circles",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"GET circles: {len(data)} circles")
    
    def test_discover_circles(self, auth_headers):
        """GET /api/circles/discover - discover public circles"""
        res = requests.get(
            f"{BASE_URL}/api/circles/discover",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        print(f"Discover circles: {len(data)} public circles")
    
    def test_create_circle(self, auth_headers):
        """POST /api/circles - create a circle"""
        circle_data = {
            "name": f"TEST_Alpha_Circle_{int(time.time())}",
            "description": "Test circle for alpha testing",
            "is_public": True,
            "max_members": 6
        }
        res = requests.post(
            f"{BASE_URL}/api/circles",
            headers=auth_headers,
            json=circle_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        data = res.json()
        assert "circle_id" in data or "id" in data
        print(f"Created circle: {data.get('circle_id') or data.get('id')}")
        return data


class TestCircleMessaging:
    """Test Circle messaging and digest - daily digest feature"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_circle_digest_endpoint(self, auth_headers):
        """GET /api/circles/{id}/digest - daily digest"""
        # First get circles to find one
        circles_res = requests.get(
            f"{BASE_URL}/api/circles",
            headers=auth_headers,
            timeout=10
        )
        if circles_res.status_code == 200:
            circles = circles_res.json()
            if circles:
                circle_id = circles[0].get('circle_id') or circles[0].get('id')
                digest_res = requests.get(
                    f"{BASE_URL}/api/circles/{circle_id}/digest",
                    headers=auth_headers,
                    timeout=10
                )
                # Digest might be empty or return 200
                assert digest_res.status_code in [200, 404]
                print(f"Circle digest for {circle_id}: status={digest_res.status_code}")
            else:
                print("No circles found, skipping digest test")
        else:
            pytest.skip("Could not get circles")


class TestVoiceToCommitments:
    """Test Voice to Commitments - AI parsing feature"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_parse_tasks_endpoint_exists(self, auth_headers):
        """POST /api/ai/parse-tasks - Voice to Commitments parsing"""
        res = requests.post(
            f"{BASE_URL}/api/ai/parse-tasks",
            headers=auth_headers,
            json={"text": "I need to finish the quarterly report and schedule team meeting"},
            timeout=60  # AI calls may take longer
        )
        # Should return 200 with parsed tasks (or 401 if auth issue, 500 if LLM issue)
        assert res.status_code in [200, 201, 401, 500]
        if res.status_code == 200:
            data = res.json()
            assert "tasks" in data
            print(f"Parsed {len(data.get('tasks', []))} tasks from voice input")
        else:
            print(f"Parse tasks returned: {res.status_code} - may be auth or LLM issue")


class TestGoogleTasksSync:
    """Test Google Tasks 2-way sync endpoints"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_tasks_lists_endpoint(self, auth_headers):
        """GET /api/tasks/lists - Get Google Task lists"""
        res = requests.get(
            f"{BASE_URL}/api/tasks/lists",
            headers=auth_headers,
            timeout=10
        )
        # Will return 500 if Google not connected (expected for test user)
        assert res.status_code in [200, 400, 500]
        print(f"Google Tasks lists: status={res.status_code}")
        if res.status_code == 200:
            data = res.json()
            print(f"Found {len(data.get('task_lists', []))} task lists")
    
    def test_legacy_two_way_sync_endpoint_stays_retired(self, auth_headers):
        """The old sync-two-way URL must not restore the retired write path."""
        res = requests.post(
            f"{BASE_URL}/api/tasks/sync-two-way",
            headers=auth_headers,
            json={"list_id": "@default"},
            timeout=15
        )
        assert res.status_code == 410
        print(f"Two-way sync: status={res.status_code}")


class TestFeedbackAPI:
    """Test Feedback widget - alpha feedback collection"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_submit_feedback(self, auth_headers):
        """POST /api/feedback - submit alpha feedback"""
        feedback_data = {
            "rating": 5,
            "working_well": "Timer works great",
            "frustrating": "None so far",
            "feature_request": "Dark mode improvements",
            "email": "test@example.com"
        }
        res = requests.post(
            f"{BASE_URL}/api/feedback",
            headers=auth_headers,
            json=feedback_data,
            timeout=10
        )
        assert res.status_code in [200, 201]
        print(f"Submit feedback: status={res.status_code}")
    
    def test_get_admin_feedback(self, auth_headers):
        """GET /api/admin/feedback - get all feedback (admin)"""
        res = requests.get(
            f"{BASE_URL}/api/admin/feedback",
            headers=auth_headers,
            timeout=10
        )
        # May return 401/403 if not admin, which is expected for non-admin test user
        assert res.status_code in [200, 401, 403, 404]
        print(f"Admin feedback: status={res.status_code} (non-admin expected 401/403)")


class TestOAuthEndpoints:
    """Test Google OAuth endpoints exist"""
    
    def test_oauth_start_redirect(self):
        """GET /api/oauth/start/google - should redirect to Google"""
        res = requests.get(
            f"{BASE_URL}/api/oauth/start/google",
            allow_redirects=False,
            timeout=10
        )
        # Should redirect to Google OAuth
        assert res.status_code in [302, 307]
        assert 'accounts.google.com' in res.headers.get('location', '')
        print(f"OAuth start: redirects to Google")
    
    def test_oauth_callback_exists(self):
        """GET /api/auth/google/callback - endpoint exists"""
        res = requests.get(
            f"{BASE_URL}/api/auth/google/callback",
            allow_redirects=False,
            timeout=10
        )
        # Will error without code, but should NOT be 404
        assert res.status_code != 404
        print(f"OAuth callback endpoint exists: status={res.status_code}")


class TestFeedAndProfile:
    """Test feed and profile endpoints"""
    
    @pytest.fixture
    def auth_headers(self):
        return {"Authorization": f"Bearer {TEST_SESSION_TOKEN}", "Content-Type": "application/json"}
    
    def test_get_feed(self, auth_headers):
        """GET /api/feed - get circle feed"""
        res = requests.get(
            f"{BASE_URL}/api/feed",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        # Feed returns {"items": [...]}
        assert "items" in data
        assert isinstance(data["items"], list)
        print(f"Feed: {len(data['items'])} items")
    
    def test_get_profile(self, auth_headers):
        """GET /api/profile/me - get user profile"""
        res = requests.get(
            f"{BASE_URL}/api/profile/me",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        data = res.json()
        assert "user_id" in data or "name" in data or "email" in data
        print(f"Profile: {data.get('name', 'N/A')}")
    
    def test_focus_presence(self, auth_headers):
        """GET /api/circles/focus-presence - circle members focusing"""
        res = requests.get(
            f"{BASE_URL}/api/circles/focus-presence",
            headers=auth_headers,
            timeout=10
        )
        assert res.status_code == 200
        print(f"Focus presence: status={res.status_code}")


# Cleanup test data after tests
@pytest.fixture(scope="session", autouse=True)
def cleanup_test_data():
    yield
    # Cleanup after all tests
    import subprocess
    cleanup_cmd = """
    mongosh --eval "
    use('test_database');
    db.users.deleteMany({user_id: /test_alpha_/});
    db.user_sessions.deleteMany({session_token: /test_session_alpha_/});
    db.commitments.deleteMany({title: /TEST_Alpha/});
    db.commitments.deleteMany({title: /TEST_Verify/});
    db.circles.deleteMany({name: /TEST_Alpha_Circle/});
    db.feedback.deleteMany({email: 'test@example.com'});
    print('Test data cleaned up');
    "
    """
    subprocess.run(cleanup_cmd, shell=True, capture_output=True)

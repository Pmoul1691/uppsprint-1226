"""
AI Smart Planner Feature Tests
Tests the sort-and-prioritize and apply-ai-plan endpoints
"""

import pytest
import requests
import os
import json
from unittest.mock import AsyncMock, MagicMock
from fastapi.testclient import TestClient
from datetime import datetime, timezone

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')


class TestAISmartPlanner:
    """Tests for AI Smart Planner endpoints"""
    
    @pytest.fixture(scope="class")
    def api_client(self):
        """Real HTTP handlers, with the paid model mocked in this process."""
        from server import app
        with TestClient(app) as session:
            session.headers.update({"Content-Type": "application/json"})
            yield session

    @pytest.fixture(autouse=True)
    def model_response(self, monkeypatch):
        import services.task_classifier as classifier

        async def respond(message):
            tasks = json.loads(message.text.split("TASKS:\n", 1)[1].split("\n\nUSER CONTEXT:", 1)[0])
            return json.dumps({
                "daily_plan": {
                    "date": datetime.now(timezone.utc).date().isoformat(),
                    "sprints": [{
                        "sprint_number": 1, "sprint_name": "Revenue Generation",
                        "time_slot": "08:00", "tasks": [{
                            "task_id": task["id"], "title": task["title"],
                            "priority_score": 90, "cognitive_load": "high",
                        } for task in tasks],
                    }],
                    "overflow_tasks": [],
                },
                "summary": {
                    "total_tasks": len(tasks), "tasks_scheduled_today": len(tasks),
                    "daily_focus": "Finish the selected Commitments",
                },
                "recommendations": ["Start with your first Commitment"],
            })

        chat = MagicMock()
        chat.with_model.return_value = chat
        chat.send_message = AsyncMock(side_effect=respond)
        monkeypatch.setattr(classifier, "LlmChat", MagicMock(return_value=chat))
        monkeypatch.setattr(classifier, "EMERGENT_LLM_KEY", None)
        monkeypatch.setenv("AI_INTEGRATIONS_ANTHROPIC_BASE_URL", "http://managed-model.test")
        return chat
    
    @pytest.fixture(scope="class")
    def test_user(self, api_client):
        """Create test user and commitments for testing"""
        import uuid
        from pymongo import MongoClient
        
        mongo_url = os.environ.get('MONGO_URL')
        db_name = os.environ.get('DB_NAME', 'test_database')
        client = MongoClient(mongo_url)
        db = client[db_name]
        
        user_id = f"test_smart_planner_{uuid.uuid4().hex[:8]}"
        session_token = f"session_smart_planner_{uuid.uuid4().hex[:16]}"
        
        # Create user
        db.users.insert_one({
            "user_id": user_id,
            "email": f"test.smartplanner.{uuid.uuid4().hex[:8]}@example.com",
            "name": "Smart Planner Test User",
            "auth_type": "google",
            "subscription_tier": "pro",
            "created_at": datetime.now(timezone.utc)
        })
        
        # Create session
        db.user_sessions.insert_one({
            "user_id": user_id,
            "session_token": session_token,
            "expires_at": datetime.now(timezone.utc).replace(year=2027),
            "created_at": datetime.now(timezone.utc)
        })
        
        # Create test commitments
        db.commitments.insert_many([
            {
                "commitment_id": f"commit_revenue_{user_id}",
                "user_id": user_id,
                "title": "Close big sales deal",
                "description": "Revenue generating activity",
                "priority": "high",
                "status": "pending",
                "estimated_duration": 45,
                "created_at": datetime.now(timezone.utc)
            },
            {
                "commitment_id": f"commit_strategy_{user_id}",
                "user_id": user_id,
                "title": "Strategic planning session",
                "description": "Deep thinking work",
                "priority": "high",
                "status": "pending",
                "estimated_duration": 90,
                "created_at": datetime.now(timezone.utc)
            },
            {
                "commitment_id": f"commit_admin_{user_id}",
                "user_id": user_id,
                "title": "Process daily emails",
                "description": "Administrative work",
                "priority": "low",
                "status": "pending",
                "estimated_duration": 30,
                "created_at": datetime.now(timezone.utc)
            }
        ])
        
        yield {"user_id": user_id, "session_token": session_token, "db": db}
        
        # Cleanup
        db.users.delete_one({"user_id": user_id})
        db.user_sessions.delete_one({"session_token": session_token})
        db.commitments.delete_many({"user_id": user_id})
        client.close()
    
    def test_health_check(self, api_client):
        """Test API health endpoint"""
        response = api_client.get(f"{BASE_URL}/api/health")
        assert response.status_code == 200
        print("✅ Health check passed")
    
    def test_sort_and_prioritize_requires_auth(self, api_client):
        """Test that sort-and-prioritize requires authentication"""
        response = api_client.post(f"{BASE_URL}/api/tasks/sort-and-prioritize", json={})
        assert response.status_code == 401
        print("✅ Sort and prioritize requires auth")
    
    def test_apply_ai_plan_requires_auth(self, api_client):
        """Test that apply-ai-plan requires authentication"""
        response = api_client.post(f"{BASE_URL}/api/tasks/apply-ai-plan")
        assert response.status_code == 401
        print("✅ Apply AI plan requires auth")
    
    def test_sort_and_prioritize_success(self, api_client, test_user):
        """Test successful task sorting with AI"""
        api_client.headers.update({"Authorization": f"Bearer {test_user['session_token']}"})
        
        response = api_client.post(
            f"{BASE_URL}/api/tasks/sort-and-prioritize",
            json={"context": None}
        )
        
        assert response.status_code == 200
        data = response.json()
        
        # Verify response structure
        assert "daily_plan" in data
        assert "summary" in data
        assert "recommendations" in data
        
        # Verify daily plan structure
        daily_plan = data["daily_plan"]
        assert "date" in daily_plan
        assert "sprints" in daily_plan
        assert "overflow_tasks" in daily_plan
        
        # Verify summary
        summary = data["summary"]
        assert "total_tasks" in summary
        assert "tasks_scheduled_today" in summary
        assert "daily_focus" in summary
        assert summary["total_tasks"] == 3  # We created 3 test commitments
        
        # Verify sprints have correct structure
        sprints = daily_plan["sprints"]
        assert len(sprints) > 0, "Should have at least one sprint with tasks"
        
        for sprint in sprints:
            assert "sprint_number" in sprint
            assert "sprint_name" in sprint
            assert "time_slot" in sprint
            assert "tasks" in sprint
            assert sprint["sprint_number"] in [1, 2, 3, 4, 5, 6]
            
            for task in sprint.get("tasks", []):
                assert "task_id" in task
                assert "title" in task
                assert "priority_score" in task
                assert "cognitive_load" in task
        
        print(f"✅ Sort and prioritize success - {summary['tasks_scheduled_today']} tasks scheduled")
        print(f"   Daily focus: {summary['daily_focus']}")
    
    def test_sort_and_prioritize_with_context(self, api_client, test_user):
        """Test sorting with user context"""
        api_client.headers.update({"Authorization": f"Bearer {test_user['session_token']}"})
        
        response = api_client.post(
            f"{BASE_URL}/api/tasks/sort-and-prioritize",
            json={"context": "Focus on revenue generation today"}
        )
        
        assert response.status_code == 200
        data = response.json()
        assert "daily_plan" in data
        print("✅ Sort and prioritize with context works")
    
    def test_apply_ai_plan_success(self, api_client, test_user):
        """Test applying AI plan to update commitments"""
        api_client.headers.update({"Authorization": f"Bearer {test_user['session_token']}"})
        
        response = api_client.post(f"{BASE_URL}/api/tasks/apply-ai-plan")
        
        assert response.status_code == 200
        data = response.json()
        
        # Verify response structure
        assert "message" in data
        assert "updates" in data
        assert "plan_summary" in data
        
        # Verify updates were made
        updates = data["updates"]
        assert len(updates) > 0, "Should have updated at least one task"
        
        for update in updates:
            assert "task_id" in update
            assert "sprint" in update
            assert update["sprint"] in [1, 2, 3, 4, 5, 6]
        
        print(f"✅ Apply AI plan success - {len(updates)} tasks updated")
        
        # Verify the database was actually updated
        db = test_user["db"]
        commitment = db.commitments.find_one({"user_id": test_user["user_id"]})
        assert commitment is not None
        assert "sprint_slot" in commitment
        print(f"   Database updated: sprint_slot = {commitment.get('sprint_slot')}")
    
    def test_empty_commitments_returns_helpful_message(self, api_client):
        """Test that empty commitments returns helpful response"""
        import uuid
        from pymongo import MongoClient
        
        # Create user with no commitments
        mongo_url = os.environ.get('MONGO_URL')
        db_name = os.environ.get('DB_NAME', 'test_database')
        client = MongoClient(mongo_url)
        db = client[db_name]
        
        user_id = f"test_empty_{uuid.uuid4().hex[:8]}"
        session_token = f"session_empty_{uuid.uuid4().hex[:16]}"
        
        db.users.insert_one({
            "user_id": user_id,
            "email": f"test.empty.{uuid.uuid4().hex[:8]}@example.com",
            "name": "Empty User",
            "auth_type": "google",
            "created_at": datetime.now(timezone.utc)
        })
        
        db.user_sessions.insert_one({
            "user_id": user_id,
            "session_token": session_token,
            "expires_at": datetime.now(timezone.utc).replace(year=2027),
            "created_at": datetime.now(timezone.utc)
        })
        
        try:
            api_client.headers.update({"Authorization": f"Bearer {session_token}"})
            response = api_client.post(
                f"{BASE_URL}/api/tasks/sort-and-prioritize",
                json={}
            )
            
            assert response.status_code == 200
            data = response.json()
            assert data["summary"]["total_tasks"] == 0
            assert "No tasks" in data["summary"]["daily_focus"] or "create some commitments" in data["summary"]["daily_focus"].lower()
            print("✅ Empty commitments returns helpful message")
        finally:
            db.users.delete_one({"user_id": user_id})
            db.user_sessions.delete_one({"session_token": session_token})
            client.close()

    @pytest.mark.parametrize("path", ["sort-and-prioritize", "apply-ai-plan"])
    def test_missing_provider_is_503_without_writing(self, api_client, test_user, monkeypatch, path):
        monkeypatch.delenv("AI_INTEGRATIONS_ANTHROPIC_BASE_URL", raising=False)
        api_client.headers.update({"Authorization": f"Bearer {test_user['session_token']}"})
        before = list(test_user["db"].commitments.find({"user_id": test_user["user_id"]}))
        response = api_client.post(f"/api/tasks/{path}", json={})
        assert response.status_code == 503, response.text
        assert "temporarily unavailable" in response.json()["detail"]
        assert list(test_user["db"].commitments.find({"user_id": test_user["user_id"]})) == before


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

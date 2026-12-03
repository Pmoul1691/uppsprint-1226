"""
Test suite for Media/Blog Posts API endpoints
Tests podcast RSS feed parsing and CMS blog post CRUD operations
"""
import pytest
import requests
import os
import jwt
from datetime import datetime, timedelta

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')
JWT_SECRET = os.environ["JWT_SECRET"]

# Test user credentials from test_credentials.md
TEST_USER_ID = "user_e6920b76e381"
TEST_USER_EMAIL = "peter@1691inc.com"


def generate_admin_token():
    """Generate a valid JWT token for admin user"""
    payload = {
        "user_id": TEST_USER_ID,
        "email": TEST_USER_EMAIL,
        "exp": datetime.utcnow() + timedelta(hours=24)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


@pytest.fixture
def api_client():
    """Shared requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


@pytest.fixture
def admin_token():
    """Get admin authentication token"""
    return generate_admin_token()


@pytest.fixture
def authenticated_client(api_client, admin_token):
    """Session with auth header"""
    api_client.headers.update({"Authorization": f"Bearer {admin_token}"})
    return api_client


class TestPodcastEndpoints:
    """Tests for podcast RSS feed endpoints"""
    
    def test_get_podcast_episodes_success(self, api_client):
        """GET /api/posts/podcast/episodes returns podcast info and episodes"""
        response = api_client.get(f"{BASE_URL}/api/posts/podcast/episodes")
        
        # Status code assertion
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        # Data assertions
        data = response.json()
        assert "podcast" in data, "Response should contain 'podcast' key"
        assert "episodes" in data, "Response should contain 'episodes' key"
        
        # Podcast info assertions
        podcast = data["podcast"]
        assert "title" in podcast, "Podcast should have title"
        assert "description" in podcast, "Podcast should have description"
        assert "author" in podcast, "Podcast should have author"
        assert "image" in podcast, "Podcast should have image"
        
        # Episodes assertions
        episodes = data["episodes"]
        assert isinstance(episodes, list), "Episodes should be a list"
        
        # If there are episodes, verify structure
        if len(episodes) > 0:
            episode = episodes[0]
            assert "title" in episode, "Episode should have title"
            assert "audio_url" in episode, "Episode should have audio_url"
            assert "duration" in episode, "Episode should have duration"
            assert "image" in episode, "Episode should have image"
            assert "published" in episode, "Episode should have published date"
            assert "description" in episode, "Episode should have description"
            
            # Verify audio_url is not empty (critical for player)
            assert episode["audio_url"], f"Episode audio_url should not be empty, got: {episode['audio_url']}"
            
            print(f"✓ Found {len(episodes)} episode(s)")
            print(f"  - First episode: {episode['title']}")
            print(f"  - Audio URL: {episode['audio_url'][:50]}...")
            print(f"  - Duration: {episode['duration']}")


class TestPublicBlogEndpoints:
    """Tests for public blog post endpoints"""
    
    def test_list_published_posts(self, api_client):
        """GET /api/posts returns published blog posts"""
        response = api_client.get(f"{BASE_URL}/api/posts")
        
        # Status code assertion
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        # Data assertions
        data = response.json()
        assert "posts" in data, "Response should contain 'posts' key"
        assert "total" in data, "Response should contain 'total' key"
        assert isinstance(data["posts"], list), "Posts should be a list"
        assert isinstance(data["total"], int), "Total should be an integer"
        
        print(f"✓ Found {data['total']} published post(s)")
    
    def test_list_posts_with_type_filter(self, api_client):
        """GET /api/posts?type=blog filters by type"""
        response = api_client.get(f"{BASE_URL}/api/posts?type=blog")
        
        assert response.status_code == 200
        data = response.json()
        
        # All returned posts should be of type 'blog'
        for post in data["posts"]:
            assert post.get("type") == "blog", f"Post type should be 'blog', got {post.get('type')}"
        
        print(f"✓ Type filter working - {len(data['posts'])} blog posts")
    
    def test_get_single_post_not_found(self, api_client):
        """GET /api/posts/single/{post_id} returns 404 for non-existent post"""
        response = api_client.get(f"{BASE_URL}/api/posts/single/nonexistent123")
        
        assert response.status_code == 404, f"Expected 404, got {response.status_code}"
        print("✓ Non-existent post returns 404")


class TestAdminBlogEndpoints:
    """Tests for admin-only blog post endpoints"""
    
    def test_admin_all_posts_requires_auth(self, api_client):
        """GET /api/posts/admin/all returns 401 without auth"""
        response = api_client.get(f"{BASE_URL}/api/posts/admin/all")
        
        # Should return 401 or 403 without auth
        assert response.status_code in [401, 403], f"Expected 401/403, got {response.status_code}"
        print("✓ Admin endpoint requires authentication")
    
    def test_admin_all_posts_with_auth(self, authenticated_client):
        """GET /api/posts/admin/all returns all posts including drafts"""
        response = authenticated_client.get(f"{BASE_URL}/api/posts/admin/all")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "posts" in data, "Response should contain 'posts' key"
        assert isinstance(data["posts"], list), "Posts should be a list"
        
        print(f"✓ Admin can see all {len(data['posts'])} posts (including drafts)")
    
    def test_create_post_requires_auth(self, api_client):
        """POST /api/posts returns 401 without auth"""
        post_data = {
            "title": "Test Post",
            "excerpt": "Test excerpt",
            "content": "Test content",
            "type": "blog",
            "published": True
        }
        response = api_client.post(f"{BASE_URL}/api/posts", json=post_data)
        
        assert response.status_code in [401, 403], f"Expected 401/403, got {response.status_code}"
        print("✓ Create post requires authentication")
    
    def test_create_update_delete_post_flow(self, authenticated_client):
        """Full CRUD flow: Create -> Read -> Update -> Delete"""
        # CREATE
        create_payload = {
            "title": "TEST_Post_" + datetime.now().strftime("%Y%m%d%H%M%S"),
            "excerpt": "Test excerpt for automated testing",
            "content": "This is test content for the blog post.",
            "type": "blog",
            "embed_url": "",
            "embed_type": "",
            "thumbnail_url": "",
            "tags": ["test", "automated"],
            "source_name": "Test Source",
            "published": True
        }
        
        create_response = authenticated_client.post(f"{BASE_URL}/api/posts", json=create_payload)
        assert create_response.status_code in [200, 201], f"Create failed: {create_response.status_code} - {create_response.text}"
        
        created_post = create_response.json()
        assert "post_id" in created_post, "Created post should have post_id"
        assert created_post["title"] == create_payload["title"], "Title should match"
        assert created_post["type"] == "blog", "Type should be blog"
        assert created_post["published"] == True, "Should be published"
        
        post_id = created_post["post_id"]
        print(f"✓ Created post with ID: {post_id}")
        
        # READ - Verify via public endpoint
        read_response = authenticated_client.get(f"{BASE_URL}/api/posts/single/{post_id}")
        assert read_response.status_code == 200, f"Read failed: {read_response.status_code}"
        
        fetched_post = read_response.json()
        assert fetched_post["title"] == create_payload["title"], "Fetched title should match"
        print(f"✓ Read post successfully")
        
        # UPDATE
        update_payload = {
            "title": "UPDATED_" + create_payload["title"],
            "excerpt": "Updated excerpt"
        }
        
        update_response = authenticated_client.put(f"{BASE_URL}/api/posts/{post_id}", json=update_payload)
        assert update_response.status_code == 200, f"Update failed: {update_response.status_code} - {update_response.text}"
        
        updated_post = update_response.json()
        assert updated_post["title"].startswith("UPDATED_"), "Title should be updated"
        assert updated_post["excerpt"] == "Updated excerpt", "Excerpt should be updated"
        print(f"✓ Updated post successfully")
        
        # Verify update persisted
        verify_response = authenticated_client.get(f"{BASE_URL}/api/posts/single/{post_id}")
        assert verify_response.status_code == 200
        verified_post = verify_response.json()
        assert verified_post["title"].startswith("UPDATED_"), "Update should persist"
        
        # DELETE
        delete_response = authenticated_client.delete(f"{BASE_URL}/api/posts/{post_id}")
        assert delete_response.status_code == 200, f"Delete failed: {delete_response.status_code}"
        
        delete_data = delete_response.json()
        assert delete_data.get("success") == True, "Delete should return success"
        print(f"✓ Deleted post successfully")
        
        # Verify deletion
        verify_delete_response = authenticated_client.get(f"{BASE_URL}/api/posts/single/{post_id}")
        assert verify_delete_response.status_code == 404, "Deleted post should return 404"
        print(f"✓ Verified post is deleted (404)")
    
    def test_update_post_requires_auth(self, api_client):
        """PUT /api/posts/{post_id} returns 401 without auth"""
        response = api_client.put(f"{BASE_URL}/api/posts/test123", json={"title": "Updated"})
        
        assert response.status_code in [401, 403], f"Expected 401/403, got {response.status_code}"
        print("✓ Update post requires authentication")
    
    def test_delete_post_requires_auth(self, api_client):
        """DELETE /api/posts/{post_id} returns 401 without auth"""
        response = api_client.delete(f"{BASE_URL}/api/posts/test123")
        
        assert response.status_code in [401, 403], f"Expected 401/403, got {response.status_code}"
        print("✓ Delete post requires authentication")
    
    def test_update_nonexistent_post(self, authenticated_client):
        """PUT /api/posts/{post_id} returns 404 for non-existent post"""
        response = authenticated_client.put(
            f"{BASE_URL}/api/posts/nonexistent999",
            json={"title": "Updated Title"}
        )
        
        assert response.status_code == 404, f"Expected 404, got {response.status_code}"
        print("✓ Update non-existent post returns 404")
    
    def test_delete_nonexistent_post(self, authenticated_client):
        """DELETE /api/posts/{post_id} returns 404 for non-existent post"""
        response = authenticated_client.delete(f"{BASE_URL}/api/posts/nonexistent999")
        
        assert response.status_code == 404, f"Expected 404, got {response.status_code}"
        print("✓ Delete non-existent post returns 404")


class TestAdminCheck:
    """Tests for admin check endpoint"""
    
    def test_admin_check_with_auth(self, authenticated_client):
        """GET /api/admin/check returns admin status"""
        response = authenticated_client.get(f"{BASE_URL}/api/admin/check")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "is_admin" in data, "Response should contain 'is_admin' key"
        print(f"✓ Admin check returned is_admin={data['is_admin']}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

"""
Upsprint.io API Tests - Comprehensive testing for public pages and API endpoints
Tests: Dynamic sitemap, External posts API, Blog posts API, Admin feedback API
"""
import pytest
import requests
import os
from uuid import uuid4
from datetime import datetime, timezone, timedelta

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'http://localhost:8000').rstrip('/')

# The disposable harness and its child server share a fresh publishing key.
EXTERNAL_API_TOKEN = os.environ["BLOG_API_KEY"]
ADMIN_EMAIL = "peter@1691inc.com"

# Test post slugs from requirements
TEST_SLUG_1 = "is-deep-work-still-possible-in-2026-cal-newport-revisits-the-rules"
TEST_SLUG_2 = "the-chronotype-of-the-person-you-report-to-changes-how-urgent-your-request-looks"


pytestmark = pytest.mark.usefixtures("local_test_server")


class TestDynamicSitemap:
    """Test dynamic sitemap generation at /api/posts/sitemap.xml"""
    
    def test_sitemap_returns_valid_xml(self):
        """GET /api/posts/sitemap.xml returns valid XML"""
        response = requests.get(f"{BASE_URL}/api/posts/sitemap.xml")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        assert 'application/xml' in response.headers.get('content-type', ''), "Expected XML content type"
        
        content = response.text
        assert '<?xml version="1.0"' in content, "Missing XML declaration"
        assert '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' in content, "Missing urlset element"
        print(f"✓ Sitemap returns valid XML with {content.count('<url>')} URLs")
    
    def test_sitemap_contains_static_pages(self):
        """Sitemap includes all required static pages"""
        response = requests.get(f"{BASE_URL}/api/posts/sitemap.xml")
        assert response.status_code == 200
        
        content = response.text
        required_pages = [
            '<loc>https://upsprint.io/</loc>',
            '<loc>https://upsprint.io/media</loc>',
            '<loc>https://upsprint.io/auth</loc>',
            '<loc>https://upsprint.io/why-ultradia</loc>',
            '<loc>https://upsprint.io/faq</loc>',
            '<loc>https://upsprint.io/privacy</loc>',
            '<loc>https://upsprint.io/terms</loc>',
        ]
        
        for page in required_pages:
            assert page in content, f"Missing static page: {page}"
        print(f"✓ Sitemap contains all {len(required_pages)} required static pages")
    
    def test_sitemap_contains_blog_post_slugs(self, db):
        """Sitemap includes blog post URLs with slugs"""
        post_id, slug = uuid4().hex, "local-sitemap-" + uuid4().hex
        db.posts.insert_one({
            "id": post_id, "slug": slug, "type": "blog", "published": True,
            "title": "Local sitemap regression",
        })
        try:
            response = requests.get(f"{BASE_URL}/api/posts/sitemap.xml", timeout=15)
            assert response.status_code == 200
            assert f"<loc>https://upsprint.io/blog/{slug}</loc>" in response.text
        finally:
            db.posts.delete_one({"id": post_id})


class TestExternalPostsAPI:
    """Test external blog post publishing API at /api/external/posts"""
    
    def test_auth_failure_returns_401(self):
        """POST /api/external/posts without auth returns 401"""
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            json={"title": "Test", "excerpt": "Test", "source_url": "https://test.com"}
        )
        assert response.status_code == 401, f"Expected 401, got {response.status_code}"
        print("✓ External API returns 401 without auth")
    
    def test_auth_failure_invalid_token_returns_401(self):
        """POST /api/external/posts with invalid token returns 401"""
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": "Bearer invalid_token_12345"},
            json={"title": "Test", "excerpt": "Test", "source_url": "https://test.com"}
        )
        assert response.status_code == 401, f"Expected 401, got {response.status_code}"
        print("✓ External API returns 401 with invalid token")
    
    def test_validation_error_missing_title_returns_400(self):
        """POST /api/external/posts with missing title returns 400"""
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={"title": "", "excerpt": "Test excerpt", "source_url": "https://test.com"}
        )
        assert response.status_code == 400, f"Expected 400, got {response.status_code}"
        data = response.json()
        assert "title" in data.get("detail", "").lower(), "Error should mention title"
        print("✓ External API returns 400 for missing title")
    
    def test_validation_error_missing_body_returns_400(self):
        """A full original article needs a body, not only a preview excerpt."""
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={"title": "Test Title", "excerpt": "", "source_url": "https://test.com"}
        )
        assert response.status_code == 400, f"Expected 400, got {response.status_code}"
        data = response.json()
        assert "body" in data.get("detail", "").lower()
    
    def test_original_article_does_not_require_external_source_url(self):
        """Original articles can be published without an external source URL."""
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={"title": "Test Title", "excerpt": "Test excerpt", "body": "Original local article."}
        )
        assert response.status_code == 201, response.text
        assert response.json()["slug"]
    
    def test_successful_creation_returns_201(self):
        """POST /api/external/posts with valid data returns 201"""
        unique_url = f"https://test-source.com/article-{datetime.now().timestamp()}"
        response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={
                "title": "TEST_External API Test Post",
                "excerpt": "This is a test post created via the external API",
                "body": "The complete original local test article.",
                "source_url": unique_url,
                "tags": ["test", "api"],
                "author": "Test Author"
            }
        )
        assert response.status_code == 201, f"Expected 201, got {response.status_code}: {response.text}"
        
        data = response.json()
        assert "id" in data, "Response should contain id"
        assert "slug" in data, "Response should contain slug"
        assert "public_url" in data, "Response should contain public_url"
        assert "/blog/" in data["public_url"], "public_url should use the canonical blog route"
        print(f"✓ External API creates post successfully: {data['public_url']}")
        return data
    
    def test_repeated_title_receives_unique_slug(self):
        """Separate create requests must not overwrite an existing article."""
        # First create a post
        unique_url = f"https://test-idempotency.com/article-{datetime.now().timestamp()}"
        first_response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={
                "title": "TEST_Idempotency Test Post",
                "excerpt": "Testing idempotency",
                "body": "First full local article.",
                "source_url": unique_url
            }
        )
        assert first_response.status_code == 201, f"First creation should return 201, got {first_response.status_code}"
        
        # A create request is not a source-URL upsert in the current API.
        second_response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={
                "title": "TEST_Idempotency Test Post",
                "excerpt": "Different excerpt",
                "body": "Second full local article.",
                "source_url": unique_url
            }
        )
        assert second_response.status_code == 201, second_response.text
        
        data = second_response.json()
        assert data["id"] != first_response.json()["id"]
        assert data["slug"] != first_response.json()["slug"]
    
    def test_created_article_appears_in_authenticated_list(self):
        """The current GET endpoint lists articles for publisher verification."""
        # First create a post
        unique_url = f"https://test-get.com/article-{datetime.now().timestamp()}"
        create_response = requests.post(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            json={
                "title": "TEST_Get Test Post",
                "excerpt": "Testing GET endpoint",
                "body": "A complete local article for list verification.",
                "source_url": unique_url
            }
        )
        assert create_response.status_code == 201
        
        # Now list published articles through the authenticated publisher API.
        get_response = requests.get(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"},
            params={"limit": 50}
        )
        assert get_response.status_code == 200, f"Expected 200, got {get_response.status_code}"
        
        data = get_response.json()
        assert any(
            post["post_id"] == create_response.json()["id"]
            for post in data["posts"]
        )
    
    def test_list_does_not_require_a_source_url(self):
        """GET lists posts with sensible defaults, without a source filter."""
        response = requests.get(
            f"{BASE_URL}/api/external/posts",
            headers={"Authorization": f"Bearer {EXTERNAL_API_TOKEN}"}
        )
        assert response.status_code == 200, response.text
        assert isinstance(response.json()["posts"], list)
        assert isinstance(response.json()["total"], int)
    
    def test_list_requires_publisher_authentication(self):
        """Knowing the list route must not expose drafts without the key."""
        response = requests.get(
            f"{BASE_URL}/api/external/posts",
            params={"limit": 50}
        )
        assert response.status_code == 401, response.text


class TestBlogPostsAPI:
    """Test blog posts API at /api/posts"""
    
    def test_list_posts(self):
        """GET /api/posts returns list of published posts"""
        response = requests.get(f"{BASE_URL}/api/posts")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert "posts" in data, "Response should contain posts array"
        assert "total" in data, "Response should contain total count"
        print(f"✓ Blog posts API returns {len(data['posts'])} posts (total: {data['total']})")
    
    def test_get_post_by_slug_1(self):
        """GET /api/posts/by-slug/{slug} returns post data for first test slug"""
        response = requests.get(f"{BASE_URL}/api/posts/by-slug/{TEST_SLUG_1}")
        
        if response.status_code == 404:
            pytest.skip(f"Test post with slug '{TEST_SLUG_1}' not found in database")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert "title" in data, "Response should contain title"
        assert "excerpt" in data, "Response should contain excerpt"
        assert data.get("slug") == TEST_SLUG_1, f"Slug should match: {TEST_SLUG_1}"
        print(f"✓ Blog post by slug works: {data['title'][:50]}...")
    
    def test_get_post_by_slug_2(self):
        """GET /api/posts/by-slug/{slug} returns post data for second test slug"""
        response = requests.get(f"{BASE_URL}/api/posts/by-slug/{TEST_SLUG_2}")
        
        if response.status_code == 404:
            pytest.skip(f"Test post with slug '{TEST_SLUG_2}' not found in database")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert "title" in data, "Response should contain title"
        assert "excerpt" in data, "Response should contain excerpt"
        print(f"✓ Blog post by slug works: {data['title'][:50]}...")
    
    def test_get_post_by_slug_not_found(self):
        """GET /api/posts/by-slug/{slug} returns 404 for non-existent slug"""
        response = requests.get(f"{BASE_URL}/api/posts/by-slug/nonexistent-slug-12345")
        assert response.status_code == 404, f"Expected 404, got {response.status_code}"
        print("✓ Blog post by slug returns 404 for non-existent")


class TestPodcastAPI:
    """Test podcast episodes API at /api/posts/podcast/episodes"""
    
    def test_get_podcast_episodes(self):
        """GET /api/posts/podcast/episodes returns podcast data"""
        response = requests.get(f"{BASE_URL}/api/posts/podcast/episodes")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert "podcast" in data, "Response should contain podcast info"
        assert "episodes" in data, "Response should contain episodes array"
        
        podcast = data["podcast"]
        assert "title" in podcast, "Podcast should have title"
        assert "subscribe_links" in podcast, "Podcast should have subscribe_links"
        
        print(f"✓ Podcast API returns {len(data['episodes'])} episodes")
        print(f"  Podcast title: {podcast.get('title')}")


class TestSubstackAPI:
    """Test Substack articles API at /api/posts/substack/articles"""
    
    def test_get_substack_articles(self):
        """GET /api/posts/substack/articles returns articles"""
        response = requests.get(f"{BASE_URL}/api/posts/substack/articles")
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert "articles" in data, "Response should contain articles array"
        assert "substack_url" in data, "Response should contain substack_url"
        
        print(f"✓ Substack API returns {len(data['articles'])} articles")


class TestAdminFeedbackAPI:
    """Test admin feedback API at /api/admin/feedback"""
    
    def test_admin_feedback_without_auth_returns_401(self):
        """GET /api/admin/feedback without auth returns 401"""
        response = requests.get(f"{BASE_URL}/api/admin/feedback")
        assert response.status_code in [401, 403], f"Expected 401/403, got {response.status_code}"
        print("✓ Admin feedback API requires authentication")
    
    def test_admin_feedback_with_valid_jwt(self, local_member_factory):
        """GET /api/admin/feedback with valid admin JWT returns data"""
        token = local_member_factory(email=ADMIN_EMAIL)["token"]
        response = requests.get(
            f"{BASE_URL}/api/admin/feedback",
            headers={"Authorization": f"Bearer {token}"}
        )
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        data = response.json()
        print(f"✓ Admin feedback API returns data: {list(data.keys())}")


class TestHealthAndBasicEndpoints:
    """Test basic health and connectivity"""
    
    def test_api_health(self):
        """Basic API health check"""
        response = requests.get(f"{BASE_URL}/api/health")
        # Health endpoint may or may not exist
        if response.status_code == 404:
            # Try root
            response = requests.get(f"{BASE_URL}/")
        assert response.status_code in [200, 404], f"API should be reachable, got {response.status_code}"
        print("✓ API is reachable")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])

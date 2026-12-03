"""Remote RSS content must never be interpreted as a filesystem path."""
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from routes import posts


@pytest.mark.asyncio
@pytest.mark.parametrize("builder", [
    "_build_podcast_episodes", "_build_substack_articles", "sync_substack_to_blog",
])
async def test_large_rss_is_parsed_from_a_stream(builder, monkeypatch):
    xml = (
        '<?xml version="1.0"?><rss version="2.0"><channel>'
        '<title>Local fixture</title><description>Local feed</description>'
        '<link>https://example.com/</link><item><title>Fixture article</title>'
        '<guid>fixture-1</guid><link>https://example.com/article</link>'
        '<pubDate>Sat, 21 Nov 2026 12:00:00 GMT</pubDate>'
        '<description>' + ("Local fixture text. " * 1000) +
        '</description></item></channel></rss>'
    )
    response = SimpleNamespace(text=xml, raise_for_status=lambda: None)

    class Client:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url):
            return response

    monkeypatch.setattr(posts.httpx, "AsyncClient", lambda **kwargs: Client())
    collection = SimpleNamespace(
        find_one=AsyncMock(return_value=None),
        insert_one=AsyncMock(),
    )
    monkeypatch.setattr(posts, "db", SimpleNamespace(posts=collection))
    original_parse = posts.feedparser.parse
    parsed = []

    def require_stream(value):
        # Fail before feedparser can attempt open(large_remote_xml).
        assert isinstance(value, BytesIO)
        parsed.append(value)
        return original_parse(value)

    monkeypatch.setattr(posts.feedparser, "parse", require_stream)
    result = await getattr(posts, builder)()
    assert parsed
    assert isinstance(result, dict)
    if builder == "_build_podcast_episodes":
        assert len(result["episodes"]) == 1
    if builder == "sync_substack_to_blog":
        assert result["synced"] == 1
        collection.insert_one.assert_awaited_once()

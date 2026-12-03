"""
Simple caching utilities for Upsprint API
Uses TTLCache for time-limited caching of frequently accessed data
"""

from cachetools import TTLCache
from functools import wraps
import hashlib
import json

# Cache for user calendar preferences (reduces DB queries)
# Max 1000 entries, 5 minute TTL
user_prefs_cache = TTLCache(maxsize=1000, ttl=300)

# Cache for calendar list (reduces Google API calls)
# Max 500 entries, 10 minute TTL
calendar_list_cache = TTLCache(maxsize=500, ttl=600)


def cache_key(*args, **kwargs):
    """Generate a cache key from arguments"""
    key_data = json.dumps({"args": args, "kwargs": kwargs}, sort_keys=True, default=str)
    return hashlib.md5(key_data.encode()).hexdigest()


def get_user_prefs_cached(user_id: str):
    """Get user preferences from cache or None if not cached"""
    return user_prefs_cache.get(user_id)


def set_user_prefs_cached(user_id: str, prefs: dict):
    """Cache user preferences"""
    user_prefs_cache[user_id] = prefs


def invalidate_user_prefs_cache(user_id: str):
    """Invalidate user preferences cache"""
    if user_id in user_prefs_cache:
        del user_prefs_cache[user_id]


def get_calendar_list_cached(user_id: str):
    """Get calendar list from cache or None if not cached"""
    return calendar_list_cache.get(user_id)


def set_calendar_list_cached(user_id: str, calendars: list):
    """Cache calendar list"""
    calendar_list_cache[user_id] = calendars


def invalidate_calendar_list_cache(user_id: str):
    """Invalidate calendar list cache"""
    if user_id in calendar_list_cache:
        del calendar_list_cache[user_id]

"""Shared Redis connection pool (rate limiting, revoked access tokens)."""
from functools import lru_cache

import redis

from app.core.config import settings


@lru_cache
def get_redis() -> redis.Redis:
    return redis.Redis.from_url(settings.redis_url, decode_responses=True,
                                socket_timeout=2, socket_connect_timeout=2)

"""Fixed-window rate limiting in Redis. Fails open (logs a warning) if Redis is down."""
import redis

from app.core.exceptions import RateLimited
from app.core.logging import get_logger
from app.integrations.redis_client import get_redis

log = get_logger(__name__)


def check_rate_limit(key: str, limit: int, window_seconds: int = 60) -> None:
    try:
        r = get_redis()
        full_key = f"rl:{key}"
        count = r.incr(full_key)
        if count == 1:
            r.expire(full_key, window_seconds)
    except redis.RedisError as exc:
        log.warning("rate_limit_unavailable", error=str(exc))
        return
    if count > limit:
        raise RateLimited(details={"retry_after_seconds": window_seconds})

"""Password hashing (Argon2id), access tokens (JWT) and refresh tokens (opaque, hashed in DB)."""
import hashlib
import secrets
import uuid
from datetime import timedelta

import jwt
import redis
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.config import settings
from app.core.exceptions import AuthRequired, TokenExpired
from app.core.logging import get_logger
from app.core.time import utcnow
from app.integrations.redis_client import get_redis

log = get_logger(__name__)
_hasher = PasswordHasher()

ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"
REFRESH_COOKIE_PATH = "/api/v1/auth"


# ---------- passwords ----------
def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


# ---------- access tokens ----------
def create_access_token(user_id: int, role: str, session_family: int) -> tuple[str, int]:
    now = utcnow()
    ttl = settings.access_token_minutes * 60
    payload = {
        "sub": str(user_id),
        "role": role,
        "sid": str(session_family),
        "jti": uuid.uuid4().hex,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm), ttl


def decode_access_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm],
                             options={"require": ["exp", "sub", "jti"]})
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpired() from exc
    except jwt.InvalidTokenError as exc:
        raise AuthRequired() from exc
    if payload.get("type") != "access":
        raise AuthRequired()
    if is_access_revoked(payload["jti"]):
        raise AuthRequired("Session ended, please sign in again")
    return payload


def revoke_access_token(jti: str, exp: int) -> None:
    ttl = max(1, exp - int(utcnow().timestamp()))
    try:
        get_redis().setex(f"revoked:{jti}", ttl, "1")
    except redis.RedisError as exc:
        log.warning("revoke_unavailable", error=str(exc))


def is_access_revoked(jti: str) -> bool:
    try:
        return bool(get_redis().exists(f"revoked:{jti}"))
    except redis.RedisError:
        return False


# ---------- refresh tokens ----------
def new_refresh_token() -> tuple[str, str]:
    """Returns (raw token for the cookie, sha256 hash for the database)."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_refresh_token(raw)


def hash_refresh_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()

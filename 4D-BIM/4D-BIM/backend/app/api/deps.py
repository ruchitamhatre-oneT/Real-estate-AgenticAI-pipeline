"""Shared FastAPI dependencies: current user, role checks, client info."""
import structlog
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.exceptions import AuthRequired, Forbidden
from app.core.security import ACCESS_COOKIE, decode_access_token
from app.db.session import get_db
from app.modules.auth import repository as user_repo
from app.modules.auth.models import ROLE_ADMIN, User


def _token_from_request(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return request.cookies.get(ACCESS_COOKIE)


def get_access_payload(request: Request) -> dict:
    token = _token_from_request(request)
    if not token:
        raise AuthRequired()
    return decode_access_token(token)


def optional_access_payload(request: Request) -> dict | None:
    token = _token_from_request(request)
    if not token:
        return None
    try:
        return decode_access_token(token)
    except Exception:
        return None


def get_current_user(payload: dict = Depends(get_access_payload), db: Session = Depends(get_db)) -> User:
    user = user_repo.get_user(db, int(payload["sub"]))
    if not user or not user.is_active:
        raise AuthRequired()
    structlog.contextvars.bind_contextvars(user_id=str(user.id))
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != ROLE_ADMIN:
        raise Forbidden()
    return user


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else ""


def user_agent(request: Request) -> str:
    return request.headers.get("user-agent", "")[:300]

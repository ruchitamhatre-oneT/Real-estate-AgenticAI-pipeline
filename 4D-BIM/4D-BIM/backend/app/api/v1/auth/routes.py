from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.deps import client_ip, get_current_user, optional_access_payload, user_agent
from app.core.config import settings
from app.core.context import get_request_id
from app.core.exceptions import RefreshInvalid
from app.core.responses import ok
from app.core.security import ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_COOKIE_PATH
from app.db.session import get_db
from app.modules.auth import service
from app.modules.auth.models import User
from app.modules.auth.schemas import ChangePasswordIn, LoginIn, SessionOut, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_cookies(response: Response, s: service.IssuedSession) -> None:
    common = {"httponly": True, "secure": settings.cookie_secure, "samesite": settings.cookie_samesite}
    response.set_cookie(ACCESS_COOKIE, s.access_token, max_age=s.access_ttl, path="/", **common)
    response.set_cookie(REFRESH_COOKIE, s.refresh_token, max_age=s.refresh_ttl, path=REFRESH_COOKIE_PATH, **common)


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH)


def _session_out(s: service.IssuedSession) -> SessionOut:
    return SessionOut(user=UserOut.model_validate(s.user), access_expires_in=s.access_ttl)


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    s = service.login(db, body.email, body.password, client_ip(request), user_agent(request))
    _set_cookies(response, s)
    return ok(_session_out(s))


@router.post("/refresh")
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    try:
        s = service.refresh(db, request.cookies.get(REFRESH_COOKIE), client_ip(request), user_agent(request))
    except RefreshInvalid as exc:
        resp = JSONResponse({"error": {"code": exc.code, "message": exc.message, "details": None,
                                       "request_id": get_request_id()}}, status_code=exc.status_code)
        _clear_cookies(resp)
        return resp
    _set_cookies(response, s)
    return ok(_session_out(s))


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    service.logout(db, request.cookies.get(REFRESH_COOKIE), optional_access_payload(request))
    _clear_cookies(response)
    return ok({"logged_out": True})


@router.get("/me")
def me(user: User = Depends(get_current_user)):
    return ok(UserOut.model_validate(user))


@router.post("/change-password")
def change_password(body: ChangePasswordIn, response: Response, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    service.change_password(db, user, body.current_password, body.new_password)
    _clear_cookies(response)
    return ok({"changed": True})

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.responses import ok
from app.db.session import get_db
from app.modules.auth import repository as repo
from app.modules.auth import service
from app.modules.auth.models import User
from app.modules.auth.schemas import UserCreateIn, UserOut, UserUpdateIn

router = APIRouter(prefix="/users", tags=["users"])


@router.get("")
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return ok([UserOut.model_validate(u) for u in repo.list_users(db)])


@router.post("", status_code=201)
def create_user(body: UserCreateIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return ok(UserOut.model_validate(service.create_user(db, body, admin)))


@router.patch("/{user_id}")
def update_user(user_id: int, body: UserUpdateIn, admin: User = Depends(require_admin),
                db: Session = Depends(get_db)):
    return ok(UserOut.model_validate(service.update_user(db, user_id, body, admin)))

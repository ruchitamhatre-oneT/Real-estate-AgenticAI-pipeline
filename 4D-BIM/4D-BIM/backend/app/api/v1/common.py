"""Dependencies shared by v1 routes."""
from datetime import date

from fastapi import Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.time import today
from app.db.session import get_db
from app.modules.auth.models import User
from app.modules.constructions import service as constructions
from app.modules.constructions.models import Construction


def construction_dep(code: str, db: Session = Depends(get_db),
                     user: User = Depends(get_current_user)) -> Construction:
    return constructions.get_by_code(db, code, user)


def as_of_dep(as_of: date | None = Query(default=None, description="YYYY-MM-DD, default today")) -> date:
    return as_of or today()

from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.api.v1.common import as_of_dep, construction_dep
from app.core.responses import ok
from app.core.time import today
from app.db.session import get_db
from app.modules.auth.models import User
from app.modules.constructions.models import Construction
from app.modules.dashboard import service as dashboard
from app.modules.matching.service import match_report
from app.modules.status import service

router = APIRouter(prefix="/constructions/{code}", tags=["status"])


@router.get("/timeline")
def timeline(c: Construction = Depends(construction_dep), db: Session = Depends(get_db)):
    """Everything the 3D viewer + slider needs in one response (status segments per task/element group)."""
    return ok(service.timeline(db, c, today()))


@router.get("/elements/{global_id}")
def element_detail(global_id: str, c: Construction = Depends(construction_dep),
                   as_of: date = Depends(as_of_dep), db: Session = Depends(get_db)):
    return ok(service.element_detail(db, c, global_id, as_of))


@router.get("/tasks")
def tasks(c: Construction = Depends(construction_dep), as_of: date = Depends(as_of_dep),
          db: Session = Depends(get_db)):
    return ok(service.tasks_at(db, c, as_of), as_of=as_of.isoformat())


@router.get("/tasks/{task_code}")
def task_detail(task_code: str, c: Construction = Depends(construction_dep), as_of: date = Depends(as_of_dep),
                db: Session = Depends(get_db)):
    return ok(service.task_detail(db, c, task_code, as_of))


@router.get("/dashboard")
def get_dashboard(c: Construction = Depends(construction_dep), as_of: date = Depends(as_of_dep),
                  db: Session = Depends(get_db)):
    return ok(dashboard.dashboard(db, c, as_of, today()))


@router.get("/match-report")
def get_match_report(c: Construction = Depends(construction_dep), admin: User = Depends(require_admin),
                     db: Session = Depends(get_db)):
    return ok(match_report(db, c))

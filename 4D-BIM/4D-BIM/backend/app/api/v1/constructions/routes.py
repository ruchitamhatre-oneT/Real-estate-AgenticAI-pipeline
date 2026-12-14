from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.api.v1.common import construction_dep
from app.core.responses import ok
from app.core.time import today
from app.db.session import get_db
from app.modules.auth.models import User
from app.modules.bim import service as bim
from app.modules.constructions import service
from app.modules.constructions.models import Construction
from app.modules.constructions.schemas import ConstructionCreateIn, ConstructionOut, ConstructionUpdateIn
from app.modules.dashboard.service import summary

router = APIRouter(prefix="/constructions", tags=["constructions"])


def _out(db: Session, c: Construction, with_summary: bool = True) -> dict:
    data = ConstructionOut.model_validate(c).model_dump(mode="json")
    mv = bim.active_version(db, c)
    data["active_model"] = ({"id": str(mv.id), "version_no": mv.version_no, "status": mv.status,
                             "element_count": mv.element_count} if mv else None)
    if with_summary:
        data["summary"] = summary(db, c, today())
    return data


@router.get("")
def list_constructions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return ok([_out(db, c) for c in service.list_for(db, user)])


@router.post("", status_code=201)
def create_construction(body: ConstructionCreateIn, admin: User = Depends(require_admin),
                        db: Session = Depends(get_db)):
    return ok(_out(db, service.create(db, body, admin), with_summary=False))


@router.get("/{code}")
def get_construction(c: Construction = Depends(construction_dep), db: Session = Depends(get_db)):
    return ok(_out(db, c))


@router.patch("/{code}")
def update_construction(body: ConstructionUpdateIn, c: Construction = Depends(construction_dep),
                        admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return ok(_out(db, service.update(db, c, body, admin)))


@router.post("/{code}/archive")
def archive_construction(c: Construction = Depends(construction_dep), admin: User = Depends(require_admin),
                         db: Session = Depends(get_db)):
    return ok(_out(db, service.archive(db, c, admin, True), with_summary=False))


@router.post("/{code}/restore")
def restore_construction(c: Construction = Depends(construction_dep), admin: User = Depends(require_admin),
                         db: Session = Depends(get_db)):
    return ok(_out(db, service.archive(db, c, admin, False), with_summary=False))

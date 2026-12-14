from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import Conflict, NotFound, ValidationFailed
from app.modules.audit import service as audit
from app.modules.auth.models import ROLE_ADMIN, User
from app.modules.bim.models import MV_PROCESSING, ModelVersion
from app.modules.constructions.models import (STATUS_ARCHIVED, STATUS_DRAFT, STATUS_PROCESSING, STATUS_READY,
                                              Construction)
from app.modules.constructions.schemas import ConstructionCreateIn, ConstructionUpdateIn
from app.modules.schedule.models import Task
from app.utils.codes import CONSTRUCTION_CODE_RE


def get_by_code(db: Session, code: str, user: User | None = None) -> Construction:
    c = db.scalars(select(Construction).where(Construction.code == code.lower())).first()
    if not c:
        raise NotFound("Construction not found")
    if user is not None and user.role != ROLE_ADMIN and c.status == STATUS_ARCHIVED:
        raise NotFound("Construction not found")
    return c


def list_for(db: Session, user: User) -> list[Construction]:
    q = select(Construction).order_by(Construction.created_at.desc())
    if user.role != ROLE_ADMIN:
        q = q.where(Construction.status != STATUS_ARCHIVED)
    return list(db.scalars(q).all())


def create(db: Session, data: ConstructionCreateIn, actor: User) -> Construction:
    code = data.code.strip().lower()
    if not CONSTRUCTION_CODE_RE.match(code) or code.startswith("_"):
        raise ValidationFailed("Code must be 2-50 lowercase letters, digits, '-' or '_'",
                               details=[{"field": "code", "message": "Invalid format"}])
    if db.scalars(select(Construction).where(Construction.code == code)).first():
        raise Conflict("A construction with this code already exists")
    c = Construction(code=code, name=data.name.strip(), location=data.location.strip(),
                     description=data.description.strip(), stall_days=data.stall_days or settings.default_stall_days,
                     created_by=actor.id if actor else None)
    db.add(c)
    db.flush()
    audit.record(db, actor=actor, action="construction.create", entity="construction", entity_id=c.id,
                 construction_id=c.id, after={"code": c.code, "name": c.name})
    db.commit()
    return c


def update(db: Session, c: Construction, data: ConstructionUpdateIn, actor: User) -> Construction:
    changes = data.model_dump(exclude_none=True)
    before = {k: getattr(c, k) for k in changes}
    for k, v in changes.items():
        setattr(c, k, v.strip() if isinstance(v, str) else v)
    audit.record(db, actor=actor, action="construction.update", entity="construction", entity_id=c.id,
                 construction_id=c.id, before=before, after=changes)
    db.commit()
    return c


def archive(db: Session, c: Construction, actor: User, archived: bool = True) -> Construction:
    c.status = STATUS_ARCHIVED if archived else STATUS_DRAFT
    if not archived:
        refresh_status(db, c)
    audit.record(db, actor=actor, action="construction.archive" if archived else "construction.restore",
                 entity="construction", entity_id=c.id, construction_id=c.id)
    db.commit()
    return c


def refresh_status(db: Session, c: Construction) -> None:
    """draft → processing → ready, derived from model + schedule state. Archived stays archived."""
    if c.status == STATUS_ARCHIVED:
        return
    has_tasks = (db.scalar(select(func.count()).select_from(Task).where(Task.construction_id == c.id)) or 0) > 0
    if c.active_model_version_id and has_tasks:
        c.status = STATUS_READY
        return
    processing = db.scalar(select(func.count()).select_from(ModelVersion).where(
        ModelVersion.construction_id == c.id, ModelVersion.status == MV_PROCESSING)) or 0
    c.status = STATUS_PROCESSING if processing else STATUS_DRAFT

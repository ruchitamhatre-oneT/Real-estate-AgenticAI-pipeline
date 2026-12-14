"""Audit trail. Adds to the caller's transaction (committed together with the change)."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.audit.models import AuditLog


def record(db: Session, *, actor=None, action: str, entity: str = "", entity_id=None,
           construction_id: int | None = None, before: dict | None = None, after: dict | None = None,
           ip: str = "") -> None:
    db.add(AuditLog(
        user_id=getattr(actor, "id", None),
        user_email=getattr(actor, "email", "") or "",
        action=action, entity=entity, entity_id=str(entity_id or ""),
        construction_id=construction_id, before=before, after=after, ip=ip,
    ))


def list_entries(db: Session, *, page: int, page_size: int, construction_id: int | None = None):
    q = select(AuditLog)
    if construction_id:
        q = q.where(AuditLog.construction_id == construction_id)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return rows, total

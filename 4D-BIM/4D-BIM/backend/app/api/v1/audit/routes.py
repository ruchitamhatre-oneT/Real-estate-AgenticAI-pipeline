from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.responses import paged
from app.db.session import get_db
from app.modules.audit import service
from app.modules.auth.models import User

router = APIRouter(prefix="/audit", tags=["audit"])


@router.get("")
def list_audit(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
               construction_id: int | None = None, admin: User = Depends(require_admin),
               db: Session = Depends(get_db)):
    rows, total = service.list_entries(db, page=page, page_size=page_size, construction_id=construction_id)
    items = [{"id": str(r.id), "created_at": r.created_at.isoformat() if r.created_at else None,
              "user_email": r.user_email, "action": r.action, "entity": r.entity, "entity_id": r.entity_id,
              "construction_id": str(r.construction_id) if r.construction_id else None,
              "before": r.before, "after": r.after, "ip": r.ip} for r in rows]
    return paged(items, page=page, page_size=page_size, total=total)
